"""Portable workbench definitions and a local, revisioned workspace."""

import hashlib
import sqlite3
from collections.abc import Callable
from contextlib import closing
from contextvars import ContextVar
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any, Literal, Self, get_args

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from agent_core.catalog import (
    OVERVIEW,
    REPORTS,
    Dataset,
    Report,
)
from agent_core.guides import OVERVIEW_NOTES, WORKBENCH_PAGES

Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)
]
Layer = Literal["All", "Protocols", "Python", "Web"]
_VALID_LAYERS = frozenset(get_args(Layer))
_LEGACY_OVERVIEW_NAMES = frozenset({"Inventory", "Asset Inventory & Visibility"})
_LEGACY_COMPONENTS = {"EndpointTable": "StackTable", "Platforms": "Layers"}
_LEGACY_DATASETS = {
    "MCP & FastMCP": "MCP Tool Registry",
    "AG-UI & Streaming": "AG-UI Wire Lifecycle",
    "A2UI 1.0 Surfaces": "A2UI Catalog",
    "React 19 & State": "Client & Shared State",
    "Modern Web & CSS": "Web Platform Primitives",
    "Pydantic AI & Harness": "Agent Capabilities & Providers",
    "FastAPI & Pydantic v2": "Backend Routes & Guards",
    "SQLite & Concurrency": "SQLite Concurrency Guards",
    "Demo Walkthroughs": "MCP Form Demos",
}


def _migrate_block(block: Any) -> Any:
    if not isinstance(block, dict):
        return block
    item = dict(block)
    if item.get("component") in _LEGACY_COMPONENTS:
        item["component"] = _LEGACY_COMPONENTS[item["component"]]
    if "platform" in item:
        raw_layer = item.pop("platform")
        if "layer" not in item:
            item["layer"] = raw_layer if raw_layer in _VALID_LAYERS else None
    if item.get("component") == "Records":
        dataset = item.get("dataset")
        if dataset in _LEGACY_DATASETS:
            item["dataset"] = _LEGACY_DATASETS[dataset]
        elif dataset not in REPORTS:
            retired = item.pop("dataset", "retired")
            item["component"] = "Note"
            item["layer"] = None
            item["text"] = f"Legacy dataset ({retired}) was retired."
    return item


def _migrate_groups(groups: Any) -> Any:
    if not isinstance(groups, dict):
        return groups
    upgraded: dict[str, Any] = {}
    for name, group in groups.items():
        if not isinstance(group, dict) or not isinstance(group.get("pages"), list):
            upgraded[name] = group
            continue
        pages = [
            {
                **page,
                "blocks": [_migrate_block(b) for b in page.get("blocks", [])],
            }
            if isinstance(page, dict)
            else page
            for page in group["pages"]
        ]
        upgraded[name] = {**group, "pages": pages}
    return upgraded


Actor = Literal["person", "agent"]
CURRENT_ACTOR: ContextVar[Actor] = ContextVar("fieldwork_actor", default="person")
MAX_ACTIVITY = 50


class Activity(BaseModel):
    seq: int
    actor: Actor = "person"
    at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    text: str

    @field_validator("actor", mode="before")
    @classmethod
    def upgrade_actor(cls, value: Any) -> Any:
        return "agent" if value == "assistant" else value


