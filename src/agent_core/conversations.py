"""Conversation tools, shared by the browser and the agent like every other tool.

Messages are stored by the harness ``ConversationStore``. This module adds what
the product needs on top, kept as per-thread metadata:

``turns``      where the person was when each turn started (location markers)
``last_seq``   the workspace revision the agent has seen (see ``TurnContext``)
``branches``   markers for threads forked from this one
``filters``    filter and selection changes a person made to preview cards
``change_id``  bumped on any metadata change so polling clients notice

There are two kinds of thread. *Ongoing* is the default: it follows the person
around the console, and "New topic" starts a fresh one while earlier topics
stay readable. *Conversations* are named for a purpose and listed in a
directory. Branching copies a thread up to now into a new conversation.
"""

import re
from datetime import datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastmcp import FastMCP
from pydantic import BaseModel, ValidationError
from pydantic_ai import AgentRunResult
from pydantic_ai.conversation import Conversation
from pydantic_ai.conversation_store import ConversationRecord, ConversationStore
from pydantic_ai.messages import UserPromptPart
from pydantic_ai.ui.ag_ui import AGUIAdapter
from pydantic_ai_harness.ask_user import TOOL_NAME as ASK_USER_TOOL_NAME
from pydantic_ai_harness.conversation_store import SqliteConversationStore

from agent_core.applications import active_application
from agent_core.catalog import interactions
from agent_core.console import Console
from agent_core.definitions import Block
from agent_core.domain.stack import Layer
from agent_core.levels import BUILDER, CARD, OBSERVE, OPERATE, Level
from agent_core.protocols import in_place, tagged
from agent_core.surface import Preview, Snapshot, preview
from agent_core.workspace import Store, Workspace


def private_path(store: Store) -> Path:
    """Keep role chats out of normal search, forks, topics and exports."""
    return store.path.with_name(store.path.name + ".private.db")


def is_ongoing(conversation_id: str) -> bool:
    """Whether an id is an Ongoing topic rather than a named conversation.

    ``console`` ids were minted before Ongoing had its own prefix and are
    still present in older databases.
    """
    return conversation_id == "ongoing" or conversation_id.startswith(
        ("ongoing-", "console")
    )


_LEAD_IN = re.compile(
    r"^(?:"
    r"(?:hi|hello|hey)(?:\s+there)?[,!.\s]+|"
    r"(?:please|pls)[,:\s]+|"
    r"(?:can|could|would|will)\s+you\s+(?:please\s+)?|"
    r"(?:help\s+me(?:\s+to)?|i\s+(?:want|need|would\s+like)\s+to)\s+|"
    r"(?:let'?s)\s+"
    r")+",
    re.IGNORECASE,
)
_GENERIC_PROMPTS = {"hi", "hello", "hey", "help", "test", "ping", "thanks", "thank you"}


def clean_title(text: str) -> str:
    return " ".join(text.split())[:100]


def derive_title(prompt: str, location: str | None = None) -> str:
    """Turn a first prompt into a concise title without a model call."""
    first_line = next(
        (line.strip() for line in prompt.splitlines() if line.strip()), ""
    )
    compact = " ".join(first_line.split())
    stripped = _LEAD_IN.sub("", compact).strip(" \t\r\n?!.,;:-")
    if not stripped or stripped.lower() in _GENERIC_PROMPTS:
        if location is not None and location and location != "Conversations":
            return f"{location} check-in"
        return clean_title(compact) or "New conversation"
    first_word = stripped.split()[0]
    if stripped[0].islower() and not any(c.isupper() for c in first_word):
        stripped = stripped[0].upper() + stripped[1:]
    if len(stripped) > 72:
        cut = stripped[:72].rsplit(" ", 1)[0]
        stripped = cut if len(cut) >= 32 else stripped[:72]
    return stripped


class Thread(BaseModel):
    id: str
    title: str
    updated: datetime
    source: str | None
    source_label: str | None = None
    origin_location: str | None = None


class Directory(BaseModel):
    conversations: list[Thread]


class TopicSummary(BaseModel):
    id: str
    title: str
    updated: datetime
    version: str


class TurnMeta(BaseModel):
    automatic: bool = False
    index: int
    location: str


class BranchMarker(BaseModel):
    id: str
    title: str
    after_turn: int


