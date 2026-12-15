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
    @server.tool(tags={OBSERVE, "person"}, annotations={"readOnlyHint": True})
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

    register_inspection(server, console)


def register_inspection(server: FastMCP, console: Console) -> None:
    @server.tool(tags={OBSERVE, "person"}, annotations={"readOnlyHint": True})
    async def replay_behaviour(scene: int = 0, play: bool = False) -> Snapshot:
        """Replay one local script or inspect previously recorded provider traces."""
        from agent_core.behaviour import SCENES, run, saved

        require_person()
        if not 0 <= scene < len(SCENES):
            raise ValueError("Choose one of the sample conversations.")
        script = SCENES[scene]
        reports = saved(script)
        if play:
            reports.insert(0, await run(script))
        data = {
            "names": [s.name for s in SCENES],
            "scene": script.model_dump(mode="json"),
            "reports": [r.model_dump(mode="json") for r in reports],
        }
        return console.read().model_copy(update={"behaviour": data})

    @server.tool(tags={OBSERVE, "person"}, annotations={"readOnlyHint": True})
    async def describe_application() -> Snapshot:
        """Show the current example's instructions and actual filtered input schemas."""
        from agent_core.applications import active_application
        from agent_core.levels import agent_view

        require_person()
        ws = console.store.read()
        app = active_application(ws)
        if not app:
            raise ValueError("Open an example first.")
        scope = app.scope(ws, console.level)
        view = agent_view(server, console.level, tools=scope.tools)
        tools = await view.list_tools()
        data = {
            "instructions": scope.instructions,
            "schemas": {t.name: t.parameters for t in tools},
        }
        return console.read().model_copy(update={"implementation": data})
