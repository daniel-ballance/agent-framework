import { Experience } from "./Modes";
import { Builder } from "./LabContext";
import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import {
  ArchiveRestore,
  Cable,
  Check,
  ChevronRight,
  Compass,
  Cpu,
  FlaskConical,
  LayoutDashboard,
  MessagesSquare,
  Monitor,
  MousePointerClick,
  Plus,
  Trash2,
  Upload,
  Wrench,
} from "lucide-react";
import { PageLink } from "./PageLink";
import type { View } from "./lib/console";
import "./styles/navigation.css";

/** Icons the server may name for a section (agent_core.domain.pages.Icon). */
const ICONS: Record<string, typeof Monitor> = {
  compass: Compass,
  pointer: MousePointerClick,
  cable: Cable,
  cpu: Cpu,
  monitor: Monitor,
  flask: FlaskConical,
  wrench: Wrench,
};

type NavigationProps = {
  view: View;
  drawer: RefObject<HTMLDialogElement | null>;
  open: (title: string | null, page?: number) => void;
  create: () => void;
  restore: (title: string) => void;
  removeArchived: (title: string) => void;
  importFile: () => void;
};

function subscribe(onChange: () => void) {
  const query = window.matchMedia("(max-width: 700px)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function Navigation(props: NavigationProps) {
  const mobile = useSyncExternalStore(
    subscribe,
    () => window.matchMedia("(max-width: 700px)").matches,
  );
  if (!mobile) return <Rail {...props} mobile={false} />;
  return (
    <dialog
      className="nav-drawer"
      aria-label="Navigation"
      ref={props.drawer}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <Rail {...props} mobile />
    </dialog>
  );
}

function Rail({
  view,
  drawer,
  open,
  create,
  restore,
  removeArchived,
  importFile,
  mobile,
}: NavigationProps & { mobile: boolean }) {
  const id = useId();
  const rail = useRef<HTMLElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [expanded, setExpanded] = useState(false);
  const [category, setCategory] = useState<{ title: string; preview: boolean } | null>(null);
  const builder = useContext(Builder);
  const mode = useContext(Experience);
  const simple = mode === "Use it" && !!view.examples?.length && !view.study;
  const sections = simple
    ? [
        {
          title: "Practice tasks",
          icon: "compass",
          groups: ["The Bets", ...(view.examples ?? []).map((e) => e.title)],
        },
      ]
    : view.sections;
  const categories = [
    ...sections.map(({ title, icon, groups }) => ({
      title,
      icon: ICONS[icon] ?? Monitor,
      groups: Object.fromEntries(
        groups.map((name) => [name, simple ? ["Try it"] : (view.builtIns[name] ?? [])]),
      ),
      builtIn: true,
    })),
    {
      title: builder ? "Workbenches" : "Saved views",
      icon: LayoutDashboard,
      groups: view.destinations,
      builtIn: false,
    },
  ];

  function collapse() {
    window.clearTimeout(timer.current);
    setExpanded(false);
    setCategory(null);
  }

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!expanded || mobile) return;
    const node = rail.current;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !node?.contains(event.target)) collapse();
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const trigger = node?.querySelector<HTMLButtonElement>('[aria-expanded="true"]');
      if (node?.contains(document.activeElement)) trigger?.focus();
      collapse();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", dismiss);
    };
  }, [expanded, mobile]);

  function preview(pointer: string, title: string | null) {
    if (mobile || pointer === "touch") return;
    window.clearTimeout(timer.current);
    setExpanded(true);
    // Allow diagonal travel across a nearby category on the way to a page.
    timer.current = window.setTimeout(() => {
      setCategory((previous) =>
        previous?.title === title ? previous : title ? { title, preview: true } : null,
      );
    }, 140);
  }
  function choose(action: () => void) {
    collapse();
    drawer.current?.close();
    action();
  }

  return (
    <nav
      aria-label="Primary"
      ref={rail}
      className="navigation"
      data-expanded={mobile || expanded}
      onPointerEnter={(e) => {
        if (!mobile && e.pointerType !== "touch") setExpanded(true);
      }}
      onPointerLeave={(e) => {
        if (
          !mobile &&
          e.pointerType !== "touch" &&
          !e.currentTarget.querySelector(":focus-visible")
        )
          collapse();
      }}
      onFocus={(e) => {
        if (e.target.matches(":focus-visible")) setExpanded(true);
      }}
      onBlur={(e) => {
        if (!mobile && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) collapse();
      }}
    >
      <div className="nav-items">
        <PageLink
          group={null}
          className="nav-entry"
          aria-label={builder ? "Conversations" : "Chat history"}
          aria-current={!view.group ? "page" : undefined}
          onPointerEnter={(e) => preview(e.pointerType, null)}
          navigate={() => choose(() => open(null))}
        >
          <MessagesSquare />
          <span>{builder ? "Conversations" : "Chat history"}</span>
        </PageLink>
        <div className="nav-separator" />
        {categories.map(({ title, icon: Icon, groups, builtIn }, i) => {
          const shown = category?.title === title;
          const current = view.group && Object.hasOwn(groups, view.group.title);
          const listId = id + "-" + i;
          return (
            <div
              key={title}
              className="nav-category"
              onBlur={(e) => {
                if (
                  !mobile &&
                  e.relatedTarget &&
                  !e.currentTarget.contains(e.relatedTarget) &&
                  shown
                )
                  setCategory(null);
              }}
            >
              <button
                className="nav-entry"
                aria-controls={listId}
                aria-expanded={shown}
                data-current={current || undefined}
                onPointerEnter={(e) => preview(e.pointerType, title)}
                onClick={() => {
                  window.clearTimeout(timer.current);
                  setExpanded(true);
                  setCategory(shown && !category.preview ? null : { title, preview: false });
                }}
              >
                <Icon />
                <span>{title}</span>
                <ChevronRight className="nav-chevron" />
              </button>
              <div
                id={listId}
                hidden={!shown}
                className="nav-pages"
                onPointerEnter={() => window.clearTimeout(timer.current)}
              >
                <h2>{title}</h2>
                {Object.entries(groups).map(([name, pages]) => (
                  <section key={name} aria-label={name}>
                    {builtIn ? (
                      <PageLink
                        group={name}
                        className="nav-group"
                        aria-current={
                          view.group?.title === name && pages.length === 1 ? "page" : undefined
                        }
                        navigate={() => choose(() => open(name, 0))}
                      >
                        {simple && name === "The Bets" ? "Choose a task" : name}
                        {view.group?.title === name && pages.length === 1 && <Check />}
                      </PageLink>
                    ) : (
                      <h3>{name}</h3>
                    )}
                    {(!builtIn || pages.length > 1) &&
                      pages.map((page, index) => {
                        const active = view.group?.title === name && view.page === index;
                        return (
                          <PageLink
                            group={name}
                            page={index}
                            key={index}
                            aria-current={active ? "page" : undefined}
                            navigate={() => choose(() => open(name, index))}
                          >
                            {page}
                            {active && <Check />}
                          </PageLink>
                        );
                      })}
                  </section>
                ))}
                {!Object.keys(groups).length && <p>No saved workbenches yet.</p>}
                {builder && !builtIn && !!view.archived?.length && (
                  <details className="archive-list">
                    <summary>Archived ({view.archived.length})</summary>
                    {view.archived.map((name) => (
                      <div key={name} className="archive-row">
                        <button
                          type="button"
                          className="archive-restore"
                          onClick={() => choose(() => restore(name))}
                        >
                          <ArchiveRestore aria-hidden="true" />
                          <span>Restore {name}</span>
                        </button>
                        <button
                          type="button"
                          className="archive-delete"
                          aria-label={`Delete ${name} permanently`}
                          onClick={() => choose(() => removeArchived(name))}
                        >
                          <Trash2 aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </details>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {(builder || mobile) && (
        <footer className="nav-actions" onPointerEnter={(e) => preview(e.pointerType, null)}>
          {builder && (
            <>
              <button className="nav-entry" onClick={() => choose(create)}>
                <Plus />
                <span>New workbench</span>
              </button>
              <button className="nav-entry" onClick={() => choose(importFile)}>
                <Upload />
                <span>Import</span>
              </button>
            </>
          )}
          {mobile && (
            <div className="nav-dismiss">
              <button type="button" onClick={() => drawer.current?.close()}>
                Close navigation
              </button>
            </div>
          )}
        </footer>
      )}
    </nav>
  );
}
