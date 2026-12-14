"""Backend: the agent runtime, the SQLite workspace and the HTTP edge."""

from agent_core.domain.pages.blocks import bet, flow, note, page, records, workbench
from agent_core.domain.prose import excerpt

PYTHON = workbench(
    "Python & Pydantic AI",
    page(
        "The Bet",
        bet("Python runs the agent"),
        note(
            """
            ## The whole agent

            There is no orchestration layer to read. The agent is a model, two
            sets of instructions (console and subject) and two capabilities.
            """,
            excerpt(
                "src/agent_core/agent.py",
                "return Agent(",
                "defer_model_check=True",
            ),
            """
            - **`MCP(local=server)`** gives the model the same FastMCP server
            the browser uses, without a network hop.
            - **`TurnContext`** adds the person's view and recent activity to
            each turn and marks the model's tool calls as the agent's.
            - **`defer_model_check`** lets the app start with no credentials,
            which is what makes manual mode a first-class way to run it.
            """,
        ),
        records("Pydantic AI vs. Alternatives"),
    ),
    page(
        "Capabilities",
        note(
            """
            ## What the harness gives you for free

            Conversation storage, forking, per-thread metadata and step
            checkpoints come from `pydantic-ai-harness` and share the
            workspace's SQLite file. The project adds meaning on top (location
            markers, activity cursors, branch markers) as plain metadata in
            `src/agent_core/conversations.py`.

            Each turn is budgeted on its own. The harness counts model requests
            per conversation, which would eventually exhaust a thread as
            long-lived as Ongoing, so the limit is set to what has been used
            plus ten.
            """
        ),
        records("Agent Capabilities"),
    ),
    page(
        "Model Providers",
        bet("The server picks the model"),
        note(
            """
            ## One setting, read once at startup

            `resolve_model` turns the setting into either a Pydantic AI model
            name or a small adapter around a signed-in CLI. The adapter starts
            a fresh process for each model step in an empty working directory
            with a reduced environment, sends the conversation as JSON on
            stdin, and accepts either text or a request for one declared tool.
            Pydantic AI then runs that tool through MCP as usual.
            """
        ),
        records("Model Providers"),
    ),
)

SQLITE = workbench(
    "One SQLite Workspace",
    page(
        "The Bet",
        bet("One file, one revision"),
        flow("One write"),
        note(
            """
            ## The entire concurrency model

            Every write from either caller passes through these lines.
            `change` is a method such as `ws.navigate` or `ws.save`; the
            sentence it returns becomes the activity entry.
            """,
            excerpt(
                "src/agent_core/workspace.py",
                'db.execute("BEGIN IMMEDIATE" if change else "BEGIN")',
                "return state",
            ),
            """
            > **Try it:** open this page in two tabs. Open a row form on
            **Live Forms** in one, change anything in the other, then submit.
            The stale form is refused and tells you to reopen it.
            """,
        ),
        records("SQLite Concurrency Guards"),
    ),
    page(
        "Why Polling",
        note(
            """
            ## Pull now, push later

            Tabs ask for the snapshot on a timer. Stateless requests survive
            server reloads and proxies with nothing to reconnect, and the
            revision makes an unchanged answer cheap to ignore.

            The cost is plain: another tab's change takes up to three seconds
            to appear, and idle tabs keep asking. The agent's own run is the
            exception, because AG-UI already pushes the final snapshot.

            Replacing the timer with change notifications does not alter the
            rest of the design. Clients would still receive a snapshot and
            still send a revision with each write.
            """
        ),
        records("Sync Channels"),
    ),
)

HTTP = workbench(
    "Thin HTTP, Strict Schemas",
    page(
        "The Edge",
        note(
            """
            ## FastAPI is a transport and nothing else

            `src/agent_core/api.py` mounts the MCP app, dispatches AG-UI and
            answers `/health`. It is the only module allowed to import FastAPI;
            the gate fails if another one does, and importing the package
            itself must not pull in a web framework at all.

            ## The definitions do the guarding

            Anything a person imports or an agent sends is parsed by these
            models before it can reach storage. Unknown fields are refused, so
            a workbench file cannot carry anything the console has no word for.
            """,
            excerpt(
                "src/agent_core/definitions.py",
                "class Block(Definition):",
                "text: str = Field(",
            ),
        ),
        records("Backend Routes & Guards"),
    ),
)
