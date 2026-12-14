"""Evidence returned by an isolated incident exercise."""

from typing import Any, Literal

from pydantic import BaseModel

from agent_core.domain.incidents import Proposal, Selection

Decision = Literal["approve", "cancel", "conflict", "interrupt"]


class Call(BaseModel):
    tool: str
    arguments: dict[str, Any]


class Turn(BaseModel):
    request: str
    selection: Selection
    answer: str
    instructions: str
    history: str = ""
    calls: list[Call]
    drafts: list[Proposal]


class Outcome(BaseModel):
    owner: str
    version: int
    result: str | None
    error: str | None
    receipts: int
    activity: list[str]


class Experiment(BaseModel):
    turns: list[Turn] = []
    manual: Call | None = None
    proposal: Proposal | None = None
    outcome: Outcome | None = None
