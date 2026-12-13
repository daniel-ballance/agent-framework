import { call, type View } from "./console";

export type DirectoryMode = "Chat" | "Console";

export function pageUrl(title: string | null, page = 0) {
  return title === null
    ? "?conversations=chat"
    : "?" + new URLSearchParams({ group: title, page: String(page + 1) });
}

export function viewUrl(view: View, mode: DirectoryMode = "Chat") {
  if (view.group) return pageUrl(view.group.title, view.page);
  if (view.threadId) return "?" + new URLSearchParams({ chat: view.threadId });
  return "?conversations=" + mode.toLowerCase();
}

export function directoryMode(): DirectoryMode {
  return new URLSearchParams(location.search).get("conversations") === "console"
    ? "Console"
    : "Chat";
}

// A history entry is a destination, never a command or a saved workspace snapshot.
export async function restoreDestination(
  search: string,
  current: View,
  context?: View["pageContext"],
): Promise<View> {
  const params = new URLSearchParams(search);
  const title = params.get("group");
  const thread = params.get("chat");
  const revision = current.revision;
  if (title !== null) {
    const page = Number(params.get("page") ?? 1) - 1;
    const pages = current.builtIns[title] ?? current.destinations[title];
    if (!Number.isInteger(page) || !Array.isArray(pages) || pages[page] === undefined)
      throw new Error("This page is no longer available.");
    if (
      current.group?.title === title &&
      current.page === page &&
      (!context || JSON.stringify(current.pageContext) === JSON.stringify(context))
    )
      return current;
    return call("open_page", { revision, title, page, ...(context && { context }) });
  }
  if (thread !== null) {
    if (!thread.startsWith("chat-")) throw new Error("Invalid chat link.");
    if (!current.group && current.threadId === thread) return current;
    return call("open_conversation", { revision, thread_id: thread });
  }
  if (params.has("conversations") && current.threadId)
    return call("open_page", { revision, title: null, page: 0 });
  return current;
}