class History(BaseModel):
    title: str
    version: str | None
    content_version: str | None = None
    messages: list[dict[str, Any]] | None
    changes: dict[str, Preview] = {}
    turns: list[TurnMeta] = []
    branches: list[BranchMarker] = []
    source: str | None = None
    source_label: str | None = None
    origin_location: str | None = None
    earlier: list[TopicSummary] = []
    exists: bool = True


def record_version(record: ConversationRecord) -> str:
    metadata = record.metadata or {}
    return f"{record.revision}:{metadata.get('change_id', '')}"


def origin_fields(record: ConversationRecord) -> tuple[str | None, str | None]:
    metadata = record.metadata or {}
    if record.forked_from is None or not record.forked_from:
        return None, None
    raw_label = metadata.get("origin_label")
    label: str = (
        "Ongoing"
        if is_ongoing(record.forked_from)
        else (raw_label if isinstance(raw_label, str) else "Conversation")
    )
    raw_location = metadata.get("origin_location")
    location: str | None = raw_location if isinstance(raw_location, str) else None
    return label, location


def describe(record: ConversationRecord) -> Thread:
    fallback = "New conversation" if record.head_id is None else "Untitled conversation"
    source_label, origin_location = origin_fields(record)
    return Thread(
        id=record.conversation_id,
        title=record.title or fallback,
        updated=record.updated_at,
        source=record.forked_from,
        source_label=source_label,
        origin_location=origin_location,
    )


def user_prompts(messages: list[Any]) -> list[str]:
    return [
        part.content
        for message in messages
        for part in message.parts
        if isinstance(part, UserPromptPart) and isinstance(part.content, str)
    ]


async def record_turn(
    history: ConversationStore,
    store: Store,
    result: AgentRunResult[Any],
    start_location: str,
    draft_title: str | None = None,
    seen_revision: int | None = None,
    automatic: bool = False,
) -> None:
    """Persist per-turn location, activity cursor, and a purposeful first title."""
    record = await history.read_record(result.conversation_id)
    if record is None:
        return
    prompts = user_prompts(result.all_messages())
    turn_index = max(len(prompts) - 1, 0)
    metadata = dict(record.metadata or {})
    turns = [
        t
        for t in metadata.get("turns", [])
        if isinstance(t, dict) and t.get("index") != turn_index
    ]
    turns.append(
        {"index": turn_index, "location": start_location, "automatic": automatic}
    )
    turns.sort(key=lambda t: int(t["index"]))
    metadata["turns"] = turns
    metadata["last_seq"] = (
        seen_revision if seen_revision is not None else store.read().revision
    )
    metadata["change_id"] = str(uuid4())
    title = record.title
    if title is None:
        if automatic:
            title = "Automatic explanation"
        elif draft_title is not None and draft_title.strip():
            title = clean_title(draft_title)
        elif prompts:
            title = derive_title(prompts[0], start_location)
    await history.update(result.conversation_id, title=title, metadata=metadata)


async def rename_thread(
    history: ConversationStore, thread_id: str, title: str
) -> Thread:
    if is_ongoing(thread_id):
        raise ValueError("Ongoing cannot be renamed")
    clean = clean_title(title)
    if not clean:
        raise ValueError("Enter a title for this conversation")
    record = await history.read_record(thread_id)
    if record is None:
        raise ValueError("Conversation unavailable")
    updated = await history.update(
        thread_id,
        title=clean,
        metadata={**(record.metadata or {}), "change_id": str(uuid4())},
    )
    if record.forked_from is not None and record.forked_from:
        source = await history.read_record(record.forked_from)
        if (
            source is not None
            and source.metadata is not None
            and source.metadata.get("branches")
        ):
            branches = [
                {**b, "title": clean}
                if isinstance(b, dict) and b.get("id") == thread_id
                else b
                for b in source.metadata["branches"]
            ]
            await history.update(
                record.forked_from,
                metadata={
                    **source.metadata,
                    "branches": branches,
                    "change_id": str(uuid4()),
                },
            )
    return describe(updated)


