// Five synthetic browser sessions. Never start the participant API or reuse its data.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { chromium } from "playwright";
import { createServer } from "vite";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const click = (page, name) => button(page, name).first().click();
const visible = (page, text) => page.getByText(text).first().waitFor();
const python = process.platform === "win32" ? "python.exe" : "python";

async function lessons(page) {
  await page.getByRole("link", { name: "Experiments", exact: true }).click();
  await click(page, "Ask");
  await click(page, "What can the assistant see?");
  await visible(page, "Open Memory and switch");
  await click(page, "Ask");
  const panel = page.locator(".experiment-body");
  const choose = (name) => page.locator(".experiment-list").getByText(name).click();
  await click(panel, "Review from form");
  await click(panel, "Ask “Give this to Jo”");
  await visible(panel, "Both used the same tool");
  await panel.getByText("See the form call").click();
  await panel.getByText("See the assistant call").click();
  const calls = await panel.locator("pre").allTextContents();
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[0]), JSON.parse(calls[1]));
  await choose("Permissions");
  await click(panel, "Ask “Give this to Jo”");
  await visible(panel, "I can only read");
  await panel.getByLabel("Assistant access").selectOption("2");
  await click(panel, "Ask “Give this to Jo”");
  await visible(panel, "Only you can approve");
  await panel.getByLabel("Assistant access").selectOption("0");
  await click(panel, "Ask “Give this to Jo”");
  await visible(panel, "No message reached a model");
  await choose("Approval");
  await click(panel, "Ask for a draft");
  await click(panel, "Cancel draft");
  await visible(panel, "You cancelled");
  await click(panel, "Start again");
  await click(panel, "Ask for a draft");
  await click(panel, "Approve assignment");
  await visible(panel, "Your approval saved");
  await choose("Memory");
  await click(panel, "Run both questions");
  await visible(panel, "Invoices missing");
  await panel.locator("summary").last().click();
  await visible(panel, "Earlier messages");
  await panel.getByLabel("Second selection").selectOption("");
  await click(panel, "Run both questions");
  await visible(panel, "Which incident");
  await choose("Competing edits");
  await click(panel, "Ask for a draft");
  await click(panel, "Let Sam take it, then try approval");
  await visible(panel, "Sam · Version 2");
  await choose("Lost reply");
  await click(panel, "Ask for a draft");
  await click(panel, "Approve and interrupt reply");
  await visible(panel, "No retry was needed");
  assert.equal(await page.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth), true);
  await page.getByRole("link", { name: "Try it", exact: true }).click();
  await visible(page.locator(".ticket").first(), "Unassigned");
}

async function exercise(page, n) {
  await click(page, "Start task");
  await page.locator(".ticket").first().waitFor();
  if (n === 5) await lessons(page);
  await page.locator(".ticket").first().click();
  if (n === 2) {
    if (!(await page.locator("aside").isVisible())) await click(page, "Ask");
    // Lose one chat request before delivery. Retry only the read, from the UI.
    process.stdout.write(
      "Interrupting one read, then dropping the assignment reply after commit.\n",
    );
    await page.route("**/ag-ui", (route) => route.abort("connectionreset"), { times: 1 });
    await click(page, "How urgent is this?");
    await visible(page.locator(".failed-prompt"), "The reply was interrupted");
    await click(page.locator(".failed-prompt"), "Retry");
    await page.locator("aside .lab-card").first().waitFor();
    await click(page, "Give this to Jo.");
    // Allow the decision to commit, then drop only the returning HTTP response.
    let decisions = 0;
    await page.route("**/mcp/", async (route) => {
      const request = route.request();
      if (request.method() !== "POST" || request.postDataJSON()?.params?.name !== "decide_incident")
        return route.continue();
      decisions++;
      const response = await route.fetch();
      assert.ok(response.ok());
      await response.dispose();
      await route.abort("connectionreset");
    });
    await click(page, "Assign");
    await visible(page.locator("aside .outcome"), "I checked the saved result");
    assert.equal(decisions, 1);
    await click(page, "Clear");
    await click(page, "Which urgent incidents have no owner?");
    await page.locator("aside .result-row").last().waitFor();
    await click(page.locator("aside"), "Save this view");
  } else {
    await click(page, "Review change");
    if (n === 5) {
      await click(page, "Cancel");
      await click(page, "Done");
      await click(page, "Review change");
    }
    if (n !== 3) {
      await click(page, "Assign");
      await click(page, "Done");
      const filters = page.locator(".lab-filters");
      await filters.getByRole("combobox", { name: "Priority", exact: true }).selectOption("P1");
      if (n !== 4)
        await filters
          .getByRole("combobox", { name: "Owner", exact: true })
          .selectOption("Unassigned");
      await click(page.locator("main"), "Save this view");
    } else await visible(page, "Waiting for your approval");
  }
  if (n !== 3) {
    await visible(page, "Saved view ·");
    await page.reload();
    await visible(page, "Saved view ·");
    assert.equal(await page.locator(".ticket").count(), n === 4 ? 2 : 1);
  }
  await click(page, "Finish task");
  await click(page, "Continue to questions");
  await visible(page, "How did it go?");
  for (const field of await page.locator(".study-screen textarea").all()) {
    await field.fill("Automated rehearsal only");
  }
  await page.locator('[name="assistant"]').selectOption(n === 2 ? "yes" : "no");
  await page.locator('[name="help"]').selectOption(n === 3 ? "stopped" : "alone");
  await click(page, "Submit answers");
  await visible(page, "Your answers are saved");
  await page.reload();
  await visible(page, "Your answers are saved");
}

