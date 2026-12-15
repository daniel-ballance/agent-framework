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


class Block(Definition):
    """One catalog component and its settings.

    ``dataset``  names the data a data-bound component shows (see ``SOURCES``).
    ``layer``    pins a collection block to its own filter; ``None`` follows the page.
    ``notify``   whether using the block may wake the agent or only stages activity.
    ``text``     the body of a Note.
    """

    component: Annotated[
        str, WithJsonSchema({"type": "string", "enum": ROOT.allowed_children})
    ]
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
        if self.query is not None and not interactions(self.component).queue_filter:
            raise ValueError("This component does not accept a queue filter")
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
