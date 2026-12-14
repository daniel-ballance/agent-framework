"""Your purchasing adapter. Run make workshop after each change."""

from datetime import date

from agent_core.domain.contracts import TODAY, Contract, Finding


def review(row: Contract, today: date = TODAY) -> Finding:
    # 1. Calculate the notice deadline. Include days 0 through 30.
    # 2. Explain exceptions and leave submitted renewals out of the queue.
    raise NotImplementedError("Start with the notice deadline.")


def prepare(row: Contract, version: int) -> str:
    # 3. Reject stale or ineligible contracts. Return a draft without sending it.
    raise NotImplementedError("Add the approval draft.")


def assistant_tools(level: int) -> frozenset[str]:
    # 4. Decide when the assistant can inspect a contract and prepare a draft.
    return frozenset()
