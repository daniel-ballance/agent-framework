"""A task, a comparison and a developer exercise using the same purchasing data."""

from agent_core.definitions import Block
from agent_core.domain.pages.blocks import note, page, workbench
from agent_core.domain.prose import excerpt

PROCUREMENT = workbench(
    "Procurement",
    page("Try it", Block(component="Procurement")),
    page(
        "Compare approaches",
        note("""
    ## What would you hand over?

    Today is 1 April 2027. Find contracts whose notice deadline falls in the
    next 30 days. Start with Aster Hosting. The renewal is in May, but waiting
    until May would miss the deadline.

    **Inline help** explains a single date. **Prepare request** uses the
    evidence next to it. You can also ask the assistant for a draft. Compare
    the supplier, cost and decision date. Discard drafts to repeat the task.

    **Review together** stops after gathering the evidence. Choose which
    requests to prepare, then review them before sending. **Investigate**
    runs in the background while you work elsewhere. **Exceptions only**
    brings back just the cases that need a judgement call. Look for the
    missing owner and the purchase that needs Finance.

    ### What survived?

    In the exercise controls, interrupt a batch of at least two requests.
    Check receipts before retrying. Which requests have a number? The system
    accepts each contract version once. A number means it is waiting for
    approval. The supplier has received no renewal.
    """),
    ),
    page(
        "Build the adapter",
        note(
            """
    ## You inherited a purchasing application

    Give its buyers an assistant without changing the service. Run
    `make workshop` for a starter and acceptance checks. Work through
    `docs/procurement.md` and compare your answer with `make workshop-reference`.

    **Read.** The connector pages through Purchasing over loopback. Its
    reader can explain a contract but cannot send a request.

    **Decide.** This is the rule both the assistant and the page use.
    """,
            excerpt(
                "src/agent_core/domain/renewals.py", "def prepare(", "needs a decision"
            ),
            """
    **Act.** A person checks the drafts. Purchasing validates permission
    and version again. Check the wire log and change the price in the other
    system before sending. The old price should never receive a new receipt.
    """,
        ),
    ),
)
BEHAVIOUR = workbench(
    "Agent behaviour lab", page("Replay", Block(component="Behaviour"))
)
