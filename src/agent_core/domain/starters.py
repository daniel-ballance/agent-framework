"""What an empty conversation suggests asking.

Each suggestion names the lowest level that can honour it, so the console
never offers a request the agent has no tool for. The snapshot carries the
ones that fit the level in force.
"""

from agent_core.levels import Level, Starter

STARTERS = [
    Starter(
        needs=Level.ASSISTED,
        label="What have I been doing?",
        prompt="What have I been doing in this console since we last spoke?",
    ),
    Starter(
        needs=Level.ASSISTED,
        label="Why MCP for the UI?",
        prompt="Explain why this app uses MCP to drive the UI.",
    ),
    Starter(
        needs=Level.SUPERVISED,
        label="Filter to Python",
        prompt="Open The Stack page and filter it to the Python layer.",
    ),
    Starter(
        needs=Level.AGENT,
        label="Show the SQLite bet",
        prompt="Show me the bet about SQLite as a preview.",
    ),
    Starter(
        needs=Level.AGENT,
        label="Automate a check",
        prompt="Create an automation that checks every five minutes for demos "
        "that are in progress and tells me which to finish first.",
    ),
]
