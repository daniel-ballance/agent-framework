"""Schema-driven row operations on shared demo datasets, exposed through MCP."""

from typing import Annotated, Literal, TypedDict

from fastmcp import FastMCP
from pydantic import Field

from agent_core.catalog import REPORTS, Dataset
from agent_core.surface import Snapshot, snapshot
from agent_core.workbench import Store, Workspace


class Binding(TypedDict):
    dataset: Dataset
    key: str
    columns: dict[str, str]


def binding(dataset: Dataset, key: str, **columns: str) -> Binding:
    """Associate tool arguments with report columns for row editing."""
    return {"dataset": dataset, "key": key, "columns": columns}


DEMO = binding("Demo Walkthroughs", "demo", demo="Demo", focus="Focus", status="Status")
SCENARIO = binding(
    "Testing & Evals", "scenario", scenario="Scenario", runner="Runner", state="State"
)
SYNC = binding(
    "Sync & Polling Sandbox",
    "channel",
    channel="Channel",
    mode="Mode",
    seconds="Interval (sec)",
)


def register_operations(
    server: FastMCP, store: Store, enabled: bool, label: str | None
) -> None:
    def update(revision: int, form: Binding, **values: str) -> Snapshot:
        dataset: Dataset = form["dataset"]
        columns = form["columns"]
        key = form["key"]
        target = values.pop(key)

        def apply(ws: Workspace) -> str:
            report = ws.reports.setdefault(
                dataset, REPORTS[dataset].model_copy(deep=True)
            )
            index = report.columns.index(columns[key])
            row = next((r for r in report.rows if r[index] == target), None)
            if row is None:
                raise ValueError("Unknown record")
            changes = []
            for field, value in values.items():
                column = columns[field]
                position = report.columns.index(column)
                if row[position] != value:
                    changes.append(f"{column} {row[position]} → {value}")
                    row[position] = value
            if not changes:
                raise ValueError("Choose at least one different value.")
            return f"{dataset} · {target} · " + ", ".join(changes)

        return snapshot(store.transact(revision, apply), enabled, label)

    @server.tool(title="Update demo", meta={"agent-core/form": DEMO})
    def update_demo_status(
        revision: int,
        demo: Literal[
            "Layer filter", "Inline preview", "Branch topic", "In-place edit"
        ],
        focus: Literal["Direct UI", "Assistant", "Conversations", "Workbenches"],
        status: Literal["Try next", "In progress", "Explored"],
    ) -> Snapshot:
        """Update the focus area and walkthrough status for a hands-on demo."""
        return update(revision, DEMO, demo=demo, focus=focus, status=status)

    @server.tool(title="Update scenario", meta={"agent-core/form": SCENARIO})
    def update_eval_scenario(
        revision: int,
        scenario: Literal["EVAL-01", "EVAL-02", "EVAL-03", "EVAL-04"],
        runner: Literal["Pydantic Evals", "Vitest", "Pytest", "Hypragent"],
        state: Literal["Queued", "Running", "Verified"],
    ) -> Snapshot:
        """Change the runner and verification state of a sample eval scenario."""
        return update(revision, SCENARIO, scenario=scenario, runner=runner, state=state)

    @server.tool(title="Tune sandbox", meta={"agent-core/form": SYNC})
    def update_sync_demo(
        revision: int,
        channel: Literal["Workspace sync", "Active thread", "Directory poll"],
        mode: Literal["Auto", "On focus", "Manual"],
        seconds: Annotated[
            int,
            Field(
                ge=1,
                le=60,
                description="Sample polling interval in seconds, from 1 to 60.",
            ),
        ],
    ) -> Snapshot:
        """Change the sample sync mode and polling interval in the SQLite sandbox."""
        return update(revision, SYNC, channel=channel, mode=mode, seconds=str(seconds))
