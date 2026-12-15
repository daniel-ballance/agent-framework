import { useContext, useEffect, useId, useRef, useState, type RefObject } from "react";
import { ArrowLeft, ArrowUp } from "lucide-react";
import { ApplicationContext } from "./ApplicationContext";
import { RecordFocus } from "./catalog/shared";
import { ChatContext, ChatTools } from "./ChatTools";
import { Conversation, type ScrollAnchor } from "./Conversation";
import { Builder } from "./LabContext";
import { formatContext, type Action, type Block, type View } from "./lib/console";
import type { ThreadState } from "./useThread";

const activityTime = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

type AgentDrawerProps = {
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
    promoteNew: (block: Block) => Promise<boolean>;
    duplicateAndAdd: (block: Block) => Promise<boolean>;
    onNewTopic: () => void;
    onBranchOff: (purpose: string) => Promise<boolean>;
    onRename: (title: string) => Promise<boolean>;
    onOpenBranch: (id: string, title: string) => void;
    onReturnToOrigin: (source: string) => void;
    onBackToOngoing: () => void;
    onNewConversation: () => void;
  };
};

export function AgentDrawer({ view, thread, draft, wake, drawer, actions }: AgentDrawerProps) {
  const builder = useContext(Builder);
  const focus = useContext(RecordFocus);
  const composerId = useId();
  const contextId = useId();
  const branchId = useId();
  const renameId = useId();
  const app = view.application;
  const target = useContext(ApplicationContext)?.selected;
  const busy = thread.running || thread.loading;
  const headingTitle = thread.displayTitle || "New conversation";
  const drawerTitle = thread.isOngoing ? (builder ? "Agent" : "Assistant") : headingTitle;
  const contextText = formatContext(view);
  const resizeText = drawer.resizeLabel.split(" ")[0] || drawer.resizeLabel;

  // Mobile Safari reduces the visual viewport when typing, leaving 100dvh unchanged.
  useEffect(() => {
    const viewport = window.visualViewport;
    const pane = drawer.asideRef.current;
    if (!viewport || !pane) return;
    const fitKeyboard = () => {
      // Tapping Send blurs the field before click. Keep it in place until the
      // viewport actually grows, including while Safari is panned down the page.
      const reduced = viewport.scale === 1 && viewport.height < window.innerHeight;
      pane.toggleAttribute("data-reduced-viewport", reduced);
      if (!reduced) {
        pane.style.removeProperty("--visible-height");
        pane.style.removeProperty("--visible-top");
        return;
      }
      // The pane starts below the workspace header. Safari can pan part or all
      // of that header out of view when it reveals a focused field.
      const contentTop = pane.parentElement?.getBoundingClientRect().top ?? 0;
      const headerVisible = Math.max(0, contentTop - viewport.offsetTop);
      pane.style.setProperty("--visible-height", `${viewport.height - headerVisible}px`);
      pane.style.setProperty("--visible-top", `${Math.max(0, viewport.offsetTop - contentTop)}px`);
      const field = pane.querySelector<HTMLElement>(":is(input, textarea):focus");
      if (field) {
        const bottom = field.getBoundingClientRect().bottom + 12;
        pane.scrollTop += Math.max(0, bottom - pane.getBoundingClientRect().bottom);
      }
    };
    fitKeyboard();
    viewport.addEventListener("resize", fitKeyboard);
    viewport.addEventListener("scroll", fitKeyboard);
    return () => {
      viewport.removeEventListener("resize", fitKeyboard);
      viewport.removeEventListener("scroll", fitKeyboard);
    };
  }, [drawer.asideRef]);

  const [branching, setBranching] = useState(false);
  const [branchPurpose, setBranchPurpose] = useState("");
  const [branchBusy, setBranchBusy] = useState(false);
  const branchInputRef = useRef<HTMLInputElement>(null);
  const branchTriggerRef = useRef<HTMLButtonElement>(null);

  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const renameTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setBranching(false);
    setRenaming(false);
  }, [thread.threadId]);

  useEffect(() => {
    if (!branching) return;
    branchInputRef.current?.focus();
    branchInputRef.current?.select();
  }, [branching]);

  useEffect(() => {
    if (!renaming) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renaming]);

  function openBranchForm() {
    const latestUser = [...thread.lines].reverse().find((line) => line.role === "You");
    const prefill =
      latestUser && latestUser.role === "You"
        ? latestUser.text.replace(/\s+/g, " ").trim().slice(0, 100)
        : "";
    setBranchPurpose(prefill);
    setBranching(true);
  }

  function startRename() {
    setRenameValue(headingTitle === "New conversation" ? "" : headingTitle);
    setRenaming(true);
  }

  const drawerControls = (
    <>
      <button
        type="button"
        className="drawer-resize"
        aria-label={drawer.resizeLabel}
        onClick={drawer.onResize}
      >
        {resizeText}
      </button>
      <button type="button" aria-label="Close agent" onClick={drawer.onClose}>
        Close
      </button>
    </>
  );

  const permissionsText =
    view.agentLabel === "Local guide"
      ? "Read only · This guide can explain the exercises."
      : view.level.number === 1
        ? "Read only · I can explain and show results."
        : view.agentLabel === "Local demo"
          ? "Scripted practice · I can show and filter the stack."
          : [view.agentLabel, "I can change this page and its demo records when asked."]
              .filter(Boolean)
              .join(" · ");

  return (
    <aside
      ref={drawer.asideRef}
      aria-label="Agent"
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
      <h2 className="agent-heading" tabIndex={-1}>
        {drawerTitle}
      </h2>
      {!app &&
        !view.desk &&
        view.pendingChecks?.map(({ summary, automation }) => (
          <details className="check-review" key={automation.title}>
            <summary>Review check · {automation.title}</summary>
            <p>{summary}</p>
            <p>{automation.prompt}</p>
            <p>Reports appear in History. Turn it off anytime in Automations.</p>
            <footer className="panel-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void actions.act("save_automation", {
                    automation: { ...automation, enabled: true },
                    replace: automation.title,
                  })
                }
              >
                Turn on
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void actions.act("save_automation", {
                    automation: { ...automation, enabled: false },
                    replace: automation.title,
                  })
                }
              >
                Keep off
              </button>
            </footer>
          </details>
        ))}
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
          turns={thread.turns}
          branches={thread.branches}
          openBranch={actions.onOpenBranch}
          act={actions.act}
          reveal={actions.reveal}
          promoteNew={actions.promoteNew}
          duplicateAndAdd={actions.duplicateAndAdd}
          view={view}
          lines={thread.lines}
          running={thread.running}
          progress={thread.progress}
          send={thread.send}
          answerQuestion={thread.answerQuestion}
          draftPrompt={(value) => {
            draft.setText(value);
            drawer.composerRef.current?.focus();
          }}
          changes={thread.changes}
          updatePreview={thread.updatePreview}
          failed={thread.failed}
          retry={thread.retry}
          dismiss={thread.dismiss}
        />
      )}
      {view.agentEnabled && !view.desk && !app && (
        <details className="activity">
          <summary>Recent activity {wake.enabled && " · Automatic explanations on"}</summary>
          {view.recent.length ? (
            view.recent.slice(-5).map((entry, i) => (
              <p key={entry.seq || i} className="activity-item">
                <span className={"actor " + entry.actor}>
                  {entry.actor === "agent"
                    ? entry.elsewhere
                      ? "Agent in another tab"
                      : "Agent"
                    : entry.elsewhere
                      ? "Other tab"
                      : "You"}
                </span>{" "}
                <span className="activity-text">{entry.text}</span>{" "}
                <time dateTime={entry.at}>{activityTime.format(new Date(entry.at))}</time>
              </p>
            ))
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
            Explain my changes automatically (read only)
          </label>
        </details>
      )}
      {view.agentEnabled && (
        <>
          {app ? (
            <>
              {thread.lines.length > 0 && (
                <details className="activity app-questions">
                  <summary>Try another question</summary>
                  <footer className="panel-actions">
                    {app.questions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={busy}
                        onClick={(event) => {
                          event.currentTarget.closest("details")?.removeAttribute("open");
                          draft.setText(q);
                          drawer.composerRef.current?.focus();
                        }}
                      >
                        {q}
                      </button>
                    ))}
                  </footer>
                </details>
              )}
              <div id={contextId} className="context-line" role="status">
                <span>
                  {target ? app.targets[target] : "Choose a record"} · Acting as {app.role}
                </span>
              </div>
              <small className="chat-permissions">
                {app.privateChat
                  ? `Practice chat · Only in this tab and role · ${app.reach}`
                  : app.reach}
              </small>
            </>
          ) : view.desk ? (
            <div id={contextId}>
              <ChatContext view={view} send={thread.send} busy={busy} />
            </div>
          ) : (
            <>
              <div
                id={contextId}
                className="context-line"
                title="What the agent will see next turn"
              >
                {focus?.record ? (
                  <>
                    <span>
                      Asking about {focus.record.dataset} · {focus.record.key}
                    </span>
                    <footer className="panel-actions">
                      <button type="button" onClick={() => focus.select()}>
                        Clear
                      </button>
                    </footer>
                  </>
                ) : (
                  <span>{contextText}</span>
                )}
              </div>
              <small className="chat-permissions">{permissionsText}</small>
            </>
          )}
        </>
      )}
      <footer className="drawer-footer">
        {!view.agentEnabled && <p className="history-only">Chat history · Assistant off</p>}
        {!thread.isOngoing && thread.source && (
          <div className="thread-origin">
            <span>
              Branched from{" "}
              <button
                type="button"
                className="origin-link"
                disabled={thread.running}
                onClick={() => actions.onReturnToOrigin(thread.source!)}
              >
                {thread.sourceLabel || "Ongoing"}
              </button>
              {thread.originLocation && ` · ${thread.originLocation}`}
            </span>
          </div>
        )}
        {view.agentEnabled && (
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
                aria-describedby={contextId}
                placeholder={view.agentEnabled ? "Ask a question…" : "Model not configured"}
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
              aria-label="Send"
            >
              <ArrowUp aria-hidden="true" />
            </button>
          </form>
        )}
        {!app?.privateChat && branching && (
          <form
            className="branch-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (branchBusy || !branchPurpose.trim()) return;
              setBranchBusy(true);
              const ok = await actions.onBranchOff(branchPurpose.trim());
              setBranchBusy(false);
              if (ok) setBranching(false);
            }}
          >
            <label htmlFor={branchId}>Purpose</label>
            <input
              id={branchId}
              ref={branchInputRef}
              type="text"
              name="purpose"
              required
              maxLength={100}
              enterKeyHint="done"
              placeholder="What is this conversation for?"
              disabled={branchBusy}
              value={branchPurpose}
              onChange={(e) => setBranchPurpose(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setBranching(false);
                  requestAnimationFrame(() => branchTriggerRef.current?.focus());
                }
              }}
            />
            <button type="submit" disabled={branchBusy || !branchPurpose.trim()}>
              {builder ? "Branch" : "Make copy"}
            </button>
            <button
              type="button"
              disabled={branchBusy}
              onClick={() => {
                setBranching(false);
                requestAnimationFrame(() => branchTriggerRef.current?.focus());
              }}
            >
              Cancel
            </button>
          </form>
        )}
        {view.agentEnabled && !app?.privateChat && builder && !thread.isOngoing && renaming && (
          <form
            className="inline-title-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (renameBusy || !renameValue.trim()) return;
              setRenameBusy(true);
              const ok = await actions.onRename(renameValue.trim());
              setRenameBusy(false);
              if (ok) {
                setRenaming(false);
                renameTriggerRef.current?.focus();
              }
            }}
          >
            <label htmlFor={renameId} className="sr-only">
              Conversation title
            </label>
            <input
              id={renameId}
              ref={renameInputRef}
              type="text"
              name="title"
              required
              maxLength={100}
              enterKeyHint="done"
              placeholder="Conversation purpose…"
              disabled={renameBusy}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setRenaming(false);
                  requestAnimationFrame(() => renameTriggerRef.current?.focus());
                }
              }}
            />
            <button
              type="submit"
              aria-label="Save title"
              disabled={renameBusy || !renameValue.trim()}
            >
              Save
            </button>
            <button
              type="button"
              aria-label="Cancel rename"
              disabled={renameBusy}
              onClick={() => {
                setRenaming(false);
                requestAnimationFrame(() => renameTriggerRef.current?.focus());
              }}
            >
              Cancel
            </button>
          </form>
        )}
        {view.agentEnabled && !app?.privateChat && !builder ? (
          <ChatTools
            thread={thread}
            busy={busy}
            start={actions.onNewConversation}
            open={(id, title) => (id ? actions.onOpenBranch(id, title) : actions.onBackToOngoing())}
            copy={openBranchForm}
          >
            {drawerControls}
          </ChatTools>
        ) : (
          <div className="panel-actions thread-footer">
            {view.agentEnabled && !app?.privateChat && builder && (
              <>
                {thread.isOngoing ? (
                  <>
                    <button
                      type="button"
                      disabled={busy || !thread.lines.length}
                      onClick={actions.onNewTopic}
                    >
                      New topic
                    </button>
                    <button
                      ref={branchTriggerRef}
                      type="button"
                      aria-expanded={branching}
                      disabled={busy || !thread.lines.length}
                      onClick={() => {
                        if (branching) setBranching(false);
                        else openBranchForm();
                      }}
                    >
                      Branch off
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={thread.running}
                      onClick={actions.onBackToOngoing}
                    >
                      <ArrowLeft aria-hidden="true" />
                      <span>Ongoing</span>
                    </button>
                    <button
                      ref={renameTriggerRef}
                      type="button"
                      aria-expanded={renaming}
                      disabled={thread.running}
                      aria-label={`Rename ${headingTitle}`}
                      onClick={() => {
                        if (renaming) setRenaming(false);
                        else startRename();
                      }}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      aria-label="New conversation"
                      disabled={busy}
                      onClick={actions.onNewConversation}
                    >
                      New
                    </button>
                  </>
                )}
              </>
            )}
            {drawerControls}
          </div>
        )}
      </footer>
    </aside>
  );
}