async function contrast(page) {
  const require = createRequire(import.meta.url);
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  const issues = await page.evaluate(async () => {
    const result = await window.axe.run(".access", { runOnly: ["color-contrast"] });
    return result.violations.flatMap((issue) =>
      issue.nodes.map((n) => [n.target, n.failureSummary]),
    );
  });
  assert.deepEqual(issues, []);
}

async function collaboration(page, errors) {
  await click(page, "Try access review");
  const operator = (id) => page.getByTestId("access-" + id);
  await operator("person-maya").waitFor();
  await contrast(page);
  const second = await page.context().newPage();
  second.on("pageerror", (e) => errors.push(e.message));
  second.setDefaultTimeout(10000);
  const manager = (id) => second.getByTestId("access-" + id);
  await second.goto(page.url());
  await manager("role-manager").click();
  await manager("advance-clock").waitFor();
  await operator("ask-assistant").click();
  const chat = page.locator("aside");
  const ask = async (text, expected) => {
    const field = chat.getByRole("textbox", { name: "Message" });
    await field.fill(text);
    await click(chat, "Send");
    await visible(chat, expected);
  };
  await ask("What should I do?", "I recommend requesting removal");
  assert.equal(await manager("request-R1").count(), 0);
  await ask("Do it.", "waiting for a manager");
  await visible(manager("request-R1"), "Pending approval");
  await manager("approve-R1").click();
  await visible(operator("request-R1"), "Scheduled for Friday");
  await visible(operator("person-maya"), "5 active");
  await manager("simulation-summary").click();
  await manager("simulate-failure").check();
  await manager("advance-clock").click();
  await visible(operator("request-R1"), "Partially applied");
  await contrast(second);
  await ask("Did it work?", "only removed 4 of 5");
  await manager("retry-R1").click();
  await visible(operator("person-maya"), "0 active");
  await manager("undo-R1").click();
  await visible(operator("person-maya"), "5 active");
  await operator("select-unusual").click();
  await operator("review-request").click();
  await operator("submit-request").click();
  await manager("approve-R2").waitFor();
  await manager("revoke-operator").click();
  await visible(operator("request-R2"), "Cancelled");
  await visible(chat, "Requests are paused");
  assert.equal(await manager("approve-R2").count(), 0);
  await manager("restore-operator").click();
  await operator("select-unusual").waitFor();
  assert.equal(await manager("approve-R2").count(), 0);
  await operator("role-employee").click();
  await visible(operator("people-list"), "1 person visible");
  await visible(chat, "Acting as employee");
  assert.equal(await chat.getByText("Do it.").count(), 0);
  assert.equal(await operator("person-omar").count(), 0);
  await page.reload();
  await visible(operator("history"), "Undid R1");
  await page.setViewportSize({ width: 375, height: 812 });
  for (const el of [page.locator("main"), operator("review"), operator("request-R1")]) {
    assert.ok(
      await el.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      "Access review overflows on mobile",
    );
  }
  await second.close();
  process.stdout.write(
    "Two tabs verified review, Friday, partial failure, retry, undo, suspension, role privacy and contrast.\n",
  );
}

