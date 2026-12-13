"""Portable workbench definitions and a local, revisioned workspace."""

import hashlib
import sqlite3
from collections.abc import Callable
from contextlib import closing
from contextvars import ContextVar
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from agent_core.catalog import ASSETS, REPORTS, Dataset, Report

Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)
]
Platform = Literal["All", "Windows", "macOS", "Linux"]
Actor = Literal["person", "assistant"]
CURRENT_ACTOR: ContextVar[Actor] = ContextVar("fieldwork_actor", default="person")
MAX_ACTIVITY = 50


class Activity(BaseModel):
    seq: int
    actor: Actor = "person"
    at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    text: str


class Definition(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Block(Definition):
    component: Literal["Summary", "Platforms", "EndpointTable", "Note", "Records"]
    dataset: Dataset | None = None
    notify: Literal["stage", "wake"] = "stage"
    platform: Platform | None = None
    text: str = Field(default="", max_length=500)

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


INVENTORY = Group(
    title=ASSETS,
    pages=[
        Page(
            title="Overview",
            blocks=[
                Block(component="Summary"),
                Block(component="Platforms"),
                Block(component="EndpointTable"),
            ],
        ),
        Page(title="Endpoints", blocks=[Block(component="EndpointTable")]),
    ],
)


BUILT_INS = {
    ASSETS: INVENTORY,
    **{
        name: Group(
            title=name,
            pages=[
                Page(
                    title=dataset.title,
                    blocks=[Block(component="Records", dataset=name)],
                )
            ],
        )
        for name, dataset in REPORTS.items()
    },
}


class PageContext(Definition):
    layout: str
    platform: Platform
    selected: str | None
    filters: dict[int, Platform]


class Workspace(BaseModel):
    revision: int = 0
    surface_revision: int = 0
    reports: dict[Dataset, Report] = Field(default_factory=dict)
    archived: dict[str, Group] = Field(default_factory=dict)
    saved: dict[str, Group] = Field(default_factory=dict)
    active: str | None = INVENTORY.title
    ongoing_id: str = "ongoing"
    page: int = 0
    platform: Platform = "All"
    selected: str | None = None
    filters: dict[int, Platform] = Field(default_factory=dict)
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
        if isinstance(data, dict) and "ongoing_id" not in data:
            console_id = data.get("console_id")
            if isinstance(console_id, str) and console_id:
                return {**data, "ongoing_id": console_id}
        return data

    @field_validator("active")
    @classmethod
    def upgrade_inventory(cls, title: str | None) -> str | None:
        return ASSETS if title == "Inventory" else title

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
            if self.platform != "All":
                parts.append(self.platform)
            else:
                scoped = list(
                    dict.fromkeys(p for p in self.filters.values() if p != "All")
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
            platform=self.platform,
            selected=self.selected,
            filters=self.filters,
        )

    def archive(self, title: str) -> str:
        if title not in self.saved:
            raise ValueError("Only saved workbenches can be archived")
        self.archived[title] = self.saved.pop(title)
        if self.active == title:
            self.navigate(ASSETS, 0)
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
        if title == "Inventory":
            title = ASSETS
        if title is not None and title not in BUILT_INS and title not in self.saved:
            raise ValueError("Unknown workbench")
        self.active = title
        group = self.group
        if page < 0 or page >= (len(group.pages) if group else 1):
            raise ValueError("Unknown page")
        self.surface_revision = self.revision + 1
        self.filters.clear()
        self.page, self.platform, self.selected = page, "All", None
        return f"Opened {self.location_label}"

    def save(self, group: Group, replace: str | None) -> str:
        if any(
            name in BUILT_INS or name == "Inventory" for name in (group.title, replace)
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

    def scope(self, index: int) -> Platform:
        group = self.group
        if group is None or not 0 <= index < len(group.pages[self.page].blocks):
            raise ValueError("Unknown component")
        block = group.pages[self.page].blocks[index]
        if block.platform is None:
            raise ValueError("Component follows the page filter")
        return self.filters.get(index, block.platform)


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
