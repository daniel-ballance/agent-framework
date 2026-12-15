"""The shared state document and the single way to change it.

``Workspace`` is everything two tabs, or a person and the agent, must agree on:
saved workbenches, sample data and recent
activity, and the automations that watch it. It is one Pydantic model stored
as one JSON row.

``Store.transact`` is the only writer. It checks the caller's revision inside
SQLite's write lock, applies the change, appends an attributed activity entry
and bumps the revision, all in one transaction.

A layout edit names the one workbench it changes, so it is refused only when
that workbench has changed since the caller read it. ``layout_commands`` holds
the closed set of those edits.
"""

import hashlib
import sqlite3
from collections.abc import Callable
from contextlib import closing
from contextvars import ContextVar
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal, Self, get_args

from pydantic import BaseModel, Field, ValidationError, model_validator

from agent_core.automations import MAX_AUTOMATIONS, Automation
from agent_core.catalog import ROOT
from agent_core.definitions import (
    MAX_BLOCKS,
    Block,
    Group,
    PageContext,
    unused_settings,
)
from agent_core.domain.automations import EXAMPLES
from agent_core.domain.datasets import Report
from agent_core.domain.incidents import Desk
from agent_core.domain.pages import BUILT_INS, HOME
from agent_core.domain.sources import SOURCES
from agent_core.domain.stack import Layer, visible
from agent_core.domain.study import Study

Actor = Literal["person", "agent"]
# Tools run as the person unless the agent's capability says otherwise (agent.py).
CURRENT_ACTOR: ContextVar[Actor] = ContextVar("actor", default="person")
MAX_ACTIVITY = 50
STALE = "Workspace changed. Read the latest view and retry."
# A browser document has its own navigation, shared by its two transports.
# This identifier is a display preference, never a security boundary.
CURRENT_TAB: ContextVar[str | None] = ContextVar("tab", default=None)


class Activity(BaseModel):
    """One successful change: its revision, who made it, when, and a sentence."""

    seq: int
    actor: Actor = "person"
    at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    text: str


class RecordedActivity(Activity):
    """Document identity stays on the server. Snapshots only report relative origin."""

    tab: str | None = None


def _upgrade_block(block: Any) -> Any:
    """Translate the original platform vocabulary in stored documents only."""
    if not isinstance(block, dict):
        return block
    names = {"Platforms": "Layers", "EndpointTable": "StackTable"}
    name = block.get("component")
    if isinstance(name, str) and name in names:
        block = {**block, "component": names[name]}
    if "platform" in block:
        block = block.copy()
        platform = block.pop("platform")
        if platform in get_args(Layer):
            block.setdefault("layer", platform)
    # The editor once offered every block a filter. Keep the block and drop a
    # setting its component no longer declares.
    name = block.get("component")
    if isinstance(name, str) and name in (ROOT.allowed_children or ()):
        stray = [setting for setting in unused_settings(name) if setting in block]
        if stray:
            block = {key: value for key, value in block.items() if key not in stray}
    return block


def _retire_blocks(group: Any) -> Any:
    """Swap blocks that no longer validate for a Note that says so."""
    if not isinstance(group, dict):
        return group
    pages = []
    for page in group.get("pages", []):
        blocks = []
        for block in page.get("blocks", []) if isinstance(page, dict) else []:
            block = _upgrade_block(block)
            try:
                Block.model_validate(block)
            except ValidationError:
                name = block.get("component") if isinstance(block, dict) else None
                block = {
                    "component": "Note",
                    "text": f"A {name or 'block'} here is no longer available.",
                }
            blocks.append(block)
        pages.append({**page, "blocks": blocks} if isinstance(page, dict) else page)
    return {**group, "pages": pages}


def _still_fits(dataset: str, edited: Any) -> bool:
    """Whether an edited copy of a table still matches the table's columns."""
    tables = SOURCES["Records"]
    if dataset not in tables:
        return False
    columns: object = (
        edited.get("columns") if isinstance(edited, dict) else edited.columns
    )
    return bool(columns == tables[dataset].model_dump()["columns"])


def _still_checks(automation: Any) -> bool:
    """Whether a stored automation still names a table and columns that exist."""
    try:
        Automation.model_validate(automation)
    except ValidationError:
        return False
    return True


def _examples() -> dict[str, Automation]:
    return {example.title: example.model_copy(deep=True) for example in EXAMPLES}


