"""Durable conversation controls shared by the browser and the assistant."""

from datetime import datetime
from typing import Any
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


def is_ongoing(conversation_id: str) -> bool:
    """Identify Ongoing topics, including pre-existing console* sessions."""
    return conversation_id == "ongoing" or conversation_id.startswith(
        ("ongoing-", "console")
    )


class Thread(BaseModel):
    id: str
    title: str
    updated: datetime
    source: str | None


class Directory(BaseModel):
    conversations: list[Thread]


class TopicSummary(BaseModel):
    id: str
    title: str
    updated: datetime
    version: str


class History(BaseModel):
    title: str
    version: str | None
    content_version: str | None = None
    messages: list[dict[str, Any]] | None
    changes: dict[str, Preview] = {}
    earlier: list[TopicSummary] = []
    exists: bool = True


def record_version(record: ConversationRecord) -> str:
    metadata = record.metadata or {}
    return f"{record.revision}:{metadata.get('change_id', '')}"


def describe(record: ConversationRecord) -> Thread:
    fallback = "New conversation" if record.head_id is None else "Untitled conversation"
    return Thread(
        id=record.conversation_id,
        title=record.title or fallback,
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


def register_conversations(
    server: FastMCP,
    store: Store,
    history: ConversationStore,
    enabled: bool,
    label: str | None,
) -> None:
    register_history(server, store, history)

    @server.tool
    async def start_conversation(title: str | None = None) -> Thread:
        """Create a new purpose-driven conversation without changing the active page."""
        chat_id = f"chat-{uuid4()}"
        await history.save(Conversation(conversation_id=chat_id))
        clean = (
            " ".join(title.split())[:100]
            if title is not None and title.strip()
            else None
        )
        if clean is not None:
            record = await history.update(chat_id, title=clean)
        else:
            record = await history.read_record(chat_id)
        if record is None:
            raise ValueError("Conversation unavailable")
        return describe(record)

    @server.tool
    def new_topic(revision: int) -> Snapshot:
        """Start a fresh topic in Ongoing. Earlier topics remain readable."""

        def apply(ws: Workspace) -> str:
            ws.ongoing_id = f"ongoing-{uuid4()}"
            return "Started a new topic"

        return snapshot(store.transact(revision, apply), enabled, label)

    @server.tool
    async def fork_conversation(
        thread_id: str | None = None,
        expected_version: str | None = None,
    ) -> Thread:
        """Fork Ongoing (or a thread) into a purpose-driven conversation in place."""
        current_ongoing = store.read().ongoing_id
        source_id = thread_id or current_ongoing
        if (
            thread_id is not None
            and is_ongoing(thread_id)
            and thread_id != current_ongoing
        ):
            raise ValueError(
                "Ongoing moved to a new topic. "
                "Refresh to see the latest topic before forking."
            )
        source = await history.read_record(source_id)
        if source is None or source.head_id is None:
            raise ValueError("Send a message before forking")
        if expected_version is not None and record_version(source) != expected_version:
            raise ValueError(
                "This conversation changed. "
                "Refresh to see the latest messages before forking."
            )
        fork = await history.fork(
            source_id,
            from_entry=source.head_id,
            new_conversation_id=f"chat-{uuid4()}",
        )
        try:
            updated = await history.update(
                fork.conversation_id, title=source.title, metadata=source.metadata
            )
        except Exception:
            await history.delete(fork.conversation_id)
            raise
        return describe(updated)


def register_history(server: FastMCP, store: Store, history: ConversationStore) -> None:
    @server.tool(annotations={"readOnlyHint": True})
    async def list_conversations() -> Directory:
        """List saved purpose-driven conversations, newest first."""
        records = await history.list_conversations()
        return Directory(
            conversations=[
                describe(r)
                for r in records
                if r.head_id is not None and not is_ongoing(r.conversation_id)
            ]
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
        return await read_history(
            history, thread_id, version, ongoing_id=store.read().ongoing_id
        )


async def earlier_topics(
    history: ConversationStore, thread_id: str, ongoing_id: str | None
) -> list[TopicSummary]:
    if ongoing_id is None or thread_id != ongoing_id:
        return []
    records = await history.list_conversations()
    return [
        TopicSummary(
            id=r.conversation_id,
            title=r.title or "Earlier topic",
            updated=r.updated_at,
            version=record_version(r),
        )
        for r in records
        if r.head_id is not None
        and is_ongoing(r.conversation_id)
        and r.conversation_id != thread_id
    ]


def project_messages(
    conversation: Conversation, filters: dict[str, list[Any]]
) -> tuple[list[dict[str, Any]], dict[str, Preview]]:
    public: list[dict[str, Any]] = []
    changes: dict[str, Preview] = {}
    calls: set[str] = set()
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
    return public, {k: changes[k] for k in filters if k in changes}


async def read_history(
    history: ConversationStore,
    thread_id: str,
    version: str | None = None,
    *,
    ongoing_id: str | None = None,
) -> History:
    """Load a conversation's public AG-UI messages if its version has changed."""
    earlier = await earlier_topics(history, thread_id, ongoing_id)
    earlier_sig = ",".join(f"{t.id}@{t.version}" for t in earlier)
    record = await history.read_record(thread_id)
    if record is None:
        if not is_ongoing(thread_id):
            return History(
                title="New conversation",
                version=None,
                content_version=None,
                messages=[],
                exists=False,
            )
        token = f"empty:{earlier_sig}"
        return History(
            title="Ongoing",
            version=token,
            content_version=None,
            messages=None if version == token else [],
            earlier=earlier,
        )
    metadata = record.metadata or {}
    content_ver = record_version(record)
    token = f"{content_ver}|{earlier_sig}"
    title = (
        "Ongoing"
        if ongoing_id is not None and thread_id == ongoing_id
        else describe(record).title
    )
    if version == token:
        return History(
            title=title,
            version=version,
            content_version=content_ver,
            messages=None,
            earlier=earlier,
        )
    conversation = await history.load(thread_id)
    if conversation is None:
        raise ValueError("Conversation unavailable")
    public, changes = project_messages(conversation, metadata.get("filters", {}))
    return History(
        title=title,
        version=token,
        content_version=content_ver,
        messages=public,
        changes=changes,
        earlier=earlier,
    )
