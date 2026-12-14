"""A run can only use a fresh copy of the four sample incidents."""

from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal

from fastmcp import FastMCP

from agent_core.console import Console
from agent_core.domain.incident_tools import require_person
from agent_core.domain.incidents import Proposal, Query
from agent_core.domain.trials import Decision, Experiment
from agent_core.levels import OBSERVE, Level
from agent_core.surface import Snapshot

Mode = Literal["manual", "ask", "memory", "decide"]


def register_experiments(server: FastMCP, console: Console) -> None:
    @server.tool(tags={OBSERVE, "person"})
    async def run_experiment(
        mode: Mode,
        level: Level = Level.ASSISTED,
        owner: Literal["Jo", "Sam"] = "Jo",
        selected: Literal["INC001", "INC003"] | None = "INC003",
        proposal: Proposal | None = None,
        decision: Decision | None = None,
    ) -> Snapshot:
        """Try a lesson on a disposable copy. Never reads or edits live incidents."""
        # Practice builds a second console, after the tool registry is loaded.
        from agent_core.domain.practice import Practice

        require_person()
        result = Experiment()
        if mode == "ask" and level == Level.HUMAN:
            return console.read().model_copy(update={"experiment": result})
        with TemporaryDirectory() as folder:
            lab = Practice(Path(folder), interrupt=decision == "interrupt")
            await lab.start()
            if mode == "manual":
                result.manual, result.proposal = await lab.manual(owner)
            elif mode == "decide":
                if not decision or not proposal or proposal.record != "INC001":
                    raise ValueError("Prepare a payroll change first.")
                _, expected = await lab.manual("Jo")
                if (
                    expected.model_copy(update={"operation": proposal.operation})
                    != proposal
                ):
                    raise ValueError("Review the sample assignment to Jo first.")
                result.proposal = proposal
                result.outcome = await lab.decide(proposal, decision)
            else:
                if not Level.ASSISTED <= level <= console.level:
                    raise ValueError("Choose an available permission level.")
                if mode == "memory":
                    result.turns = [
                        await lab.ask("What happened to this one?", "INC001", level),
                        await lab.ask(
                            "How urgent is this?", selected, level, Query(priority="P1")
                        ),
                    ]
                else:
                    turn = await lab.ask(f"Give this to {owner}.", "INC001", level)
                    result.turns = [turn]
                    result.proposal = next(iter(turn.drafts), None)
        return console.read().model_copy(update={"experiment": result})
