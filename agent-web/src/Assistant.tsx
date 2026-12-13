import { useId, type RefObject } from "react";
import {
  ArrowLeft,
  ArrowUp,
  Bot,
  GitFork,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { Conversation, type ScrollAnchor } from "./Conversation";
import type { Action, Block, Group, View } from "./lib/console";
import type { ThreadState } from "./useThread";

type AssistantProps = {
  view: View;
  thread: ThreadState & { displayTitle?: string };
  draft: {
    text: string;
    setText: (value: string) => void;
  };
  wake: {
    enabled: boolean;
    setEnabled: (value: boolean) => void;
  };
  drawer: {
    paneClass: string;
    isWideOrExpanded: boolean;
    resizeLabel: string;
    asideRef: RefObject<HTMLElement | null>;
    composerRef: RefObject<HTMLTextAreaElement | null>;
    returnFocusRef: RefObject<HTMLElement | null>;
    scrollMemory: Map<string, ScrollAnchor>;
    onResize: () => void;
    onClose: () => void;
    onFocusInside: () => void;
  };
  actions: {
    act: Action;
    reveal: (index: number) => void;
    edit: (group: Group, page: number, block: Block) => void;
    onNewTopic: () => void;
    onFork: () => void;
    onBackToOngoing: () => void;
    onNewConversation: () => void;
  };
};

export function Assistant({ view, thread, draft, wake, drawer, actions }: AssistantProps) {
  const composerId = useId();
  const busy = thread.running || thread.loading;
  const headingTitle = thread.displayTitle || "New conversation";

  return (
    <aside
      ref={drawer.asideRef}
      aria-label="Assistant"
      onFocusCapture={(e) => {
        drawer.onFocusInside();
        if (
          e.relatedTarget instanceof HTMLElement &&
          e.relatedTarget !== document.body &&
          e.relatedTarget !== document.documentElement &&
          !drawer.asideRef.current?.contains(e.relatedTarget)
        ) {
          drawer.returnFocusRef.current = e.relatedTarget;
        }
      }}
      className={drawer.paneClass}
    >
      <div className="thread-header">
        <h2 className="agent-heading">
          <Bot />
          <span className="thread-kind">Assistant</span>
          {view.agentLabel && <small>{view.agentLabel}</small>}
          <button type="button" aria-label={drawer.resizeLabel} onClick={drawer.onResize}>
            {drawer.isWideOrExpanded ? <Minimize2 /> : <Maximize2 />}
          </button>
          <button type="button" aria-label="Close assistant" onClick={drawer.onClose}>
            <X />
          </button>
        </h2>
        <div className="thread-controls">
          {thread.isOngoing ? (
            <>
              <small className="thread-mode">Ongoing</small>
              <button
                type="button"
                disabled={busy || !thread.lines.length}
                onClick={actions.onNewTopic}
              >
                <RotateCcw />
                New topic
              </button>
              <button
                type="button"
                disabled={busy || !thread.lines.length}
                onClick={actions.onFork}
              >
                <GitFork />
                Fork
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="back-ongoing"
                disabled={thread.running}
                onClick={actions.onBackToOngoing}
              >
                <ArrowLeft />
                <span>Ongoing</span>
              </button>
              <small className="thread-title" title={headingTitle}>
                {headingTitle}
              </small>
              <button
                type="button"
                aria-label="New conversation"
                disabled={busy}
                onClick={actions.onNewConversation}
              >
                <Plus />
                <span>New</span>
              </button>
            </>
          )}
        </div>
      </div>
      {thread.loading ? (
        <div role="status" className="messages">
          Loading conversation…
        </div>
      ) : (
        <Conversation
          key={thread.isOngoing ? "ongoing" : thread.threadId}
          threadId={thread.threadId ?? ""}
          isOngoing={thread.isOngoing}
          revealedTopics={thread.revealedTopics}
          unrevealedCount={thread.unrevealedCount}
          loadingEarlier={thread.loadingEarlier}
          showEarlier={() => void thread.showEarlier()}
          resetSignal={thread.resetSignal}
          scrollMemory={drawer.scrollMemory}
          act={actions.act}
          reveal={actions.reveal}
          edit={actions.edit}
          view={view}
          lines={thread.lines}
          running={thread.running}
          send={thread.send}
          changes={thread.changes}
          updatePreview={thread.updatePreview}
          failed={thread.failed}
          retry={thread.retry}
          dismiss={thread.dismiss}
        />
      )}
      <details className="activity">
        <summary>Recent activity {wake.enabled && " · Wake enabled"}</summary>
        {view.recent.length ? (
          view.recent.slice(-3).map((action, i) => <p key={i}>{action}</p>)
        ) : (
          <p>No activity yet</p>
        )}
        <label htmlFor="allow-wake">
          <input
            id="allow-wake"
            type="checkbox"
            checked={wake.enabled}
            disabled={!view.agentEnabled}
            onChange={(e) => wake.setEnabled(e.target.checked)}
          />
          Allow components to wake assistant
        </label>
      </details>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || !draft.text.trim()) return;
          void thread.send(draft.text, { onStart: () => draft.setText("") });
        }}
      >
        <label htmlFor={composerId} className="sr-only">
          Message
        </label>
        <div className="composer-field" data-replicated-value={draft.text}>
          <textarea
            id={composerId}
            ref={drawer.composerRef}
            rows={1}
            disabled={!view.agentEnabled}
            name="message"
            enterKeyHint="send"
            placeholder={view.agentEnabled ? "Ask the assistant…" : "Model not configured"}
            value={draft.text}
            onChange={(e) => draft.setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
        </div>
        <button
          type="submit"
          disabled={!view.agentEnabled || !draft.text.trim() || busy}
          className="primary"
          aria-label="Send"
        >
          <ArrowUp />
        </button>
      </form>
    </aside>
  );
}
