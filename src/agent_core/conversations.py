"""Durable conversation controls shared by the browser and the agent."""

from datetime import datetime
from typing import Any, Literal
from uuid import uuid4

from fastmcp import FastMCP
from pydantic import BaseModel
from pydantic_ai import AgentRunResult
from pydantic_ai.conversation import Conversation
from pydantic_ai.conversation_store import ConversationRecord, ConversationStore
from pydantic_ai.messages import UserPromptPart
from pydantic_ai.ui.ag_ui import AGUIAdapter

from agent_core.surface import Preview, Snapshot, preview, snapshot
from agent_core.workbench import Platform, Store, Workspace


class Thread(BaseModel):
    id: str
    title: str
    mode: Literal["Chat", "Console"]
    updated: datetime
    source: str | None


class Directory(BaseModel):
    conversations: list[Thread]


class History(BaseModel):
    title: str
    version: str | None
    messages: list[dict[str, Any]] | None
    changes: dict[str, Preview] = {}


def describe(record: ConversationRecord) -> Thread:
    return Thread(
        id=record.conversation_id,
        mode="Console" if record.conversation_id.startswith("console") else "Chat",
        title=record.title or "Untitled conversation",
        updated=record.updated_at,
        source=record.forked_from,
    )


async def title_turn(history: ConversationStore, result: AgentRunResult[Any]) -> None:
    """Use the first prompt as the title, without spending another model call."""
    record = await history.read_record(result.conversation_id)
    if record is None or record.title is not None:
        return
    for message in result.all_messages():
        for part in message.parts:
            if isinstance(part, UserPromptPart) and isinstance(part.content, str):
                await history.update(
                    result.conversation_id, title=" ".join(part.content.split())[:100]
                )
                return


async def resume_or_create(
    store: Store, history: ConversationStore, revision: int, thread_id: str | None
) -> Workspace:
    record = await history.read_record(thread_id) if thread_id is not None else None
    if thread_id is not None and record is None:
        raise ValueError("Unknown conversation")

    chat_id = thread_id or f"chat-{uuid4()}"
    if thread_id is None:
        # Forward can reopen a new chat before its first message is sent.
        await history.save(Conversation(conversation_id=chat_id))

    def apply(ws: Workspace) -> str:
        if record is not None and describe(record).mode == "Console":
            if ws.active is None:
                ws.navigate(ws.last_group, ws.last_page)
            ws.console_id = record.conversation_id
            return "Resumed Console conversation"
        ws.navigate(None, 0)
        ws.chat_id = chat_id
        return "Opened Chat" if thread_id is not None else "Started Chat"

    try:
        state = store.transact(revision, apply)
    except Exception:
        if thread_id is None:
            await history.delete(chat_id)
        raise
    return state


def register_conversations(
    server: FastMCP,
    store: Store,
    history: ConversationStore,
    enabled: bool,
    label: str | None,
) -> None:
    register_history(server, history)

    @server.tool
    async def open_conversation(
        revision: int, thread_id: str | None = None
    ) -> Snapshot:
        """Start an ad hoc Chat, or resume a stored Chat or Console by ID."""
        state = await resume_or_create(store, history, revision, thread_id)
        return snapshot(state, enabled, label)

    @server.tool
    def restart_console(revision: int) -> Snapshot:
        """Begin a fresh Console conversation. Preserve the previous history."""

        def apply(ws: Workspace) -> str:
            if ws.active is None:
                raise ValueError("Open a console page first")
            ws.console_id = f"console-{uuid4()}"
            return "Restarted Console conversation"

        return snapshot(store.transact(revision, apply), enabled, label)

    @server.tool
    async def fork_conversation(revision: int) -> Snapshot:
        """Branch the current Console history into an independent ad hoc Chat."""
        current = store.read()
        if current.active is None or current.revision != revision:
            raise ValueError("Open the latest console view before forking")
        source = await history.read_record(current.console_id)
        if source is None or source.head_id is None:
            raise ValueError("Send a message before forking")
        fork = await history.fork(
            current.console_id, new_conversation_id=f"chat-{uuid4()}"
        )

        def apply(ws: Workspace) -> str:
            ws.navigate(None, 0)
            ws.chat_id = fork.conversation_id
            return "Forked Console into Chat"

        try:
            await history.update(
                fork.conversation_id, title=source.title, metadata=source.metadata
            )
            state = store.transact(revision, apply)
        except Exception:
            await history.delete(fork.conversation_id)
            raise
        return snapshot(state, enabled, label)


