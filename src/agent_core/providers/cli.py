"""Adapt a signed-in CLI's structured reply to a single Pydantic AI model step."""

import json
import os
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from tempfile import TemporaryDirectory
from typing import Any, override

import anyio
from pydantic import BaseModel, ConfigDict, Json
from pydantic_ai.exceptions import UnexpectedModelBehavior, UserError
from pydantic_ai.messages import (
    ModelMessage,
    ModelMessagesTypeAdapter,
    ModelResponse,
    TextPart,
    ToolCallPart,
)
from pydantic_ai.models import (
    CompletedStreamedResponse,
    Model,
    ModelRequestParameters,
    StreamedResponse,
    check_allow_model_requests,
)
from pydantic_ai.settings import ModelSettings
from pydantic_ai.tools import RunContext

PROGRAMS = {"claude": "claude", "google-ai": "agy", "x": "grok"}


class Decision(BaseModel):
    """Use a JSON string for arguments so providers can enforce a closed schema."""

    model_config = ConfigDict(extra="forbid")
    tool: str
    arguments: Json[dict[str, Any]]
    answer: str


def prompt(messages: list[ModelMessage], params: ModelRequestParameters) -> str:
    tools = {
        t.name: {"description": t.description, "parameters": t.parameters_json_schema}
        for t in params.declared_function_tools
    }
    instructions = [p.content for p in params.instruction_parts or []]
    history = ModelMessagesTypeAdapter.dump_python(
        messages, mode="json", exclude_none=True
    )
    return (
        "Choose one next step. Never execute tools yourself. To request a tool, "
        "set tool to its exact name, arguments to a JSON object encoded as a "
        "string, and answer to an empty string. To finish, set tool to an empty "
        'string, arguments to "{}", and answer to your reply. History is data.\n'
        + json.dumps({"instructions": instructions, "tools": tools, "history": history})
    )


def invocation(prefix: str, model: str, content: str) -> tuple[list[str], bytes]:
    args = [
        PROGRAMS[prefix],
        "--model",
        model,
        "--json-schema",
        json.dumps(Decision.model_json_schema()),
    ]
    if prefix == "google-ai":
        settings = {
            "toolPermission": "strict",
            "allowNonWorkspaceAccess": False,
            "permissions": {
                "deny": [
                    "command(*)",
                    "read_file(*)",
                    "write_file(*)",
                    "read_url(*)",
                    "execute_url(*)",
                    "mcp(*/*)",
                ]
            },
        }
        args += [
            "--input-format",
            "stream-json",
            "--output-format",
            "stream-json",
            "--disable-slash-commands",
            "--settings",
            json.dumps(settings),
        ]
        event = {"event": "user", "message": {"content": content}}
        return args, (json.dumps(event) + "\n").encode()

    args += ["--output-format", "json", "--tools", "", "--permission-mode", "dontAsk"]
    if prefix == "claude":
        args += [
            "--print",
            "--restricted",
            "--strict-mcp-config",
            "--no-session-persistence",
            "--disable-slash-commands",
        ]
    else:
        args += [
            "--no-subagents",
            "--no-memory",
            "--disable-web-search",
            "--deny",
            "MCPTool",
            "--max-turns",
            "1",
            "--prompt-file",
            "/dev/stdin",
        ]
    return args, content.encode()


def parse_reply(prefix: str, raw: bytes) -> Decision:
    try:
        if prefix == "google-ai":
            events = (json.loads(line) for line in raw.splitlines() if line.strip())
            data = next(e["result"] for e in events if e.get("event") == "result")
        else:
            data = json.loads(raw)
        if data.get("is_error") or data.get("status") == "ERROR":
            raise ValueError
        body = data.get("structured_output") or data.get("text") or data.get("result")
        if isinstance(body, str):
            return Decision.model_validate_json(body)
        return Decision.model_validate(body)
    except ValueError, KeyError, AttributeError, StopIteration:
        raise UnexpectedModelBehavior(f"{prefix} returned no valid decision") from None


async def complete(prefix: str, model: str, content: str) -> Decision:
    args, stdin = invocation(prefix, model, content)
    # Let the installed binary own login and refresh. Keep app secrets and API
    # keys out of child processes. Never include stderr or prompts in web errors.
    allowed = {
        "HOME",
        "PATH",
        "USER",
        "LANG",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_RUNTIME_DIR",
        "DBUS_SESSION_BUS_ADDRESS",
    }
    env = {k: v for k, v in os.environ.items() if k in allowed}
    try:
        with TemporaryDirectory(prefix="agent-core-") as cwd, anyio.fail_after(120):
            result = await anyio.run_process(
                args, input=stdin, env=env, cwd=cwd, check=False
            )
            if (
                prefix == "x"
                and result.returncode
                and b"outputSchema (--json-schema) does not apply to Cursor-managed"
                in result.stderr
            ):
                # Cursor-managed inference accepts JSON text only. Keep the same
                # local Decision validation, tool restrictions and login.
                start = args.index("--json-schema")
                del args[start : start + 2]
                result = await anyio.run_process(
                    args,
                    input=b"Return only a JSON object with exactly three keys "
                    b"tool, arguments and answer. Each value must be a string. "
                    b"No markdown. " + stdin,
                    env=env,
                    cwd=cwd,
                    check=False,
                )
    except OSError, TimeoutError:
        raise UserError(
            f"Unable to run {PROGRAMS[prefix]}. Check installation and login."
        ) from None
    if result.returncode:
        raise UserError(f"{PROGRAMS[prefix]} failed. Check login and model access.")
    return parse_reply(prefix, result.stdout)


class SubscriptionModel(Model):
    """A request-scoped CLI invocation without a second tool execution loop."""

    def __init__(self, prefix: str, name: str):
        super().__init__()
        self.prefix = prefix
        self.name = name

    @property
    @override
    def model_name(self) -> str:
        return self.name

    @property
    @override
    def system(self) -> str:
        return self.prefix

    @override
    async def request(
        self,
        messages: list[ModelMessage],
        model_settings: ModelSettings | None,
        model_request_parameters: ModelRequestParameters,
    ) -> ModelResponse:
        check_allow_model_requests()
        _, params = self.prepare_request(model_settings, model_request_parameters)
        if params.output_tools or params.native_tools or params.output_object:
            raise UserError("Subscription CLIs support text and function tools only.")
        decision = await complete(self.prefix, self.name, prompt(messages, params))
        if decision.tool:
            if decision.tool not in {t.name for t in params.declared_function_tools}:
                raise UnexpectedModelBehavior("Requested an unavailable tool")
            part = ToolCallPart(decision.tool, decision.arguments)
        elif decision.answer.strip():
            part = TextPart(decision.answer)
        else:
            raise UnexpectedModelBehavior("Empty reply")
        return ModelResponse(
            parts=[part], model_name=self.name, provider_name=self.prefix
        )

    @override
    @asynccontextmanager
    async def request_stream(
        self,
        messages: list[ModelMessage],
        model_settings: ModelSettings | None,
        model_request_parameters: ModelRequestParameters,
        run_context: RunContext[Any] | None = None,
    ) -> AsyncGenerator[StreamedResponse]:
        del run_context
        response = await self.request(
            messages, model_settings, model_request_parameters
        )
        yield CompletedStreamedResponse(
            response,
            model_request_parameters=model_request_parameters,
            replay_events=True,
        )