async function auditPractice(page, selector) {
  const require = createRequire(import.meta.url);
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  const failures = await page.evaluate(async (selector) => {
    const result = await window.axe.run(selector);
    return result.violations.flatMap((v) => v.nodes.map((n) => [v.id, n.target, n.failureSummary]));
  }, selector);
  assert.deepEqual(failures, []);
}
async function purchasing(page) {
  const home = page.url();
  await visible(page, "What would you like to try?");
  await auditPractice(page, ".task-home");
  await click(page, "Try procurement");
  await click(page, "Find contracts");
  await visible(page, "16 Apr 2027");
  await page.getByText("Why this date?").click();
  await visible(page, "Count back 30 days");
  await click(page, "Next");
  await visible(page, "Delta Telecom");
  await page.getByRole("searchbox").fill("Hosting");
  await click(page, "Search");
  await visible(page, "Grove Hosting");
  await click(page, "Ask about this contract");
  const chat = page.locator("aside");
  await chat.getByRole("textbox", { name: "Message" }).fill("Prepare an approval request.");
  await click(chat, "Send");
  await visible(chat, "I prepared a draft");
  await click(page, "Ask");
  await visible(page, "Draft · not sent");
  await click(page, "Discard unsent drafts");
  await click(page, "Understand it");
  await page.getByText("Practice a service problem").click();
  await click(page, "Slow searches");
  await click(page, "Investigate");
  await page.locator("progress").waitFor();
  await page.reload();
  await visible(page, "8 contracts checked");
  await page.getByText("Practice a service problem").click();
  await click(page, "Restore service");
  await click(page, "Exceptions only");
  await visible(page, "2 need your help");
  await page.getByText("Routine drafts (3)").click();
  await click(page, "Keep routine drafts");
  await visible(page, "Send for approval (3)");
  await click(page, "Discard unsent drafts");
  await click(page, "Review together");
  await visible(page, "Step 2 of 3");
  await click(page, "Prepare selected (3)");
  await visible(page, "Send for approval (3)");
  await click(page, "Interrupt next batch");
  await click(page, "Send for approval (3)");
  await visible(page, "No confirmation");
  await page.reload();
  await click(page, "Check receipts");
  await visible(page, "Receipt #1");
  await click(page, "Send for approval (2)");
  await visible(page, "Receipt #3");
  await auditPractice(page, ".practice");
  await click(page, "Build it");
  await page.getByText("Assistant instructions and tool schemas").click();
  await visible(page.locator(".lesson-strip"), "inspect_contract");
  await click(page, "Replay conversations");
  await click(page, "Run local replay");
  await visible(page, "Checks passed");
  await page.getByRole("combobox", { name: "Conversation", exact: true }).selectOption("3");
  await click(page, "Run local replay");
  await visible(page, "5 active · pending");
  await auditPractice(page, ".practice");
  await page.setViewportSize({ width: 375, height: 812 });
  for (const el of [
    page.locator("main"),
    page.locator(".workspace-tools"),
    page.locator(".practice"),
  ]) {
    assert.ok(await el.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), "Mobile overflow");
  }
  await page.getByRole("combobox", { name: "How to explore" }).selectOption("Use it");
  await visible(page, "What would you like to try?");
  await click(page, "Try procurement");
  await visible(page, "Receipt #3");
  assert.ok(await page.locator("main").evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  await page.setViewportSize({ width: 1380, height: 850 });
  await page.goto(home);
  process.stdout.write(
    "Verified three views, contract search, assisted drafting, background review, exception handoff, receipt recovery and replays.\n",
  );
}

