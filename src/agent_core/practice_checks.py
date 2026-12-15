"""Run each registered example against real tools in an isolated workspace."""

import asyncio
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from pydantic_ai.messages import ModelMessage
from pydantic_ai.ui import StateDeps
from pydantic_ai.usage import UsageLimits

from agent_core.agent import Cursor, create_agent
from agent_core.applications import Application, Target
from agent_core.capabilities import executed_tool_calls
from agent_core.domain.pages import EXAMPLES
from agent_core.levels import Level
from agent_core.tools import create_server
from agent_core.workspace import Store


async def exercise(app: Application, path: Path) -> list[str]:
    store = Store(path)
    server = create_server(store, True)
    store.transact(0, lambda ws: ws.navigate(app.group.title, 0))
    history: list[ModelMessage] = []
    failures: list[str] = []
    for case in app.examples:
        ws = store.read()
        policy = app.scope(ws, Level.SUPERVISED)
        target = None
        if panel := policy.panel:
            target = Target(key=app.key, role=panel.role, selected=panel.selected)
        agent = create_agent(
            server, app.demo(), store=store, level=Level.SUPERVISED, scope=policy
        )
        result = await agent.run(
            case.prompt,
            deps=StateDeps(Cursor(application=target)),
            message_history=history,
            usage_limits=UsageLimits(request_limit=6),
        )
        history = result.all_messages()
        answer = result.output if isinstance(result.output, str) else ""
        calls = tuple(p.tool_name for p in executed_tool_calls(result.new_messages()))
        problems = []
        if calls != case.calls:
            problems.append(f"expected {case.calls}, got {calls}")
        if store.read().revision != ws.revision + case.writes:
            problems.append("unexpected number of changes")
        problems.extend(
            f"missing {term!r}"
            for term in case.evidence
            if term.lower() not in answer.lower()
        )
        if len(answer.split()) > 60:
            problems.append("over 60 words")
        if problems:
            failures.append(f"{app.key} / {case.prompt} — {', '.join(problems)}")
    return failures


async def main() -> None:
    # Never read a connected purchasing system during fixture checks.
    os.environ.pop("AGENT_CORE_CONTRACTS_PORT", None)
    with TemporaryDirectory() as folder:
        failed = []
        for app in EXAMPLES:
            results = await exercise(app, Path(folder) / f"{app.key}.db")
            failed.extend(results)
            sys.stdout.write(
                f"{app.group.title} — turns {len(app.examples)}, "
                f"{len(results)} failed\n"
            )
        if failed:
            raise SystemExit("\n".join(failed))


if __name__ == "__main__":
    asyncio.run(main())