async def branch_thread(
    store: Store,
    history: ConversationStore,
    thread_id: str | None,
    expected_version: str | None,
    title: str | None,
) -> Thread:
    ws = store.read()
    current_ongoing = ws.ongoing_id
    source_id = thread_id or current_ongoing
    if thread_id is not None and is_ongoing(thread_id) and thread_id != current_ongoing:
        raise ValueError(
            "Ongoing moved to a new topic. "
            "Refresh to see the latest topic before branching."
        )
    source = await history.read_record(source_id)
    if source is None or source.head_id is None:
        raise ValueError("Send a message before branching")
    if expected_version is not None and record_version(source) != expected_version:
        raise ValueError(
            "This conversation changed. "
            "Refresh to see the latest messages before branching."
        )
    source_conv = await history.load(source_id)
    prompts = user_prompts(source_conv.messages) if source_conv is not None else []
    branch_title = (
        clean_title(title)
        if title is not None and title.strip()
        else (
            derive_title(prompts[-1], ws.location_label)
            if prompts
            else (source.title or "Branched conversation")
        )
    )
    origin_label = (
        "Ongoing" if is_ongoing(source_id) else (source.title or "Conversation")
    )
    fork_meta = {k: v for k, v in (source.metadata or {}).items() if k != "branches"}
    fork_meta["origin_label"] = origin_label
    fork_meta["origin_location"] = ws.location_label
    fork_meta["change_id"] = str(uuid4())
    fork = await history.fork(
        source_id,
        from_entry=source.head_id,
        new_conversation_id=f"chat-{uuid4()}",
    )
    try:
        updated = await history.update(
            fork.conversation_id, title=branch_title, metadata=fork_meta
        )
        source_meta = dict(source.metadata or {})
        branches = list(source_meta.get("branches", []))
        branches.append(
            {
                "id": fork.conversation_id,
                "title": branch_title,
                "after_turn": len(prompts),
            }
        )
        source_meta["branches"] = branches
        source_meta["change_id"] = str(uuid4())
        await history.update(source_id, metadata=source_meta)
    except Exception:
        await history.delete(fork.conversation_id)
        raise
    return describe(updated)


def register_conversations(
    server: FastMCP, console: Console, history: ConversationStore
) -> None:
    store = console.store
    register_history(server, store, history)

    @server.tool(tags={OPERATE, BUILDER, "history"})
    async def start_conversation(title: str | None = None) -> Thread:
        """Create a new purpose-driven conversation without changing the active page."""
        chat_id = f"chat-{uuid4()}"
        await history.save(Conversation(conversation_id=chat_id))
        clean = clean_title(title) if title is not None and title.strip() else None
        if clean is not None:
            record = await history.update(chat_id, title=clean)
        else:
            record = await history.read_record(chat_id)
        if record is None:
            raise ValueError("Conversation unavailable")
        return describe(record)

    @server.tool(tags={OPERATE, BUILDER}, meta=in_place())
    def new_topic(revision: int) -> Snapshot:
        """Start a fresh topic in Ongoing. Earlier topics remain readable."""

        def apply(ws: Workspace) -> str:
            ws.ongoing_id = f"ongoing-{uuid4()}"
            return "Started a new topic"

        return console.change(revision, apply)

    @server.tool(tags={OPERATE, BUILDER, "history"})
    async def rename_conversation(thread_id: str, title: str) -> Thread:
        """Rename a purpose-driven conversation and keep branch markers in sync."""
        return await rename_thread(history, thread_id, title)

    @server.tool(tags={OPERATE, BUILDER, "history"})
    async def fork_conversation(
        thread_id: str | None = None,
        expected_version: str | None = None,
        title: str | None = None,
    ) -> Thread:
        """Branch Ongoing (or a thread) into a purpose-driven conversation in place."""
        return await branch_thread(store, history, thread_id, expected_version, title)


