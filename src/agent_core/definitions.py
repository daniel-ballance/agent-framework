"""The portable workbench format: a Group of Pages of Blocks.

These models are the contract in four places at once. They validate tool
input from both callers, define what is stored, shape the JSON a person can
export and import, and tell the model which values are legal. ``extra="forbid"``
means an imported file cannot smuggle in a field the console does not know.

A block names a catalog component and carries only small, declarative settings.
It never contains rows, markup, URLs or tool names; the server supplies data
when it projects the page (``surface.project``).
"""

from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    WithJsonSchema,
    field_validator,
    model_validator,
)

from agent_core.catalog import ROOT, interactions
from agent_core.domain.incidents import Query
from agent_core.domain.sources import SOURCES
from agent_core.domain.stack import Layer

MAX_PAGES = 10
MAX_BLOCKS = 12
MAX_NOTE = 4000
MAX_TITLE = 64

Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TITLE)
]
# Advertise the legal names to the model without a hand-maintained Literal.
SourceName = Annotated[
    str,
    WithJsonSchema(
        {
            "type": "string",
            "enum": [name for names in SOURCES.values() for name in names],
        }
    ),
]


class Definition(BaseModel):
    model_config = ConfigDict(extra="forbid")


def unused_settings(component: str) -> list[str]:
    """The optional block settings a component's catalog entry does not declare."""
    declared = interactions(component).settings
    return [
        name for name in ("layer", "notify", "text", "children") if name not in declared
    ]


PRIMITIVES = [
    name for name in ROOT.allowed_children or () if interactions(name).primitive
]


class Primitive(Definition):
    """A nested Basic Catalog item. Only layouts accept children."""

    component: Annotated[str, WithJsonSchema({"type": "string", "enum": PRIMITIVES})]
    text: str = Field(default="", max_length=MAX_NOTE)
    children: list[Self] | None = Field(default=None, max_length=MAX_BLOCKS)

    @model_validator(mode="after")
    def check_item(self) -> Self:
        if self.component not in PRIMITIVES:
            raise ValueError("Expected a primitive")
        for key in ("text", "children"):
            if (
                key in unused_settings(self.component)
                and getattr(self, key) != type(self).model_fields[key].default
            ):
                raise ValueError(f"{self.component} does not take {key}")
        return self


def check_tree(block: Block) -> None:
    # Bound projection work and keep a full workbench within the file budget.
    remaining = MAX_NOTE
    count = 0
    pending: list[tuple[Block | Primitive, int]] = [(block, 0)]
    while pending:
        item, depth = pending.pop()
        remaining -= len(item.text)
        count += 1
        if depth > 4 or count > 32 or remaining < 0:
            raise ValueError(
                "Use at most 4 nested levels, 32 items and 4000 characters per block"
            )
        pending.extend((child, depth + 1) for child in item.children or ())


class Block(Definition):
    """One catalog component and its settings.

    ``dataset``  names the data a data-bound component shows (see ``SOURCES``).
    ``layer``    pins a collection block to its own filter; ``None`` follows the page.
    ``notify``   whether using the block may wake the agent or only stages activity.
    ``text``     note body, primitive content or label.
    ``children`` nested primitives for layouts.

    The React catalog declares which settings a
    component takes. A setting it does not declare is refused, so a new
    component never inherits one by accident.
    """

    component: Annotated[
        str, WithJsonSchema({"type": "string", "enum": ROOT.allowed_children})
    ]
    children: list[Primitive] | None = Field(
        default=None, max_length=MAX_BLOCKS, exclude_if=lambda value: value is None
    )
    query: Query | None = None
    dataset: SourceName | None = None
    notify: Literal["stage", "wake"] = "stage"
    layer: Layer | None = None
    text: str = Field(default="", max_length=MAX_NOTE)

    @field_validator("component")
    @classmethod
    def registered_component(cls, name: str) -> str:
        if name not in (ROOT.allowed_children or ()):
            raise ValueError(f"Choose a registered workbench block instead of {name!r}")
        return name

    @model_validator(mode="after")
    def check_dataset(self) -> Self:
        declared = interactions(self.component)
        if self.query is not None and not declared.queue_filter:
            raise ValueError("This component does not accept a queue filter")
        for setting in unused_settings(self.component):
            if getattr(self, setting) != type(self).model_fields[setting].default:
                raise ValueError(f"{self.component} does not take {setting}")
        if self.children is not None:
            check_tree(self)
        names = SOURCES.get(self.component)
        if names is None and self.dataset is not None:
            raise ValueError(f"{self.component} does not take a dataset")
        if names is not None and self.dataset not in names:
            raise ValueError(
                f"Choose a dataset for {self.component}: " + ", ".join(names)
            )
        return self


class Page(Definition):
    title: Title
    blocks: list[Block] = Field(default_factory=list, max_length=MAX_BLOCKS)


class Group(Definition):
    """A workbench. ``version`` identifies the export format."""

    version: Literal[1] = 1
    title: Title
    pages: list[Page] = Field(min_length=1, max_length=MAX_PAGES)


class PageContext(Definition):
    """Filter and selection for one visit, valid only while ``layout`` matches."""

    layout: str
    layer: Layer
    selected: str | None
    filters: dict[int, Layer]
