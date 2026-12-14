"""Read all purchasing pages off the request thread. Never write the workspace."""

import sqlite3
import threading
from collections.abc import Iterator
from contextlib import closing
from pathlib import Path
from time import time
from typing import Literal

from pydantic import BaseModel

from agent_core.domain.connector import Connector
from agent_core.domain.contracts import Finding
from agent_core.domain.policy import prepare, review


class Progress(BaseModel):
    job: str
    mode: Literal["investigate", "delegate", "exceptions"]
    status: Literal["running", "ready", "failed"] = "running"
    pages: int = 0
    checked: int = 0
    findings: list[Finding] = []
    suggestions: dict[str, str] = {}
    error: str | None = None


class Reviews:
    def __init__(self, path: Path):
        self.path = path
        self.source = Connector(path)

    def record(self, progress: Progress) -> None:
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS checks_procurement "
                "(job TEXT PRIMARY KEY, updated REAL, body TEXT)"
            )
            db.execute(
                "DELETE FROM checks_procurement WHERE updated<?", (time() - 86400,)
            )
            db.execute(
                "REPLACE INTO checks_procurement VALUES (?,?,?)",
                (progress.job, time(), progress.model_dump_json()),
            )

    def read(self, job: str) -> Progress:
        with closing(sqlite3.connect(self.path)) as db:
            try:
                row = db.execute(
                    "SELECT updated,body FROM checks_procurement WHERE job=?", (job,)
                ).fetchone()
            except sqlite3.OperationalError:
                row = None
        if row is None:
            raise ValueError("This review expired. Start a new review.")
        progress = Progress.model_validate_json(row[1])
        if progress.status == "running" and time() - row[0] > 15:
            progress.status = "failed"
            progress.error = "The review stopped. Start it again."
        return progress

    def start(self, progress: Progress) -> None:
        self.record(progress)
        threading.Thread(target=self.run, args=(progress,), daemon=True).start()

    def scan(self, progress: Progress) -> Iterator[Progress]:
        while True:
            page = self.source.search(offset=progress.checked)
            progress.pages += 1
            progress.checked += len(page.rows)
            for row in page.rows:
                item = review(row)
                if not item.due:
                    continue
                progress.findings.append(item)
                if progress.mode != "investigate" and item.exception is None:
                    progress.suggestions[row.id] = prepare(row, row.version)
            if not page.more:
                progress.status = "ready"
                yield progress
                return
            if not page.rows or progress.pages >= 100:
                raise ValueError("Incomplete search. Check the page limit.")
            yield progress

    def run(self, progress: Progress) -> None:
        try:
            for update in self.scan(progress):
                self.record(update)
        except (OSError, ValueError) as exc:
            progress.status = "failed"
            progress.error = str(exc)
            self.record(progress)
