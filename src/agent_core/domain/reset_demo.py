"""Reset the practice records through the same tool as the lab's Reset example."""

import asyncio

from fastmcp import Client

from agent_core.settings import load_settings
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store


async def reset() -> None:
    store = Store(load_settings().database)
    async with Client(create_server(store, False)) as client:
        result = await client.call_tool("read_console")
        view = Snapshot.model_validate(result.structured_content)
        await client.call_tool("reset_incidents", {"revision": view.revision})


if __name__ == "__main__":
    asyncio.run(reset())
