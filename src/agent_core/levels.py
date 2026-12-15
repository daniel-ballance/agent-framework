"""How much the agent is allowed to do: four levels, each building on the last.

``0 Human driven``                  No model. The console is an ordinary app.
``1 Human driven, agent assisted``  The agent reads: the page, and what happened.
``2 Agent driven, human supervised``  The agent uses the same controls as the person.
``3 Agent driven``                  The agent composes views and whole workbenches.

Every tool declares the level it needs with one tag (``OBSERVE``, ``OPERATE`` or
``COMPOSE``). The person always has every tool. The agent is handed
``agent_view(server, level)``: the same server with the tools above its level
hidden, so a lower level is enforced by what the model can reach and not by what
it has been asked to avoid. ``AGENT_CORE_LEVEL`` sets the level (``settings.py``).
"""

from enum import IntEnum

from fastmcp import FastMCP
from pydantic import BaseModel


class Level(IntEnum):
    HUMAN = 0
    ASSISTED = 1
    SUPERVISED = 2
    AGENT = 3


# What a tool does to the workspace. Exactly one of these tags goes on each tool.
OBSERVE = "observe"  # reads; unlocked from level 1
OPERATE = "operate"  # changes what exists, as a control on a page would; from level 2
COMPOSE = "compose"  # creates or removes views and workbenches; level 3
NEEDS: dict[str, Level] = {
    OBSERVE: Level.ASSISTED,
    OPERATE: Level.SUPERVISED,
    COMPOSE: Level.AGENT,
}

NAMES: dict[Level, str] = {
    Level.HUMAN: "Human driven",
    Level.ASSISTED: "Human driven, agent assisted",
    Level.SUPERVISED: "Agent driven, human supervised",
    Level.AGENT: "Agent driven",
}

# Appended to the agent's instructions so it knows its own reach.
BRIEFS: dict[Level, str] = {
    Level.ASSISTED: "You are running at level 1 of 3: you can read the console and "
    "its activity but you have no tools that change it. When a change would help, "
    "say exactly what the person should click or type. Never claim to have done it.",
    Level.SUPERVISED: "You are running at level 2 of 3: you can use the controls "
    "that already exist on pages, such as navigating, filtering, selecting and "
    "editing rows. You can show previews but cannot create blocks or workbenches. "
    "If asked for "
    "one, say so and offer what the existing pages can show.",
    Level.AGENT: "You are running at level 3 of 3: you can also compose "
    "previews, blocks and workbenches from the catalog.",
}


class Autonomy(BaseModel):
    """The level in force, as the snapshot reports it."""

    number: int
    name: str


class Starter(BaseModel):
    """A request an empty conversation suggests, and the level it takes."""

    needs: Level
    label: str
    prompt: str


def autonomy(level: Level) -> Autonomy:
    return Autonomy(number=int(level), name=NAMES[level])


def agent_view(
    server: FastMCP,
    level: Level,
    *,
    tools: frozenset[str] | None = None,
    unattended: bool = False,
    simple: bool = False,
) -> FastMCP:
    """Start from no capabilities. A level tag is necessary, never sufficient."""
    view = FastMCP(server.name, dereference_schemas=False)
    view.mount(server)
    allowed = {tag for tag, needed in NEEDS.items() if needed <= level}
    if not allowed:
        return view.disable(components={"tool"})
    view.enable(tags=allowed, only=True, components={"tool"})
    if simple:
        view.disable(
            names={
                "new_topic",
                "start_conversation",
                "fork_conversation",
                "rename_conversation",
                "update_preview",
                "delete_automation",
                "add_component",
                "save_group",
                "archive_group",
                "restore_group",
                "delete_group",
            }
        )
    if unattended:
        view.disable(names={"render_inline"})
    if tools is not None:
        if not tools:
            return view.disable(components={"tool"})
        view.enable(
            names=set(tools),
            tags=allowed,
            only=True,
            components={"tool"},
        )
    else:
        view.disable(tags={"application"})
    return view.disable(tags={"person", *(set(NEEDS) - allowed)})
