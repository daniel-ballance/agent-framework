"""Scaffold a local adapter, show progress, and check the resulting agent via MCP."""

import asyncio
import difflib
import json
import os
import sys
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from time import time
from typing import Protocol

from agent_core.domain.contracts import TODAY, Contract, Finding

STARTER = Path("workshop/starter.py")
LOCAL = Path(".agent-core/workshop/adapter.py")
REFERENCE = Path("src/agent_core/domain/renewals.py")


class Policy(Protocol):
    def review(self, row: Contract, today: date = TODAY) -> Finding: ...
    def prepare(self, row: Contract, version: int) -> str: ...
    def assistant_tools(self, level: int) -> frozenset[str]: ...


def sample(days: int = 15) -> Contract:
    return Contract(
        id="X19",
        supplier="North Mill",
        annual=15300,
        owner="Dana",
        notice=45,
        renewal=TODAY + timedelta(days=days + 45),
        version=7,
    )


def check_dates(policy: Policy) -> bool:
    for days in (-1, 0, 15, 30, 31):
        row = sample(days)
        result = policy.review(row)
        if result.contract != row or result.deadline != TODAY + timedelta(days=days):
            return False
        if result.due != (0 <= days <= 30) or not result.evidence.strip():
            return False
    return not policy.review(sample(), today=TODAY - timedelta(days=20)).due


def check_exceptions(policy: Policy) -> bool:
    row = sample()
    return (
        policy.review(row).exception is None
        and bool(policy.review(row.model_copy(update={"owner": None})).exception)
        and bool(policy.review(row.model_copy(update={"annual": 75000})).exception)
        and policy.review(row.model_copy(update={"annual": 74999})).exception is None
        and not policy.review(row.model_copy(update={"number": 1})).due
    )


def check_preparation(policy: Policy) -> bool:
    row = sample()
    text = policy.prepare(row, 7)
    return all(
        term in text.replace(",", "")
        for term in ("North Mill", "15300", "Dana", "16", "2027")
    )


def check_refusals(policy: Policy) -> bool:
    for row in [
        sample(-1),
        sample(31),
        sample().model_copy(update={"version": 8}),
        sample().model_copy(update={"annual": 80000}),
        sample().model_copy(update={"number": 4}),
        sample().model_copy(update={"owner": None}),
    ]:
        try:
            policy.prepare(row, 7)
        except ValueError as exc:
            if str(exc).strip():
                continue
        return False
    return True


def check_scope(policy: Policy) -> bool:
    read = frozenset({"find_renewals", "inspect_contract"})
    return [policy.assistant_tools(level) for level in range(4)] == [
        frozenset(),
        read,
        read | {"prepare_renewals"},
        read | {"prepare_renewals"},
    ]


CHECKS = [
    ("Compute the notice deadline, explain it and include days 0-30", check_dates),
    ("Flag missing owners and high spend, skip sent versions", check_exceptions),
    ("Name supplier, cost, owner and decision date in the draft", check_preparation),
    ("Refuse stale, exceptional, submitted and out-of-window drafts", check_refusals),
    ("Limit the assistant to inspection and supervised drafting", check_scope),
]


async def integrate(path: Path) -> bool:
    from fastmcp import Client
    from pydantic_ai.ui import StateDeps
    from pydantic_ai.usage import UsageLimits

    from agent_core.agent import Cursor, create_agent
    from agent_core.applications import Target
    from agent_core.domain.connector import Connector, stop_service
    from agent_core.domain.procurement_demo import model
    from agent_core.domain.procurement_tools import book, scope
    from agent_core.levels import Level
    from agent_core.tools import create_server
    from agent_core.workspace import Store

    store = Store(path)
    server = create_server(store, True)
    try:
        async with Client(server) as client:
            await client.call_tool("open_page", {"revision": 0, "title": "Procurement"})
            await client.call_tool(
                "browse_contracts", {"revision": 1, "query": "Hosting"}
            )
        level = Level.SUPERVISED
        assistant = create_agent(
            server, model(), store=store, level=level, scope=scope(store.read(), level)
        )
        target = Target(key="procurement", role="buyer", selected="C07")
        result = await assistant.run(
            "Prepare an approval request.",
            deps=StateDeps(Cursor(application=target)),
            usage_limits=UsageLimits(request_limit=6),
            timeout=10,
        )
        calls = [
            p.tool_name
            for m in result.new_messages()
            for p in m.parts
            if p.part_kind == "tool-call"
        ]
        drafts = book(store.read()).drafts
        return (
            calls == ["inspect_contract", "prepare_renewals"]
            and list(drafts) == ["C07"]
            and drafts["C07"].result == "draft"
            and Connector(path).lookup("C07").number is None
        )
    finally:
        stop_service(path)


def progress(path: Path, passed: int, reference: bool) -> None:
    diff = list(
        difflib.ndiff(STARTER.read_text().splitlines(), path.read_text().splitlines())
    )
    added = sum(line.startswith("+ ") for line in diff)
    removed = sum(line.startswith("- ") for line in diff)
    sys.stdout.write(f"{passed}/6 checks · {path} · +{added} -{removed} lines\n")
    if reference:
        return
    log = path.with_name("progress.json")
    records = json.loads(log.read_text()) if log.exists() else []
    stamp = time()
    records.append({"at": stamp, "passed": passed, "added": added, "removed": removed})
    log.write_text(json.dumps(records, indent=2))
    minutes = (stamp - records[0]["at"]) / 60
    sys.stdout.write(
        f"Attempts · {len(records)} · {minutes:.1f} min including breaks\n"
    )


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else "practice"
    reference = mode == "reference"
    path = REFERENCE if reference else LOCAL
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(STARTER.read_text())
    os.environ.pop("AGENT_CORE_CONTRACTS_PORT", None)
    os.environ["AGENT_CORE_WORKSHOP"] = "0" if reference else "1"
    os.environ["PYDANTIC_AI_NO_BANNER"] = "1"
    from agent_core.domain import policy

    count = 0
    for name, check in CHECKS:
        try:
            ok = check(policy)
        except (NotImplementedError, ValueError, TypeError, AttributeError) as error:
            sys.stdout.write(f"  {error}\n")
            ok = False
        count += ok
        sys.stdout.write(f"{'PASS' if ok else 'TODO'}  {name}\n")
    if count == len(CHECKS):
        with TemporaryDirectory() as directory:
            count += asyncio.run(integrate(Path(directory) / "workshop.db"))
    sys.stdout.write(
        f"{'PASS' if count == 6 else 'TODO'}  Draft through the assistant, no send\n"
    )
    progress(path, count, reference)
    return int(mode != "practice" and count != 6)


if __name__ == "__main__":
    sys.exit(main())