class Definition(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Block(Definition):
    component: Literal["Summary", "Layers", "StackTable", "Note", "Records"]
    dataset: Dataset | None = None
    notify: Literal["stage", "wake"] = "stage"
    layer: Layer | None = None
    text: str = Field(default="", max_length=4000)

    @model_validator(mode="after")
    def check_dataset(self) -> Self:
        if (self.component == "Records") != (self.dataset is not None):
            raise ValueError("Select a dataset only for Records components")
        return self


class Page(Definition):
    title: Title
    blocks: list[Block] = Field(default_factory=list, max_length=12)


class Group(Definition):
    version: Literal[1] = 1
    title: Title
    pages: list[Page] = Field(min_length=1, max_length=10)


STACK_OVERVIEW = Group(
    title=OVERVIEW,
    pages=[
        Page(
            title="Overview",
            blocks=[
                Block(component="Note", text=OVERVIEW_NOTES["Overview"]),
                Block(component="Summary"),
                Block(component="Layers"),
                Block(component="StackTable"),
            ],
        ),
        Page(
            title="Catalog",
            blocks=[
                Block(component="Note", text=OVERVIEW_NOTES["Catalog"]),
                Block(component="StackTable"),
            ],
        ),
    ],
)


BUILT_INS = {
    OVERVIEW: STACK_OVERVIEW,
    **{
        name: Group(
            title=name,
            pages=[
                Page(
                    title=spec.title,
                    blocks=[
                        Block(component="Note", text=spec.note),
                        *(
                            [Block(component="Records", dataset=spec.dataset)]
                            if spec.dataset is not None
                            else []
                        ),
                    ],
                )
                for spec in specs
            ],
        )
        for name, specs in WORKBENCH_PAGES.items()
    },
}


class PageContext(Definition):
    layout: str
    layer: Layer
    selected: str | None
    filters: dict[int, Layer]


class Workspace(BaseModel):
    revision: int = 0
    surface_revision: int = 0
    reports: dict[Dataset, Report] = Field(default_factory=dict)
    archived: dict[str, Group] = Field(default_factory=dict)
    saved: dict[str, Group] = Field(default_factory=dict)
    active: str | None = STACK_OVERVIEW.title
    ongoing_id: str = "ongoing"
    page: int = 0
    layer: Layer = "All"
    selected: str | None = None
    filters: dict[int, Layer] = Field(default_factory=dict)
    recent: list[Activity] = Field(default_factory=list)

    @field_validator("recent", mode="before")
    @classmethod
    def upgrade_recent(cls, value: Any) -> Any:
        if not isinstance(value, list):
            return value
        now = datetime.now(UTC)
        return [
            Activity(seq=0, actor="person", at=now, text=item)
            if isinstance(item, str)
            else item
            for item in value
        ]

    @model_validator(mode="before")
    @classmethod
    def migrate_legacy(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        migrated = dict(data)
        if "ongoing_id" not in migrated:
            console_id = migrated.get("console_id")
            if isinstance(console_id, str) and console_id:
                migrated["ongoing_id"] = console_id
        if "layer" not in migrated and "platform" in migrated:
            raw_layer = migrated.pop("platform")
            migrated["layer"] = raw_layer if raw_layer in _VALID_LAYERS else "All"
        if isinstance(migrated.get("filters"), dict):
            migrated["filters"] = {
                k: v for k, v in migrated["filters"].items() if v in _VALID_LAYERS
            }
        if isinstance(migrated.get("reports"), dict):
            upgraded_reports: dict[str, Any] = {}
            for key, value in migrated["reports"].items():
                mapped = _LEGACY_DATASETS.get(key, key)
                if mapped in REPORTS:
                    upgraded_reports[mapped] = value
            migrated["reports"] = upgraded_reports
        if "saved" in migrated:
            migrated["saved"] = _migrate_groups(migrated["saved"])
        if "archived" in migrated:
            migrated["archived"] = _migrate_groups(migrated["archived"])
        saved = migrated.get("saved")
        saved_keys = set(saved) if isinstance(saved, dict) else set()
        active = migrated.get("active")
        if (
            isinstance(active, str)
            and active not in BUILT_INS
            and active not in saved_keys
        ):
            migrated["active"] = OVERVIEW
            migrated["page"] = 0
            migrated["layer"] = "All"
            migrated["selected"] = None
            migrated["filters"] = {}
        return migrated

    @field_validator("active")
    @classmethod
    def upgrade_overview(cls, title: str | None) -> str | None:
        return OVERVIEW if title in _LEGACY_OVERVIEW_NAMES else title

    @property
    def group(self) -> Group | None:
        if self.active is None:
            return None
        return BUILT_INS.get(self.active) or self.saved[self.active]

    @property
    def location_label(self) -> str:
        group = self.group
        if group is None:
            return "Conversations"
        if len(group.pages) == 1:
            return group.title
        return f"{group.title} \u203a {group.pages[self.page].title}"

    @property
    def location_summary(self) -> str:
        parts = [self.location_label]
        if self.group is not None:
            if self.layer != "All":
                parts.append(self.layer)
            else:
                scoped = list(
                    dict.fromkeys(
                        layer for layer in self.filters.values() if layer != "All"
                    )
                )
                if scoped:
                    parts.append(", ".join(scoped))
            if self.selected is not None:
                parts.append(f"{self.selected} selected")
        return " · ".join(parts)

    @property
    def page_context(self) -> PageContext | None:
        group = self.group
        if not group:
            return None
        layout = group.pages[self.page].model_dump_json().encode()
        return PageContext(
            layout=hashlib.sha256(layout).hexdigest(),
            layer=self.layer,
            selected=self.selected,
            filters=self.filters,
        )

    def archive(self, title: str) -> str:
        if title not in self.saved:
            raise ValueError("Only saved workbenches can be archived")
        self.archived[title] = self.saved.pop(title)
        if self.active == title:
            self.navigate(OVERVIEW, 0)
        return f"Archived {title}"

    def restore(self, title: str) -> str:
        if title not in self.archived:
            raise ValueError("Unknown archived workbench")
        self.saved[title] = self.archived.pop(title)
        self.navigate(title, 0)
        return f"Restored {title}"

    def delete_archived(self, title: str) -> str:
        if title not in self.archived:
            raise ValueError("Only archived workbenches can be deleted permanently")
        del self.archived[title]
        return f"Deleted {title}"

    def navigate(self, title: str | None, page: int) -> str:
        if title in _LEGACY_OVERVIEW_NAMES:
            title = OVERVIEW
        if title is not None and title not in BUILT_INS and title not in self.saved:
            raise ValueError("Unknown workbench")
        self.active = title
        group = self.group
        if page < 0 or page >= (len(group.pages) if group else 1):
            raise ValueError("Unknown page")
        self.surface_revision = self.revision + 1
        self.filters.clear()
        self.page, self.layer, self.selected = page, "All", None
        return f"Opened {self.location_label}"

    def save(self, group: Group, replace: str | None) -> str:
        if any(
            name in BUILT_INS or name in _LEGACY_OVERVIEW_NAMES
            for name in (group.title, replace)
        ):
            raise ValueError(
                "This built-in workbench is locked. "
                "Duplicate it to Workbenches under another name."
            )
        if group.title in self.archived:
            raise ValueError(
                "This name is archived. Restore it or choose another name."
            )
        if group.title in self.saved and replace != group.title:
            raise ValueError("Name already in use. Choose another name.")
        if replace is not None:
            if replace not in self.saved:
                raise ValueError("Unknown workbench")
            del self.saved[replace]
        self.saved[group.title] = group
        if replace is not None and replace == self.active:
            self.active = group.title
            self.page = min(self.page, len(group.pages) - 1)
            self.surface_revision = self.revision + 1
            self.filters.clear()
        else:
            self.navigate(group.title, 0)
        return f"Saved {group.title}"

    def append(self, block: Block) -> str:
        if self.active is None or self.active not in self.saved:
            raise ValueError("Open an editable page first")
        page = self.saved[self.active].pages[self.page]
        if block in page.blocks:
            raise ValueError("This component is already on the page")
        if len(page.blocks) >= 12:
            raise ValueError("This page already has 12 components")
        page.blocks.append(block)
        self.surface_revision = self.revision + 1
        return f"Added {block.component} to {self.active} / {page.title}"

    def scope(self, index: int) -> Layer:
        group = self.group
        if group is None or not 0 <= index < len(group.pages[self.page].blocks):
            raise ValueError("Unknown component")
        block = group.pages[self.page].blocks[index]
        if block.layer is None:
            raise ValueError("Component follows the page filter")
        return self.filters.get(index, block.layer)


class Store:
    """One local workspace. Check the revision inside the SQLite write transaction."""

    def __init__(self, path: Path):
        self.path = path

    def read(self) -> Workspace:
        return self.transact()

    def transact(
        self,
        revision: int | None = None,
        change: Callable[[Workspace], str] | None = None,
    ) -> Workspace:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS workspace "
                "(id INTEGER PRIMARY KEY, body TEXT)"
            )
            db.execute("BEGIN IMMEDIATE" if change else "BEGIN")
            row = db.execute("SELECT body FROM workspace WHERE id=1").fetchone()
            state = Workspace.model_validate_json(row[0]) if row else Workspace()
            if change:
                if state.revision != revision:
                    raise ValueError(
                        "Workspace changed. Read the latest view and retry."
                    )
                event = change(state)
                state.revision += 1
                entry = Activity(
                    seq=state.revision,
                    actor=CURRENT_ACTOR.get(),
                    at=datetime.now(UTC),
                    text=event,
                )
                state.recent = [*state.recent[-(MAX_ACTIVITY - 1) :], entry]
                db.execute(
                    "REPLACE INTO workspace VALUES(1, ?)", (state.model_dump_json(),)
                )
            return state
