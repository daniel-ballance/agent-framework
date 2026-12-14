"""Local contracts guide. Use the real scoped tools for facts and drafts."""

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
from pydantic_ai.models.function import AgentInfo, FunctionModel

from agent_core.applications import Target
from agent_core.domain.access_demo import Reply
from agent_core.domain.demo import call
from agent_core.domain.investigation import Progress
from agent_core.domain.procurement_tools import Inspection


def summarize(report: Progress) -> str:
    if not report.findings:
        return "No outstanding notice deadlines in the next 30 days."
    due = sorted(report.findings, key=lambda item: item.deadline)
    names = ", ".join(f"{i.contract.supplier} ({i.deadline:%d %b})" for i in due)
    issues = ", ".join(i.contract.supplier for i in due if i.exception is not None)
    return f"{len(due)} notice deadlines in the next 30 days. {names}." + (
        f" Check exceptions for {issues}." if issues else ""
    )


async def respond(
    messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[Reply]:
    match = re.search(r"^Application selection: (.+)$", str(info.instructions), re.M)
    target = Target.model_validate_json(match[1]) if match else None
    parts = [p for m in messages for p in m.parts]
    index = max(i for i, p in enumerate(parts) if isinstance(p, UserPromptPart))
    prompt = parts[index]
    assert isinstance(prompt, UserPromptPart)
    recent = parts[index + 1 :]
    results = [p for p in recent if isinstance(p, ToolReturnPart)]
    if any(isinstance(p, RetryFeedbackPart) for p in recent) or any(
        p.outcome != "success" for p in results
    ):
        yield "I couldn't confirm that. Refresh the contract and check the drafts."
        return
    question = str(prompt.content).strip().lower().rstrip(".!")
    if not results:
        if "which contracts" in question or "upcoming renewals" in question:
            yield call("find_renewals")
        elif not target or target.selected is None:
            yield "Find a supplier and choose a contract first."
        else:
            yield call("inspect_contract", contract=target.selected)
        return
    if results[-1].tool_name == "prepare_renewals":
        yield "I prepared a draft. Review the price and deadline before you send it."
        return
    raw = results[-1].content
    if results[-1].tool_name == "find_renewals":
        report = (
            Progress.model_validate_json(raw)
            if isinstance(raw, str)
            else Progress.model_validate(raw)
        )
        yield summarize(report)
        return
    check = (
        Inspection.model_validate_json(raw)
        if isinstance(raw, str)
        else Inspection.model_validate(raw)
    )
    item = check.item
    row = item.contract
    if (
        re.fullmatch(
            r"(?:please )?(?:prepare|draft) (?:an? )?(?:approval )?request", question
        )
        and item.due
        and item.exception is None
    ):
        if check.draft and check.draft.result != "changed":
            yield "There's already a request here. Check its status before continuing."
        elif "prepare_renewals" in {t.name for t in info.function_tools}:
            yield call(
                "prepare_renewals",
                revision=check.revision,
                versions={row.id: row.version},
            )
        else:
            yield "I can only read. Choose Prepare request on the contract."
        return
    yield (
        f"{row.supplier} costs ${row.annual:,} a year. The notice deadline is "
        f"{item.deadline:%d %b %Y}. {item.evidence} "
        + (item.exception or "Only you can send a request.")
    )


async def complete(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    result = await anext(respond(messages, info))
    if isinstance(result, str):
        return ModelResponse(parts=[TextPart(result)])
    tool = result[0]
    assert tool.name is not None
    return ModelResponse(parts=[ToolCallPart(tool.name, tool.json_args)])


def model() -> FunctionModel:
    return FunctionModel(function=complete, stream_function=respond)
