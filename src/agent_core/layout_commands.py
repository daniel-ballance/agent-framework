"""Closed set of edits to one workbench that tolerate unrelated changes.

Each names the workbench it edits and rechecks, inside ``Store.transact``, that
nobody has changed that workbench since the caller's ``revision``. A filter, a
visit or a record decision made in between does not refuse it. They carry data
only, never a caller-supplied callback.
"""

from dataclasses import dataclass
from typing import Literal

from agent_core.definitions import Block, Group
from agent_core.workspace import STALE, Workspace


@dataclass(frozen=True)
class SaveGroup:
    """Create a workbench, or replace the one the caller read at ``revision``."""

    revision: int
    group: Group
    replace: str | None = None
    page: int | None = None

    def __call__(self, ws: Workspace) -> str:
        ws.unchanged(self.revision, self.group.title, self.replace)
        event = ws.save(self.group, self.replace)
        if self.page is not None and ws.page != self.page:
            ws.navigate(self.group.title, self.page)
        return event


@dataclass(frozen=True)
class AddComponent:
    """Add a block to a named page after opening it, or to the page that is open.

    "The open page" is whichever one the caller's last read showed, so adding
    without a title still needs the latest revision.
    """

    revision: int
    block: Block
    title: str | None = None
    page: int = 0

    def __call__(self, ws: Workspace) -> str:
        if self.title is None and self.revision != ws.revision:
            raise ValueError(STALE)
        if self.title is not None and (self.title, self.page) != (ws.active, ws.page):
            ws.navigate(self.title, self.page)
        ws.unchanged(self.revision, ws.active)
        return ws.append(self.block)


@dataclass(frozen=True)
class ShelveGroup:
    """Archive, restore or permanently delete one workbench."""

    revision: int
    title: str
    move: Literal["archive", "restore", "delete"]

    def __call__(self, ws: Workspace) -> str:
        ws.unchanged(self.revision, self.title)
        moves = {
            "archive": ws.archive,
            "restore": ws.restore,
            "delete": ws.delete_archived,
        }
        return moves[self.move](self.title)


LAYOUT_COMMANDS = (SaveGroup, AddComponent, ShelveGroup)
