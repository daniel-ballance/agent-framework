"""Start Here: the thesis, the ledger of bets, and how to build on the project."""

from agent_core.definitions import Block
from agent_core.domain.bets import ALL_BETS
from agent_core.domain.ladder import ALL_LEVELS
from agent_core.domain.pages.blocks import (
    bet,
    flow,
    ladder,
    note,
    page,
    records,
    workbench,
)
from agent_core.domain.prose import excerpt

THE_BETS = workbench(
    "The Bets",
    page(
        "Thesis",
        note(
            """
            ## A console a person and an agent operate together

            Most products add an agent by attaching a chat panel to an app that
            already has an API. The person clicks through one set of endpoints, the
            agent calls a smaller set of wrappers, and the two drift apart.

            Fieldwork is a working argument for a different shape: **one
            workspace, one set of tools, one page format**. A person and a
            Pydantic AI agent both operate it, and each can see what the other did.

            The console documents itself. Every page here is built from the
            blocks, tools and storage it describes, and every opinion is written
            down as a **bet**: what it buys, what it costs, and what would
            change our mind. **Four Levels**, the next workbench, sets out how
            much the agent does at each stage and what each stage demands.

            > **Try it:** open **The Stack** tab and click a layer bar. Then ask
            the Agent to filter to the same layer. The **Wire** strip at the
            bottom of the page shows both arriving as the same tool call.
            """
        ),
        flow("One action, two callers"),
        bet(ALL_BETS),
    ),
    page(
        "The Stack",
        note(
            """
            ## What it is built from

            Fourteen pieces in three layers. This page is also the smallest
            complete demo of the model: the bars and the table are catalog
            blocks, a click is an MCP tool call, and the page updates without
            losing your place.

            - **Filter** with a layer bar or the dropdown. That calls
            `filter_stack` and the server answers with the whole page again.
            - **Select** a row to see why that piece is here and where to read
            it. The Agent's context chip changes to match.
            - **Go back** with the browser. Your filter and selection return,
            because each visit keeps them in `history.state`, not in the URL.
            """
        ),
        Block(component="Summary"),
        Block(component="Layers"),
        Block(component="StackTable"),
    ),
)

FOUR_LEVELS = workbench(
    "Four Levels",
    page(
        "The Ladder",
        note(
            """
            ## How much should the agent do?

            This project answers with four levels. Each is a way to run the
            console, and each forces one piece of engineering that the next
            level depends on.

            The levels build on each other. Level 1's memory of what happened
            is what makes level 2's actions sensible. Level 2's parity is what
            makes level 3's compositions checkable. Level 0 is what lets all of
            it be tested, and keep working, with no model at all.

            > **Read each rung as a checklist.** If you are building a console
            like this one, what a level forces is the work to finish before
            you turn the next one on.
            """
        ),
        ladder(ALL_LEVELS),
    ),
    page(
        "The Dial",
        note(
            """
            ## The level is a setting, enforced by what the agent can reach

            `AGENT_CORE_LEVEL` sets the level for a deployment, from 0 to 3.
            Every tool declares what it does with one tag: **observe**,
            **operate** or **compose**. The person always has every tool. The
            agent is given the same server with the tools above its level
            hidden, so a lower level does not depend on the model behaving.
            """,
            excerpt("src/agent_core/levels.py", "def agent_view(", "return view."),
            """
            The agent is also told its level, so at level 1 it explains what to
            click and does not claim to have clicked it. The header shows the
            level in force.

            > **Honest limit:** one setting for everyone is the simplest dial.
            A real product sets the level for each person, workspace and tool,
            and asks before a consequential tool runs. That is the
            authorization work listed under **Build on This**.
            """,
        ),
        records("Tools by Level"),
    ),
)

BUILD_ON_THIS = workbench(
    "Build on This",
    page(
        "Map",
        note(
            """
            ## Keep the machinery, replace the subject

            The project is split so that a clone can be pointed at another
            system without rereading all of it. Everything about **what the
            console shows** lives in one Python package,
            `src/agent_core/domain/`. Everything about **how a shared console
            works** lives beside it and does not mention technologies, bets or
            demos.

            The web client follows from that. Navigation, edit mode, the agent
            drawer and the wire log read whatever the snapshot contains. Only
            `agent-web/src/catalog/` knows what a block looks like.

            > **Read next:** `AGENTS.md` for the working rules, and
            `docs/adapting.md` for the same steps as this page with code.
            """
        ),
        flow("Where your backend plugs in"),
        records("Project Map"),
    ),
    page(
        "Recipes",
        note(
            """
            ## Most changes are one file

            A block's `dataset` is a name in a registry. Registering data makes
            it available to the gallery, to edit mode and to the agent at once,
            because all three read the same snapshot.
            """,
            excerpt("src/agent_core/domain/sources.py", "SOURCES: dict", '"Flow"'),
            """
            A new block type is the one change that touches both sides: a name
            in `Block.component`, a renderer registered here, and a test that
            renders real server output.
            """,
            excerpt(
                "agent-web/src/catalog/index.ts",
                "const renderers = {",
                "} satisfies",
            ),
        ),
        records("Recipes"),
    ),
    page(
        "Before Production",
        note(
            """
            ## What is deliberately missing

            This is a single-user prototype on a trusted network. The gaps
            below are known and each has an obvious next step. None of them is
            hidden by the architecture: authorization, for example, has exactly
            one place to go, because every effect already passes through a tool.
            """
        ),
        records("Before Production"),
    ),
)
