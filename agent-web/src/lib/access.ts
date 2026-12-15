import { z } from "zod";

export const accessRoles = ["employee", "operator", "manager"] as const;
const accessRoleSchema = z.enum(accessRoles);
export type AccessRole = z.infer<typeof accessRoleSchema>;

const accessSourceSchema = z.enum(["person", "agent"]);
type AccessSource = z.infer<typeof accessSourceSchema>;

const requestTimingSchema = z.enum(["now", "friday"]);
export type RequestTiming = z.infer<typeof requestTimingSchema>;

const requestStatusSchema = z.enum([
  "pending",
  "scheduled",
  "applied",
  "rejected",
  "cancelled",
  "undone",
  "partial",
]);
type RequestStatus = z.infer<typeof requestStatusSchema>;

const grantSchema = z.object({
  id: z.string(),
  system: z.string(),
  via: z.string(),
  permission: z.string(),
  unusual: z.string().nullable(),
  impact: z.string(),
  active: z.boolean(),
});
export type Grant = z.infer<typeof grantSchema>;

const personSchema = z.object({
  id: z.string(),
  name: z.string(),
  job: z.string(),
  departure: z.string().nullable(),
  version: z.number().int(),
  grants: z.array(grantSchema),
});
export type Person = z.infer<typeof personSchema>;

const requestSchema = z.object({
  id: z.string(),
  person: z.string(),
  grants: z.array(z.string()),
  version: z.number().int(),
  timing: requestTimingSchema,
  status: requestStatusSchema,
  by: accessRoleSchema,
  source: accessSourceSchema,
  failed: z.array(z.string()),
  done: z.array(z.string()).optional(),
  after: z.number().int().nullish(),
  retry_blocked: z.string().nullish(),
});
export type AccessRequest = z.infer<typeof requestSchema>;

const eventSchema = z.object({
  at: z.string(),
  actor: accessRoleSchema,
  source: accessSourceSchema,
  request: z.string().nullable(),
  person: z.string().nullable(),
  text: z.string(),
  changes: z.array(z.string()),
});

/**
 * Live Access Review state from the authorized A2UI data binding.
 * Incoming schemas stay non-strict so additional server fields pass cleanly.
 */
export const accessSchema = z.object({
  role: accessRoleSchema,
  now: z.string(),
  people: z.array(personSchema),
  requests: z.array(requestSchema),
  history: z.array(eventSchema),
  version: z.number().int(),
  can_request: z.boolean(),
  can_approve: z.boolean(),
  operator_enabled: z.boolean().default(true),
});
export type AccessView = z.infer<typeof accessSchema>;

export const ROLE_INFO: Record<AccessRole, { label: string; short: string; summary: string }> = {
  employee: {
    label: "Employee",
    short: "Own access only",
    summary: "You’re Maya. Check your own access and see what others have requested for you.",
  },
  operator: {
    label: "Operator",
    short: "Inspect & request",
    summary: "Choose permissions to remove and send a request to a manager.",
  },
  manager: {
    label: "Manager",
    short: "Approve & oversee",
    summary:
      "Check what would change, then approve or reject the request. You can also move the clock forward.",
  },
};

export type StatusTone = "warn" | "info" | "good" | "risk" | "muted";

export const STATUS_INFO: Record<RequestStatus, { label: string; tone: StatusTone }> = {
  pending: { label: "Pending approval", tone: "warn" },
  scheduled: { label: "Scheduled for Friday", tone: "info" },
  partial: { label: "Partially applied", tone: "risk" },
  applied: { label: "Applied", tone: "good" },
  rejected: { label: "Rejected", tone: "risk" },
  cancelled: { label: "Cancelled", tone: "muted" },
  undone: { label: "Undone", tone: "muted" },
};

function isDirectVia(via: string): boolean {
  return via.trim().toLowerCase() === "direct";
}

export function viaLabel(via: string): string {
  return isDirectVia(via) ? "Direct grant" : `Group: ${via}`;
}

export function timingLabel(timing: RequestTiming): string {
  return timing === "now" ? "Now (on approval)" : "On Friday";
}

export function sourceLabel(source: AccessSource): string {
  return source === "agent" ? "Assistant" : "Person";
}

export function roleLabel(role: AccessRole): string {
  return ROLE_INFO[role].label;
}

export function findPerson(people: readonly Person[], id: string | null): Person | undefined {
  if (!id) return undefined;
  return people.find((person) => person.id === id);
}

export function findGrant(
  people: readonly Person[],
  personId: string,
  grantId: string,
): Grant | undefined {
  return findPerson(people, personId)?.grants.find((grant) => grant.id === grantId);
}

export type AccessPathGroup = {
  key: string;
  label: string;
  direct: boolean;
  grants: Grant[];
  activeCount: number;
  unusualCount: number;
};

/** Groups a person's grants into Direct vs named groups to show access relationships. */
export function groupGrantsByPath(grants: readonly Grant[]): AccessPathGroup[] {
  const byKey = new Map<string, AccessPathGroup>();
  for (const grant of grants) {
    const direct = isDirectVia(grant.via);
    const key = direct ? "__direct__" : `group:${grant.via}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.grants.push(grant);
      if (grant.active) {
        existing.activeCount += 1;
        if (grant.unusual) existing.unusualCount += 1;
      }
    } else {
      byKey.set(key, {
        key,
        label: direct ? "Direct grants" : grant.via,
        direct,
        grants: [grant],
        activeCount: grant.active ? 1 : 0,
        unusualCount: grant.active && grant.unusual ? 1 : 0,
      });
    }
  }
  return [...byKey.values()].sort((a, b) => Number(b.direct) - Number(a.direct));
}

export type PersonSummary = {
  active: number;
  removed: number;
  unusualActive: number;
  openRequests: number;
};

export function summarizePerson(person: Person, requests: readonly AccessRequest[]): PersonSummary {
  let active = 0;
  let removed = 0;
  let unusualActive = 0;
  for (const grant of person.grants) {
    if (grant.active) {
      active += 1;
      if (grant.unusual) unusualActive += 1;
    } else {
      removed += 1;
    }
  }
  const openRequests = requests.filter(
    (req) =>
      !req.retry_blocked &&
      req.person === person.id &&
      (req.status === "pending" || req.status === "scheduled" || req.status === "partial"),
  ).length;
  return { active, removed, unusualActive, openRequests };
}

export type GrantRequestTag = {
  requestId: string;
  label: string;
  tone: StatusTone;
};

export function grantRequestTags(
  personId: string,
  grantId: string,
  requests: readonly AccessRequest[],
): GrantRequestTag[] {
  const tags: GrantRequestTag[] = [];
  for (const req of requests) {
    if (req.retry_blocked || req.person !== personId || !req.grants.includes(grantId)) continue;
    if (req.status === "pending") {
      tags.push({ requestId: req.id, label: "Pending approval", tone: "warn" });
    } else if (req.status === "scheduled") {
      tags.push({ requestId: req.id, label: "Scheduled for Friday", tone: "info" });
    } else if (req.status === "partial" && req.failed.includes(grantId)) {
      tags.push({ requestId: req.id, label: "Removal failed", tone: "risk" });
    }
  }
  return tags;
}

export function isActionableStatus(status: RequestStatus): boolean {
  return status === "pending" || status === "partial" || status === "scheduled";
}
