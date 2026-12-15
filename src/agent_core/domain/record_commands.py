"""Closed set of updates that tolerate unrelated edits to the workspace.

All look up their target and recheck the version or allowed transition inside
Store.transact. They carry data only, never a caller-supplied callback.
"""

from dataclasses import dataclass
from typing import Literal, get_args
from uuid import UUID

from pydantic import TypeAdapter

from agent_core.applications import DELEGATED, active_application
from agent_core.domain.access import Access, Role, Timing
from agent_core.domain.incidents import Proposal
from agent_core.workspace import CURRENT_ACTOR, Workspace

KEY = "access"
Decision = Literal["approve", "reject", "cancel", "undo", "retry"]


def directory(ws: Workspace) -> Access:
    return Access.model_validate(ws.applications.get(KEY, {}))


def identity(ws: Workspace) -> Role:
    return TypeAdapter(Role).validate_python(ws.identities.get(KEY, "operator"))


def checked_role(ws: Workspace, person: str | None = None) -> Role:
    current = active_application(ws)
    if current is None or current.key != KEY:
        raise ValueError("Open Access review and try again.")
    role = identity(ws)
    if CURRENT_ACTOR.get() == "agent":
        target = DELEGATED.get()
        if (
            not target
            or target.key != KEY
            or target.role != role
            or target.selected != person
        ):
            raise ValueError(
                "The role or selection changed. Check it before asking again."
            )
    return role


@dataclass(frozen=True)
class RequestAccess:
    person: str
    version: int
    grants: tuple[str, ...]
    timing: Timing

    def __call__(self, ws: Workspace) -> str:
        role = checked_role(ws, self.person)
        access = directory(ws)
        access.command(
            role,
            CURRENT_ACTOR.get(),
            "request",
            person=self.person,
            version=self.version,
            grants=list(self.grants),
            timing=self.timing,
        )
        ws.applications[KEY] = access.model_dump(mode="json")
        return "Operator requested a manager's review"


def manage(
    ws: Workspace, action: str, request: str | None, simulate_failure: bool
) -> str:
    role = checked_role(ws)
    access = directory(ws)
    access.command(
        role,
        CURRENT_ACTOR.get(),
        action,
        request=request,
        simulate_failure=simulate_failure,
    )
    ws.applications[KEY] = access.model_dump(mode="json")
    # Details remain in role-filtered history.
    return f"{role.title()} updated the access exercise"


@dataclass(frozen=True)
class DecideAccess:
    action: Decision
    request: str
    simulate_failure: bool

    def __call__(self, ws: Workspace) -> str:
        if self.action not in get_args(Decision):
            raise ValueError("Choose a decision on a single request.")
        return manage(ws, self.action, self.request, self.simulate_failure)


@dataclass(frozen=True)
class DecideIncident:
    proposal: Proposal
    confirm: bool

    def __call__(self, ws: Workspace) -> str:
        return ws.desk.decide(self.proposal, self.confirm, ws.revision + 1)


@dataclass(frozen=True)
class UndoIncident:
    operation: UUID

    def __call__(self, ws: Workspace) -> str:
        return ws.desk.undo(self.operation, ws.revision + 1)


RECORD_COMMANDS = (RequestAccess, DecideAccess, DecideIncident, UndoIncident)
