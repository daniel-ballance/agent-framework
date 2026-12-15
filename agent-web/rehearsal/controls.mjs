export const button = (page, name) => page.getByRole("button", { name, exact: true });
export const click = (page, name) => button(page, name).first().click();
export const visible = (page, text) => page.getByText(text).first().waitFor();

// Check the actual document, including independently scrolling panes and the open drawer.
export async function checkPanels(page, name) {
  const failures = await page.evaluate(() => {
    const problems = [];
    const header = document.querySelector(".shell > header.workspace-tools");
    const bar = header?.getBoundingClientRect();
    const workspace = document.querySelector(".shell > .content").getBoundingClientRect();
    if (!bar?.height || bar.top !== 0 || Math.abs(bar.bottom - workspace.top) > 1)
      problems.push("Workspace bar must sit at the top above the content");
    if (matchMedia("(max-width: 700px)").matches) {
      const toggle = header?.querySelector(".nav-toggle")?.getBoundingClientRect();
      if (!toggle?.width || toggle.left > 24 || toggle.bottom > bar.bottom)
        problems.push("Navigation must open from the top left");
    } else {
      const rail = document.querySelector(".shell > .navigation")?.getBoundingClientRect();
      if (!rail?.width || rail.left !== 0 || workspace.left <= 0 || rail.top !== workspace.top)
        problems.push("Navigation rail must sit to the left of the content");
    }
    const panels = new Set();
    for (const panel of document.querySelectorAll("article, section, aside")) {
      // A panel can contain subsections, but its top heading level identifies one title.
      const headings = [...panel.querySelectorAll(":scope > :is(h1,h2,h3,h4)")];
      const level = headings.map((el) => el.localName).sort()[0];
      const titles = headings.filter((el) => el.localName === level);
      if (titles.length > 1 && panel.getClientRects().length)
        problems.push(
          "Multiple titles in " +
            panel.className +
            ": " +
            titles.map((el) => el.textContent).join(", "),
        );
    }
    if (document.querySelector("footer footer")) problems.push("Nested action footers");
    const drawer = document.querySelector(".agent-pane");
    if (drawer) {
      const transcript = drawer.querySelector(".messages");
      if (!transcript || transcript.clientHeight < 96) problems.push("Unreadable transcript");
    } else {
      const content = document.querySelector(".workbench-page, main:not([hidden])");
      if (!content || content.clientHeight < 96) problems.push("Workspace hidden or collapsed");
    }
    const describe = (el) => el.localName + "." + [...el.classList].join(".");
    for (const el of document.querySelectorAll("*")) {
      if (!(el instanceof HTMLElement) || !el.getClientRects().length) continue;
      if (
        el.scrollWidth > el.clientWidth + 1 &&
        el.clientWidth &&
        (el === document.documentElement ||
          ["scroll", "auto"].includes(getComputedStyle(el).overflowX)) &&
        !el.matches(".table-scroll:has(> table), input, textarea")
      ) {
        problems.push(
          `${describe(el)} scrolls horizontally (${el.scrollWidth} > ${el.clientWidth})`,
        );
      }
      if (
        el.matches("button, select, input, textarea, a[href]") &&
        el.closest(
          "header:not(.shell > .workspace-tools), h1, h2, h3, h4, .toolbar, .thread-header",
        )
      ) {
        problems.push(`Control inside heading: ${el.getAttribute("aria-label") || el.innerText}`);
      }
      // Navigation, item pickers, and per-row controls operate on the item in place.
      if (
        el.matches("button:not([aria-pressed])") &&
        !el.closest(".shell > header.workspace-tools, footer, nav, table, .block-gallery")
      ) {
        problems.push(`Action outside footer: ${el.getAttribute("aria-label") || el.innerText}`);
      }
      if (el.matches("button.primary, button.danger")) {
        const panel = el.closest("dialog, article, section, aside, main, form");
        if (!el.closest("footer")) problems.push(`Primary outside footer: ${el.innerText}`);
        if (panels.has(panel)) problems.push(`Multiple primary actions: ${describe(panel)}`);
        panels.add(panel);
      }
    }
    return problems;
  });
  return failures.map((problem) => `${name} @ ${page.viewportSize().width}: ${problem}`);
}
