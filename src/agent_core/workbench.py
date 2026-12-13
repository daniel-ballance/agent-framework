"""Portable workbench definitions and a local, revisioned workspace."""

import sqlite3
from collections.abc import Callable
from contextlib import closing
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)
]
Platform = Literal["All", "Windows", "macOS", "Linux"]


class Definition(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Block(Definition):
    component: Literal["Summary", "Platforms", "EndpointTable", "Note"]
    notify: Literal["stage", "wake"] = "stage"
    platform: Platform | None = None
    text: str = Field(default="", max_length=500)


class Page(Definition):
    title: Title
    blocks: list[Block] = Field(min_length=1, max_length=12)


class Group(Definition):
    version: Literal[1] = 1
    title: Title
    pages: list[Page] = Field(min_length=1, max_length=10)


INVENTORY = Group(
    title="Inventory",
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


class Workspace(BaseModel):
    revision: int = 0
    surface_revision: int = 0
    saved: dict[str, Group] = Field(default_factory=dict)
    active: str | None = INVENTORY.title
    page: int = 0
    platform: Platform = "All"
    selected: str | None = None
    filters: dict[int, Platform] = Field(default_factory=dict)
    recent: list[str] = Field(default_factory=list)

    @property
    def group(self) -> Group | None:
        if self.active is None:
            return None
        return INVENTORY if self.active == INVENTORY.title else self.saved[self.active]

    def navigate(self, title: str | None, page: int) -> str:
        if title is not None and title != INVENTORY.title and title not in self.saved:
            raise ValueError("Unknown workbench")
        self.active = title
        group = self.group
        if page < 0 or page >= (len(group.pages) if group else 1):
            raise ValueError("Unknown page")
        self.surface_revision = self.revision + 1
        self.filters.clear()
        self.page, self.platform, self.selected = page, "All", None
        return (
            f"Opened {title} / {group.pages[page].title}" if group else "Opened Agent"
        )

    def save(self, group: Group, replace: str | None) -> str:
        if INVENTORY.title in (group.title, replace):
            raise ValueError("Inventory is locked. Save a copy under another name.")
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
                state.recent = [*state.recent[-7:], event]
                state.revision += 1
                db.execute(
                    "REPLACE INTO workspace VALUES(1, ?)", (state.model_dump_json(),)
                )
            return state