// Check the actual document, including independently scrolling panes and the open drawer.
async function checkPanels(page, name) {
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

async function inspectPanels(page) {
  const home = page.url();
  const groups = JSON.parse(
    execFileSync(
      python,
      [
        "-c",
        [
          "import json",
          "from agent_core.domain.pages import BUILT_INS",
          "print(json.dumps({name: len(group.pages) for name, group in BUILT_INS.items()}))",
        ].join("\n"),
      ],
      { encoding: "utf8" },
    ),
  );
  const failures = [];
  const widths = [320, 390, 700, 701, 768, 844, 1041, 1280];
  let count = 0;
  async function inspect(name) {
    for (const width of widths) {
      await page.setViewportSize({
        width,
        height: width === 320 ? 568 : width === 844 ? 390 : 800,
      });
      // Let the media query replace the rail with the dialog or vice versa.
      await page
        .locator(width <= 700 ? ".shell > .nav-drawer" : ".shell > .navigation")
        .waitFor({ state: "attached" });
      failures.push(...(await checkPanels(page, name)));
    }
    count++;
  }

  await visible(page, "What would you like to try?");
  await inspect("Practice tasks");
  await auditPractice(page, ".workspace-tools");
  await click(page, "Try the incident lab");
  await page.locator(".ticket").first().click();
  await click(page, "Review change");
  await page.locator(".lab-detail .primary").waitFor();
  await inspect("Incident awaiting approval");
  await auditPractice(page, ".lab-detail");
  await click(page, "Ask");
  await page.locator(".chat-context").waitFor();
  await inspect("Incident assistant");
  await auditPractice(page, ".agent-pane");
  await click(page, "History");
  await page.locator(".recent-chats").waitFor();
  await inspect("Chat history");
  await click(page, "Close agent");
  await page.locator(".agent-pane").waitFor({ state: "hidden" });
  await click(page, "Build it");
  await page.locator(".workbench-actions").waitFor();
  // Keep the workspace visible when loading a URL on a wide display.
  await click(page, "Agent");
  await click(page, "Agent");
  for (const [group, total] of Object.entries(groups)) {
    for (let n = 1; n <= total; n++) {
      const url = new URL(home);
      url.search = new URLSearchParams({ group, page: String(n) });
      await page.goto(url.href);
      await page.locator(".workbench-page .block-slot").first().waitFor();
      assert.equal(await page.locator("main h1").first().textContent(), group);
      assert.equal(new URL(page.url()).search, url.search);
      await inspect(group + " / " + n);
      if (group === "The Bets" && n === 2) {
        await page.setViewportSize({ width: 320, height: 568 });
        await click(page, "FastMCP");
        // A detail aside must not trigger the mobile full-screen agent layout.
        await page.locator(".stack-detail").waitFor();
        // Move the pointer clear of the collapsed rail before switching to desktop.
        await page.mouse.move(300, 400);
        await inspect("Technology details");
        await click(page, "FastMCP");
        await page.locator(".stack-detail").waitFor({ state: "hidden" });
        await page.setViewportSize({ width: 320, height: 568 });
        await click(page, "Open navigation");
        await click(page, "Start Here");
        await page.locator(".nav-pages:not([hidden]) a").first().waitFor();
        failures.push(...(await checkPanels(page, "Mobile navigation")));
        await click(page, "Close navigation");
        await page.setViewportSize({ width: 1280, height: 800 });
      }
    }
  }
  await click(page, "New workbench");
  await page.getByLabel("Workbench name").waitFor();
  await page.getByLabel("Workbench name").hover();
  await inspect("Empty editor");
  await click(page, "Add page");
  await page.getByRole("button", { name: /Move page .* left/ }).waitFor();
  await page.getByRole("button", { name: /^Technology catalog/ }).click();
  await click(page, "Settings for Technology catalog");
  await page.getByText("Advanced", { exact: true }).click();
  await inspect("Page and block editor");
  await page.getByLabel("Workbench name").fill("W".repeat(64));
  await page.getByLabel("Workbench name").press("Enter");
  await page.locator(".group-actions summary").click();
  await button(page, "Archive workbench").waitFor();
  await inspect("Workbench menu with a long title");
  await page.locator(".group-actions summary").press("Escape");
  await page.locator(".wire summary").click();
  await inspect("Expanded wire log");
  await auditPractice(page, ".wire");
  await page.locator(".wire summary").click();
  await click(page, "Done");
  await click(page, "Agent");
  await page.getByRole("textbox", { name: "Message" }).waitFor();
  await inspect("Assistant");
  await page.getByRole("textbox", { name: "Message" }).fill("Unbroken".repeat(100));
  await inspect("Assistant with a long draft");
  await page.locator(".activity summary").click();
  await inspect("Assistant with recent activity");
  assert.deepEqual(failures, []);
  process.stdout.write(`Checked ${count} views at ${widths.join(", ")} CSS pixels.\n`);
}

async function session(browser, cwd, n) {
  const api = spawn(
    python,
    ["-m", "uvicorn", "agent_core.api:app", "--host", "127.0.0.1", "--port", "0"],
    {
      cwd,
      env: {
        ...process.env,
        AGENT_CORE_CONTRACTS_PORT: undefined,
        AGENT_CORE_STUDY: n ? String(n) : undefined,
        AGENT_CORE_MODEL: "demo",
        AGENT_CORE_DATABASE: join(cwd, "disposable.sqlite3"),
        AGENT_CORE_AUTOMATIONS: "false",
        AGENT_CORE_LEVEL: "3",
        PYDANTIC_AI_NO_BANNER: "1",
      },
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  let web, page, context;
  const errors = [];
  try {
    let port;
    const lines = createInterface({ input: api.stderr });
    for await (const line of lines) {
      port = line.match(/Uvicorn running on http:\/\/127\.0\.0\.1:(\d+)/)?.[1];
      if (port) break;
      if (line.includes("Error")) errors.push(line);
    }
    assert.ok(port, errors.join("\n") || "API failed to start");
    process.env.AGENT_API_PORT = port;
    web = await createServer({
      server: { host: "127.0.0.1", port: 0, open: false, forwardConsole: false, hmr: false },
      logLevel: "error",
    });
    await web.listen();
    context = await browser.newContext({ viewport: { width: n === 5 ? 375 : 1380, height: 850 } });
    page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(web.resolvedUrls.local[0]);
    if (process.argv.includes("--ux")) await inspectPanels(page);
    else if (n) await exercise(page, n);
    else {
      if (!process.argv.includes("--access")) await purchasing(page);
      if (!process.argv.includes("--procurement")) await collaboration(page, errors);
    }
    assert.deepEqual(errors, []);
    if (n) process.stdout.write(`Rehearsal ${n} finished\n`);
  } catch (err) {
    if (page) process.stderr.write((await page.locator("body").innerText()).slice(-1700) + "\n");
    throw err;
  } finally {
    await context?.close();
    await web?.close();
    if (api.exitCode === null && api.signalCode === null) {
      const done = once(api, "exit");
      api.kill();
      await done;
    }
  }
}

const browser = await chromium.launch();
const cwd = await mkdtemp(join(tmpdir(), "fieldwork-rehearsal-"));
try {
  await session(browser, cwd, 0);
  if (!process.argv.some((arg) => ["--ux", "--access", "--procurement"].includes(arg))) {
    for (let n = 1; n <= 5; n++) await session(browser, cwd, n);
    const report = JSON.parse(
      execFileSync(python, ["-m", "agent_core.study_report"], { cwd, encoding: "utf8" }),
    );
    assert.equal(report.submitted, 5);
    assert.equal(report.both_saved_without_reported_help, 3);
    assert.deepEqual(
      Object.values(report.sessions).map((s) => [s.owner, s.saved_unassigned_p1_view]),
      [
        ["Jo", true],
        ["Jo", true],
        ["Unassigned", false],
        ["Jo", false],
        ["Jo", true],
      ],
    );
    assert.deepEqual(report.sessions.P02.decisions, ["applied"]);
    assert.deepEqual(report.sessions.P05.decisions, ["cancelled", "applied"]);
    process.stdout.write("All five synthetic outcomes and six experiments verified.\n");
  }
} finally {
  await browser.close();
  await rm(cwd, { recursive: true, force: true });
}
