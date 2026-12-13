// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { GroupActions } from "./GroupActions";
import { Report } from "./Report";
import type { Group } from "./lib/console";

vi.mock("./lib/console", () => ({
  operationNames: ["update_client_profile"],
  getClient: async () => ({
    listTools: async () => ({
      tools: [
        {
          name: "update_client_profile",
          title: "Change schedule",
          description: "Sample profile changes",
          _meta: {
            "agent-core/form": {
              dataset: "Profiles",
              key: "profile",
              columns: { profile: "Name", minutes: "Delay", channel: "Track" },
            },
          },
          inputSchema: {
            required: ["revision", "profile", "minutes", "channel"],
            properties: {
              revision: { type: "integer" },
              profile: { type: "string", enum: ["Studio"] },
              minutes: { type: "integer", minimum: 7, maximum: 42 },
              channel: { type: "string", enum: ["A", "B"] },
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
    title: "Profiles",
    dataset: "Profiles",
    revision: 9,
    columns: ["Name", "Delay", "Track"],
    rows: [["Studio", "14", "B"]],
  };
  const act = vi.fn(async () => true);
  const { rerender } = render(<Report data={data} act={act} notify="wake" />);
  fireEvent.click(await screen.findByRole("button", { name: "Change schedule · Studio" }));
  const input = screen.getByLabelText(/Delay/);
  expect(input.getAttribute("min")).toBe("7");
  expect(input.getAttribute("max")).toBe("42");
  expect(screen.getByDisplayValue("B")).toBeTruthy();
  fireEvent.change(input, { target: { value: "5" } });
  fireEvent.click(screen.getByText("Save changes"));
  expect(act).not.toHaveBeenCalled();
  rerender(<Report data={{ ...data, revision: 10 }} act={act} notify="wake" />);
  fireEvent.change(input, { target: { value: "15" } });
  fireEvent.click(screen.getByText("Save changes"));
  expect(act).toHaveBeenCalledWith(
    "update_client_profile",
    { revision: 9, profile: "Studio", minutes: 15, channel: "B" },
    "wake",
  );
  expect(await screen.findByText(/Studio · Delay → 15/)).toBeTruthy();
});

test("locked groups can be cloned and custom groups can be exported", () => {
  const group: Group = {
    title: "Fleet",
    version: 1,
    pages: [{ title: "Overview", blocks: [{ component: "Summary", text: "", notify: "stage" }] }],
  };
  const edit = vi.fn();
  const { rerender } = render(<GroupActions group={group} archive={vi.fn()} locked edit={edit} />);
  fireEvent.click(screen.getByLabelText("Page group actions"));
  expect(screen.queryByText("Export JSON")).toBeNull();
  fireEvent.click(screen.getByText("Clone to Workbenches"));
  expect(edit).toHaveBeenCalledWith({ ...group, title: "Fleet workbench" });
  rerender(<GroupActions group={group} archive={vi.fn()} locked={false} edit={edit} />);
  fireEvent.click(screen.getByLabelText("Page group actions"));
  expect(screen.getByText("Export JSON")).toBeTruthy();
  expect(screen.getByText("Archive workbench")).toBeTruthy();
  expect(screen.queryByText("Clone to Workbenches")).toBeNull();
});
