"""What automations have done, kept beside the workspace and not inside it.

The workspace document changes only when a person or the agent changes
something, and every change moves its revision. Checking a condition every
minute is not a change, so the bookkeeping lives here: three small tables in
the same SQLite file. A check that finds nothing writes nothing a tab would
notice, and an open form is never made stale by the clock.

``claim`` is the only way a run starts. It decides inside one write
transaction, so two copies of the app on one database cannot both start it.
"""

import json
import sqlite3
from collections.abc import Generator, Mapping
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from pydantic import BaseModel

from agent_core.automations import Automation, matching, table
from agent_core.domain.datasets import Report
from agent_core.domain.registry_v1 import REGISTRY, expand_keys, group_count
from agent_core.workspace import WORKSPACE_TABLE, load_workspace

MAX_FAILURES = 3
KEEP_RUNS = 50
SCHEMA = (
    WORKSPACE_TABLE,
    "CREATE TABLE IF NOT EXISTS automation_state (title TEXT PRIMARY KEY, "
    "definition TEXT, next_check REAL, checked REAL, handled TEXT, "
    "consumed INTEGER, failures INTEGER)",
    "CREATE TABLE IF NOT EXISTS automation_runs (id TEXT PRIMARY KEY, title TEXT, "
    "cause TEXT, status TEXT, started REAL, finished REAL, lease_until REAL, "
    "keys TEXT, thread TEXT, error TEXT)",
    "CREATE TABLE IF NOT EXISTS automation_version "
    "(id INTEGER PRIMARY KEY, version INTEGER)",
)
BUMP = (
    "INSERT INTO automation_version VALUES (1, 1) "
    "ON CONFLICT (id) DO UPDATE SET version = version + 1"
)


class Run(BaseModel):
    """One time an automation ran the agent."""

    id: str
    title: str
    # Rows matched when the schedule came round, or a person asked for it now.
    cause: Literal["condition", "manual"]
    status: Literal["running", "succeeded", "failed", "interrupted"]
    started: datetime
    finished: datetime | None = None
    # The keys of the rows that matched when it started.
    keys: list[str]
    # The conversation holding the agent's report, once there is one.
    thread: str | None = None
    error: str | None = None


class Status(BaseModel):
    """Where one automation stands, for the page."""

    checked: datetime | None = None
    next_check: datetime | None = None
    # True after MAX_FAILURES failed runs in a row. The schedule stops firing
    # until the automation is edited, switched off and on, or run by hand.
    stopped: bool = False
    last: Run | None = None


class Runs(BaseModel):
    """Everything a snapshot needs from here, read in one go."""

    # Moves when a check or a run changes what a page shows, so a tab redraws.
    version: int = 0
    status: dict[str, Status] = {}


class Claim(BaseModel):
    """A run that has been started and now needs doing."""

    run: Run
    automation: Automation
    columns: list[str]
    rows: list[list[str]]
    # Keys that were not matching when this automation last reported.
    fresh: list[str]
    grouped: bool


def _when(value: float | None) -> datetime | None:
    return None if value is None else datetime.fromtimestamp(value, UTC)


RUN = "id, title, cause, status, started, finished, keys, thread, error"


def _run(row: tuple[Any, ...]) -> Run:
    run_id, title, cause, status, started, finished, keys, thread, error = row
    return Run(
        id=run_id,
        title=title,
        cause=cause,
        status=status,
        started=datetime.fromtimestamp(started, UTC),
        finished=_when(finished),
        keys=json.loads(keys),
        thread=thread,
        error=error,
    )


