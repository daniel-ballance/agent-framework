// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { GroupActions } from "../GroupActions";
import { Report } from "./Records";
import type { Group } from "../lib/console";

vi.mock("../lib/console", () => ({
  getClient: async () => ({
    listTools: async () => ({
      tools: [
        {
          name: "update_sync_demo",
          title: "Tune sandbox",
          description: "Sample polling interval changes",
          _meta: {
            "agent-core/form": {
              dataset: "Sync & Polling Sandbox",
              key: "channel",
              columns: { channel: "Channel", seconds: "Interval (sec)", mode: "Mode" },
            },
          },
          inputSchema: {
            required: ["revision", "channel", "seconds", "mode"],
            properties: {
              revision: { type: "integer" },
              channel: { type: "string", enum: ["Active thread"] },
              seconds: { type: "integer", minimum: 1, maximum: 60 },
              mode: { type: "string", enum: ["Auto", "Manual"] },
            },
          },
        },
        {
          name: "set_channel_mode",
          title: "Set channel mode",
          description: "Choose the polling mode",
          _meta: {
            "agent-core/form": {
              dataset: "Sync & Polling Sandbox",
              key: "channel",
              columns: { channel: "Channel", mode: "Mode" },
            },
          },
          inputSchema: {
            required: ["revision", "channel", "mode"],
            properties: {
              revision: { type: "integer" },
              channel: { type: "string" },
              mode: { type: "string", enum: ["Auto", "Manual"] },
            },
          },
        },
      ],
    }),
  }),
}));
afterEach(cleanup);

Object.assign(HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.open = true;
  },
  close(this: HTMLDialogElement, value = "") {
    this.returnValue = value;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  },
});

test("MCP metadata supplies labels, limits, choices and the original row revision", async () => {
  const data = {
    title: "Polling sandbox records",
    dataset: "Sync & Polling Sandbox",
    revision: 9,
    columns: ["Channel", "Interval (sec)", "Mode"],
    rows: [["Active thread", "4", "Manual"]],
  };
  const act = vi.fn(async () => true);
  const { rerender } = render(<Report data={data} act={act} notify="wake" />);
  fireEvent.click(await screen.findByRole("button", { name: "Tune sandbox · Active thread" }));
  expect(screen.getByText("Set channel mode")).toBeTruthy();
  const input = screen.getByLabelText(/Interval \(sec\)/);
  expect(input.getAttribute("min")).toBe("1");
  expect(input.getAttribute("max")).toBe("60");
  expect(screen.getByDisplayValue("Manual")).toBeTruthy();
  fireEvent.change(input, { target: { value: "0" } });
  fireEvent.click(screen.getByText("Save changes"));
  expect(act).not.toHaveBeenCalled();
  rerender(<Report data={{ ...data, revision: 10 }} act={act} notify="wake" />);
  fireEvent.change(input, { target: { value: "15" } });
  fireEvent.click(screen.getByText("Save changes"));
  expect(act).toHaveBeenCalledWith(
    "update_sync_demo",
    { revision: 9, channel: "Active thread", seconds: 15, mode: "Manual" },
    "wake",
  );
  expect(await screen.findByText(/Active thread · Interval \(sec\) → 15/)).toBeTruthy();
});

test("custom workbenches can be exported and archived from the actions menu", () => {
  const group: Group = {
    title: "Custom tour",
    version: 1,
    pages: [{ title: "Overview", blocks: [{ component: "Summary", text: "", notify: "stage" }] }],
  };
  const archive = vi.fn();
  render(<GroupActions group={group} archive={archive} />);
  fireEvent.click(screen.getByLabelText("Workbench actions"));
  expect(screen.getByText("Export JSON")).toBeTruthy();
  fireEvent.click(screen.getByText("Archive workbench"));
  expect(archive).toHaveBeenCalledOnce();
});
