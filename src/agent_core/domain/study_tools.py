"""Study transitions are person-only and use the ordinary workspace revision."""

from datetime import UTC, datetime
from typing import Literal

from fastmcp import FastMCP

from agent_core.console import Console
from agent_core.domain.incident_tools import require_person
from agent_core.domain.study import Feedback, Study
from agent_core.levels import OPERATE
from agent_core.surface import Snapshot
from agent_core.workspace import Workspace


def register_study(server: FastMCP, console: Console) -> None:
    @server.tool(tags={OPERATE, "person"})
    def study_step(
        revision: int,
        step: Literal["start", "finish", "submit"],
        answers: Feedback | None = None,
    ) -> Snapshot:
        """Begin the local task, freeze its result or submit follow-up answers."""
        require_person()
        if not console.study:
            raise ValueError("Open a dedicated study session first.")

        def apply(ws: Workspace) -> str:
            now = datetime.now(UTC)
            trial = ws.study
            if step == "start" and trial is None:
                ws.navigate("Incident lab", 0)
                ws.study = Study(phase="working", started=now)
                return "Started the payroll task"
            if not trial or trial.started is None:
                raise ValueError("Start the study before continuing.")
            if step == "finish" and trial.phase == "working":
                trial.phase = "feedback"
                trial.seconds = round((now - trial.started).total_seconds())
                trial.owner = ws.desk.get("INC001").owner
                trial.decisions = [
                    r.result
                    for r in ws.desk.receipts.values()
                    if r.proposal.record == "INC001" and r.proposal.field == "owner"
                ]
                trial.filters = [
                    block.query
                    for group in ws.saved.values()
                    for page in group.pages
                    for block in page.blocks
                    if block.component == "Incidents" and block.query is not None
                ]
                return "Finished the payroll task"
            if step == "submit" and trial.phase == "feedback" and answers is not None:
                trial.feedback = answers
                trial.phase = "done"
                return "Submitted study feedback"
            raise ValueError("Check the current study step and try again.")

        return console.change(revision, apply)
