import { call, type View } from "./console";

export function pageUrl(title: string | null, page = 0) {
  return title === null
    ? "?conversations"
    : "?" + new URLSearchParams({ group: title, page: String(page + 1) });
}

export function viewUrl(view: View) {
  return pageUrl(view.group?.title ?? null, view.page);
}

export function urlThread(search: string): string | null {
  const params = new URLSearchParams(search);
  const id = params.get("thread") ?? params.get("chat");
  return id && id.startsWith("chat-") ? id : null;
}

/** Mirrors agent_core.conversations.is_ongoing, including the older id prefix. */
export function isOngoing(id: string) {
  return id === "ongoing" || id.startsWith("ongoing-") || id.startsWith("console");
}

// A history entry is a destination, never a command or a saved workspace snapshot.
export async function restoreDestination(
  search: string,
  current: View,
  context?: View["pageContext"],
): Promise<View> {
  const params = new URLSearchParams(search);
  const title = params.get("group");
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
  if (params.has("conversations") && current.group !== null)
    return call("open_page", { revision, title: null, page: 0 });
  return current;
}