class Workspace(BaseModel):
    study: Study | None = None
    desk: Desk = Field(default_factory=Desk)
    applications: dict[str, dict[str, Any]] = Field(default_factory=dict)
    identities: dict[str, str] = Field(default_factory=dict)
    windows: dict[str, dict[str, object]] = Field(default_factory=dict)
    revision: int = 0
    # Changes only when the page or its layout changes. The client rebuilds the
    # surface when this moves and updates data in place when it does not.
    surface_revision: int = 0
    # Edited copies of datasets. Unedited ones are read from the domain.
    reports: dict[str, Report] = Field(default_factory=dict)
    saved: dict[str, Group] = Field(default_factory=dict)
    archived: dict[str, Group] = Field(default_factory=dict)
    # The revision that last changed each saved or archived workbench. It stays
    # out of Group, so an exported workbench carries no server bookkeeping.
    group_revisions: dict[str, int] = Field(default_factory=dict)
    # The open workbench title, or None while the Conversations directory shows.
    active: str | None = HOME
    page: int = 0
    layer: Layer = "All"
    selected: str | None = None
    # Per-block layer overrides for pinned blocks, keyed by block index.
    filters: dict[int, Layer] = Field(default_factory=dict)
    ongoing_id: str = "ongoing"
    # What to watch for and what to ask the agent when it happens.
    automations: dict[str, Automation] = Field(default_factory=_examples)
    # The old log digest lets the worker recognize a translation without
    # treating it as a fresh save. This stays private to the workspace.
    registry_upgrades: dict[str, str] = Field(default_factory=dict)
    # The revision at which each automation was last asked to run now. The
    # worker remembers the last one it served, so asking never needs it to write.
    automation_requests: dict[str, int] = Field(default_factory=dict)
    recent: list[RecordedActivity] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def survive_domain_changes(cls, data: Any) -> Any:
        """Load a document written before the domain package last changed.

        Built-in pages, datasets and layers come from code and get renamed
        while a project evolves. Stale references are dropped here so an
        existing database keeps opening.
        """
        if not isinstance(data, dict):
            return data
        data = dict(data)
        layers = get_args(Layer)
        if isinstance(reports := data.get("reports"), dict):
            data["reports"] = {k: v for k, v in reports.items() if _still_fits(k, v)}
        for shelf in ("saved", "archived"):
            if isinstance(groups := data.get(shelf), dict):
                data[shelf] = {k: _retire_blocks(v) for k, v in groups.items()}
        if isinstance(filters := data.get("filters"), dict):
            data["filters"] = {k: v for k, v in filters.items() if v in layers}
        if isinstance(automations := data.get("automations"), dict):
            kept = {k: v for k, v in automations.items() if _still_checks(v)}
            data["automations"] = kept
            if isinstance(asked := data.get("automation_requests"), dict):
                data["automation_requests"] = {
                    k: v for k, v in asked.items() if k in kept
                }
        active = data.get("active", HOME)
        known = active in BUILT_INS or active in (data.get("saved") or {})
        if (active is not None and not known) or data.get("layer", "All") not in layers:
            data.update(page=0, layer="All", selected=None, filters={})
            data["active"] = active if known or active is None else HOME
        return data

    def _resolve_registry(self, item: Automation, *, saved_v1: bool) -> Automation:
        condition = item.condition.upgrade_registry(saved_v1=saved_v1)
        if condition == item.condition:
            return item
        self.registry_upgrades[item.title] = item.fingerprint()
        return item.model_copy(update={"condition": condition})

    @model_validator(mode="after")
    def upgrade_registry_rules(self) -> Self:
        if "registry_upgrades" not in self.model_fields_set:
            self.automations = {
                title: self._resolve_registry(item, saved_v1=True)
                for title, item in self.automations.items()
            }
        return self

    @model_validator(mode="after")
    def stamp_groups(self) -> Self:
        """Treat workbenches stored before they were versioned as just changed."""
        if "group_revisions" not in self.model_fields_set:
            titles = (*self.saved, *self.archived)
            self.group_revisions = dict.fromkeys(titles, self.revision)
        return self

    @model_validator(mode="after")
    def clamp_page(self) -> Self:
        group = self.group
        if group is not None and self.page >= len(group.pages):
            self.page = 0
        return self

    @property
    def group(self) -> Group | None:
        if self.active is None:
            return None
        return BUILT_INS.get(self.active) or self.saved[self.active]

    @property
    def in_lab(self) -> bool:
        return self.group is not None and any(
            b.component == "Incidents" for b in self.group.pages[self.page].blocks
        )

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
        """Where the person is and what they are looking at, for the agent."""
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

    def navigate(self, title: str | None, page: int) -> str:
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

    def revisit(self, context: PageContext) -> None:
        """Reapply a visit's filter and selection, unless the layout has changed."""
        current = self.page_context
        if current is None or current.layout != context.layout:
            return
        for index in context.filters:
            self.scope(index)
        self.layer = context.layer
        self.filters = context.filters
        group = self.group
        pinned = [
            self.scope(i)
            for i, block in enumerate(group.pages[self.page].blocks if group else [])
            if block.layer is not None
        ]
        if context.selected is not None and any(
            row["name"] == context.selected
            for layer in (self.layer, *pinned)
            for row in visible(layer)
        ):
            self.selected = context.selected

    def unchanged(self, revision: int, *titles: str | None) -> None:
        """Refuse a caller who read before one of these workbenches last changed."""
        named = (title for title in titles if title is not None)
        if any(self.group_revisions.get(title, 0) > revision for title in named):
            raise ValueError(STALE)

    def save(self, group: Group, replace: str | None) -> str:
        if any(name in BUILT_INS for name in (group.title, replace)):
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
            self.group_revisions.pop(replace, None)
        self.saved[group.title] = group
        self.group_revisions[group.title] = self.revision + 1
        if replace is not None and replace == self.active:
            # Editing the open workbench keeps the person on their page.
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
        if len(page.blocks) >= MAX_BLOCKS:
            raise ValueError(f"This page already has {MAX_BLOCKS} components")
        page.blocks.append(block)
        self.group_revisions[self.active] = self.surface_revision = self.revision + 1
        return f"Added {block.component} to {self.active} / {page.title}"

    def archive(self, title: str) -> str:
        if title not in self.saved:
            raise ValueError("Only saved workbenches can be archived")
        self.archived[title] = self.saved.pop(title)
        self.group_revisions[title] = self.revision + 1
        if self.active == title:
            self.navigate(HOME, 0)
        return f"Archived {title}"

    def restore(self, title: str) -> str:
        if title not in self.archived:
            raise ValueError("Unknown archived workbench")
        self.saved[title] = self.archived.pop(title)
        self.group_revisions[title] = self.revision + 1
        self.navigate(title, 0)
        return f"Restored {title}"

    def delete_archived(self, title: str) -> str:
        if title not in self.archived:
            raise ValueError("Only archived workbenches can be deleted permanently")
        del self.archived[title]
        self.group_revisions.pop(title, None)
        return f"Deleted {title}"

    def keep_automation(self, automation: Automation, replace: str | None) -> str:
        """Create an automation, or edit the one named in ``replace``.

        The agent may write one and ask for it to be switched on. Switching on
        is a person's decision, so the agent's copy is stored off and waiting.
        """
        title = automation.title
        if title in self.automations and replace != title:
            raise ValueError("Name already in use. Choose another name.")
        before = None
        if replace is not None:
            if replace not in self.automations:
                raise ValueError("Unknown automation")
            before = self.automations[replace]
        elif len(self.automations) >= MAX_AUTOMATIONS:
            raise ValueError(
                f"This workspace already has {MAX_AUTOMATIONS} automations"
            )
        if before is not None:
            previous = self.registry_upgrades.pop(before.title, None)
            if previous is not None and before.condition == automation.condition:
                self.registry_upgrades[title] = previous
        agent = CURRENT_ACTOR.get() == "agent"
        asked = agent and (automation.enabled or automation.awaiting_approval)
        stamp = {"awaiting_approval": asked, "saved_at": self.revision + 1}
        automation = automation.model_copy(
            update=stamp | ({"enabled": False} if agent else {})
        )
        automation = self._resolve_registry(automation, saved_v1=False)
        # A run someone asked for belongs to the automation they were looking
        # at. It survives that person's own edit and nothing else.
        if agent or replace != title:
            self.automation_requests.pop(title, None)
            self.automation_requests.pop(replace or title, None)
        # An edit keeps its place in the list.
        self.automations = {
            (title if name == replace else name): (
                automation if name == replace else kept
            )
            for name, kept in self.automations.items()
        } | {title: automation}
        if agent:
            wait = " and asked a person to switch it on" if asked else ""
            return f"Saved automation {title}{wait}"
        if before is not None and before.enabled != automation.enabled:
            unchanged = before.model_copy(
                update=stamp | {"enabled": automation.enabled}
            )
            if unchanged == automation:
                switched = "on" if automation.enabled else "off"
                return f"Switched {switched} automation {title}"
        return f"Saved automation {title}"

    def delete_automation(self, title: str) -> str:
        if title not in self.automations:
            raise ValueError("Unknown automation")
        del self.automations[title]
        self.registry_upgrades.pop(title, None)
        self.automation_requests.pop(title, None)
        return f"Deleted automation {title}"

    def request_run(self, title: str) -> str:
        """Ask the worker to run an automation once, whatever its schedule says."""
        automation = self.automations.get(title)
        if automation is None:
            raise ValueError("Unknown automation")
        if CURRENT_ACTOR.get() == "agent" and not automation.enabled:
            raise ValueError(
                "This automation is switched off. Ask the person to run it or "
                "switch it on."
            )
        # The revision this change produces: later than any request before it,
        # whatever has been saved, renamed or deleted since.
        self.automation_requests[title] = self.revision + 1
        return f"Asked automation {title} to run now"

    def scope(self, index: int) -> Layer:
        """The effective layer of a pinned block on the open page."""
        group = self.group
        if group is None or not 0 <= index < len(group.pages[self.page].blocks):
            raise ValueError("Unknown component")
        block = group.pages[self.page].blocks[index]
        if block.layer is None:
            raise ValueError("Component follows the page filter")
        return self.filters.get(index, block.layer)


