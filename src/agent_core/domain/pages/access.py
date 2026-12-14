"""An approval exercise and the two lessons it demonstrates."""

from agent_core.definitions import Block
from agent_core.domain.pages.blocks import note, page, records, workbench
from agent_core.domain.prose import excerpt

ACCESS_REVIEW = workbench(
    "Access review",
    page("Try it", Block(component="Access")),
    page(
        "Who decides?",
        note("""
        ## Try it with two windows

        Open **Access review** in two windows. Keep one as **Operator** and
        switch the other to **Manager**. These roles are fictional. You can
        switch hats yourself to see both sides of a decision.

        **1. What can I see?** Try **Employee**. You can check your own access.
        Switch back to **Operator** and compare Maya with a colleague. Look
        for permissions that come from a group and ones granted directly.

        **2. What can I ask for?** With the assistant on, ask what stands out.
        At level 1 it can explain. At levels 2 and 3 an operator can ask it to
        send a request for review. The manager still decides in person. Even
        a manager's assistant cannot approve.

        **3. When does access end?** Request a Friday change. In the other
        window, check the affected systems and approve it. Look in both
        windows before advancing the practice clock. A scheduled change
        leaves access in place until Friday.

        **4. What if something goes wrong?** Try a failure, compare what
        changed with what stayed active, then retry the failed part. Undo
        and read the history. Finally try removing the operator's permission
        while a new request is waiting. Check whether it can still go through.
        """),
    ),
    page(
        "Better answers",
        note("""
        ## Six questions, six different jobs

        Imagine a contractor leaving on Friday. In this example she has
        payroll and repository access. Read across each row. The useful
        answer names what someone can check or decide. The rows illustrate
        different moments in the exercise.
        """),
        records("Better answers"),
    ),
    page(
        "How it works",
        note(
            """
            ## Follow a request

            The page and the assistant both call the same tool. A tab
            supplies a record ID and version. Inside the transaction the
            server checks the current role and reads the latest grants.
            An unrelated edit can go through while you are deciding.
            A changed record needs another look.
            """,
            excerpt(
                "src/agent_core/domain/access_tools.py",
                "def request_access_change(",
                "return console.change(",
            ),
            """
            **The role and the assistant level answer different questions.**
            The role determines what a person can see and do. The level
            limits how much of that work they can delegate. The assistant
            receives only the tools allowed by both.
            """,
            excerpt(
                "src/agent_core/domain/access_tools.py",
                "def access_scope(",
                "return Scope(",
            ),
            """
            A real integration would get identity from a signed-in session
            and verify changes against each connected system. Here the roles,
            directory, failures and Friday clock are simulations in SQLite.
            """,
        ),
    ),
)
