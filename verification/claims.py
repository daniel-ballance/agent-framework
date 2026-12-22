"""Compare SQLite claims with a sequential model at every operation boundary."""

import hashlib
import sys
from datetime import UTC, datetime, timedelta
from itertools import permutations
from pathlib import Path
from tempfile import TemporaryDirectory

from agent_core.automation_log import AutomationLog, Claim
from agent_core.workspace import Store, Workspace

TITLE = "Queued scenarios"
ROOT = Path(__file__).resolve().parents[1]
REVIEWED = {
    "src/agent_core/automation_log.py": (
        "48d3f18a4975dd7ad9613ece8ead0917bf611a20e4f4756d54d1c99057955fe5"
    ),
    "src/agent_core/automation_runs.py": (
        "6230a364b81eb83ea5d3abb7b868cb0a8b8030b7dccc98d176b916976c57be2b"
    ),
}


def check_reviewed() -> None:
    """Stop when the scheduler changed after someone last compared it with the model."""
    for name, reviewed in REVIEWED.items():
        digest = hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
        if digest != reviewed:
            sys.exit(
                f"{name} changed. Compare it with the model in {Path(__file__).name}, "
                f"then set its REVIEWED digest to {digest}"
            )


def switch(ws: Workspace) -> str:
    current = ws.automations[TITLE]
    updated = current.model_copy(update={"enabled": not current.enabled})
    return ws.keep_automation(updated, TITLE)


def play(path: Path, actions: tuple[str, ...]) -> None:
    store = Store(path)
    workers = {name: AutomationLog(path) for name in ("A", "B")}
    now = datetime(2026, 1, 1, tzinfo=UTC)
    live: Claim | None = None
    revision = 0
    enabled = requested = handled = False
    for action in actions:
        now += timedelta(seconds=1)
        if action in workers:
            claim = workers[action].claim(now, lease=60)
            due = enabled and not handled
            expected = live is None and (requested or due)
            assert bool(claim) == expected, actions
            if claim:
                assert claim.run.cause == ("manual" if requested else "condition"), (
                    actions
                )
                assert claim.run.keys == ["EVAL-01"], actions
                live, requested = claim, False
        elif action == "finish":
            if live:
                workers["B"].finish(live, now, thread="report")
                handled = (
                    live.automation.saved_at == store.read().automations[TITLE].saved_at
                )
                live = None
        else:
            if action == "switch":
                store.transact(revision, switch)
                enabled, handled = not enabled, False
            else:
                store.transact(revision, lambda ws: ws.request_run(TITLE))
                requested = True
            revision += 1
        running = [r.id for r in workers["A"].history() if r.status == "running"]
        assert running == ([live.run.id] if live else []), actions
        assert store.read().revision == revision, actions


def main() -> None:
    check_reviewed()
    with TemporaryDirectory() as directory:
        orders = list(permutations(("switch", "request", "A", "B", "finish")))
        for index, order in enumerate(orders, 1):
            # Start enabled. A final poll must also observe any pending request.
            play(Path(directory) / f"{index}.db", ("switch", *order, "A"))
        sys.stdout.write(f"Verified {len(orders)} two-worker interleavings.\n")


if __name__ == "__main__":
    main()