class Visit(BaseModel):
    """Per-tab navigation. Revalidate it after edits to the shared layout."""

    active: str | None = HOME
    page: int = 0
    surface_revision: int = 0
    identities: dict[str, str] = Field(default_factory=dict)
    windows: dict[str, dict[str, object]] = Field(default_factory=dict)
    context: PageContext | None = None

    @classmethod
    def capture(cls, ws: Workspace) -> Self:
        return cls(
            active=ws.active,
            page=ws.page,
            surface_revision=ws.surface_revision,
            context=ws.page_context,
            identities=ws.identities.copy(),
            windows=ws.windows.copy(),
        )

    def restore(self, ws: Workspace) -> None:
        ws.identities = self.identities.copy()
        ws.windows = self.windows.copy()
        try:
            ws.navigate(self.active, self.page)
        except ValueError:
            ws.navigate(HOME, 0)
            return
        if self.context is not None:
            ws.revisit(self.context)
            current = ws.page_context
            if current is None or current.layout != self.context.layout:
                ws.surface_revision = ws.revision
                return
        ws.surface_revision = self.surface_revision


def visit_tab(db: sqlite3.Connection, ws: Workspace, tab: str) -> Visit:
    original = Visit.capture(ws)
    db.execute(
        "CREATE TABLE IF NOT EXISTS visits "
        "(tab TEXT PRIMARY KEY, body TEXT NOT NULL, updated INTEGER)"
    )
    row = db.execute("SELECT body FROM visits WHERE tab=?", (tab,)).fetchone()
    visit = Visit.model_validate_json(row[0]) if row else Visit()
    visit.restore(ws)
    return original


