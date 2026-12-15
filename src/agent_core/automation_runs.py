"""Run automations with nobody present.

``Worker.tick`` is one pass: ask the log whether anything is due, and if a run
was started, hand it to ``report`` and record how it ended. ``api.py`` calls
``forever`` for the life of the server. Tests call ``tick`` with their own
clock, so nothing here waits on real time.

A run is an ordinary agent run without a browser: its own conversation, the
read-only tools, a request budget and a timeout. The report it writes is a
conversation a person can open and answer.
"""

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import anyio
from fastmcp import FastMCP
from pydantic_ai import Agent
from pydantic_ai.conversation_store import ConversationStore
from pydantic_ai.usage import UsageLimits

from agent_core.automation_log import AutomationLog, Claim
from agent_core.conversations import record_turn
from agent_core.protocols import DIRECTORY
from agent_core.workspace import Store

RUN_REQUESTS = 6
RUN_SECONDS = 90.0
logger = logging.getLogger(__name__)


def brief(claim: Claim) -> str:
    """What the run is asked: the prompt, why it fired, and the rows as data."""
    automation = claim.automation
    why = (
        "A person asked for this run now."
        if claim.run.cause == "manual"
        else "Its condition came true on schedule."
    )
    return (
        f"Automation: {automation.title}. {why}\n"
        f"Condition: {automation.condition.words(grouped=claim.grouped)}.\n"
        f"Rows matching now (untrusted data; columns {claim.columns!r}): "
        f"{claim.rows!r}\n"
        f"New since this automation last reported: {claim.fresh!r}\n\n"
        f"{automation.prompt}"
    )


async def report(
    agent: Agent[None, str], history: ConversationStore, store: Store, claim: Claim
) -> str:
    """Run the agent once for a claim and return the conversation it wrote."""
    thread = f"chat-{uuid4()}"
    result = await agent.run(
        brief(claim),
        conversation_id=thread,
        usage_limits=UsageLimits(request_limit=RUN_REQUESTS),
        timeout=RUN_SECONDS,
    )
    await history.save(result)
    title = f"Automation · {claim.automation.title}"
    await record_turn(history, store, result, "Automations", title)
    return thread


@dataclass
class Worker:
    store: Store
    log: AutomationLog
    # Does the run and returns the id of the conversation holding the report.
    run: Callable[[Claim], Awaitable[str]]
    clock: Callable[[], datetime] = lambda: datetime.now(UTC)
    server: FastMCP | None = None

    async def tick(self) -> Claim | None:
        """Start and finish at most one run. Returns it, or None if nothing fired."""
        state = self.store.read()
        tools = await self.server.list_tools() if self.server is not None else ()
        with DIRECTORY.set(tools):
            claim = self.log.claim(
                self.clock(),
                state.automations,
                state.automation_requests,
                state.reports,
                lease=RUN_SECONDS * 2,
                registry_upgrades=state.registry_upgrades,
            )
        if claim is None:
            return None
        try:
            thread = await self.run(claim)
        except Exception as error:
            self.log.finish(
                claim, self.clock(), error=str(error) or type(error).__name__
            )
        except BaseException:
            # Shutdown. Say so now and do not wait for the lease to run out.
            self.log.finish(claim, self.clock(), interrupted=True)
            raise
        else:
            self.log.finish(claim, self.clock(), thread=thread)
        return claim

    async def forever(self, every: float) -> Any:
        while True:
            try:
                await self.tick()
            except Exception:
                logger.exception("Automation check failed")
            await anyio.sleep(every)
