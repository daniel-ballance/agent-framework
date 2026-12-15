import { cards } from "./cards.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { button, checkPanels, click, visible } from "./controls.mjs";

const cases = {
  "custom-cards": ["The Bets", cards],
  "live-cards": ["The Bets", cards],
  "workspace-navigation": ["Incident lab", navigation],
  "incident-recovery": ["Incident lab", recovery],
  "access-collaboration": ["Access review", access],
};
const flag = { type: "boolean" };
const { values } = parseArgs({
  options: { case: { type: "string" }, access: flag, procurement: flag, ux: flag },
});
export const selectedCase = values.case;
if (
  Object.keys(values).length > 1 ||
  (selectedCase !== undefined && !Object.hasOwn(cases, selectedCase))
)
  throw new Error("Choose one mode or --case " + Object.keys(cases).join(" | "));

function tool(request) {
  if (request.method() === "POST" && new URL(request.url()).pathname === "/mcp/")
    return request.postDataJSON()?.params?.name;
}

async function snapshot(response) {
  const { result } = await response.json();
  assert.ok(result?.structuredContent && !result.isError, "MCP must return a snapshot");
  return result.structuredContent;
}

async function navigation({ page, url, capture, checks }) {
  for (const width of [390, 700, 701, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(url);
    await page.locator(".ticket").filter({ hasText: "INC001" }).waitFor();
    const mobile = width <= 700;
    await page
      .locator(mobile ? ".shell > .nav-drawer" : ".shell > .navigation")
      .waitFor({ state: "attached" });
    await capture("workspace-" + width);
    assert.deepEqual(await checkPanels(page, "Workspace"), []);
    if (mobile) {
      const trigger = button(page, "Open navigation");
      await trigger.press("Enter");
      const drawer = page.getByRole("dialog", { name: "Navigation" });
      await drawer.waitFor();
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "hidden" });
      assert.ok(
        await trigger.evaluate((e) => e === document.activeElement),
        "Escape restores focus",
      );
      await trigger.press("Enter");
    }
    const nav = page.getByRole("navigation", { name: "Primary" });
    await button(nav, "Practice tasks").press("Enter");
    const destination = nav.getByRole("link", { name: "Access review", exact: true });
    await destination.waitFor();
    await capture("navigation-" + width);
    const [reply] = await Promise.all([
      page.waitForResponse((r) => tool(r.request()) === "open_page"),
      destination.press("Enter"),
    ]);
    const view = await snapshot(reply);
    assert.equal(view.group.title, "Access review");
    assert.equal(view.page, 0);
    const maya = page.getByTestId("access-person-maya");
    await maya.waitFor();
    assert.equal(new URL(page.url()).search, "?group=Access+review&page=1");
    await page.reload();
    await maya.waitFor();
    checks.push({
      width,
      layout: mobile ? "drawer + Escape" : "left rail",
      destination: view.group.title,
      revision: view.revision,
      reloaded: true,
    });
  }
}

async function recovery({ page, url, capture, checks, calls }) {
  await page.goto(url);
  const ticket = page.locator(".ticket").filter({ hasText: "INC001" });
  await ticket.click();
  await page.getByLabel("New owner").selectOption("Jo");
  await click(page, "Review change");
  await button(page, "Assign").waitFor();
  await capture("approval");
  let operation;
  await page.route("**/mcp/", async (route) => {
    if (tool(route.request()) !== "decide_incident") return route.continue();
    operation = route.request().postDataJSON().params.arguments.proposal.operation;
    const reply = await route.fetch();
    const saved = await snapshot(reply);
    await reply.dispose();
    assert.equal(saved.desk.receipts[operation].result, "applied");
    await route.abort("connectionreset");
  });
  await click(page, "Assign");
  await visible(page.locator(".lab-card .outcome"), "I checked the saved result");
  await capture("recovered");
  const [reply] = await Promise.all([
    page.waitForResponse((r) => tool(r.request()) === "open_page"),
    page.reload(),
  ]);
  const view = await snapshot(reply);
  await visible(ticket, "Jo");
  assert.equal(calls.filter((c) => c.name === "decide_incident").length, 1);
  assert.deepEqual(Object.keys(view.desk.receipts), [operation]);
  const receipt = view.desk.receipts[operation];
  assert.equal(receipt.result, "applied");
  assert.equal(receipt.proposal.record, "INC001");
  assert.equal(view.desk.rows.find((row) => row.id === "INC001").owner, "Jo");
  checks.push({
    operation,
    record: receipt.proposal.record,
    owner: "Jo",
    result: receipt.result,
    decisions: 1,
    reloaded: true,
  });
}

async function access({ page, url, errors, capture, collaboration, calls, checks }) {
  await page.goto(url);
  await collaboration(page, errors, capture);
  const actions = calls.filter((c) => c.name === "manage_access").map((c) => c.action);
  assert.deepEqual(actions, ["approve", "advance", "retry", "undo", "revoke", "restore"]);
  checks.push({ tabs: 2, request: "R1", actions, employeePrivacy: true });
}

export async function verifyCase(page, base, errors, collaboration) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const commit = git("rev-parse", "HEAD");
  const root = resolve("../.agent-core/evidence", commit.slice(0, 12));
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(join(root, selectedCase + "-"));
  process.stdout.write("Evidence in " + dir + "\n");
  const context = page.context();
  const [group, run] = cases[selectedCase];
  const route = "?" + new URLSearchParams({ group, page: "1" });
  const result = {
    case: selectedCase,
    commit,
    dirty: !!git("status", "--porcelain"),
    route,
    browser: context.browser().version(),
    status: "failed",
    checks: [],
    calls: [],
    screenshots: [],
    errors,
  };
  context.on("request", (request) => {
    const name = tool(request);
    if (!name) return;
    const { action, revision } = request.postDataJSON().params.arguments ?? {};
    result.calls.push({ name, action, revision });
  });
  const capture = async (name, target = page) => {
    const file = name + ".png";
    await target.screenshot({ path: join(dir, file), animations: "disabled" });
    result.screenshots.push(file);
  };
  await context.tracing.start({ screenshots: true, snapshots: true });
  try {
    await run({ page, url: base + route, capture, collaboration, ...result });
    assert.deepEqual(errors, []);
    await capture("complete");
    result.status = "passed";
  } catch (error) {
    result.failure = String(error);
    await capture("failure").catch((e) => errors.push(String(e)));
    throw error;
  } finally {
    await writeFile(join(dir, "results.json"), JSON.stringify(result, null, 2) + "\n");
    await context.tracing.stop({ path: join(dir, "trace.zip") });
  }
}