def register_history(server: FastMCP, history: ConversationStore) -> None:
    @server.tool(annotations={"readOnlyHint": True})
    async def list_conversations() -> Directory:
        """List saved ad hoc chats and console sessions, newest first."""
        records = await history.list_conversations()
        return Directory(
            conversations=[describe(r) for r in records if r.head_id is not None]
        )

    @server.tool
    async def update_preview(
        thread_id: str,
        call_id: str,
        platform: Platform | None = None,
        selected: str | None = None,
        reset: bool = False,
    ) -> Preview:
        """Update a card or reset it to its original tool result."""
        current = await read_history(history, thread_id)
        for message in current.messages or []:
            if message.get("toolCallId") == call_id:
                card = Preview.model_validate_json(message["content"])
                if card.block.component not in ("EndpointTable", "Platforms"):
                    raise ValueError("This component has no filter")
                changed = (
                    card
                    if reset
                    else preview(
                        card.block.model_copy(update={"platform": platform}), selected
                    )
                )
                current.changes.pop(call_id, None)
                if (changed.block.platform or "All", changed.selected) != (
                    card.block.platform or "All",
                    card.selected,
                ):
                    current.changes[call_id] = changed
                else:
                    changed = card
                record = await history.read_record(thread_id)
                await history.update(
                    thread_id,
                    metadata={
                        **(record.metadata or {} if record else {}),
                        "change_id": str(uuid4()),
                        "filters": {
                            key: [value.block.platform, value.selected]
                            for key, value in current.changes.items()
                        },
                    },
                )
                return changed
        raise ValueError("Unknown preview")

    @server.tool(annotations={"readOnlyHint": True})
    async def read_conversation(thread_id: str, version: str | None = None) -> History:
        """Read public messages for a conversation, skipping unchanged versions."""
        return await read_history(history, thread_id, version)


async def read_history(
    history: ConversationStore, thread_id: str, version: str | None = None
) -> History:
    """Load a conversation's public AG-UI messages if its version has changed."""
    record = await history.read_record(thread_id)
    if record is None:
        return History(title="New conversation", version=None, messages=[])
    metadata = record.metadata or {}
    token = record.revision + str(metadata.get("change_id", ""))
    if version == token:
        return History(title=describe(record).title, version=version, messages=None)
    conversation = await history.load(thread_id)
    if conversation is None:
        raise ValueError("Conversation unavailable")
    public = []
    filters = metadata.get("filters", {})
    changes = {}
    calls = set()
    for msg in AGUIAdapter.dump_messages(conversation.messages):
        item = msg.model_dump(mode="json", by_alias=True, exclude_none=True)
        if item["role"] == "assistant":
            inline = [
                t
                for t in item.get("toolCalls", [])
                if t["function"]["name"] == "render_inline"
            ]
            calls.update(t["id"] for t in inline)
            item["toolCalls"] = inline
            if not inline and not item.get("content"):
                continue
        elif item["role"] == "tool":
            if item["toolCallId"] not in calls:
                continue
            if (key := item["toolCallId"]) in filters:
                card = Preview.model_validate_json(item["content"])
                platform, selected = filters[key]
                changes[key] = preview(
                    card.block.model_copy(update={"platform": platform}), selected
                )
        elif item["role"] != "user":
            continue
        public.append(item)
    return History(
        title=describe(record).title,
        version=token,
        messages=public,
        changes={k: changes[k] for k in filters if k in changes},
    )
