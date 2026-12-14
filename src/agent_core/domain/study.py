"""An opt-in local study. Only the phase goes into the public snapshot."""

from datetime import datetime
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints

from agent_core.domain.incidents import Query

Phase = Literal["ready", "working", "feedback", "done"]
Response = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)
]
STUDY_ROOT = Path(".agent-core/study")


def session_path(number: int) -> Path:
    if number not in range(1, 6):
        raise ValueError("Choose a study session from 1 to 5.")
    return STUDY_ROOT / f"P{number:02}.sqlite3"


class Feedback(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cause: Response
    visibility: Response
    approval: Response
    saved: Response
    hesitation: Response
    help: Literal["alone", "help", "stopped"]
    assistant: Literal["yes", "no", "unsure"]


class Study(BaseModel):
    phase: Phase = "ready"
    started: datetime | None = None
    seconds: int | None = None
    owner: str | None = None
    decisions: list[str] = []
    filters: list[Query] = []
    feedback: Feedback | None = None

    @property
    def handover(self) -> bool:
        return any(
            q.owner == "Unassigned"
            and q.priority == "P1"
            and not q.search.strip()
            and q.status is None
            for q in self.filters
        )
