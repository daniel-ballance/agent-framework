"""Evaluate direct and model-driven actions against identical isolated workspaces."""

from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from fastmcp import Client
from pydantic import BaseModel
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.ui import StateDeps
from pydantic_ai.usage import UsageLimits
from pydantic_evals import Case, Dataset
from pydantic_evals.evaluators import EqualsExpected

from agent_core.agent import Cursor, create_agent
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store


class Command(BaseModel):
    name: str
    arguments: dict[str, Any]


async def same_view(command: Command) -> bool:
    def reply(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        assert command.name in {t.name for t in info.function_tools}
        if len(messages) == 1:
            return ModelResponse(parts=[ToolCallPart(command.name, command.arguments)])
        return ModelResponse(parts=[TextPart("Done")])

    with TemporaryDirectory() as directory:
        human = Store(Path(directory) / "direct.db")
        automated = Store(Path(directory) / "model.db")
        async with Client(create_server(human, True)) as client:
            direct = await client.call_tool(command.name, command.arguments)
        server = create_server(automated, True)
        agent = create_agent(server, FunctionModel(reply))
        result_run = await agent.run(
            command.name,
            deps=StateDeps(Cursor(revision=0)),
            usage_limits=UsageLimits(request_limit=2),
        )
        assert result_run.usage.requests == 2 and result_run.usage.tool_calls == 1
        async with Client(server) as client:
            result = await client.call_tool("read_console")
        direct_snap = Snapshot.model_validate(direct.structured_content)
        model_snap = Snapshot.model_validate(result.structured_content)
        direct_ws = human.read()
        model_ws = automated.read()
        same_events = [(e.seq, e.text) for e in direct_ws.recent] == [
            (e.seq, e.text) for e in model_ws.recent
        ]
        actors_attributed = all(e.actor == "person" for e in direct_ws.recent) and all(
            e.actor == "agent" for e in model_ws.recent
        )

        # IDs are fresh for each independently replayable response. Compare
        # the entire graph, bindings and data, including the stable layout key.
        def normalized(view: Snapshot) -> dict[str, Any]:
            wire = view.model_dump(mode="json", exclude={"recent"})
            if wire["surface"] is not None:
                del wire["surface"]["createSurface"]["surfaceId"]
            return wire

        return (
            same_events
            and actors_attributed
            and normalized(direct_snap) == normalized(model_snap)
            and direct_ws.model_copy(update={"recent": []})
            == model_ws.model_copy(update={"recent": []})
        )


def test_parity() -> None:
    commands = [
        Command(name="open_page", arguments={"revision": 0, "title": None}),
        Command(name="filter_stack", arguments={"revision": 0, "layer": "Python"}),
        Command(name="select_technology", arguments={"revision": 0, "name": "FastMCP"}),
        Command(
            name="save_group",
            arguments={
                "revision": 0,
                "group": {
                    "title": "Stack Lab",
                    "pages": [
                        {
                            "title": "Catalog",
                            "blocks": [{"component": "StackTable", "notify": "wake"}],
                        }
                    ],
                },
            },
        ),
    ]
    dataset = Dataset[Command, bool, None](
        name="Console tool parity",
        cases=[Case(name=c.name, inputs=c, expected_output=True) for c in commands],
        evaluators=[EqualsExpected()],
    )
    report = dataset.evaluate_sync(same_view, progress=False)
    assert not report.failures and not report.report_evaluator_failures
    assert sorted(c.name for c in report.cases) == sorted(c.name for c in commands)
    for case in report.cases:
        assert not case.evaluator_failures
        assert case.assertions and all(a.value for a in case.assertions.values()), (
            case.name
        )
