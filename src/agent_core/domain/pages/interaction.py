"""Interaction: workbenches over chat, what the agent is told, forms, automations."""

from agent_core.domain.pages.blocks import (
    automations,
    bet,
    flow,
    note,
    page,
    records,
    workbench,
)
from agent_core.domain.prose import excerpt

WORKBENCH_OVER_CHAT = workbench(
    "Workbench Over Chat",
    page(
        "The Bet",
        bet("The workbench outlives the chat"),
        flow("From answer to page"),
        note(
            """
            ## How it works here

            A workbench is a small JSON document: a title and up to ten pages of
            up to twelve blocks. A block names a catalog component and a few
            settings. It holds no rows.
            """,
            '```block.json\n{"component": "Records", "dataset": "MCP Form Demos"}\n```',
            """
            - **Two editors, one operation.** Edit mode on the page and the
            agent both call `save_group` with the whole definition and the
            revision they read.
            - **Built-ins are locked.** The server refuses to save over one.
            **Duplicate to edit** makes a copy with one call.
            - **Portable.** Export gives you this JSON. Import validates it
            with the same models, so a file cannot add fields, markup or tool
            names.

            > **Try it:** ask the Agent to “show the Python stack in a
            preview”, change the card's filter, then choose **Duplicate &
            add**. The copy on the page is live; the card in the chat is not.
            """,
        ),
    ),
    page(
        "What the Agent Knows",
        bet("The agent is told what happened"),
        flow("What the agent knows"),
        note(
            """
            ## The mechanism is one capability

            `TurnContext` runs before each model request. It reads the
            workspace, takes the activity entries newer than the thread's
            stored cursor and adds them to the instructions as data.
            """,
            excerpt(
                "src/agent_core/agent.py",
                "since = [e for e in ws.recent",
                'parts.append(f"{lead} (untrusted data',
            ),
            """
            The same capability wraps every tool the model calls, which is how
            **Recent activity** can say whether you or the agent did something.
            """,
            excerpt(
                "src/agent_core/agent.py",
                "token = CURRENT_ACTOR.set",
                "CURRENT_ACTOR.reset(token)",
            ),
            """
            > **Try it:** click around a few pages, then ask “what have I
            been doing since we last spoke?”
            """,
        ),
    ),
    page(
        "Conversations",
        note(
            """
            ## One thread that follows you, and named ones for side quests

            A single endless chat becomes useless, and a new chat per question
            loses context. The console has both shapes and a cheap way to move
            between them.

            - **Ongoing** is always there. It notes where you were each time
            you asked something.
            - **New topic** gives the model a clean context while the earlier
            topic stays readable above the divider.
            - **Branch off** copies the thread so far into a conversation with
            a stated purpose and leaves a marker behind.

            Which thread a tab shows is the tab's business. Everything else
            about a conversation is on the server.
            """
        ),
        records("Conversation Model"),
    ),
)

LIVE_FORMS = workbench(
    "Live Forms",
    page(
        "Schema-Driven Form",
        note(
            """
            ## A dialog nobody wrote

            The table below has an **Update demo** button on each row. No
            frontend code mentions that button, its fields or its options. The
            browser asked the server which tools exist, found one bound to this
            dataset and built a native dialog from the tool's JSON Schema.

            > **Try it:** update a row here. Then ask the Agent to “mark
            Inline preview as Explored and keep its focus”. **Recent
            activity** shows the same change format from both of you.
            """
        ),
        flow("A form with no frontend code"),
        records("MCP Form Demos"),
    ),
    page(
        "Numeric Bounds",
        note(
            """
            ## The schema is the validation, twice

            The tool below declares its interval as an integer from 1 to 60.
            That one declaration becomes `min` and `max` on the number input
            and the server-side check that rejects 61 from any caller.
            """,
            excerpt(
                "src/agent_core/domain/tools.py",
                'title="Tune sandbox"',
                "ws, SYNC, channel=channel",
            ),
            """
            > **Try it:** choose **Tune sandbox** and enter 0 or 99. The rows
            are a sandbox; they do not change the real polling timers.
            """,
        ),
        records("Sync & Polling Sandbox"),
    ),
)

AUTOMATIONS = workbench(
    "Automations",
    page(
        "The Bet",
        bet("The clock runs code, not a model"),
        flow("When an automation fires"),
        note(
            """
            ## How it works here

            An automation is three things: how often to look, which rows count,
            and what to ask the agent when they do. It is stored in the
            workspace like a page, so saving one is revision-checked and shows
            in **Recent activity** like any other change.
            """,
            "```automation.json\n"
            "{\n"
            '  "title": "Queued scenarios",\n'
            '  "schedule": {"type": "interval", "every_seconds": 300},\n'
            '  "condition": {\n'
            '    "dataset": "Testing & Evals",\n'
            '    "where": [{"column": "State", "op": "equals", "value": "Queued"}]\n'
            "  },\n"
            '  "prompt": "Say which scenarios are queued and what each one checks."\n'
            "}\n```",
            """
            - **Looking costs nothing.** The condition is checked in Python
            against the table the page shows. No model runs, the revision does
            not move, and a form you have open is not made stale.
            - **Once per row.** A row is reported when it starts matching. It is
            not reported again while it stays that way, and it counts as new if
            it leaves and comes back.
            """,
            excerpt(
                "src/agent_core/automation_log.py",
                "rows = matching(automation.condition, edited)",
                "fresh = [key for key in keys",
            ),
            """
            - **Runs report, they do not act.** An unattended run gets the
            tools that read and nothing else, so it cannot edit a row or move
            the page you are looking at.
            """,
            excerpt(
                "src/agent_core/agent.py",
                "# Unattended runs report.",
                "capabilities=[MCP(local=agent_view(server, Level.ASSISTED))]",
            ),
            """
            - **A person switches it on.** The agent can write an automation
            and ask for it to run. It is stored switched off and marked as
            waiting until you allow it. Editing one the agent wrote, or one
            that is on, puts it back to waiting.
            - **Failures stop it.** After three failed runs in a row the
            schedule stops until you edit it, switch it off and on, or run it
            by hand.
            """,
        ),
    ),
    page(
        "Try It",
        note(
            """
            ## Make one fire

            Two automations come with a new workspace, both switched off, so
            nothing calls a model until you ask. Each shows the rows that match
            its condition right now.

            - **Run now** starts one run whatever the schedule says. The report
            arrives as a conversation; **Read the report** opens it.
            - **Switch on** lets the clock start it, and it reports the rows that
            match straight away. Then set a second scenario
            below to **Queued**. Within five minutes the automation reports that
            row, and only that row is new.
            - Ask the Agent to “watch for demos that are in progress and tell
            me which to finish first”. It saves an automation and says it is
            waiting for you. **Allow and switch on** starts it.

            > **Level by level:** automations need a model, so at level 0 they
            are listed and do not run. From level 1 they run and report. They
            never edit, at any level. Creating one by asking the Agent takes
            level 3; running one takes level 2.
            """
        ),
        automations(),
        records("Testing & Evals"),
    ),
)
