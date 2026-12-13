"""Project the active page into a self-contained A2UI 1.0 surface."""

from typing import Any

from a2ui.core.schema.v1_0 import CreateSurface, CreateSurfaceMessage
from pydantic import BaseModel, ConfigDict, field_serializer
from pydantic.alias_generators import to_camel

from agent_core.workbench import INVENTORY, Group, Workspace

CATALOG = "urn:agent-core:console:v1"
# Synthetic inventory for the local example.
ENDPOINTS = [
    {"name": name, "platform": platform, "team": team, "status": status}
    for name, platform, team, status in [
        ("SEA-014", "Windows", "Finance", "Online"),
        ("NYC-032", "macOS", "Design", "Online"),
        ("LON-006", "Linux", "Engineering", "Offline"),
        ("NYC-018", "Windows", "Operations", "Online"),
        ("SEA-024", "macOS", "Engineering", "Online"),
        ("LON-011", "Windows", "Finance", "Offline"),
        ("SEA-019", "Linux", "Engineering", "Online"),
        ("NYC-056", "Windows", "Operations", "Online"),
    ]
]


def visible(state: Workspace) -> list[dict[str, str]]:
    return [r for r in ENDPOINTS if state.platform in ("All", r["platform"])]


def surface(state: Workspace) -> CreateSurfaceMessage | None:
    group = state.group
    if group is None:
        return None
    blocks = group.pages[state.page].blocks
    components = [
        {
            "id": f"b{i}",
            "component": block.component,
            "notify": block.notify,
            "text": block.text,
            "data": {"@path": "/inventory"},
        }
        for i, block in enumerate(blocks)
    ]
    root = {
        "id": "root",
        "component": "Column",
        "children": [b["id"] for b in components],
    }
    rows = visible(state)
    online = sum(row["status"] == "Online" for row in rows)
    inventory = {
        "rows": rows,
        "online": online,
        "selected": state.selected,
        "platform": state.platform,
        "counts": {
            os: sum(row["platform"] == os for row in ENDPOINTS)
            for os in ("Windows", "macOS", "Linux")
        },
    }
    return CreateSurfaceMessage(
        createSurface=CreateSurface(
            surfaceId=f"page-{state.surface_revision}",
            catalogId=CATALOG,
            components=[root, *components],
            dataModel={"inventory": inventory},
        )
    )


class Snapshot(BaseModel):
    """The result shared by MCP structured content and AG-UI state events."""

    model_config = ConfigDict(
        alias_generator=to_camel, validate_by_name=True, serialize_by_alias=True
    )

    revision: int
    agent_enabled: bool
    groups: list[str]
    locked: bool
    group: Group | None
    page: int
    recent: list[str]
    surface: CreateSurfaceMessage | None

    @field_serializer("surface", when_used="unless-none")
    def serialize_surface(self, value: CreateSurfaceMessage) -> dict[str, Any]:
        # Optional envelope properties must be absent on the A2UI wire.
        return value.model_dump(mode="json", by_alias=True, exclude_none=True)


def snapshot(state: Workspace, enabled: bool) -> Snapshot:
    return Snapshot(
        revision=state.revision,
        agent_enabled=enabled,
        groups=[INVENTORY.title, *state.saved],
        locked=state.active == INVENTORY.title,
        group=state.group,
        page=state.page,
        recent=state.recent,
        surface=surface(state),
    )
