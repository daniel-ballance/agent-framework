import assert from "node:assert/strict";
import { click } from "./controls.mjs";

const text = (text) => ({ component: "Text", text });
const card = (...children) => ({ component: "Card", children });
const blocks = [
  card(text("Project pulse"), {
    component: "Row",
    children: ["Delivery\n78% complete", "Open tasks\n12", "Team capacity\n82%"].map((s) =>
      card(text(s)),
    ),
  }),
  card(
    text("Planning board"),
    text("Review the launch checklist"),
    { component: "Divider" },
    { component: "ChoicePicker", text: "Priority\nHigh\nMedium\nLow" },
    { component: "CheckBox", text: "Ready for review" },
    { component: "TextField", text: "Planning note" },
    { component: "Button" },
  ),
];

export async function cards({ page, url, capture, checks, case: scenario }) {
  const live = scenario === "live-cards";
  await page.goto(url);
  await click(page, "Build it");
  await page.locator(".workbench-actions").waitFor();
  const group = {
    version: 1,
    title: "Project desk",
    pages: [{ title: "Overview", blocks: live ? [] : blocks }],
  };
  await page.locator('input[type="file"]').setInputFiles({
    name: "desk.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(group)),
  });
  await click(page, "Done");
  const panels = page.locator(".block-slot > a2ui-card");
  if (live) {
    if (!(await page.locator(".agent-pane").isVisible())) await click(page, "Agent");
    const message = page.getByRole("textbox", { name: "Message" });
    await message.fill(
      "Add two custom A2UI cards here with illustrative data you choose. Make a project pulse with three metrics in a row, and a planning board with tasks, a priority selector, checkbox, planning note field and reset button.",
    );
    await message.press("Enter");
    await panels.nth(1).waitFor({ timeout: 120000 });
    await page.locator(".messages .Agent").last().waitFor({ timeout: 60000 });
    await capture("agent");
    await click(page, "Close agent");
  }
  await panels.nth(1).waitFor();
  await page.reload();
  await panels.nth(1).waitFor();
  if (await page.locator(".agent-pane").isVisible()) await click(page, "Close agent");
  const row = panels.first().locator("a2ui-basic-row").first();
  const controls = panels.nth(1);
  const note = controls.getByRole("textbox");
  const choice = controls.getByRole("radio").first();
  const ready = controls.getByRole("checkbox").first();
  for (const [width, colorScheme] of [
    [1280, "light"],
    [375, "dark"],
  ]) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width, height: 850 });
    const rects = await row
      .locator(":scope > *")
      .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()));
    assert.equal(rects.length, 3);
    assert.ok(
      rects.every(
        (rect, i) =>
          rect.width > 0 &&
          (!i || (width === 375 ? rect.top > rects[i - 1].bottom : rect.left > rects[i - 1].right)),
      ),
      "Separate metrics and stack on phones",
    );
    assert.ok(
      await panels.evaluateAll((items) => items.every((x) => x.scrollWidth <= x.clientWidth + 1)),
      "Card overflow",
    );
    if (!live) {
      assert.match(await row.innerText(), /Delivery\n78% complete/);
      const title = panels.first().getByText("Project pulse", { exact: true });
      assert.ok(
        await title.evaluate(
          (el) =>
            Number(getComputedStyle(el).fontWeight) >
            Number(getComputedStyle(document.body).fontWeight),
        ),
        "Card title needs visible emphasis",
      );
    }
    const matchesTheme = () =>
      note.evaluate((el) => {
        const field = getComputedStyle(el);
        const root = getComputedStyle(document.documentElement);
        return (
          field.backgroundColor === root.backgroundColor &&
          field.color !== field.backgroundColor &&
          field.colorScheme === root.colorScheme
        );
      });
    assert.ok(await matchesTheme(), "Input should match the page surface");
    if (!live) {
      const style = await page.addStyleTag({ content: ":root { --surface: var(--tint); }" });
      assert.ok(await matchesTheme(), "Input must follow a change to the shared surface token");
      await style.evaluate((el) => el.remove());
    }
    await capture("metrics-" + width, panels.first());
    await choice.check();
    await ready.check();
    await note.fill("Review release notes");
    assert.equal(await note.inputValue(), "Review release notes");
    assert.ok((await choice.isChecked()) && (await ready.isChecked()));
    await capture("planning-" + width, controls);
    await controls.getByRole("button", { name: "Reset inputs" }).click();
    await page.waitForFunction(
      () =>
        !document.querySelector(".block-slot input:checked") &&
        !document.querySelector(".block-slot input[type=text]").value,
    );
    checks.push(
      "Cards persisted, metrics fit, controls readable and reset at " +
        width +
        "px (" +
        colorScheme +
        ")",
    );
  }
}
