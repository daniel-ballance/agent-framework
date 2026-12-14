"""Summarize only the five local study databases. Never create missing sessions."""

import json
import sys
from typing import Any

from agent_core.domain.study import session_path
from agent_core.workspace import Store


def report() -> dict[str, Any]:
    sessions = {}
    complete = unassisted = 0
    for n in range(1, 6):
        path = session_path(n)
        if not path.is_file():
            continue
        trial = Store(path).read().study
        if not trial:
            continue
        saved = trial.owner in ("Jo", "Sam") and trial.handover
        if trial.phase == "done" and trial.feedback:
            complete += 1
            if saved and trial.feedback.help == "alone":
                unassisted += 1
        sessions[path.stem] = {
            **trial.model_dump(mode="json"),
            "saved_unassigned_p1_view": trial.handover,
            "both_saved": saved,
        }
    return {
        "planned": 5,
        "submitted": complete,
        "both_saved_without_reported_help": unassisted,
        "sessions": sessions,
    }


if __name__ == "__main__":
    sys.stdout.write(json.dumps(report(), indent=2) + "\n")
