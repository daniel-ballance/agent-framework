"""A deterministic local exercise. All data and actions come from actual tools."""

import json
import re
from collections.abc import AsyncIterator, Mapping
from typing import Any

from pydantic_ai.messages import (
    ModelMessage,
    ModelResponse,
    TextPart,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel

from agent_core.agent import latest_turn_context
from agent_core.capabilities import RUN_CODE_TOOL_NAME
from agent_core.domain.incidents import Detail, Query, Selection


def call(name: str, **args: Any) -> dict[int, DeltaToolCall]:
    return {0: DeltaToolCall(name=name, json_args=json.dumps(args))}


def code_call(name: str, **args: Any) -> dict[int, DeltaToolCall]:
    """Invoke a sandboxed MCP tool through Monty `run_code`."""
    params = ", ".join(f"{key}={value!r}" for key, value in args.items())
    return call(RUN_CODE_TOOL_NAME, code=f"await {name}({params})")


def sandbox_has(name: str, info: AgentInfo) -> bool:
    """Whether `name` is declared in the `CodeMode` function catalog."""
    pattern = rf"\b(?:async\s+)?def\s+{re.escape(name)}\("
    if re.search(pattern, str(info.instructions)):
        return True
    return any(
        t.name == RUN_CODE_TOOL_NAME and bool(re.search(pattern, t.description or ""))
        for t in info.function_tools
    )


def is_user_prompt(part: object) -> bool:
    """Distinguish a person's prompt from framework-rendered capability parts."""
    return (
        type(part) is UserPromptPart
        and isinstance(part.content, str)
        and not part.content.startswith(("<system>", "<pyai:context"))
    )


def nested_tool_name(part: ToolReturnPart) -> str:
    """Return the innermost tool name for a `run_code` result, else `part.tool_name`."""
    if part.tool_name == RUN_CODE_TOOL_NAME and isinstance(part.metadata, Mapping):
        calls = part.metadata.get("tool_calls")
        if isinstance(calls, Mapping) and calls:
            last = list(calls.values())[-1]
            if isinstance(last, ToolCallPart):
                return last.tool_name
    return part.tool_name


def answer(detail: Detail, question: str) -> str:
    row = detail.row
    owner = (
        "It has no owner yet." if row.owner == "Unassigned" else f"{row.owner} owns it."
    )
    summary = (
        f"**{row.id} · {row.title}** is {row.status.lower()} "
        f"({row.priority}), due at {row.due}. {owner}"
    )
    if "what did you just do" in question:
        return f"I checked the current record. No changes were saved by me. {summary}"
    if re.search(r"\b(did it work|worked|saved|assigned|verified)\b", question):
        return f"I checked the current record. {summary}"
    if "will happen" in question or "what if" in question:
        return (
            f"Assigning {row.id} changes its owner after you approve. "
            f"The status stays {row.status.lower()} and the deadline stays {row.due}."
        )
    if row.id == "INC001" and re.search(r"\b(who|should|recommend|why)\b", question):
        return (
            f"I'd ask Jo to take {row.id}. Sam's 09:42 note says Jo owns the "
            f"payroll integration. It's due at {row.due}. {owner}"
        )
    if "handover" in question or "hand off" in question:
        summary = "**Handover draft**\n\n" + summary
    if not row.notes:
        return summary
    latest = row.notes[-1]
    author = latest.author.split(" · ")[0]
    return f"{summary}\n\nAt {latest.time}, {author} reported “{latest.text}”"


def requested_change(text: str, question: str) -> tuple[str, str] | None:
    change = None
    owner = re.search(r"\b(jo|sam)\b", question)
    note = re.match(r"(?:add|leave) (?:a )?(?:work )?note[ :]+(.+)", text, re.I | re.S)
    if note:
        change = ("note", str(note[1]))
    elif not question.startswith(
        ("who", "should", "what", "why", "how", "would", "is ", "can i")
    ):
        if owner and re.search(r"\b(give|assign|reassign|hand)\b", question):
            change = ("owner", str(owner[1]).title())
        elif "in progress" in question:
            change = ("status", "In progress")
        elif "resolve" in question:
            change = ("status", "Resolved")
        elif "reopen" in question:
            change = ("status", "Open")
    return change


def tour(
    question: str, tools: set[str], info: AgentInfo, context: str
) -> str | dict[int, DeltaToolCall]:
    if "This is an automatic explanation." in context:
        return "Your action is in Recent activity. Choose Build it to see the call."
    if "render_inline" not in tools:
        return "Practice report. Review the matching rows in Automations."
    layer = next(
        (
            item
            for item in ["Python", "Protocols", "Web", "All"]
            if item.lower() in question
        ),
        None,
    )
    rev = re.search(r"Current workspace view \(revision (\d+)\)", context)
    if (
        layer
        and "filter" in question
        and ("filter_stack" in tools or sandbox_has("filter_stack", info))
        and rev
    ):
        return code_call("filter_stack", layer=layer, revision=int(rev[1]))
    else:
        return call(
            "render_inline",
            block={"component": "Ladder", "dataset": "Four levels"}
            if "level" in question
            else {"component": "StackTable", "layer": layer or "All"},
        )


async def respond(
    messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
    context = latest_turn_context(messages, info.instructions)
    parts = [part for message in messages for part in message.parts]
    index = max(i for i, p in enumerate(parts) if is_user_prompt(p))
    prompt = parts[index]
    assert isinstance(prompt, UserPromptPart)
    text = str(prompt.content).strip()
    question = text.lower()
    tools = {t.name for t in info.function_tools}
    if any(
        isinstance(p, ToolReturnPart) and p.outcome != "success"
        for p in parts[index + 1 :]
    ):
        yield "Check the current values. I couldn't prepare that update."
        return
    results = [p for p in parts[index + 1 :] if isinstance(p, ToolReturnPart)]
    if results:
        result = results[-1]
        name = nested_tool_name(result)
        content = result.content
        if name == "inspect_incident":
            detail = (
                Detail.model_validate_json(content)
                if isinstance(content, str)
                else Detail.model_validate(content)
            )
            yield answer(detail, question)
        elif name == "propose_incident":
            yield "Only you can approve an update."
        elif name == "find_incidents":
            yield "Saved views follow changes to the queue."
        elif name == "filter_stack":
            yield "Filter updated. Choose Build it to compare the calls."
        else:
            yield "This is a local demo. Refresh the card to check for changes."
        return
    if "find_incidents" not in tools:
        yield tour(question, tools, info, context)
        return
    if "handover label" in question:
        labels = [
            match[1]
            for part in parts
            if is_user_prompt(part) and isinstance(part, UserPromptPart)
            if (
                match := re.search(
                    r"remember the handover label (\w+)", str(part.content), re.I
                )
            )
        ]
        yield (
            f"The handover label is {labels[-1]}."
            if labels
            else "I can't find a handover label in our conversation."
        )
        return
    if question.rstrip(".!") in {"do it", "go ahead"}:
        previous = next(
            (p.content for p in reversed(parts[:index]) if isinstance(p, TextPart)), ""
        )
        if previous.startswith("I'd ask Jo to take INC001.") and (
            selected_incident(context).selected == "INC001"
        ):
            question = "give this to jo"
        else:
            yield "Which incident and change should I prepare?"
            return
    yield incident_request(text, question, tools, context)


def selected_incident(context: str) -> Selection:
    match = re.search(r"^Incident selection: (.+)$", context, re.MULTILINE)
    return (
        Selection.model_validate_json(match[1]) if match else Selection(query=Query())
    )


def incident_request(
    text: str, question: str, tools: set[str], context: str
) -> str | dict[int, DeltaToolCall]:
    if "sort this out" in question:
        return "Do you want me to check the cause or prepare an assignment?"
    if "leave payroll alone" in question:
        return "I'll leave payroll unchanged."
    selection = selected_incident(context)
    if re.search(
        r"\b(email|send|call|message|text)\b", question
    ) and not question.startswith(("add ", "leave ")):
        return "I can't send messages or files. I can help draft a handover here."
    explicit = re.findall(r"\binc[0-9]+\b", question)
    if any(c not in {"inc001", "inc002", "inc003", "inc004"} for c in explicit):
        return "I couldn't find that ID. Choose one of the four sample incidents."
    record = explicit[0].upper() if len(explicit) == 1 else selection.selected
    if len(explicit) > 1:
        return "Which one should I use? Choose a single incident."
    if (
        any(
            word in question
            for word in (
                "unassigned",
                "no owner",
                "without an owner",
                "queue",
                "incidents",
                "tickets",
                "show all",
                "p1",
            )
        )
        and not explicit
    ):
        query = Query(
            priority="P1" if "urgent" in question or "p1" in question else None,
            owner="Unassigned"
            if any(
                word in question
                for word in ("unassigned", "no owner", "without an owner")
            )
            else None,
        )
        return call("find_incidents", query=query.model_dump())
    if record is None:
        return "Which incident do you mean? Select a row or include its ID."
    change = requested_change(text, question)
    if change:
        if "propose_incident" in tools:
            return call(
                "propose_incident", record=record, field=change[0], value=change[1]
            )
        else:
            return "I can only read. Use the update form on the incident."
    else:
        return call("inspect_incident", record=record)


async def complete(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    result = await anext(respond(messages, info))
    if isinstance(result, str):
        return ModelResponse(parts=[TextPart(result)])
    tool = result[0]
    assert tool.name is not None
    return ModelResponse(parts=[ToolCallPart(tool.name, tool.json_args)])


def lesson_answer(question: str) -> str:
    if re.search(r"\b(see|know|remember|memory|context|selected)\b", question):
        return (
            "Open Memory and switch from payroll to invoices. Under each answer, "
            "open What the assistant received. The conversation stays the same, "
            "but the selected record changes. Clearing it makes the assistant ask."
        )
    if re.search(
        r"\b(approv\w*|save\w*|assign\w*|permission\w*|change\w*)\b", question
    ):
        return (
            "Only you can approve the assignment. In Approval, compare the saved "
            "owner before and after you decide. The exercise uses a fresh copy. "
            "To update your practice queue, return to Try it."
        )
    if re.search(r"\b(interrupt\w*|lost|repl\w*|retry|twice)\b", question):
        return (
            "A lost reply can hide a successful save. In Lost reply, open "
            "Check the saved result. The console looks up the request ID "
            "before offering a retry."
        )
    if re.search(r"\b(conflict|edit\w*|sam|newer|stale)\b", question):
        return (
            "In Competing edits, Sam takes the job while your draft is open. "
            "The record version changes, so the older draft cannot overwrite it."
        )
    return (
        "I can explain these sample exercises. Try Two ways to ask and compare "
        "the tool names and values. This chat cannot run the exercise or "
        "change your queue."
    )


def guide_model() -> FunctionModel:
    """AG-UI guide for the exercises. Never forwards a prompt to a provider."""

    async def guide(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        del info
        prompt = next(
            p
            for m in reversed(messages)
            for p in reversed(m.parts)
            if is_user_prompt(p) and isinstance(p, UserPromptPart)
        )
        yield lesson_answer(str(prompt.content).lower())

    return FunctionModel(stream_function=guide)


def demo_model() -> FunctionModel:
    return FunctionModel(function=complete, stream_function=respond)
