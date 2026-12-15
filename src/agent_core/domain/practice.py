"""Run a real MCP client and agent against a disposable service desk."""

from pathlib import Path
from typing import Any

from fastmcp import Client
from fastmcp.exceptions import ToolError
from pydantic_ai.messages import ModelMessagesTypeAdapter
from pydantic_ai.ui import StateDeps
from pydantic_ai.usage import UsageLimits
from pydantic_ai_harness.conversation_store import SqliteConversationStore

from agent_core.agent import Cursor, create_agent
from agent_core.capabilities import executed_tool_calls
from agent_core.conversations import record_turn
from agent_core.domain.demo import demo_model
from agent_core.domain.incidents import Proposal, Query, Review, Selection
from agent_core.domain.scenarios import incident_scope
from agent_core.domain.trials import Call, Decision, Outcome, Turn
from agent_core.levels import Level
from agent_core.providers import resolve_model
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store


class Practice:
    def __init__(
        self, directory: Path, model: str = "demo", *, interrupt: bool = False
    ):
        self.store = Store(directory / "exercise.db")
        self.server = create_server(self.store, True, interrupt=interrupt)
        self.model = model
        self.history = SqliteConversationStore(database=self.store.path)

    async def person(self, name: str, **args: Any) -> dict[str, Any]:
        async with Client(self.server) as client:
            result = (await client.call_tool(name, args)).structured_content
            if result is None:
                raise ValueError("Missing exercise result.")
            return result

    async def start(self) -> None:
        await self.person("open_page", revision=0, title="Incident lab")

    async def ask(
        self,
        request: str,
        selected: str | None,
        level: Level = Level.SUPERVISED,
        query: Query | None = None,
    ) -> Turn:
        selection = Selection(selected=selected, query=query or Query())
        model = demo_model() if self.model == "demo" else resolve_model(self.model)
        agent = create_agent(
            self.server,
            model,
            store=self.store,
            history=self.history,
            level=level,
            scope=incident_scope(self.store.read(), level),
        )
        before = self.store.read()
        previous = await self.history.load("practice")
        history = (
            ModelMessagesTypeAdapter.dump_json(
                previous.messages, indent=2, exclude_none=True
            ).decode()
            if self.model == "demo" and previous is not None
            else ""
        )
        result = await agent.run(
            request,
            deps=StateDeps(Cursor(incident=selection)),
            conversation=previous,
            conversation_id="practice" if previous is None else None,
            usage_limits=UsageLimits(
                request_limit=6 + (previous.usage.requests if previous else 0)
            ),
            timeout=90,
        )
        await self.history.save(result)
        await record_turn(
            self.history,
            self.store,
            result,
            before.location_label,
            seen_revision=before.revision,
        )
        messages = result.new_messages()
        parts = [p for message in messages for p in message.parts]
        request_instructions = next(
            (
                message.instructions
                for message in messages
                if message.kind == "request" and message.instructions is not None
            ),
            "",
        )
        deltas = [
            part.content
            for part in parts
            if part.part_kind == "instruction-delta"
            and isinstance(part.content, str)
            and bool(part.content)
        ]
        instructions = "\n\n".join(filter(None, [request_instructions, *deltas]))
        drafts: list[Proposal] = []
        for part in parts:
            if (
                part.part_kind == "tool-return"
                and part.tool_name == "propose_incident"
                and part.outcome == "success"
            ):
                content = part.content
                review = (
                    Review.model_validate_json(content)
                    if isinstance(content, str)
                    else Review.model_validate(content)
                )
                drafts.append(review.proposal)
        answer = result.output if isinstance(result.output, str) else ""
        return Turn(
            request=request,
            selection=selection,
            answer=answer,
            instructions=instructions,
            history=history,
            calls=[
                Call(tool=p.tool_name, arguments=p.args_as_dict())
                for p in executed_tool_calls(messages)
            ],
            drafts=drafts,
        )

    async def manual(self, owner: str) -> tuple[Call, Proposal]:
        call = Call(
            tool="propose_incident",
            arguments={"record": "INC001", "field": "owner", "value": owner},
        )
        result = await self.person(call.tool, **call.arguments)
        return call, Review.model_validate(result).proposal

    async def save(self, draft: Proposal, *, confirm: bool = True) -> None:
        await self.person(
            "decide_incident",
            revision=self.store.read().revision,
            proposal=draft.model_dump(mode="json"),
            confirm=confirm,
        )

    async def decide(self, draft: Proposal, action: Decision) -> Outcome:
        if action == "conflict":
            _, other = await self.manual("Sam")
            await self.save(other)
        error = None
        try:
            await self.save(draft, confirm=action != "cancel")
        except ToolError as exc:
            if action not in ("interrupt", "conflict"):
                raise
            error = str(exc)
        # Read back through the same path used by a reconnecting browser.
        snapshot = Snapshot.model_validate(await self.person("read_console"))
        desk = snapshot.desk
        if desk is None:
            raise ValueError("Open the incident lab first.")
        receipt = desk.receipts.get(draft.operation)
        row = desk.get(draft.record)
        return Outcome(
            owner=row.owner,
            version=row.version,
            result=receipt.result if receipt else None,
            error=error,
            receipts=len(desk.receipts),
            activity=[a.text for a in snapshot.recent],
        )
