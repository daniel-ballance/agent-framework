// Five synthetic browser sessions. Never start the participant API or reuse its data.
import assert from "node:assert/strict";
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

async function session(browser, cwd, n) {
  const api = spawn(
    python,
    ["-m", "uvicorn", "agent_core.api:app", "--host", "127.0.0.1", "--port", "0"],
    {
      cwd,
      env: {
        ...process.env,
        AGENT_CORE_STUDY: String(n),
        AGENT_CORE_LEVEL: "3",
        PYDANTIC_AI_NO_BANNER: "1",
      },
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  let web, page;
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
      server: { host: "127.0.0.1", port: 0, open: false, forwardConsole: false },
      logLevel: "error",
    });
    await web.listen();
    page = await browser.newPage({ viewport: { width: n === 5 ? 375 : 1380, height: 850 } });
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(web.resolvedUrls.local[0]);
    await exercise(page, n);
    assert.deepEqual(errors, []);
    process.stdout.write(`Rehearsal ${n} finished\n`);
  } catch (err) {
    if (page) process.stderr.write((await page.locator("body").innerText()).slice(-1700) + "\n");
    throw err;
  } finally {
    await page?.close();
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
} finally {
  await browser.close();
  await rm(cwd, { recursive: true, force: true });
}
