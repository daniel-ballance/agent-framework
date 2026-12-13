"""Row operations on the shared sample environment, exposed through MCP."""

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


ALERT = binding(
    "Alert Triage", "device", device="Device", priority="Priority", state="State"
)
CASE = binding("Incident Response", "case", case="Case", owner="Owner", state="State")
PROFILE = binding(
    "Client Configuration",
    "profile",
    profile="Profile",
    channel="Channel",
    minutes="Check-in (min)",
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

    @server.tool(title="Triage alert", meta={"agent-core/form": ALERT})
    def triage_alert(
        revision: int,
        device: Literal["LON-006", "SEA-014", "LON-011"],
        priority: Literal["Low", "Medium", "High"],
        state: Literal["New", "In review", "Assigned", "Resolved"],
    ) -> Snapshot:
        """Set the priority and review state of a sample alert."""
        return update(revision, ALERT, device=device, priority=priority, state=state)

    @server.tool(title="Update case", meta={"agent-core/form": CASE})
    def update_case(
        revision: int,
        case: Literal["IR-104", "IR-103", "IR-098"],
        owner: Literal["Operations", "Finance", "Engineering", "Security"],
        state: Literal["Investigating", "Monitoring", "Resolved"],
    ) -> Snapshot:
        """Change the responsible team and status of a sample case."""
        return update(revision, CASE, case=case, owner=owner, state=state)

    @server.tool(title="Edit profile", meta={"agent-core/form": PROFILE})
    def update_client_profile(
        revision: int,
        profile: Literal["Office", "Studio", "Development"],
        channel: Literal["Stable", "Preview"],
        minutes: Annotated[
            int,
            Field(
                ge=5,
                le=120,
                description="Time between check-ins, from 5 to 120 minutes.",
            ),
        ],
    ) -> Snapshot:
        """Change the release channel and check-in interval for a sample profile."""
        return update(
            revision, PROFILE, profile=profile, channel=channel, minutes=str(minutes)
        )