def save_tab(
    db: sqlite3.Connection, ws: Workspace, tab: str, original: Visit
) -> Workspace:
    db.execute("DELETE FROM visits WHERE updated < unixepoch('-30 days')")
    db.execute(
        "REPLACE INTO visits VALUES (?, ?, unixepoch())",
        (tab, Visit.capture(ws).model_dump_json()),
    )
    shared = ws.model_copy(deep=True)
    original.restore(shared)
    return shared


WORKSPACE_TABLE = (
    "CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, body TEXT)"
)


def load_workspace(db: sqlite3.Connection) -> Workspace:
    """Read shared state using the caller's transaction, before applying a tab."""
    row = db.execute("SELECT body FROM workspace WHERE id=1").fetchone()
    return Workspace.model_validate_json(row[0]) if row else Workspace()


class Store:
    """One workspace in one SQLite file."""

    def __init__(self, path: Path):
        self.path = path

    def read(self) -> Workspace:
        return self.transact()

    def transact(
        self,
        revision: int | None = None,
        change: Callable[[Workspace], str] | None = None,
    ) -> Workspace:
        """Read the workspace, or apply ``change`` if ``revision`` is still current.

        ``change`` mutates the workspace and returns a sentence for the activity
        log. Raising inside it rolls the transaction back.
        """
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(WORKSPACE_TABLE)
            db.execute("BEGIN IMMEDIATE" if change else "BEGIN")
            state = load_workspace(db)
            tab = CURRENT_TAB.get()
            original = visit_tab(db, state, tab) if tab is not None else None
            if change:
                from agent_core.domain.record_commands import RECORD_COMMANDS
                from agent_core.layout_commands import LAYOUT_COMMANDS

                # A record or layout command rechecks its own target under this
                # same lock. Never allow a missing or future revision, even then.
                rechecks = (*RECORD_COMMANDS, *LAYOUT_COMMANDS)
                if (
                    revision is None
                    or revision < 0
                    or revision > state.revision
                    or (state.revision != revision and type(change) not in rechecks)
                ):
                    raise ValueError(STALE)
                event = change(state)
                state.revision += 1
                entry = RecordedActivity(
                    tab=tab, seq=state.revision, actor=CURRENT_ACTOR.get(), text=event
                )
                state.recent = [*state.recent[-(MAX_ACTIVITY - 1) :], entry]
                shared = (
                    save_tab(db, state, tab, original)
                    if tab is not None and original is not None
                    else state
                )
                db.execute(
                    "REPLACE INTO workspace VALUES(1, ?)", (shared.model_dump_json(),)
                )
            return state
