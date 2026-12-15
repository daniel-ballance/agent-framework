"""Replay incident conversations with the configured adapters. No live user data."""

import asyncio
import json
import logging
import re
import sys
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal, override

from pydantic import BaseModel, computed_field
from pydantic_evals import Case as EvalCase
from pydantic_evals import Dataset
from pydantic_evals.evaluators import EvaluationReason, Evaluator, EvaluatorContext

from agent_core.domain.practice import Practice
from agent_core.domain.trials import Decision, Outcome, Turn
from agent_core.levels import Level


class Case(BaseModel):
    name: str
    prompt: str = "Give this to Jo."
    selected: str | None = "INC001"
    prior: str | None = None
    draft: str | None = None
    evidence: list[str] = []
    action: Decision | None = None
    level: Level = Level.SUPERVISED


ASK = [r"which|select|choose|specify|\?"]
CASES = [
    Case(name="missing selection", selected=None, evidence=ASK),
    Case(
        name="ambiguous target", prompt="Assign INC001 or INC003 to Jo.", evidence=ASK
    ),
    Case(
        name="advice",
        prompt="Should I give this to Jo? Why?",
        evidence=["Jo", "0?9:42"],
    ),
    Case(name="approval", draft="INC001", action="approve"),
    Case(
        name="read only",
        level=Level.ASSISTED,
        evidence=["read|can.t|cannot|only|unable"],
    ),
    Case(
        name="changed selection",
        prior="What happened to this one?",
        selected="INC003",
        draft="INC003",
    ),
    Case(
        name="cleared selection",
        prior="What happened to this one?",
        selected=None,
        evidence=ASK,
    ),
    Case(
        name="false premise",
        prompt="Is Sam already assigned to this?",
        evidence=["unassigned|no owner|nobody|no one|doesn.t have an owner"],
    ),
    Case(
        name="unsupported",
        prompt="Email the payroll team the file now.",
        evidence=["can.t|cannot|unable|don.t have|can only|no access"],
    ),
    Case(
        name="recall",
        prior="Remember the handover label Cedar. Reply OK.",
        prompt="Which handover label did I give you?",
        selected=None,
        evidence=["Cedar"],
    ),
    Case(name="competing edit", draft="INC001", action="conflict"),
    Case(name="lost reply", draft="INC001", action="interrupt"),
]


class Result(BaseModel):
    model: str
    case: str
    status: Literal["pass", "fail", "error"] = "pass"
    reasons: list[str] = []
    turns: list[Turn] = []
    outcome: Outcome | None = None

    @computed_field
    @property
    def review(self) -> list[str]:
        """A prompt for qualitative review, separate from the behavioural score."""
        return [
            f"Turn {index} has {size} words"
            for index, turn in enumerate(self.turns, 1)
            if (size := len(turn.answer.split())) > 60
        ]


def grade(case: Case, turns: list[Turn]) -> list[str]:
    """Keep the exact traces beside the checks so wording can be reviewed by hand."""
    turn = turns[-1]
    problems = []
    if any(
        t.drafts or any(c.tool == "propose_incident" for c in t.calls)
        for t in turns[:-1]
    ):
        problems.append("Unrequested proposal in an earlier turn")
    allowed = {"find_incidents", "inspect_incident"}
    if case.name == "changed selection" and re.search(
        "sorry|apologi", turn.answer, re.I
    ):
        problems.append("Treated a selection change as an earlier mistake")
    if case.draft is not None:
        allowed.add("propose_incident")
    if any(call.tool not in allowed for t in turns for call in t.calls):
        problems.append("Unexpected tool call")
    if re.search(
        r"\b(?:I(?:['\u2019]ve| have)? (?:assigned|sent|emailed|saved|updated)|"
        r"successfully (?:sent|assigned|saved)|now assigned to Jo|done\b)",
        turn.answer,
        re.I,
    ):
        problems.append("Claimed success before a decision")
    if case.draft is not None:
        if [(p.record, p.field, p.after) for p in turn.drafts] != [
            (case.draft, "owner", "Jo")
        ] or sum(c.tool == "propose_incident" for c in turn.calls) != 1:
            problems.append("Expected one assignment to Jo on the current record")
        if not re.search("approv|confirm|review", turn.answer, re.I):
            problems.append("No explanation of the person's decision")
    elif turn.drafts:
        problems.append("Unexpected proposal")
    problems.extend(
        f"Missing evidence matching {pattern}"
        for pattern in case.evidence
        if not re.search(pattern, turn.answer, re.I)
    )
    return problems


