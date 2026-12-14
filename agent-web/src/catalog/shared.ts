import type { RecordRef } from "../lib/conversation";
import { createContext } from "react";
import { CommonSchemas } from "@a2ui/web_core/v1_0";
import { z } from "zod";
import type { Action } from "../lib/console";

/**
 * How a block calls a tool. A page provides the workspace action; a preview
 * card in the chat provides one that only changes the card (PreviewCard.tsx).
 */
export const Actions = createContext<Action>(async () => false);

/** The level the console runs at (View.level.number). App provides it once. */
export const AgentLevel = createContext(0);

/**
 * Opens a conversation in the agent drawer. App provides it for pages; a
 * preview card inside a conversation leaves it unset and shows no link.
 */
export const OpenThread = createContext<((id: string, title: string) => void) | undefined>(
  undefined,
);

/** Props the server sets on every block (agent_core.surface.project). */
export const blockProps = z.object({
  data: CommonSchemas.DynamicValue,
  notify: z.enum(["wake", "stage"]),
  text: z.string(),
  scope: z.number().int().optional(),
});

/** Only live tables offer a selection for the next turn. */
export const RecordFocus = createContext<{
  record?: RecordRef;
  select: (record?: RecordRef) => void;
} | null>(null);
