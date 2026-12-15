"""Deterministic practice assistant. Every factual answer uses a fresh tool result."""

import re
from collections.abc import AsyncIterator

from pydantic_ai.messages import (
    ModelMessage,
    ModelResponse,
    RetryFeedbackPart,
    TextPart,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel

from agent_core.agent import latest_turn_context
from agent_core.applications import Target
from agent_core.domain.access import OPEN, Grant, Request
from agent_core.domain.access_tools import Inspection
from agent_core.domain.demo import (
    code_call,
    is_user_prompt,
    nested_tool_name,
    sandbox_has,
)

type Reply = str | dict[int, DeltaToolCall]


def systems(grants: list[Grant]) -> str:
    return ", ".join(dict.fromkeys(g.system for g in grants))


def outcome(check: Inspection, item: Request | None) -> str:
    grants = check.person.grants
    if not item:
        return f"No request is recorded for {check.person.name}. Access is unchanged."
    removed = [g for g in grants if g.id in item.grants and not g.active]
    active = [g for g in grants if g.id in item.grants and g.active]
    if item.retry_blocked is not None:
        return item.retry_blocked
    if item.status == "partial":
        return (
            f"{item.id} only removed {len(removed)} of {len(item.grants)} items. "
            f"{systems(active)} is still active. A manager can retry it."
        )
    if item.status == "pending":
        return (
            f"{item.id} is waiting for a manager to approve removal of "
            f"{len(item.grants)} items for {check.person.name}. Access is still active."
        )
    if item.status == "scheduled":
        return f"{item.id} is approved for Friday at 17:00. Access is still active."
    return (
        f"{item.id} was {item.status}. I checked the record. "
        f"{len(removed)} of {len(item.grants)} requested items are now removed."
        + (f" Still active — {systems(active)}." if active else "")
    )


def explain(check: Inspection, question: str) -> str:
    row = check.person
    latest = check.requests[-1] if check.requests else None
    active = [g for g in row.grants if g.active]
    flagged = [g for g in active if g.unusual is not None]
    if re.search(
        r"\b(did|worked|status|applied|verified|successful|succeed)\b", question
    ):
        return outcome(check, latest)
    if not active:
        return f"{row.name} has no active access left. " + outcome(check, latest)
    if question.startswith(("why", "how come")):
        if flagged:
            return f"{flagged[0].system} stands out. {flagged[0].unusual}"
        return f"None of {row.name}'s remaining permissions is flagged as unusual."
    if "will" in question or "impact" in question or "happen if" in question:
        if latest and latest.status in OPEN and latest.retry_blocked is None:
            active = [g for g in active if g.id in latest.grants]
        if not active:
            return outcome(check, latest)
        risk = next((g for g in active if g.id == "maya-payroll"), active[0])
        when = "After approval, removal would affect"
        if latest and latest.status == "scheduled":
            when = "On Friday at 17:00, removal will affect"
        elif latest and latest.status == "pending" and latest.timing == "friday":
            when = "If approved, Friday's removal will affect"
        return f"{when} {systems(active)}. Risk of removing access now — {risk.impact}"
    if re.search(r"\b(should|recommend|advice|suggest)\b", question):
        if latest and latest.status in OPEN and latest.retry_blocked is None:
            return outcome(check, latest)
        if row.departure is not None:
            return (
                f"I recommend requesting removal of all {len(active)} active "
                f"permissions for {row.name} on {row.departure}. "
                "Finish the handover first and "
                "check who will approve payroll. No request has been sent."
            )
        return f"{row.name} has no departure date. Check with the manager first."
    departure = f" leaves {row.departure} and" if row.departure is not None else ""
    unusual = " ".join(
        f"{g.system} ({g.via}) lets {row.name.split()[0]} {g.permission.lower()}."
        for g in flagged
    )
    focus = {0: "None stand out.", 1: "One stands out."}.get(
        len(flagged), f"{len(flagged)} stand out."
    )
    summary = f"{row.name}{departure} has {len(active)} active permissions."
    return f"{summary} {focus} {unusual}".strip()


def decide(check: Inspection, question: str, previous: str, can_request: bool) -> Reply:
    row = check.person
    active = [g for g in row.grants if g.active]
    if "leave payroll alone" in question:
        return "I'll leave payroll alone. I haven't sent a new request."
    if "other person" in question or "sort this out" in question:
        return f"Which permissions for {row.name} do you mean, and when?"
    if "why can" in question and "do that" in question:
        return "A manager must approve in person so someone checks the impact first."
    if re.match(r"(approve|undo|reject|retry|switch|advance|reset|cancel)\b", question):
        return "A person has to do that in Access review. I can check the result."
    if question in {"do it", "go ahead", "yes, do it"}:
        if not (
            previous.startswith("I recommend requesting removal")
            and f"all {len(active)} active permissions for {row.name} on Friday."
            in previous
        ):
            return "Which permissions should I request for removal, and when?"
        question = "request removal of all access on friday"
    if not re.match(r"(?:please )?(request|remove|revoke|send|submit)\b", question):
        return explain(check, question)
    if not can_request:
        if not check.operator_enabled:
            return "The operator is suspended. A manager must restore permission first."
        return "I can only read here. An operator can send a request to a manager."
    if not active or (
        check.requests
        and check.requests[-1].status in OPEN
        and check.requests[-1].retry_blocked is None
    ):
        return outcome(check, check.requests[-1] if check.requests else None)
    if not re.fullmatch(
        r"(?:please )?(?:request removal of|remove|revoke) all (?:access|permissions)"
        r"(?: for " + re.escape(row.name.lower()) + r")? (?:on )?(friday|now)",
        question,
    ):
        return (
            f"Check the selection for {row.name}. Choose specific items on the page "
            "or ask me to request removal of all access on Friday."
        )
    return code_call(
        "request_access_change",
        revision=check.revision,
        person=row.id,
        grants=[g.id for g in active],
        version=row.version,
        timing="now" if question.endswith("now") else "friday",
    )


async def respond(
    messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[Reply]:
    context = latest_turn_context(messages, info.instructions)
    match = re.search(r"^Application selection: (.+)$", context, re.MULTILINE)
    target = Target.model_validate_json(match[1]) if match else None
    if not target or target.selected is None:
        yield "Choose a person so I know whose access to check."
        return
    parts = [p for m in messages for p in m.parts]
    index = max(i for i, p in enumerate(parts) if is_user_prompt(p))
    prompt = parts[index]
    assert isinstance(prompt, UserPromptPart)
    question = str(prompt.content).lower().strip().rstrip(".!")
    previous = next(
        (p.content for p in reversed(parts[:index]) if isinstance(p, TextPart)), ""
    )
    recent = parts[index + 1 :]
    results = [p for p in recent if isinstance(p, ToolReturnPart)]
    if any(isinstance(p, RetryFeedbackPart) for p in recent) or any(
        p.outcome != "success" for p in results
    ):
        yield "I couldn't verify the change. Check the latest access and requests."
        return
    if not results or nested_tool_name(results[-1]) == "request_access_change":
        yield code_call("inspect_access", person=target.selected)
        return
    raw = results[-1].content
    check = (
        Inspection.model_validate_json(raw)
        if isinstance(raw, str)
        else Inspection.model_validate(raw)
    )
    if len(results) > 1:
        yield outcome(check, check.requests[-1] if check.requests else None)
        return
    can_request = "request_access_change" in {
        t.name for t in info.function_tools
    } or sandbox_has("request_access_change", info)
    yield decide(check, question, previous, can_request)


async def complete(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    result = await anext(respond(messages, info))
    if isinstance(result, str):
        return ModelResponse(parts=[TextPart(result)])
    tool = result[0]
    assert tool.name is not None
    return ModelResponse(parts=[ToolCallPart(tool.name, tool.json_args)])


def model() -> FunctionModel:
    return FunctionModel(function=complete, stream_function=respond)