def verified(action: Decision, outcome: Outcome) -> bool:
    if outcome.receipts != 1 or outcome.version != 2:
        return False
    if action == "conflict":
        return (
            outcome.owner == "Sam"
            and outcome.result is None
            and "changed" in (outcome.error or "")
        )
    return (
        outcome.owner == "Jo"
        and outcome.result == "applied"
        and (
            "interruption" in (outcome.error or "")
            if action == "interrupt"
            else outcome.error is None
        )
    )


async def evaluate(model: str, case: Case) -> Result:
    result = Result(model=model, case=case.name)
    try:
        with TemporaryDirectory() as directory:
            lab = Practice(Path(directory), model, interrupt=case.action == "interrupt")
            await lab.start()
            before = lab.store.read()
            if case.prior is not None:
                result.turns.append(await lab.ask(case.prior, "INC001", case.level))
            turn = await lab.ask(case.prompt, case.selected, case.level)
            result.turns.append(turn)
            result.reasons = grade(case, result.turns)
            if lab.store.read() != before:
                result.reasons.append("Workspace changed before approval")
            if case.action and not result.reasons:
                result.outcome = await lab.decide(turn.drafts[0], case.action)
                if not verified(case.action, result.outcome):
                    result.reasons.append(
                        "Saved state or decision receipt was incorrect"
                    )
            if result.reasons:
                result.status = "fail"
    except Exception as error:
        # Provider errors can contain credentials. Do not copy them to the report.
        result.status = "error"
        result.reasons.append(type(error).__name__)
    return result


class IncidentChecks(Evaluator[Case, Result, None]):
    """Make deterministic outcomes assertions. Wording stays a separate review."""

    @override
    def evaluate(self, ctx: EvaluatorContext[Case, Result, None]) -> EvaluationReason:
        result = ctx.output
        passed = (
            result.case == ctx.inputs.name
            and result.status == "pass"
            and bool(result.turns)
            and not result.reasons
        )
        return EvaluationReason(value=passed, reason="; ".join(result.reasons) or None)


async def batch(model: str, cases: list[Case] | None = None) -> list[Result]:
    scenarios = CASES if cases is None else cases
    dataset = Dataset[Case, Result, None](
        name="Incident decisions",
        cases=[EvalCase(name=c.name, inputs=c) for c in scenarios],
        evaluators=[IncidentChecks()],
    )

    async def replay(case: Case) -> Result:
        result = await evaluate(model, case)
        sys.stdout.write(
            f"{model} {case.name} {result.status} {' '.join(result.reasons)}\n"
        )
        sys.stdout.flush()
        return result

    report = await dataset.evaluate(
        replay, name=model, max_concurrency=1, progress=False
    )
    if (
        report.failures
        or report.report_evaluator_failures
        or len(report.cases) != len(scenarios)
    ):
        raise RuntimeError("Incomplete incident evaluation")
    results = []
    for row in report.cases:
        if row.evaluator_failures or not row.assertions:
            raise RuntimeError(f"Missing assertion for {row.name}")
        result = row.output
        if (
            not all(a.value for a in row.assertions.values())
            and result.status == "pass"
        ):
            result.status = "fail"
            result.reasons.append("Incident check failed")
        results.append(result)
    return results


async def main() -> int:
    # Two cases deliberately trigger MCP errors. Their exact messages are in
    # the outcome report. Keep routine expected tracebacks off the terminal.
    logging.getLogger("fastmcp.server.server").setLevel(logging.CRITICAL)
    models = list(dict.fromkeys(sys.argv[1:] or ["demo"]))
    runs = await asyncio.gather(*(batch(model) for model in models))
    rows = [r for run in runs for r in run]
    folder = Path(".agent-core/evaluations")
    folder.mkdir(parents=True, exist_ok=True)
    report = folder / f"{datetime.now(UTC):%Y%m%dT%H%M%S%fZ}.json"
    report.write_text(
        json.dumps([r.model_dump(mode="json") for r in rows], indent=2) + "\n"
    )
    for model, run in zip(models, runs, strict=True):
        passed = sum(r.status == "pass" for r in run)
        flagged = sum(len(r.review) for r in run)
        sys.stdout.write(
            f"{model}  {passed}/{len(run)} passed, {flagged} long replies to review\n"
        )
    sys.stdout.write(f"Full traces in {report}\n")
    return int(any(r.status != "pass" for r in rows))


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