class AutomationLog:
    """Schedules, handled rows and run history for one workspace file."""

    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def _open(self, write: bool = False) -> Generator[sqlite3.Connection]:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.path)) as db, db:
            for statement in SCHEMA:
                db.execute(statement)
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db

    def read(self) -> Runs:
        with self._open() as db:
            version = db.execute(
                "SELECT COALESCE(MAX(version), 0) FROM automation_version"
            ).fetchone()[0]
            states = db.execute(
                "SELECT title, checked, next_check, failures FROM automation_state"
            )
            status = {
                title: Status(
                    checked=_when(checked),
                    next_check=_when(next_check),
                    stopped=failures >= MAX_FAILURES,
                )
                for title, checked, next_check, failures in states
            }
            latest = db.execute(
                f"SELECT {RUN} FROM automation_runs AS run WHERE started = "
                "(SELECT MAX(started) FROM automation_runs WHERE title = run.title)"
            )
            for run in map(_run, latest):
                if run.title in status:
                    status[run.title].last = run
            return Runs(version=version, status=status)

    def history(self, limit: int = 20) -> list[Run]:
        with self._open() as db:
            rows = db.execute(
                f"SELECT {RUN} FROM automation_runs ORDER BY started DESC LIMIT ?",
                (limit,),
            )
            return [_run(row) for row in rows]

    def claim(self, now: datetime, lease: float) -> Claim | None:
        """Start the first automation that is due and has something to report.

        One run at a time for the whole database. A scheduled check fires for
        rows that were not matching last time it reported; a request to run now
        fires whatever matches. A check that finds nothing only moves its clock.
        """
        with self._open(write=True) as db:
            # Linearize saves, deletes, manual requests and claims on the same
            # SQLite lock. No caller can supply a stale schedule or table.
            state = load_workspace(db)
            automations = state.automations
            changed = self._expire(db, now)
            busy = db.execute(
                "SELECT 1 FROM automation_runs WHERE status = 'running'"
            ).fetchone()
            claim = None
            if not busy:
                for automation in automations.values():
                    count = state.automation_requests.get(automation.title, 0)
                    claim, looked = self._check(
                        db,
                        now,
                        automation,
                        count,
                        state.reports,
                        lease,
                        state.registry_upgrades.get(automation.title),
                    )
                    # A check with nothing to report still moves what the page
                    # shows: the next check, or a stop that was lifted.
                    changed = changed or looked
                    if claim:
                        break
            marks = ",".join("?" * len(automations))
            db.execute(
                f"DELETE FROM automation_state WHERE title NOT IN ({marks})",
                tuple(automations),
            )
            if changed:
                db.execute(BUMP)
            return claim

    def _expire(self, db: sqlite3.Connection, now: datetime) -> bool:
        """Close runs whose process died. They are recorded, never replayed."""
        lost = db.execute(
            "SELECT id, title FROM automation_runs "
            "WHERE status = 'running' AND lease_until < ?",
            (now.timestamp(),),
        ).fetchall()
        for run_id, title in lost:
            db.execute(
                "UPDATE automation_runs SET status = 'interrupted', finished = ?, "
                "error = 'The run stopped before it finished.' WHERE id = ?",
                (now.timestamp(), run_id),
            )
            db.execute(
                "UPDATE automation_state SET failures = failures + 1 WHERE title = ?",
                (title,),
            )
        return bool(lost)

    def _check(
        self,
        db: sqlite3.Connection,
        now: datetime,
        automation: Automation,
        requested: int,
        edited: Mapping[str, Report],
        lease: float,
        previous: str | None,
    ) -> tuple[Claim | None, bool]:
        """The run to start, if any, and whether this automation's state moved."""
        title, at = automation.title, now.timestamp()
        definition = automation.fingerprint()
        state = db.execute(
            "SELECT definition, next_check, checked, handled, consumed, failures "
            "FROM automation_state WHERE title = ?",
            (title,),
        ).fetchone()
        was, next_check, checked, handled, consumed, failures = state or (
            None,
            at,
            None,
            "[]",
            0,
            0,
        )
        handled = [str(key) for key in json.loads(handled)]
        # A new or edited automation starts over: nothing handled, due now.
        grouped = previous is not None and automation.condition.dataset == REGISTRY
        migrated = previous is not None and previous == was
        if grouped and migrated:
            handled = expand_keys(handled)
        restart = was != definition and not migrated
        if restart:
            handled, failures, next_check = [], 0, at
        manual = requested > consumed
        due = automation.enabled and failures < MAX_FAILURES and next_check <= at
        if not (manual or due or restart):
            return None, False
        rows = matching(automation.condition, edited)
        keys = [row[0] for row in rows]
        # A row that stopped matching fires again if it comes back.
        handled = [key for key in handled if key in keys]
        fresh = [key for key in keys if key not in handled]
        if due:
            next_check = at + automation.schedule.every_seconds
        if manual or due:
            checked = at
        count = group_count(keys) if grouped else len(rows)
        enough = count >= automation.condition.at_least and bool(fresh)
        db.execute(
            "REPLACE INTO automation_state VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                title,
                definition,
                next_check,
                checked,
                json.dumps(handled),
                requested,
                failures,
            ),
        )
        if not (manual or (due and enough)):
            return None, True
        run = Run(
            id=str(uuid4()),
            title=title,
            cause="manual" if manual else "condition",
            status="running",
            started=now,
            keys=keys,
        )
        db.execute(
            "INSERT INTO automation_runs (id, title, cause, status, started, "
            "lease_until, keys) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (run.id, title, run.cause, run.status, at, at + lease, json.dumps(keys)),
        )
        columns = table(automation.condition.dataset, edited).columns
        claim = Claim(
            run=run,
            automation=automation,
            columns=columns,
            rows=rows,
            fresh=fresh,
            grouped=grouped,
        )
        return claim, True

    def finish(
        self,
        claim: Claim,
        now: datetime,
        *,
        thread: str | None = None,
        error: str | None = None,
        interrupted: bool = False,
    ) -> None:
        """Record how a run ended. Only a run that reported marks its rows handled."""
        failed = error is not None
        status = "interrupted" if interrupted else "failed" if failed else "succeeded"
        with self._open(write=True) as db:
            done = db.execute(
                "UPDATE automation_runs SET status = ?, finished = ?, thread = ?, "
                "error = ? WHERE id = ? AND status = 'running'",
                (status, now.timestamp(), thread, error, claim.run.id),
            ).rowcount
            if not done:
                return
            if status == "succeeded":
                db.execute(
                    "UPDATE automation_state SET handled = ?, failures = 0 "
                    "WHERE title = ?",
                    (json.dumps(claim.run.keys), claim.run.title),
                )
            elif status == "failed":
                db.execute(
                    "UPDATE automation_state SET failures = failures + 1 "
                    "WHERE title = ?",
                    (claim.run.title,),
                )
            db.execute(
                "DELETE FROM automation_runs WHERE id NOT IN "
                "(SELECT id FROM automation_runs ORDER BY started DESC LIMIT ?)",
                (KEEP_RUNS,),
            )
            db.execute(BUMP)
