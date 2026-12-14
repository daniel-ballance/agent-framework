"""The seam between a workbench and the console hosting it."""

from __future__ import annotations

from collections.abc import Callable
from contextvars import ContextVar
from dataclasses import dataclass
from hashlib import sha256
from typing import TYPE_CHECKING, Any

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

if TYPE_CHECKING:
    from fastmcp import FastMCP
    from pydantic_ai.models import Model

    from agent_core.console import Console
    from agent_core.definitions import Block, Group
    from agent_core.levels import Level
    from agent_core.workspace import Workspace


class Target(BaseModel):
    """A selection is a hint. Values and permissions always come from the server."""

    key: str = Field(max_length=64)
    role: str = Field(max_length=64)
    selected: str | None = Field(default=None, max_length=120)


DELEGATED: ContextVar[Target | None] = ContextVar("delegated", default=None)


class Panel(BaseModel):
    """The public part of a scope, also used for the assistant's context strip."""

    model_config = ConfigDict(
        alias_generator=to_camel, validate_by_name=True, serialize_by_alias=True
    )
    key: str
    title: str
    role: str
    data: dict[str, Any]
    targets: dict[str, str]
    dataset: str | None = None
    selected: str | None = None
    questions: list[str]
    reach: str
    private_chat: bool = False

    def thread_id(self) -> str:
        from agent_core.workspace import CURRENT_TAB

        key = f"{self.key}/{self.role}/{CURRENT_TAB.get()}"
        return "ongoing-private-" + sha256(key.encode()).hexdigest()[:32]

    def resolve(self, target: Target | None) -> str | None:
        if target is None:
            return None
        if target.key != self.key or target.role != self.role:
            raise ValueError("Your role or page changed. Review it and ask again.")
        if target.selected is not None and target.selected not in self.targets:
            raise ValueError("Choose a visible record and ask again.")
        return target.selected


@dataclass(frozen=True)
class Scope:
    """Only the intersection of this allowlist and the global level is available."""

    tools: frozenset[str]
    instructions: str
    panel: Panel | None = None


@dataclass(frozen=True)
class Example:
    """One turn in a reproducible conversation using the application's local model."""

    prompt: str
    evidence: tuple[str, ...]
    calls: tuple[str, ...]
    writes: int = 0


@dataclass(frozen=True)
class Application:
    key: str
    group: Group
    label: str
    scope: Callable[[Workspace, Level], Scope]
    register: Callable[[FastMCP, Console], None]
    demo: Callable[[], Model]
    component: str | None = None
    guide: bool = False
    examples: tuple[Example, ...] = ()
    # Static data safe to embed in a preview. Live private data stays on Panel.
    project: Callable[[Workspace, Block], dict[str, Any]] | None = None
    task: str = ""
    detail: str = ""
    lesson: str = ""
    icon: str = "search"

    def introduction(self) -> dict[str, str]:
        return {
            "title": self.group.title,
            "label": self.label,
            "task": self.task or self.group.title,
            "detail": self.detail,
            "lesson": self.lesson,
            "icon": self.icon,
        }

    def matches(self, ws: Workspace) -> bool:
        group = ws.group
        if group is None:
            return False
        if self.component is None:
            return group.title == self.group.title
        return any(b.component == self.component for b in group.pages[ws.page].blocks)


def active_application(ws: Workspace) -> Application | None:
    # Built-ins are assembled before Workspace can be imported.
    from agent_core.domain.pages import APPLICATIONS

    return next((app for app in APPLICATIONS if app.matches(ws)), None)
