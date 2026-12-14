"""The four levels of agent involvement, written as a ladder to climb in order.

Each rung says who drives, what building that level forces you to get right,
what this project has in place for it, what you get if you skip it, and what is
still missing here. The enforcement lives in ``agent_core.levels``; this module
is the explanation. ``tests/test_domain.py`` checks that ``unlocks`` matches the
tags on the real tools and that every cited path and bet exists.
"""

from pydantic import BaseModel

ALL_LEVELS = "Four levels"


class Rung(BaseModel):
    number: int
    name: str
    summary: str
    forces: str
    builds: list[str]
    without: str
    # The tools the agent gains at this level.
    unlocks: list[str]
    try_it: str
    gap: str
    proof: list[str]
    # Titles of the bets this level rests on.
    bets: list[str]


class Ladder(BaseModel):
    """What a Ladder block binds to: every rung, or one."""

    rungs: list[Rung]


RUNGS = [
    Rung(
        number=0,
        name="Human driven",
        summary="No model. A person runs an ordinary console in a browser.",
        forces="The product has to be complete before any agent exists. Every "
        "capability is an operation a person can perform, with validation, a "
        "result and a record of who did it.",
        builds=[
            "Every control is a typed tool with a revision check: filter, "
            "select, navigate, edit a row, build a page.",
            "Forms come from tool schemas, so there is one definition of what "
            "an action accepts.",
            "Every call answers with the whole current view, so the page never "
            "guesses what happened.",
        ],
        without="Some things can only be done by asking. The product stops when "
        "the model does, and nothing can be tested without one.",
        unlocks=[],
        try_it="Set AGENT_CORE_LEVEL=0 and restart the API. Every page, form and "
        "editor still works, and the Wire strip only ever says you.",
        gap="One shared workspace and no sign-in. Level 0 here is single-user.",
        proof=[
            "src/agent_core/tools.py",
            "src/agent_core/api.py",
            "tests/test_domain.py",
        ],
        bets=["One tool surface", "Shared truth on the server"],
    ),
    Rung(
        number=1,
        name="Human driven, agent assisted",
        summary="The person drives. The agent reads the console and answers, "
        "and cannot change it.",
        forces="The agent has to follow the person over time, not glimpse the "
        "screen once per question. Without that it is someone in a dark room: "
        "you rearrange the furniture, switch the light on for a second, and "
        "expect good advice.",
        builds=[
            "The current view as data: which page, which filter, which row is "
            "selected.",
            "An activity log of every change, with who made it and when.",
            "A cursor for each thread, so a turn is told what happened since "
            "that thread last spoke.",
            "A context chip that shows the person the same line the agent is given.",
            "Blocks that can wake the agent, so it explains a change as it "
            "happens and still touches nothing.",
        ],
        without="A chatbot beside an app. It answers about a page the person "
        "left five minutes ago.",
        unlocks=[
            "read_console",
            "replay_behaviour",
            "find_renewals",
            "inspect_contract",
            "review_progress",
            "describe_application",
            "run_experiment",
            "render_inline",
            "inspect_access",
            "find_incidents",
            "inspect_incident",
            "list_conversations",
            "read_conversation",
            "list_automations",
        ],
        try_it="Set AGENT_CORE_LEVEL=1. Filter the stack, select a row, open "
        "another page, then ask: What have I been doing since we last spoke?",
        gap="The log records changes to shared state: navigation, filters, "
        "selection, edits. What was only looked at never reaches the agent. "
        "Scrolling, hovering and time on a page are not events. Making them "
        "events is a product and privacy decision.",
        proof=[
            "src/agent_core/agent.py",
            "src/agent_core/workspace.py",
            "tests/test_history.py",
        ],
        bets=["The agent is told what happened", "The server owns the conversation"],
    ),
    Rung(
        number=2,
        name="Agent driven, human supervised",
        summary="The agent operates the console. The person watches, checks "
        "and can take over at any point.",
        forces="Parity. The agent does the same things as the person, the same "
        "way, and nothing else. That is what lets a person check its work and "
        "come to trust it: every agent action is one they could have made and "
        "can reverse with the same control.",
        builds=[
            "One tool surface. A click and an agent call run the same function, "
            "validation and transaction.",
            "One workspace both can see, so an agent's change appears on the "
            "person's page as it happens.",
            "A revision on every write, so neither overwrites a change the "
            "other just made.",
            "The actor on every activity entry, and a wire log that lists both "
            "callers' calls side by side.",
        ],
        without="The agent works through a private API. Things change that the "
        "page cannot show, and the person cannot do or undo them by hand.",
        unlocks=[
            "open_page",
            "browse_contracts",
            "review_contracts",
            "prepare_renewals",
            "decide_renewals",
            "simulate_purchasing",
            "switch_access_role",
            "request_access_change",
            "manage_access",
            "propose_incident",
            "decide_incident",
            "undo_incident",
            "reset_incidents",
            "study_step",
            "filter_stack",
            "select_technology",
            "update_demo_status",
            "update_eval_scenario",
            "update_sync_demo",
            "start_conversation",
            "new_topic",
            "rename_conversation",
            "fork_conversation",
            "update_preview",
            "run_automation_now",
        ],
        try_it="Set AGENT_CORE_LEVEL=2. Ask the agent to filter to Python and "
        "mark the Layer filter demo as Explored. Watch the Wire strip and Recent "
        "activity, then reverse the edit yourself with the same form.",
        gap="The incident lab reserves decisions, undo and reset for people. "
        "Other tour edits are immediate. There is no sign-in or user authorization.",
        proof=[
            "src/agent_core/levels.py",
            "tests/test_parity.py",
            "agent-web/src/WireLog.tsx",
        ],
        bets=["One tool surface", "One file, one revision"],
    ),
    Rung(
        number=3,
        name="Agent driven",
        summary="The agent composes. It builds views in the conversation and "
        "whole workbenches for the task at hand, and is trusted to work "
        "through a request on its own within set limits.",
        forces="A vocabulary the agent can compose with safely, and limits on "
        "what it may do alone. Generated interface is worth trusting only when "
        "it is made of parts a person can inspect, edit and keep.",
        builds=[
            "Pages as data from a closed catalog. Nothing the agent writes can "
            "execute, link out or call a tool it was not given.",
            "Previews in the conversation that become page blocks by value, so "
            "an answer can be kept.",
            "Workbenches that outlive the chat and open in the same editor the "
            "person uses.",
            "Structural limits: ten pages a workbench, twelve blocks a page, "
            "ten model requests a turn.",
        ],
        without="With the three levels under it missing, this is generated "
        "interface nobody can verify, built on state the agent does not "
        "understand.",
        unlocks=[
            "save_group",
            "add_component",
            "archive_group",
            "restore_group",
            "delete_group",
            "save_automation",
            "delete_automation",
        ],
        try_it="This is the default. Open Conversations, start one and ask for "
        "a workbench that compares the protocol bets. Or ask to see the SQLite "
        "bet as a preview, then add it to a page.",
        gap="Working unsupervised is the thinnest part. Automations run the "
        "agent on a schedule with nobody present, but only to read and "
        "report, and a person has to switch each one on. "
        "There are no budgets per person, and an "
        "unattended run that edits is not built: it needs tools that cannot "
        "move the page someone is looking at.",
        proof=[
            "src/agent_core/definitions.py",
            "src/agent_core/surface.py",
            "agent-web/src/PreviewCard.tsx",
        ],
        bets=[
            "Pages are data",
            "The workbench outlives the chat",
            "The clock runs code, not a model",
        ],
    ),
]

LADDERS: dict[str, Ladder] = {
    ALL_LEVELS: Ladder(rungs=RUNGS),
    **{f"Level {rung.number}: {rung.name}": Ladder(rungs=[rung]) for rung in RUNGS},
}
