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

            When you click a button and when you ask an assistant to do the
            same thing, do you get the same result? Fieldwork lets you try both
            and see exactly what happened.

            **Try the incident lab** to help a payroll team meet a deadline.
            Read the work notes, ask for a handover and decide whether to approve
            a change. The example uses fictional records. You can reset it anytime.

            **Try access review** to help a contractor leave on Friday. Find
            unusual permissions, send a request and play the manager who decides.
            Check what stays active if one system fails.

            **Explore the design.** Each page here uses the same tools and page
            format it explains. We call each design decision a **bet**. Read
            what it buys, what it costs and what would change our mind.
            **Four Levels** explains how much the assistant can do.

            > Open **The Stack** and choose a layer. Choose **Build it** to
            see the call in **Wire**. With an assistant at level 2 or 3, ask
            it to filter to the same layer and compare the two calls.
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
            it. The context above the message field changes to match.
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
            agent only gets tools tagged for its level and task. The incident
            lab has two read tools and, from level 2, a proposal tool. Decision,
            undo and reset always belong to the person.

            **Try a different role.** In Access review, switch from operator
            to manager. The level stays the same. The assistant loses the
            ability to send requests, even though you can now approve one.
            This is how a role and the level work together.
            """,
            excerpt(
                "src/agent_core/levels.py",
                "def agent_view(",
                "return view.disable(tags=",
            ),
            """
            The agent is also told its level, so at level 1 it explains what to
            click and does not claim to have clicked it. Choose **Build it** to
            see the level in the header on wider screens. The ladder always marks it.

            > **Honest limit:** one setting for everyone is the simplest dial.
            A real product sets the level for each person, workspace and tool,
            and checks permission again when a person approves a change.
            See **Build on This** for the remaining work.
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

            Start with one job a person already knows how to do. Put sample
            records in `src/agent_core/domain/` and give the person a way to
            complete the job without chat. Then let the assistant read the same
            records and suggest the next step.

            For a new table, register a report and a tool with a form binding.
            **Live Forms** shows how the existing client turns the tool into
            controls. Select the first cell of a row to ask about it.

            For a task that needs a custom review step, follow **Incident lab**.
            Its typed query, record and receipt live in
            `src/agent_core/domain/incidents.py`. The queue is a catalog block.
            `agent-web/src/IncidentCard.tsx` shows how the form and the chat
            share the same approval controls.

            For several roles, follow **Access review**. Look in
            `src/agent_core/domain/scenarios.py` for the workbench, the tools
            each assistant may use and a conversation you can replay with
            `make evaluate-apps`. The role check lives inside the operation.
            Try suspending the operator while a request is waiting.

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
            Register a new renderer here and describe it in the gallery.
            Run `make export-catalog` to give Python the React catalog, then
            `make check-protocols` to verify the tool schemas and surfaces.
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

INCIDENT_LAB = workbench(
    "Incident lab",
    page("Try it", Block(component="Incidents")),
    page(
        "How it works",
        note("""
        ## What did the assistant actually do?

        **1. Point at a record.** Select Payroll export failed. The chat shows
        the incident number it will use for “this”. The browser sends that ID
        and your filters. The server reads the record again. Try clearing the
        selection before asking “How urgent is this?”

        **2. Ask for evidence.** Ask for a handover. The assistant can read the
        same notes you see without opening another page. A result in the chat
        records what it saw at the time.

        **3. Decide who acts.** Ask “Give this to Jo.” At level 1 the assistant
        can only read. At levels 2 and 3 it can propose an assignment. Try Cancel,
        then try again and confirm. Only you can save the change. Undo works
        until another edit changes the record. Notes are permanent in this exercise.

        **4. Keep a question.** Ask for urgent incidents without an owner and
        save the result. Assign one and reopen your saved view. It remembers
        the filter and looks up the rows again.

        Open **Experiments** to try a collision or interrupt a reply. Each
        exercise runs on a fresh copy. In **Memory**, switch from payroll
        to invoices, then clear the selection. Compare what the assistant
        received with what it chose to do.

        Choose **Build it** to inspect the calls in **Wire**. Compare a change
        you start from the form with one the assistant drafts. Both use
        `propose_incident` and `decide_incident`. The tool definitions live in
        `src/agent_core/domain/incident_tools.py`. Open **Four Levels** for the
        full permission model.

        This exercise uses fictional records in one shared workspace. It has
        no sign-in. A production app must check the signed-in user's access
        to each record and action on the server.
    """),
        note(
            """
            ## Follow an assignment into the code

            **The assistant can draft.** The server looks up the record and
            returns a proposed change. Closing chat here leaves the owner alone.
            """,
            excerpt(
                "src/agent_core/domain/incident_tools.py",
                "def propose_incident(",
                "return Review(",
            ),
            """
            **You decide.** The decision tool checks who called it before
            opening the same transaction used for a manual edit.
            """,
            excerpt(
                "src/agent_core/domain/incident_tools.py",
                "def decide_incident(",
                "result = console.change(",
            ),
            """
            **Try a collision.** Leave the proposal open. In a second tab,
            assign the incident to someone else. Return to the first tab.
            The old proposal can no longer overwrite the newer assignment.
            The operation ID also stops a second click from applying it twice.
            """,
            excerpt(
                "src/agent_core/domain/incidents.py",
                "if proposal.operation in self.receipts:",
                "Review its latest details and try again.",
            ),
        ),
    ),
    page("Experiments", Block(component="Experiments")),
)
