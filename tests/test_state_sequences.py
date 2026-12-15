"""Generated failure sequences against disposable workspace and Purchasing files."""

import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, override

import pytest
from hypothesis import example, given, settings
from hypothesis import strategies as st

from agent_core.automation_log import AutomationLog, Claim
from agent_core.domain.connector import Connector, Refused
from agent_core.domain.contract_service import dispatch, initialize
from agent_core.domain.procurement_tools import Book, Draft, decide
from agent_core.domain.renewals import prepare, review
from agent_core.workspace import Store, Workspace

TITLE = "Queued scenarios"


def switch(ws: Workspace) -> str:
    current = ws.automations[TITLE]
    return ws.keep_automation(
        current.model_copy(update={"enabled": not current.enabled}), TITLE
    )


@settings(max_examples=32, derandomize=True)
@given(
    st.lists(
        st.sampled_from(["switch", "manual", "poll", "expire", "fail", "ok"]),
        min_size=4,
        max_size=20,
    )
)
@example(["switch", "poll", "expire", "ok", "poll", "fail", "manual", "poll"])
def test_lease_and_late_completion(events: list[str]) -> None:
    with TemporaryDirectory() as directory:
        path = Path(directory) / "scheduler.db"
        store, log = Store(path), AutomationLog(path)
        now = datetime(2026, 1, 1, tzinfo=UTC)
        pending: list[Claim] = []
        revision = 0
        for event in events:
            now += timedelta(seconds=301 if event == "expire" else 1)
            if event in ("switch", "manual"):
                change = (
                    switch if event == "switch" else lambda ws: ws.request_run(TITLE)
                )
                store.transact(revision, change)
                revision += 1
            elif event in ("poll", "expire"):
                claim = AutomationLog(path).claim(now, lease=60)
                if claim:
                    assert claim.automation == store.read().automations[TITLE]
                    assert claim.automation.enabled or claim.run.cause == "manual"
                    pending.append(claim)
            elif pending:
                claim = pending.pop(0)
                before = log.history()
                log.finish(claim, now, error="failed" if event == "fail" else None)
                if any(
                    r.id == claim.run.id and r.status == "interrupted" for r in before
                ):
                    assert log.history() == before
            assert sum(r.status == "running" for r in log.history()) <= 1
            assert store.read().revision == revision


class LocalPurchasing(Connector):
    """Same transactions as the socket handler, with a new connection per call."""

    @override
    def rpc(self, account: str, op: str, **args: Any) -> dict[str, Any]:
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            response = dispatch(db, dict(account=account, op=op, **args))
        if "disconnect" in response:
            raise ValueError("Lost reply")
        if "error" in response:
            raise Refused(response["error"])
        return response

    def receipts(self) -> dict[str, int]:
        with closing(sqlite3.connect(self.path)) as db:
            rows = db.execute("SELECT id,version,number FROM receipts").fetchall()
        assert all(version == 1 for _, version, _ in rows)
        assert len({key for key, _, _ in rows}) == len(rows)
        return {key: number for key, _, number in rows}


@settings(max_examples=40, derandomize=True)
@given(
    st.lists(
        st.sampled_from(
            ["interrupt", "send", "check", "discard", "edit", "deny", "allow"]
        ),
        min_size=3,
        max_size=16,
    )
)
@example(["interrupt", "send", "send", "edit", "discard", "check", "send"])
def test_receipts_survive_lost_replies(events: list[str]) -> None:
    with TemporaryDirectory() as directory:
        source = LocalPurchasing(Path(directory) / "service.db")
        initialize(source.path)
        book = Book()
        for key in ("C01", "C04", "C07"):
            row = source.lookup(key)
            book.drafts[key] = Draft(item=review(row), text=prepare(row, 1))
        for event in events:
            book = Book.model_validate_json(book.model_dump_json())
            before = source.receipts()
            states = {k: d.result for k, d in book.drafts.items()}
            unknown = "unknown" in states.values()
            if event not in ("send", "check", "discard"):
                source.rpc("trainer", "control", mode=event, id="C04")
            elif event == "send" and unknown:
                with pytest.raises(ValueError, match="Check receipts"):
                    decide(book, source, event)
            elif event == "discard" or set(states.values()) & {
                "draft",
                "unsent",
                "unknown",
            }:
                decide(book, source, event)
            after = source.receipts()
            assert before.items() <= after.items()
            if event != "send" or unknown:
                assert before == after
            for key, number in after.items():
                assert book.drafts[key].result in (number, "unknown")
            for key, draft in book.drafts.items():
                if isinstance(draft.result, int):
                    assert after[key] == draft.result