def register_history(server: FastMCP, store: Store, history: ConversationStore) -> None:
    @server.tool(tags={OBSERVE}, annotations={"readOnlyHint": True})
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

    @server.tool(tags={OPERATE, BUILDER, "history"})
    async def update_preview(
        thread_id: str,
        call_id: str,
        layer: Layer | None = None,
        selected: str | None = None,
        reset: bool = False,
    ) -> Preview:
        """Update a card or reset it to its original tool result."""
        current = await read_history(history, thread_id, cards=tagged(CARD))
        for message in current.messages or []:
            if message.get("toolCallId") == call_id:
                card = Preview.model_validate_json(message["content"])
                actions = interactions(card.block.component).actions
                if "filterLayer" not in actions:
                    raise ValueError("This component has no filter")
                if selected is not None and "selectRow" not in actions:
                    raise ValueError("This component has no row selection")
                changed = (
                    card
                    if reset
                    else preview(
                        card.block.model_copy(update={"layer": layer}), selected
                    )
                )
                current.changes.pop(call_id, None)
                if (changed.block.layer or "All", changed.selected) != (
                    card.block.layer or "All",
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
                            key: [value.block.layer, value.selected]
                            for key, value in current.changes.items()
                        },
                    },
                )
                return changed
        raise ValueError("Unknown preview")

    @server.tool(tags={OBSERVE}, annotations={"readOnlyHint": True})
    async def read_conversation(thread_id: str, version: str | None = None) -> History:
        """Read public messages for a conversation, skipping unchanged versions."""
        ws = store.read()
        if thread_id.startswith("ongoing-private-"):
            app = active_application(ws)
            panel = app.scope(ws, Level.HUMAN).panel if app else None
            if not panel or not panel.private_chat or thread_id != panel.thread_id():
                raise ValueError("Open the chat for your current role.")
            return await read_history(
                SqliteConversationStore(database=private_path(store)),
                thread_id,
                version,
                cards=tagged(CARD),
            )
        return await read_history(
            history, thread_id, version, cards=tagged(CARD), ongoing_id=ws.ongoing_id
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
    conversation: Conversation, filters: dict[str, list[Any]], cards: frozenset[str]
) -> tuple[list[dict[str, Any]], dict[str, Preview]]:
    """Keep what a reader may see. ``cards`` names the tools drawn as cards."""
    dumped = [
        msg.model_dump(mode="json", by_alias=True, exclude_none=True)
        for msg in AGUIAdapter.dump_messages(conversation.messages)
    ]
    answered = {
        item["toolCallId"]
        for item in dumped
        if item["role"] == "tool" and item.get("toolCallId")
    }
    public: list[dict[str, Any]] = []
    changes: dict[str, Preview] = {}
    calls: set[str] = set()
    for item in dumped:
        if item["role"] == "assistant":
            inline = [
                t
                for t in item.get("toolCalls", [])
                if t["function"]["name"] in cards
                or (
                    t["function"]["name"] == ASK_USER_TOOL_NAME
                    and t["id"] not in answered
                )
            ]
            calls.update(t["id"] for t in inline if t["function"]["name"] in cards)
            item["toolCalls"] = inline
            if not inline and not item.get("content"):
                continue
        elif item["role"] == "tool":
            if item["toolCallId"] not in calls:
                continue
            if (key := item["toolCallId"]) in filters:
                try:
                    card = Preview.model_validate_json(item["content"])
                    layer, selected = filters[key]
                    block = Block.model_validate(
                        {**card.block.model_dump(), "layer": layer}
                    )
                    changes[key] = preview(block, selected)
                except ValidationError, ValueError:
                    # A card or filter saved under an older catalog.
                    continue
        elif item["role"] != "user":
            continue
        public.append(item)
    return public, {k: changes[k] for k in filters if k in changes}


async def read_history(
    history: ConversationStore,
    thread_id: str,
    version: str | None = None,
    *,
    cards: frozenset[str],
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
    source_label, origin_location = origin_fields(record)
    if version == token:
        return History(
            title=title,
            version=version,
            content_version=content_ver,
            messages=None,
            source=record.forked_from,
            source_label=source_label,
            origin_location=origin_location,
            earlier=earlier,
        )
    conversation = await history.load(thread_id)
    if conversation is None:
        raise ValueError("Conversation unavailable")
    public, changes = project_messages(conversation, metadata.get("filters", {}), cards)
    turns = [
        TurnMeta.model_validate(item)
        for item in metadata.get("turns", [])
        if isinstance(item, dict)
    ]
    branches = [
        BranchMarker.model_validate(item)
        for item in metadata.get("branches", [])
        if isinstance(item, dict)
    ]
    return History(
        title=title,
        version=token,
        content_version=content_ver,
        messages=public,
        changes=changes,
        turns=turns,
        branches=branches,
        source=record.forked_from,
        source_label=source_label,
        origin_location=origin_location,
        earlier=earlier,
    )
