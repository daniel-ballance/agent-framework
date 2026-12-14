import { v4 } from "uuid";

// Each browser document owns its navigation. MCP and chat follow the same tab.
export const tabHeaders = { "X-Fieldwork-Tab": v4() };
