"""Generate browser tool names and snapshot keys from a disposable server."""

import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from fastmcp import FastMCP

from agent_core.levels import CARD
from agent_core.protocols import IN_PLACE
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store

CONTRACT = Path(__file__).with_name("contract.json")


async def contract(store: Store, server: FastMCP | None = None) -> dict[str, Any]:
    schema = Snapshot.model_json_schema(by_alias=True, mode="serialization")
    fields = schema["properties"]
    server = server or create_server(store, True)
    tools = {}
    for tool in sorted(await server.list_tools(), key=lambda t: t.name):
        info: dict[str, Any] = {}
        if "person" in tool.tags:
            info["person"] = True
        if set((tool.output_schema or {}).get("properties", {})) == set(fields):
            info["snapshot"] = True
        if "revision" in tool.parameters.get("properties", {}):
            if (
                not info.get("snapshot")
                or "revision" not in tool.parameters["required"]
            ):
                raise ValueError(f"{tool.name} needs a revision and a Snapshot result")
            info["revision"] = True
        if CARD in tool.tags:
            info["card"] = True
        if IN_PLACE in (tool.meta or {}):
            argument = (tool.meta or {})[IN_PLACE]
            if argument is not True and argument not in tool.parameters["properties"]:
                raise ValueError(f"{tool.name} has no argument named {argument}")
            info["inPlace"] = argument
        tools[tool.name] = info
    return {
        "snapshot": {key: key in schema["required"] for key in fields},
        "tools": tools,
    }


if __name__ == "__main__":
    with TemporaryDirectory() as directory:
        manifest = asyncio.run(contract(Store(Path(directory) / "inventory.db")))
        CONTRACT.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
