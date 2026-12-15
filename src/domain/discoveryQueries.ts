/**
 * Discovery query configuration from Admin (engine #385 phase A, `docs/discovery-query-commands.md`). Shared by the
 * form and the BFF so both apply exactly the Engine's rules before a request is sent; the Engine checks them again,
 * plus the provider catalog and its per-execution budget.
 */
import { parseDiscoveryCron } from "./discoveryCron";

export const discoveryQueryOperations = ["update", "pause", "resume", "schedule"] as const;
export type DiscoveryQueryOperation = (typeof discoveryQueryOperations)[number];
export type DiscoveryQueryCommand = "create" | DiscoveryQueryOperation;

export const discoveryQueryActions: Record<DiscoveryQueryCommand, string> = {
  create: "DISCOVERY_QUERY_CREATE",
  update: "DISCOVERY_QUERY_UPDATE",
  pause: "DISCOVERY_QUERY_PAUSE",
  resume: "DISCOVERY_QUERY_RESUME",
  schedule: "DISCOVERY_QUERY_SCHEDULE",
};

/**
 * Run request (engine #419 phase B): records that an admin wants the query run once. The Web never runs it: the
 * operator's Discovery Job (action `requested`) serves one pending request per invocation, with the usual quota.
 */
export const discoveryRunRequestAction = "DISCOVERY_QUERY_RUN";
export const discoveryRunRequestOutcomes = ["QUEUED", "ALREADY_QUEUED"] as const;
export type DiscoveryRunRequestOutcome = (typeof discoveryRunRequestOutcomes)[number];
/** 409 codes of a request the Engine refuses without a receipt (paused query, provider off, running, no quota). */
export const discoveryRunRequestRefusals = [
  "QUERY_DISABLED",
  "PROVIDER_DISABLED",
  "EXECUTION_IN_PROGRESS",
  "QUOTA_EXHAUSTED",
] as const;

export interface DiscoveryRunRequestReceipt {
  commandKey: string;
  action: typeof discoveryRunRequestAction;
  queryId: string;
  configurationVersion: number;
  outcome: DiscoveryRunRequestOutcome;
  /** QUEUED: this command's own key. ALREADY_QUEUED: the key of the request still pending for the query. */
  queuedCommandKey: string;
  recordedAt: string;
}

/** Names the Engine may list in `changedFields`; the receipt never carries their values. */
export const discoveryQueryFields = [
  "providerKey",
  "queryText",
  "enabled",
  "activityContext",
  "geographicScope",
  "localeHint",
  "resultLimit",
  "requestBudget",
  "scheduleExpression",
] as const;
export type DiscoveryQueryField = (typeof discoveryQueryFields)[number];

export interface DiscoveryQueryDefinition {
  providerKey: string;
  queryText: string;
  activityContext: string | null;
  geographicScope: string | null;
  localeHint: string | null;
  resultLimit: number;
  requestBudget: number;
}

export interface DiscoveryQueryState extends DiscoveryQueryDefinition {
  queryId: string;
  configurationVersion: number;
  enabled: boolean;
  scheduleExpression: string | null;
  /**
   * Engine #432: instant of the oldest pending run request, or `null` when there is none. ABSENT (key missing) while
   * the Engine's run-requests option is off: the state is unknown, which is not the same as `null`.
   */
  pendingRunRequest?: string | null;
}

/** ISO-8601 instant with an explicit offset, as the Engine writes it; anything else is not a pending-request time. */
export function isPendingRunRequestInstant(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 64 &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

export interface DiscoveryQueryReceipt {
  commandKey: string;
  action: string;
  queryId: string;
  previousConfigurationVersion: number | null;
  configurationVersion: number;
  enabled: boolean;
  scheduled: boolean;
  changedFields: DiscoveryQueryField[];
  recordedAt: string;
}

/**
 * The Engine reads at most 4096 bytes of a query command body (`EditorialDiscoveryQueryController.MAX_BYTES`). Texts
 * within their character limits can still exceed it in UTF-8 (1024 CJK characters are ~3 KB), so the form and the
 * BFF measure the exact JSON the Engine will receive and refuse it with a clear message instead of a generic 400.
 */
export const discoveryQueryMaxBodyBytes = 4096;
export function discoveryQueryBodyBytes(body: Record<string, unknown>): number {
  return new TextEncoder().encode(JSON.stringify(body)).byteLength;
}

export const providerKeyPattern = /^[a-z][a-z0-9_-]{0,63}$/;
export const discoveryTextLimits = { queryText: 1024, activityContext: 128, geographicScope: 256, localeHint: 35 };

/** Engine `text()`: trimmed, not blank, no ISO control characters and at most `max` code points. */
export function isDiscoveryText(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value === value.trim() &&
    [...value].length <= max &&
    !/[\u0000-\u001f\u007f-\u009f]/u.test(value)
  );
}

function boundedInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

/** `null` when valid; otherwise the first field the Engine would reject. Optional texts are absent or `null`. */
export function invalidDefinitionField(value: Record<string, unknown>): keyof DiscoveryQueryDefinition | null {
  if (typeof value.providerKey !== "string" || !providerKeyPattern.test(value.providerKey)) return "providerKey";
  if (!isDiscoveryText(value.queryText, discoveryTextLimits.queryText)) return "queryText";
  for (const name of ["activityContext", "geographicScope", "localeHint"] as const) {
    const text = value[name];
    if (text !== undefined && text !== null && !isDiscoveryText(text, discoveryTextLimits[name])) return name;
  }
  if (!boundedInteger(value.resultLimit, 1, 1000)) return "resultLimit";
  if (!boundedInteger(value.requestBudget, 1, 100)) return "requestBudget";
  return null;
}

export function toDefinition(value: Record<string, unknown>): DiscoveryQueryDefinition {
  const optional = (text: unknown) => (typeof text === "string" ? text : null);
  return {
    providerKey: value.providerKey as string,
    queryText: value.queryText as string,
    activityContext: optional(value.activityContext),
    geographicScope: optional(value.geographicScope),
    localeHint: optional(value.localeHint),
    resultLimit: value.resultLimit as number,
    requestBudget: value.requestBudget as number,
  };
}

/** A schedule the Engine accepts: numeric five-field cron, trimmed, ≤ 256 characters. */
export function isDiscoverySchedule(value: unknown): value is string {
  return typeof value === "string" && isDiscoveryText(value, 256) && parseDiscoveryCron(value) !== null;
}
