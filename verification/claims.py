"""Compare SQLite claims with a sequential model at every operation boundary."""

# Synced-To: 4fd84731d165bc64c097af3bc1236293f2098460

import sys
from datetime import UTC, datetime, timedelta
from itertools import permutations
from pathlib import Path
from tempfile import TemporaryDirectory

from agent_core.automation_log import AutomationLog, Claim
from agent_core.workspace import Store, Workspace

TITLE = "Queued scenarios"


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
    with TemporaryDirectory() as directory:
        orders = list(permutations(("switch", "request", "A", "B", "finish")))
        for index, order in enumerate(orders, 1):
            # Start enabled. A final poll must also observe any pending request.
            play(Path(directory) / f"{index}.db", ("switch", *order, "A"))
        sys.stdout.write(f"Verified {len(orders)} two-worker interleavings.\n")


if __name__ == "__main__":
    main()
