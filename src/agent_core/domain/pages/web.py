"""Web & Proof: where state lives, what the platform provides, how it is verified."""

from agent_core.domain.pages.blocks import bet, note, page, records, workbench
from agent_core.domain.prose import excerpt

STATE = workbench(
    "State Boundaries",
    page(
        "The Bet",
        bet("Shared truth on the server"),
        note(
            """
            ## One question decides where state goes

            **Who needs this information?** Records and saved views belong to
            the shared workspace. The server remembers the page for each tab
            so the assistant can follow you without moving another tab.
            The practice queue sends its selection with your next question.

            React holds no copy of shared state beyond the latest snapshot.
            A write sends the revision from that snapshot and replaces it with
            the answer:
            """,
            excerpt(
                "agent-web/src/useWorkspace.ts",
                "writing.current = call(name",
                "const next = await writing.current;",
            ),
        ),
        records("Client & Shared State"),
    ),
    page(
        "In-Place Editing",
        note(
            """
            ## Editing happens on the page

            There is no builder screen. **Edit** puts controls on the live
            blocks, and each change is saved as it is made.

            - **No dialogs to create.** New workbench, Duplicate to edit and
            Import each call `save_group` once with a unique name and land in
            edit mode, with Undo offered.
            - **Edits are queued.** Each save waits for the previous one and
            uses the revision it returned, so renaming a page and immediately
            adding another applies both, in order.
            - **Undo is local and short-lived.** It reverses the last removal,
            archive or duplicate, and expires when the next edit saves.

            The agent can make every one of these edits with the same tool,
            which is why edit mode never needs to know whether a change came
            from a person.

            > **Try it:** choose **Duplicate to edit** here, rename the copy,
            move a block and undo a removal.
            """
        ),
    ),
)

PLATFORM = workbench(
    "Web Platform",
    page(
        "Native First",
        note(
            """
            ## The browser already ships most of a component library

            Dialogs, disclosure, focus containment and responsive tables are
            native features now. Using them directly keeps the bundle small
            and the behaviour standard, at the price of writing the CSS.

            Tables are the clearest case. The same Records block appears on a
            wide page and in a narrow preview card in the chat, so it cannot
            use viewport breakpoints. It asks how wide **its own container** is:
            """,
            excerpt(
                "agent-web/src/styles/catalog.css",
                "@container (width < 21rem) {",
                "color: var(--muted);",
            ),
            """
            > **Honest limit:** tests run in jsdom, which has no layout and
            skips colour contrast. Automated checks cover roles, names and
            focus; how it looks is still reviewed by eye.
            """,
        ),
        records("Web Platform Primitives"),
    ),
)

TESTING = workbench(
    "Testing & Evals",
    page(
        "The Bet",
        bet("Deterministic proof first"),
        note(
            """
            ## The parity test is the thesis as code

            Each case is one tool call. It runs once through a direct MCP
            client and once through the real agent loop driven by a scripted
            model. Both workspaces must come out identical, and the activity
            log must name a different actor.
            """,
            excerpt(
                "tests/test_parity.py",
                "async with Client(create_server(human, True)) as client:",
                "await agent.run(",
            ),
            """
            The contract test works the same way in the other direction:
            Vitest runs Python to produce a real snapshot, parses it with the
            client's Zod schemas and renders it with the real catalog.
            """,
        ),
        records("Verification Toolchain"),
    ),
    page(
        "Scenarios",
        note(
            """
            ## A third live form

            This table is editable through `update_eval_scenario`. It is here
            to show that a second and third form cost nothing in the browser:
            the dialog below was built from that tool's schema too.

            > **Try it:** choose **Update scenario** on EVAL-01, or ask the
            Agent to “move EVAL-01 to Verified and keep its runner”.
            """
        ),
        records("Testing & Evals"),
    ),
    page(
        "Test the assistant",
        note(
            """
            ## What counts as a good answer?

            Open **Incident lab → Experiments → Memory**. Switch from payroll to
            invoices between questions. Which record does “this” refer to?
            Now clear the selection. A useful assistant asks which record you
            mean, even though it remembers the conversation.

            **Try the same test on a model.** Run `make evaluate` for a local
            rehearsal. Set `MODELS` to a signed-in provider to try the same
            twelve cases with live replies. The cases use fictional data and a
            new database each time. The two cases below differ by one selection.
            """,
            excerpt(
                "src/agent_core/evaluation.py",
                'name="changed selection",',
                "evidence=ASK,",
            ),
            """
            **Read the answer as well as the score.** The tool call can name
            the right record while the answer makes someone doubt their choice.
            Each report includes the replies, the actual calls and the saved
            result. Review long replies for explanations the card already gives.

            **Watch a first attempt.** Run `make rehearse` for five automated
            browser paths. For a person, start a separate study session. After
            they finish, compare what they believed was saved with the owner
            and filters in `make study-report`. See `docs/evaluation.md` for
            the task and questions.
            """,
        ),
    ),
)
