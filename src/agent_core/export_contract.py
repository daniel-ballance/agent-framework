"""Generate the browser and built-in tool inventory from actual registrations."""

import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from agent_core.definitions import Block
from agent_core.levels import NEEDS
from agent_core.surface import CATALOG, Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store

CONTRACT = Path(__file__).with_name("contract.json")


async def contract(store: Store) -> dict[str, Any]:
    schema = Snapshot.model_json_schema(by_alias=True, mode="serialization")
    fields = schema["properties"]
    components = Block.model_json_schema()["properties"]["component"]["enum"]
    server = create_server(store, True)
    tools = {}
    for tool in sorted(await server.list_tools(), key=lambda t: t.name):
        (tag,) = tool.tags & set(NEEDS)
        info: dict[str, Any] = {
            "level": int(NEEDS[tag]),
            "kind": tag.capitalize(),
            "summary": (tool.description or "").split("\n", 1)[0],
        }
        if "person" in tool.tags:
            info["person"] = True
        if "application" in tool.tags:
            info["scoped"] = True
        if set((tool.output_schema or {}).get("properties", {})) == set(fields):
            info["snapshot"] = True
        if "revision" in tool.parameters.get("properties", {}):
            if (
                not info.get("snapshot")
                or "revision" not in tool.parameters["required"]
            ):
                raise ValueError(f"{tool.name} needs a revision and a Snapshot result")
            info["revision"] = True
        tools[tool.name] = info
    return {
        "catalog": CATALOG,
        "blocks": {name: name for name in components},
        "snapshot": {key: key in schema["required"] for key in fields},
        "tools": tools,
    }


if __name__ == "__main__":
    with TemporaryDirectory() as directory:
        manifest = asyncio.run(contract(Store(Path(directory) / "inventory.db")))
        CONTRACT.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
