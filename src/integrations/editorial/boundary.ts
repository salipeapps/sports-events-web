import "server-only";

import { randomUUID } from "node:crypto";
import { decodeReason, isAsciiReason } from "@/domain/editorialImport";
import { decodeOrganizerRegistration, isSafeRegistrationUrl } from "@/domain/registration";
import {
  discoveryQueryActions,
  discoveryQueryBodyBytes,
  discoveryQueryFields,
  discoveryQueryMaxBodyBytes,
  discoveryRunRequestAction,
  discoveryRunRequestOutcomes,
  discoveryRunRequestRefusals,
  invalidDefinitionField,
  isDiscoveryText,
  isDiscoverySchedule,
  isPendingRunRequestInstant,
  toDefinition,
  type DiscoveryQueryCommand,
  type DiscoveryQueryField,
  type DiscoveryQueryReceipt,
  type DiscoveryQueryState,
  type DiscoveryRunRequestOutcome,
  type DiscoveryRunRequestReceipt,
} from "@/domain/discoveryQueries";
import {
  isApprovedStagingDeployment,
  workloadIdentityConfig,
  workloadToken,
} from "@/integrations/engine/workloadIdentity";
import { getDiscoveryAccessToken, type DiscoveryTokenResult } from "@/integrations/auth/discoveryToken";
import {
  composeTrustReason,
  isOfficialChannelOrigin,
  isOrganizerOfficialUrl,
  isValidAlias,
  isValidOrganizerName,
  maxAliasLength,
  organizerAction,
  organizerPath,
  organizerStatus,
  type OrganizerReceipt,
  trustActions,
  trustMethod,
  trustOperations,
  trustPath,
  trustStatuses,
  type TrustOperation,
  type TrustReceipt,
} from "@/domain/editorialTrust";
import { EditorialInspectionError, normalizeInspection } from "./inspection";

type Operation = "inspect" | "command" | "import";
type ErrorCode =
  | "NOT_CONFIGURED"
  | "INVALID_REQUEST"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "WRITE_UNAVAILABLE"
  | "INCOMPATIBLE_CONTRACT";
type Access = Extract<DiscoveryTokenResult, { status: "authorized" }>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const actions = ["APPROVE", "REJECT", "CORRECT", "RESOLVE_CONFLICTS", "PUBLISH", "SUSPEND", "REVERIFY"] as const;
const categories = ["yoga", "running", "hiking", "cycling", "fitness", "swimming", "dance", "other"];
const status: Record<ErrorCode, number> = {
  NOT_CONFIGURED: 404,
  INVALID_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  WRITE_UNAVAILABLE: 503,
  INCOMPATIBLE_CONTRACT: 503,
};

export class EditorialBffError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}
function fail(code: ErrorCode): never {
  throw new EditorialBffError(code);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function str(value: unknown): value is string {
  return typeof value === "string";
}
function exactKeys(body: Record<string, unknown>, keys: string[]) {
  if (Object.keys(body).length !== keys.length || keys.some((key) => !Object.hasOwn(body, key)))
    fail("INVALID_REQUEST");
}
function isUuid(value: unknown): value is string {
  return str(value) && uuid.test(value);
}
function isPositiveVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function isValidReason(value: unknown): boolean {
  return str(value) && value.trim().length > 0 && value.length <= 1000 && !/[\x00-\x1f]/.test(value);
}
function isHttpsVerificationUrl(value: unknown, registrationVerified = false): boolean {
  if (!str(value) || value.length > 2048) return false;
  try {
    // Preserve the audited evidence URI for Java's equality check; WHATWG serialization can change it.
    if (registrationVerified) return isSafeRegistrationUrl(value);
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !!url.hostname &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !url.port &&
      url.href === value
    );
  } catch {
    return false;
  }
}
export function validateEditorialCommand(
  value: unknown,
): { action: (typeof actions)[number] } & Record<string, unknown> {
  if (
    !isRecord(value) ||
    !actions.includes(value.action as (typeof actions)[number]) ||
    !isPositiveVersion(value.expectedVersion) ||
    value.expectedVersion < 1 ||
    !isPositiveVersion(value.expectedRevision) ||
    !isValidReason(value.reason)
  )
    fail("INVALID_REQUEST");
  const action = value.action as (typeof actions)[number];
  const common = ["action", "expectedVersion", "expectedRevision", "reason"];
  if (action === "APPROVE") {
    exactKeys(value, [
      ...common,
      "verificationUrl",
      "category",
      ...(Object.hasOwn(value, "registrationVerified") ? ["registrationVerified"] : []),
    ]);
    if (Object.hasOwn(value, "registrationVerified") && value.registrationVerified !== true) fail("INVALID_REQUEST");
    if (
      !isHttpsVerificationUrl(value.verificationUrl, value.registrationVerified === true) ||
      !categories.includes(value.category as string)
    )
      fail("INVALID_REQUEST");
  } else if (action === "REVERIFY") {
    exactKeys(value, [...common, "verificationUrl", "registrationVerified"]);
    if (value.registrationVerified !== true || !isHttpsVerificationUrl(value.verificationUrl, true))
      fail("INVALID_REQUEST");
  } else if (action === "CORRECT") {
    exactKeys(value, [...common, "correction"]);
    if (!isRecord(value.correction)) fail("INVALID_REQUEST");
    if (Object.hasOwn(value.correction, "registration") && value.correction.registration !== null) {
      try {
        const registration = decodeOrganizerRegistration(value.correction.registration, true);
        if (registration.method === "OPEN_ACCESS" && value.correction.registrationUri !== null) fail("INVALID_REQUEST");
      } catch {
        fail("INVALID_REQUEST");
      }
    }
  } else if (action === "RESOLVE_CONFLICTS") {
    exactKeys(value, [...common, "conflictEvidenceIds"]);
    const ids = value.conflictEvidenceIds;
    if (
      !Array.isArray(ids) ||
      ids.length < 1 ||
      ids.length > 100 ||
      !ids.every(isUuid) ||
      new Set(ids).size !== ids.length
    )
      fail("INVALID_REQUEST");
  } else exactKeys(value, common);
  return value as { action: (typeof actions)[number] } & Record<string, unknown>;
}

export function editorialB1Enabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    isApprovedStagingDeployment(env) &&
    env.EDITORIAL_B1_ENABLED === "enabled" &&
    env.DISCOVERY_STAGING_SMOKE_ENABLED !== "enabled" &&
    ((env.EDITORIAL_REGISTRATION_ENABLED !== "enabled" &&
      env.EDITORIAL_ENGINE_REVIEWED_SHA === "eb4f4f5604a27ec410cdb5342ea5ef89a8b4378c") ||
      (env.EDITORIAL_REGISTRATION_ENABLED === "enabled" &&
        (env.EDITORIAL_ENGINE_REVIEWED_SHA === "fd593be3d44c48080fd211c2b390e0a055133e3a" ||
          env.EDITORIAL_ENGINE_REVIEWED_SHA === "36480eea25d392a90050cf49466cf55dd478e392" ||
          env.EDITORIAL_ENGINE_REVIEWED_SHA === "c70e6f62fd5902e7fee7e79c8301f46fd5f44b57")))
  );
}

interface EditorialConfig {
  origin: string;
  /** Set only when the Engine enforces Cloud Run invoker IAM; then it equals the origin exactly. */
  idTokenAudience: string | null;
}
const jwtShape = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
export function editorialConfig(env: NodeJS.ProcessEnv = process.env): EditorialConfig {
  if (!editorialB1Enabled(env)) fail("NOT_CONFIGURED");
  const origin = env.EDITORIAL_ENGINE_STAGING_ORIGIN;
  try {
    const url = new URL(origin ?? "");
    if (
      url.origin !== origin ||
      url.protocol !== "https:" ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      url.port ||
      url.username ||
      url.password ||
      origin !== env.EDITORIAL_ENGINE_VERIFIED_ORIGIN ||
      !url.hostname.includes(".") ||
      /^(localhost|.*\.localhost|.*\.local)$/.test(url.hostname) ||
      /^[\d.]+$/.test(url.hostname) ||
      url.hostname.includes(":") ||
      origin === env.ENGINE_STAGING_BASE_URL
    )
      fail("NOT_CONFIGURED");
    // Empty means the Engine does not enforce invoker IAM yet; any other value must name this origin exactly.
    const audience = env.EDITORIAL_ENGINE_ID_TOKEN_AUDIENCE ?? "";
    if (audience !== "" && audience !== origin) fail("NOT_CONFIGURED");
    return { origin, idTokenAudience: audience === "" ? null : origin };
  } catch {
    return fail("NOT_CONFIGURED");
  }
}
interface Dependencies {
  env: NodeJS.ProcessEnv;
  getAccess(): Promise<DiscoveryTokenResult>;
  getWorkloadToken(env: NodeJS.ProcessEnv, audience: string): Promise<string>;
  fetcher: typeof fetch;
}
const defaults: Dependencies = {
  env: process.env,
  getAccess: getDiscoveryAccessToken,
  getWorkloadToken: (env, audience) => workloadToken(workloadIdentityConfig(env, audience)),
  fetcher: fetch,
};

async function bounded(request: Request | Response, maximum: number): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) fail("INVALID_REQUEST");
  const bytes: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      length += item.value.byteLength;
      if (length > maximum) {
        await reader.cancel();
        fail("INVALID_REQUEST");
      }
      bytes.push(item.value);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(bytes));
  } finally {
    reader.releaseLock();
  }
}
function respond(value: unknown, code: number, requestId: string) {
  return Response.json(value, {
    status: code,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      // The same ID is in the server log line of the Engine call, so an uncertain outcome can be traced.
      "X-Request-ID": requestId,
      ...(code === 401 ? { "WWW-Authenticate": "Bearer" } : {}),
    },
  });
}
function allowRole(access: Access, operation: Operation, action?: string) {
  if (operation === "import" || (operation === "command" && action !== "APPROVE" && action !== "REJECT")) {
    if (access.role !== "admin") fail("FORBIDDEN");
  }
}
function normalizeReceipt(raw: unknown) {
  if (
    !isRecord(raw) ||
    !isUuid(raw.commandKey) ||
    !Array.isArray(raw.candidateIds) ||
    raw.candidateIds.length > 100 ||
    !raw.candidateIds.every(isUuid) ||
    !(raw.publicationId === null || isUuid(raw.publicationId)) ||
    !(raw.decisionId === null || isUuid(raw.decisionId)) ||
    !isPositiveVersion(raw.candidateVersion) ||
    !isPositiveVersion(raw.revision) ||
    !str(raw.status) ||
    raw.status.length > 45 ||
    !str(raw.recordedAt) ||
    !Number.isFinite(Date.parse(raw.recordedAt))
  )
    fail("INCOMPATIBLE_CONTRACT");
  return {
    commandKey: raw.commandKey,
    candidateIds: raw.candidateIds,
    publicationId: raw.publicationId,
    decisionId: raw.decisionId,
    candidateVersion: raw.candidateVersion,
    revision: raw.revision,
    status: raw.status,
    recordedAt: raw.recordedAt,
  };
}
function validateRequest(request: Request, method: "GET" | "POST" | "PUT", env: NodeJS.ProcessEnv) {
  const origin = env.APP_ORIGIN;
  const url = new URL(request.url);
  if (!origin || url.origin !== origin || url.search || request.headers.get("host") !== new URL(origin).host)
    fail("FORBIDDEN");
  if (method === "GET") {
    if (request.method !== "GET") fail("INVALID_REQUEST");
    return;
  }
  if (
    request.method !== method ||
    request.headers.get("origin") !== origin ||
    (request.headers.has("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin") ||
    request.headers.has("content-encoding")
  )
    fail("FORBIDDEN");
}

/** Server-only HTTPS BFF. The Java runtime verifies the user's Supabase JWT and live membership. */
/**
 * A cold Engine instance took ~14 s to answer its first read in STAGING (#54) and ~31 s on
 * 2026-11-14 (Cloud Run 0..1 instances, ~22 s of Spring startup). Reads are idempotent, so they
 * get room for a cold start; commands keep the short budget because an uncertain outcome is
 * already retried with the same Idempotency-Key, and a readiness probe (`warmEngine`) wakes the instance first.
 */
export function upstreamTimeoutMs(operation: Operation): number {
  return operation === "inspect" ? 45_000 : 12_000;
}

/**
 * The trust panel has no inspector read before its commands, so the first command of a window met a cold Engine and
 * its 12 s budget expired while the Engine still wrote (STAGING 15/11 and 16/11, Engine #125). B1 commands met the
 * same answer-lost-after-commit on 20/11 (#88): the inspector read does not keep a 0..1 instance warm while the admin
 * fills a form. Every B1 command and import, and every trust and organizer command, is therefore preceded by an
 * unauthenticated readiness probe with room for a cold start. The route budget is 38 s (probe) + 12 s (command) +
 * 10 s margin = the 60 s Hobby limit.
 */
export const engineWarmupTimeoutMs = 38_000;
const engineWarmupPath = "/actuator/health/readiness";

export async function handleEditorialB1(
  request: Request,
  operation: Operation,
  candidateId: string | null,
  deps: Dependencies = defaults,
): Promise<Response> {
  const requestId = randomUUID();
  try {
    const config = editorialConfig(deps.env);
    const registrationContract = deps.env.EDITORIAL_REGISTRATION_ENABLED === "enabled";
    if ((operation !== "import" && !isUuid(candidateId)) || (operation === "import" && candidateId !== null))
      fail("INVALID_REQUEST");
    validateRequest(request, operation === "inspect" ? "GET" : "POST", deps.env);
    let rawBody: string | undefined, action: string | undefined, type: string | undefined;
    let reasonHeaders: Record<string, string> = {};
    const key = request.headers.get("idempotency-key");
    if (operation !== "inspect") {
      if (!isUuid(key)) fail("INVALID_REQUEST");
      type = request.headers.get("content-type") ?? "";
      if (operation === "command") {
        if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(type)) fail("INVALID_REQUEST");
        rawBody = await bounded(request, 16384);
        const payload = validateEditorialCommand(JSON.parse(rawBody));
        action = payload.action;
        if (
          registrationContract &&
          ((action === "APPROVE" && payload.registrationVerified !== true) ||
            (action === "CORRECT" &&
              (!isRecord(payload.correction) || !Object.hasOwn(payload.correction, "registration"))))
        )
          fail("INVALID_REQUEST");
      } else {
        if (!/^(application\/json|text\/csv)(?:;\s*charset=utf-8)?$/i.test(type)) fail("INVALID_REQUEST");
        const plain = request.headers.get("x-editorial-reason");
        const encoded = request.headers.get("x-editorial-reason-encoded");
        if ((plain === null) === (encoded === null)) fail("INVALID_REQUEST");
        // Non-ASCII in the plain header reaches the Engine corrupted (STAGING 10/12/2026: «ó» → «ï¿½»).
        const reason = encoded === null ? (isAsciiReason(plain!) ? plain : null) : decodeReason(encoded);
        if (!isValidReason(reason)) fail("INVALID_REQUEST");
        reasonHeaders = encoded === null ? { "X-Editorial-Reason": plain! } : { "X-Editorial-Reason-Encoded": encoded };
        rawBody = await bounded(request, 262144);
      }
    }
    const current = await authorizeTwice(deps, (access) => allowRole(access, operation, action));
    if (editorialConfig(deps.env).origin !== config.origin) fail("NOT_CONFIGURED");
    const headers: Record<string, string> = {};
    if (operation !== "inspect") {
      headers["Idempotency-Key"] = key!;
      headers["Content-Type"] = type!;
      Object.assign(headers, reasonHeaders);
    }
    const call: EngineCall = {
      method: operation === "inspect" ? "GET" : "POST",
      path:
        operation === "import"
          ? "/api/editorial/v1/imports"
          : "/api/editorial/v1/candidates/" + candidateId + (operation === "command" ? "/commands" : ""),
      headers,
      body: rawBody,
      timeoutMs: upstreamTimeoutMs(operation),
      maxBytes: operation === "inspect" ? 65536 : 8192,
      trace: { requestId, op: "b1." + operation, commandKey: key, target: candidateId },
    };
    // A write is never sent to a cold Engine with only its 12 s budget (#88); a read has its own 45 s instead.
    if (operation !== "inspect") await warmEngine(deps, config, current, call.trace);
    const upstream = await callEngine(deps, config, current, call);
    return settle(call, upstream, () => {
      if (!upstream.ok) return engineFailure(upstream, requestId);
      if (operation === "inspect") {
        const inspection = normalizeInspection(upstream.result, candidateId!);
        if (registrationContract && !inspection.registrationSupported) fail("INCOMPATIBLE_CONTRACT");
        return respond(inspection, 200, requestId);
      }
      return respond(normalizeReceipt(upstream.result), 200, requestId);
    });
  } catch (error) {
    return failure(error, requestId);
  }
}

function failure(error: unknown, requestId: string): Response {
  const err =
    error instanceof EditorialBffError
      ? error
      : error instanceof EditorialInspectionError
        ? new EditorialBffError("INCOMPATIBLE_CONTRACT")
        : error instanceof SyntaxError
          ? new EditorialBffError("INVALID_REQUEST")
          : new EditorialBffError("WRITE_UNAVAILABLE");
  return respond({ code: err.code }, status[err.code], requestId);
}

/** Two reads of the live session with the same subject; `allow` throws when the role may not act. */
async function authorizeTwice(deps: Dependencies, allow: (access: Access) => void): Promise<Access> {
  const first = await deps.getAccess();
  if (first.status === "denied") fail(first.code);
  allow(first);
  const current = await deps.getAccess();
  if (current.status === "denied") fail(current.code);
  if (current.subject !== first.subject) fail("UNAUTHENTICATED");
  allow(current);
  return current;
}

interface EngineCall {
  method: "GET" | "POST" | "PUT";
  path: string;
  /** Readiness probe: no user token, no body, any HTTP answer means the instance is up; the answer is discarded. */
  probe?: boolean;
  /** Operation-specific headers only; Accept and Authorization are set once, here. */
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
  maxBytes: number;
  trace: EngineTrace;
}
/** Correlation fields of the diagnostic line. Opaque UUIDs only: never tokens, reasons, bodies or contact data. */
interface EngineTrace {
  requestId: string;
  op: string;
  commandKey: string | null;
  target: string | null;
}
interface EngineResult {
  status: number;
  ok: boolean;
  result: unknown;
  /** Upstream response headers (`X-Request-ID`, `Retry-After`); `null` for a probe. */
  headers: Headers | null;
  /** `performance.now()` when the call began, for the diagnostic line written by `settle`. */
  started: number;
}

/**
 * The ONLY request this BFF sends to the Engine. Every operation (B1 inspect/command/import and the V026 trust
 * commands) goes through here, so a perimeter header is added in exactly one place. No redirects, no cache, bounded
 * body and a hard timeout: an aborted call throws and is reported as WRITE_UNAVAILABLE (uncertain), never as success.
 */
async function callEngine(
  deps: Dependencies,
  config: EditorialConfig,
  access: Access,
  call: EngineCall,
): Promise<EngineResult> {
  const started = performance.now();
  let phase: EnginePhase = "prepare";
  let httpStatus: number | null = null;
  try {
    // The user's JWT never travels on the readiness probe: it is a public Engine endpoint.
    const headers: Record<string, string> = call.probe
      ? {}
      : { Accept: "application/json", Authorization: "Bearer " + access.accessToken, ...call.headers };
    if (config.idTokenAudience) {
      phase = "workload_token";
      // Cloud Run invoker IAM (phase P): the Google ID token travels only here; the user's JWT stays in Authorization.
      const workload = await deps.getWorkloadToken(deps.env, config.idTokenAudience);
      if (!jwtShape.test(workload)) fail("WRITE_UNAVAILABLE");
      headers["X-Serverless-Authorization"] = "Bearer " + workload;
    }
    phase = "fetch";
    const upstream = await deps.fetcher(config.origin + call.path, {
      method: call.method,
      headers,
      body: call.body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(call.timeoutMs),
    });
    phase = "response";
    httpStatus = upstream.status;
    if (call.probe) {
      await upstream.body?.cancel();
      recordEngineCall(call, phase, httpStatus, started);
      return { status: upstream.status, ok: upstream.ok, result: null, headers: null, started };
    }
    if (
      !/^application\/json(?:;|$)/i.test(upstream.headers.get("content-type") ?? "") ||
      !/(?:^|,)\s*no-store\s*(?:,|$)/i.test(upstream.headers.get("cache-control") ?? "")
    )
      fail("INCOMPATIBLE_CONTRACT");
    let result: unknown;
    try {
      result = JSON.parse(await bounded(upstream, call.maxBytes));
    } catch {
      // An unreadable Engine answer is never the caller's INVALID_REQUEST: a write may have happened.
      fail("INCOMPATIBLE_CONTRACT");
    }
    if (upstream.ok && upstream.status !== 200) fail("INCOMPATIBLE_CONTRACT");
    // Not logged here: the outcome is final only after the operation's own contract check (`settle`).
    return { status: upstream.status, ok: upstream.ok, result, headers: upstream.headers, started };
  } catch (error) {
    recordEngineCall(call, phase, httpStatus, started, error);
    throw error;
  }
}

/**
 * Where the Engine call stopped. It tells whether the command could have reached the Engine (#88): nothing was sent
 * before `fetch`; a throw during `fetch` (timeout, reset) leaves it unknown; in `response` the Engine answered.
 */
type EnginePhase = "prepare" | "workload_token" | "fetch" | "response";
const sentByPhase: Record<EnginePhase, "no" | "unknown" | "yes"> = {
  prepare: "no",
  workload_token: "no",
  fetch: "unknown",
  response: "yes",
};
const errorCode = /^[A-Z][A-Z0-9_]{0,39}$/;

function engineCallOutcome(httpStatus: number | null, error: unknown): { outcome: string; cause: string } {
  if (error === undefined) return { outcome: httpStatus === 200 ? "ok" : "http_error", cause: "none" };
  if (error instanceof EditorialBffError) return { outcome: "rejected", cause: error.code };
  if (error instanceof EditorialInspectionError) return { outcome: "rejected", cause: "INCOMPATIBLE_CONTRACT" };
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError") return { outcome: "timeout", cause: "none" };
  if (name === "AbortError") return { outcome: "aborted", cause: "none" };
  // undici reports transport failures as TypeError("fetch failed") with a system code (ECONNRESET, UND_ERR_*) as cause.
  const code = error instanceof Error && isRecord(error.cause) ? error.cause.code : undefined;
  if (error instanceof TypeError)
    return { outcome: "network_error", cause: str(code) && errorCode.test(code) ? code : "none" };
  // A typed contract error of another BFF (Discovery commands, #384) carries its closed `code`.
  const own = error instanceof Error ? (error as { code?: unknown }).code : undefined;
  if (str(own) && errorCode.test(own)) return { outcome: "rejected", cause: own };
  return { outcome: "unexpected", cause: "none" };
}

/**
 * One line per Engine call, so an uncertain write can be traced to its phase, latency and budget and joined to
 * `editorial_receipts.command_key` and the Cloud Run request log by time (#88). Only opaque UUIDs, enumerations and
 * numbers are written: no token, header, URL, body, reason or contact data.
 */
function recordEngineCall(
  call: EngineCall,
  phase: EnginePhase,
  httpStatus: number | null,
  started: number,
  error?: unknown,
): void {
  const { outcome, cause } = engineCallOutcome(httpStatus, error);
  const id = (value: string | null) => (isUuid(value) ? value : "none");
  const line = [
    "MOUMEET_EDITORIAL_ENGINE_CALL",
    "request_id=" + id(call.trace.requestId),
    "op=" + call.trace.op,
    "method=" + call.method,
    "phase=" + phase,
    "sent=" + sentByPhase[phase],
    "outcome=" + outcome,
    "cause=" + cause,
    "http_status=" + (httpStatus ?? "none"),
    "elapsed_ms=" + Math.round(performance.now() - started),
    "budget_ms=" + call.timeoutMs,
    "command_key=" + id(call.trace.commandKey),
    "target=" + id(call.trace.target),
  ].join(" ");
  // A 4xx is a definite Engine answer; a 5xx, a timeout or an unreadable answer leaves a write uncertain.
  if (outcome === "ok" || (outcome === "http_error" && httpStatus! < 500)) console.info(line);
  else console.error(line);
}

/**
 * Turns an Engine answer into the BFF response and writes its diagnostic line with the FINAL outcome: a 200 whose
 * receipt or inspection fails the contract check, or a malformed error envelope, is logged as uncertain, never as ok.
 */
function settle<R>(call: EngineCall, upstream: EngineResult, finish: () => R): R {
  try {
    const response = finish();
    recordEngineCall(call, "response", upstream.status, upstream.started);
    return response;
  } catch (error) {
    recordEngineCall(call, "response", upstream.status, upstream.started, error);
    throw error;
  }
}

/**
 * Wakes a cold Engine before a command so the command's short budget is not spent on the cold start. A probe that
 * fails (timeout, network, redirect) throws before the command is sent: reported as WRITE_UNAVAILABLE and retried
 * with the same Idempotency-Key, which is harmless because nothing reached the Engine's command endpoint.
 */
async function warmEngine(
  deps: Dependencies,
  config: EditorialConfig,
  access: Access,
  trace: EngineTrace,
): Promise<void> {
  await callEngine(deps, config, access, {
    method: "GET",
    path: engineWarmupPath,
    headers: {},
    timeoutMs: engineWarmupTimeoutMs,
    maxBytes: 0,
    probe: true,
    trace: { ...trace, op: trace.op + ".probe" },
  });
}

const engineErrors: Record<number, ErrorCode> = {
  400: "INVALID_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  429: "RATE_LIMITED",
  503: "WRITE_UNAVAILABLE",
};
/** Closed list: only a known status with its matching code is relayed, and only the code. */
function engineFailure(upstream: EngineResult, requestId: string, extra: Record<string, unknown> = {}): Response {
  if (!isRecord(upstream.result) || upstream.result.code !== engineErrors[upstream.status])
    fail("INCOMPATIBLE_CONTRACT");
  return respond({ code: upstream.result.code, ...extra }, upstream.status, requestId);
}

// ---------------------------------------------------------------------------------------------------------------
// V026 trust commands: reviewed alias, official channel and location authority. Admin only (Engine
// `authorize(jwt,false)`). Separate activation gate pinned to the reviewed Engine commit of the V026 runtime.
// ---------------------------------------------------------------------------------------------------------------

/** Engine `e66bc3a` (#280): V026 endpoints, with `PUT /sources/{id}/location-authority` open to admins. */
export const editorialTrustReviewedSha = "e66bc3abbc24ba577e0049562ac3a4c01e095953";

export function editorialTrustEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    editorialB1Enabled(env) &&
    env.EDITORIAL_TRUST_ENABLED === "enabled" &&
    env.EDITORIAL_ENGINE_TRUST_REVIEWED_SHA === editorialTrustReviewedSha
  );
}
function editorialTrustConfig(env: NodeJS.ProcessEnv): EditorialConfig {
  const config = editorialConfig(env);
  if (!editorialTrustEnabled(env)) fail("NOT_CONFIGURED");
  return config;
}

const trustInputKeys: Record<TrustOperation, string[]> = {
  alias: ["alias", "reason", "evidenceUrl"],
  channel: ["officialUrl", "reason", "evidenceUrl"],
  locationAuthority: ["authoritative", "reason", "evidenceUrl"],
};

/** Exact Web input → exact Engine body (`trustBody` in EditorialController rejects any other key or count). */
export function validateTrustInput(operation: TrustOperation, value: unknown): Record<string, unknown> {
  if (!isRecord(value)) fail("INVALID_REQUEST");
  exactKeys(value, trustInputKeys[operation]);
  const reason =
    str(value.reason) && str(value.evidenceUrl) ? composeTrustReason(value.reason, value.evidenceUrl) : null;
  if (reason === null) fail("INVALID_REQUEST");
  if (operation === "alias") {
    if (!isValidAlias(value.alias)) fail("INVALID_REQUEST");
    return { alias: value.alias, reason };
  }
  if (operation === "channel") {
    if (!isOfficialChannelOrigin(value.officialUrl)) fail("INVALID_REQUEST");
    return { officialUrl: value.officialUrl, reason };
  }
  if (typeof value.authoritative !== "boolean") fail("INVALID_REQUEST");
  return { authoritative: value.authoritative, reason };
}

function nullable(value: unknown): boolean {
  return value === null || value === undefined;
}
function boundedText(value: unknown, maximum: number): value is string {
  return str(value) && value.length > 0 && value.length <= maximum && !/[\x00-\x1f\x7f]/.test(value);
}

export function normalizeTrustReceipt(
  raw: unknown,
  operation: TrustOperation,
  targetId: string,
  key: string,
  sent: Record<string, unknown>,
): TrustReceipt {
  if (
    !isRecord(raw) ||
    raw.commandKey !== key ||
    raw.action !== trustActions[operation] ||
    !str(raw.status) ||
    !trustStatuses[operation].includes(raw.status) ||
    !str(raw.recordedAt) ||
    !Number.isFinite(Date.parse(raw.recordedAt))
  )
    fail("INCOMPATIBLE_CONTRACT");
  const receipt: TrustReceipt = {
    commandKey: key,
    action: raw.action,
    organizerId: null,
    alias: null,
    officialUrl: null,
    channelId: null,
    sourceId: null,
    authoritative: null,
    status: raw.status,
    recordedAt: raw.recordedAt,
  };
  // V026 SQL echoes the submitted alias / official_url in both ADDED and EXISTS (Java only applies the presentation
  // normalization the BFF already enforces), so the receipt must confirm exactly what the admin reviewed.
  if (operation === "alias") {
    if (raw.organizerId !== targetId || !str(raw.alias) || raw.alias !== sent.alias) fail("INCOMPATIBLE_CONTRACT");
    if (![raw.officialUrl, raw.channelId, raw.sourceId, raw.authoritative].every(nullable))
      fail("INCOMPATIBLE_CONTRACT");
    return { ...receipt, organizerId: targetId, alias: raw.alias };
  }
  if (operation === "channel") {
    if (
      raw.organizerId !== targetId ||
      !str(raw.officialUrl) ||
      raw.officialUrl !== sent.officialUrl ||
      !isUuid(raw.channelId)
    )
      fail("INCOMPATIBLE_CONTRACT");
    if (![raw.alias, raw.sourceId, raw.authoritative].every(nullable)) fail("INCOMPATIBLE_CONTRACT");
    return { ...receipt, organizerId: targetId, officialUrl: raw.officialUrl, channelId: raw.channelId };
  }
  if (raw.sourceId !== targetId || raw.authoritative !== sent.authoritative) fail("INCOMPATIBLE_CONTRACT");
  if (![raw.organizerId, raw.alias, raw.officialUrl, raw.channelId].every(nullable)) fail("INCOMPATIBLE_CONTRACT");
  return { ...receipt, sourceId: targetId, authoritative: raw.authoritative as boolean };
}

const conflictReasons: Record<TrustOperation | "organizer", readonly string[]> = {
  alias: ["ALIAS_IN_USE"],
  channel: ["CHANNEL_IN_USE"],
  locationAuthority: [],
  organizer: ["ORGANIZER_EXISTS", "ORGANIZER_AMBIGUOUS"],
};
/** 409 detail: the public organizer names/IDs already holding the name, alias or host. Dropped unless exactly valid. */
function conflictDetail(operation: TrustOperation | "organizer", result: unknown): Record<string, unknown> {
  if (!isRecord(result) || !str(result.reason) || !conflictReasons[operation].includes(result.reason)) return {};
  const organizers = result.organizers;
  if (
    !Array.isArray(organizers) ||
    organizers.length > 20 ||
    !organizers.every(
      (item) =>
        isRecord(item) &&
        Object.keys(item).length === 2 &&
        isUuid(item.id) &&
        boundedText(item.canonicalName, maxAliasLength * 2),
    )
  )
    return { reason: result.reason };
  return {
    reason: result.reason,
    organizers: organizers.map((item: Record<string, unknown>) => ({ id: item.id, canonicalName: item.canonicalName })),
  };
}

export async function handleEditorialTrust(
  request: Request,
  operation: TrustOperation,
  targetId: string,
  deps: Dependencies = defaults,
): Promise<Response> {
  const requestId = randomUUID();
  try {
    if (!trustOperations.includes(operation)) fail("INVALID_REQUEST");
    const config = editorialTrustConfig(deps.env);
    if (!isUuid(targetId)) fail("INVALID_REQUEST");
    validateRequest(request, trustMethod(operation), deps.env);
    const key = request.headers.get("idempotency-key");
    if (!isUuid(key)) fail("INVALID_REQUEST");
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? ""))
      fail("INVALID_REQUEST");
    const body = validateTrustInput(operation, JSON.parse(await bounded(request, 4096)));
    // Engine `authorize(jwt,false)`: reviewer is never allowed on trust commands.
    const current = await authorizeTwice(deps, (access) => {
      if (access.role !== "admin") fail("FORBIDDEN");
    });
    if (editorialTrustConfig(deps.env).origin !== config.origin) fail("NOT_CONFIGURED");
    const trace = { requestId, op: "trust." + operation, commandKey: key, target: targetId };
    await warmEngine(deps, config, current, trace);
    const call: EngineCall = {
      method: trustMethod(operation),
      path: "/api/editorial/v1" + trustPath(operation, targetId),
      headers: { "Idempotency-Key": key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      timeoutMs: upstreamTimeoutMs("command"),
      maxBytes: 8192,
      trace,
    };
    const upstream = await callEngine(deps, config, current, call);
    return settle(call, upstream, () => {
      if (!upstream.ok)
        return engineFailure(
          upstream,
          requestId,
          upstream.status === 409 ? conflictDetail(operation, upstream.result) : {},
        );
      return respond(normalizeTrustReceipt(upstream.result, operation, targetId, key, body), 200, requestId);
    });
  } catch (error) {
    return failure(error, requestId);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// V022 organizer registration (Engine #197): ONE organizer and its official channel. Admin only. Its own switch on top
// of the trust gate, so a trust window never enables registrations by accident.
// ---------------------------------------------------------------------------------------------------------------

export function editorialOrganizerCreationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return editorialTrustEnabled(env) && env.EDITORIAL_ORGANIZER_CREATION_ENABLED === "enabled";
}
function editorialOrganizerConfig(env: NodeJS.ProcessEnv): EditorialConfig {
  const config = editorialConfig(env);
  if (!editorialOrganizerCreationEnabled(env)) fail("NOT_CONFIGURED");
  return config;
}

/**
 * Exact Web input → exact Engine body. `distinctFromOrganizerIds` is always empty: this screen never acknowledges
 * similar organizers, so an AMBIGUOUS answer stops the intention for a separate human review.
 */
export function validateOrganizerInput(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) fail("INVALID_REQUEST");
  exactKeys(value, ["canonicalName", "officialUrl", "reason", "evidenceUrl"]);
  const reason =
    str(value.reason) && str(value.evidenceUrl) ? composeTrustReason(value.reason, value.evidenceUrl) : null;
  if (reason === null || !isValidOrganizerName(value.canonicalName) || !isOrganizerOfficialUrl(value.officialUrl))
    fail("INVALID_REQUEST");
  return { canonicalName: value.canonicalName, officialUrl: value.officialUrl, reason, distinctFromOrganizerIds: [] };
}

/** Engine `OrganizerReceipt`: must confirm THIS key and exactly the name and official URL the admin reviewed. */
export function normalizeOrganizerReceipt(raw: unknown, key: string, sent: Record<string, unknown>): OrganizerReceipt {
  if (
    !isRecord(raw) ||
    raw.commandKey !== key ||
    raw.status !== organizerStatus ||
    !isUuid(raw.organizerId) ||
    !isUuid(raw.officialChannelId) ||
    raw.canonicalName !== sent.canonicalName ||
    raw.officialUrl !== sent.officialUrl ||
    !str(raw.verifiedAt) ||
    !Number.isFinite(Date.parse(raw.verifiedAt)) ||
    !str(raw.recordedAt) ||
    !Number.isFinite(Date.parse(raw.recordedAt))
  )
    fail("INCOMPATIBLE_CONTRACT");
  return {
    commandKey: key,
    action: organizerAction,
    organizerId: raw.organizerId,
    canonicalName: sent.canonicalName as string,
    officialUrl: sent.officialUrl as string,
    officialChannelId: raw.officialChannelId,
    verifiedAt: raw.verifiedAt,
    status: organizerStatus,
    recordedAt: raw.recordedAt,
  };
}

export async function handleEditorialOrganizerCreation(
  request: Request,
  deps: Dependencies = defaults,
): Promise<Response> {
  const requestId = randomUUID();
  try {
    const config = editorialOrganizerConfig(deps.env);
    validateRequest(request, "POST", deps.env);
    const key = request.headers.get("idempotency-key");
    if (!isUuid(key)) fail("INVALID_REQUEST");
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? ""))
      fail("INVALID_REQUEST");
    const body = validateOrganizerInput(JSON.parse(await bounded(request, 4096)));
    // Engine `authorize(jwt,false)`: reviewer is never allowed to register organizers.
    const current = await authorizeTwice(deps, (access) => {
      if (access.role !== "admin") fail("FORBIDDEN");
    });
    if (editorialOrganizerConfig(deps.env).origin !== config.origin) fail("NOT_CONFIGURED");
    const trace = { requestId, op: "organizer.create", commandKey: key, target: null };
    await warmEngine(deps, config, current, trace);
    const call: EngineCall = {
      method: "POST",
      path: "/api/editorial/v1" + organizerPath,
      headers: { "Idempotency-Key": key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      timeoutMs: upstreamTimeoutMs("command"),
      maxBytes: 8192,
      trace,
    };
    const upstream = await callEngine(deps, config, current, call);
    return settle(call, upstream, () => {
      if (!upstream.ok)
        return engineFailure(
          upstream,
          requestId,
          upstream.status === 409 ? conflictDetail("organizer", upstream.result) : {},
        );
      return respond(normalizeOrganizerReceipt(upstream.result, key, body), 200, requestId);
    });
  } catch (error) {
    return failure(error, requestId);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Discovery commands (Engine #384): rejection and promotion of discovered source candidates on the editorial runtime,
// replacing the retired Cloud Run writer (#55 part B). Admin only (the Engine answers 403 to a reviewer). Same
// origin, audience and invoker identity as every other editorial call. Separate, per-operation switches pinned to the
// reviewed Engine commit that exposes the endpoints; all of them default to closed.
// ---------------------------------------------------------------------------------------------------------------

/** Engine `0a4d37e` (#394, engine #384): `POST /api/editorial/v1/discovery/candidates/{id}/{rejection|promotion}`. */
export const editorialDiscoveryReviewedSha = "0a4d37e14c0ba8f45c5d174d12a05cb2a0a668f4";
export type EditorialDiscoveryOperation = "rejection" | "promotion";
const discoveryFlags: Record<EditorialDiscoveryOperation, string> = {
  rejection: "EDITORIAL_DISCOVERY_REJECTION_ENABLED",
  promotion: "EDITORIAL_DISCOVERY_PROMOTION_ENABLED",
};

/**
 * Only the approved STAGING deployment with a valid editorial runtime configuration, the reviewed Engine commit and
 * this operation's own switch. Production, previews and local development stay closed. The legacy writer flags
 * (`DISCOVERY_REJECTION_ENABLED` / `DISCOVERY_PROMOTION_ENABLED`) never open anything here.
 */
export function editorialDiscoveryCommandsEnabled(operation: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (operation !== "rejection" && operation !== "promotion") return false;
  if (
    !editorialB1Enabled(env) ||
    env.EDITORIAL_ENGINE_DISCOVERY_REVIEWED_SHA !== editorialDiscoveryReviewedSha ||
    env[discoveryFlags[operation]] !== "enabled"
  )
    return false;
  try {
    editorialConfig(env);
    return true;
  } catch {
    return false;
  }
}
function editorialDiscoveryConfig(operation: EditorialDiscoveryOperation, env: NodeJS.ProcessEnv): EditorialConfig {
  const config = editorialConfig(env);
  if (!editorialDiscoveryCommandsEnabled(operation, env)) fail("NOT_CONFIGURED");
  return config;
}

/** What the Discovery executor sees of an Engine answer: status, parsed JSON and the two headers it relays. */
export interface EditorialDiscoveryAnswer {
  status: number;
  ok: boolean;
  result: unknown;
  requestId: string | null;
  retryAfter: string | null;
}
export interface EditorialDiscoveryDispatch<T> {
  operation: EditorialDiscoveryOperation;
  candidateId: string;
  key: string;
  /** Exact JSON body, already validated by the Discovery BFF. */
  body: string;
  /** Turns the answer into the executor result; a throw is logged as the final (rejected) outcome. */
  interpret(answer: EditorialDiscoveryAnswer, access: Access): T;
}

/**
 * Sends ONE Discovery command through the editorial transport (user `Authorization`, `X-Serverless-Authorization`
 * when invoker IAM is enforced, no redirects, `no-store`, 12 s budget after a readiness probe, no automatic retry).
 * The live session is reread and must be the same admin that the Discovery BFF authorized; the gate and origin are
 * rechecked after that latency, so a switch closed meanwhile dispatches nothing.
 */
export async function dispatchEditorialDiscoveryCommand<T>(
  authorized: Access,
  dispatch: EditorialDiscoveryDispatch<T>,
  deps: Dependencies = defaults,
): Promise<{ value: T; requestId: string }> {
  const requestId = randomUUID();
  const config = editorialDiscoveryConfig(dispatch.operation, deps.env);
  if (!isUuid(dispatch.candidateId) || !isUuid(dispatch.key)) fail("INVALID_REQUEST");
  const current = await deps.getAccess();
  if (current.status === "denied") fail(current.code);
  if (current.subject !== authorized.subject) fail("UNAUTHENTICATED");
  // Engine `asVerifiedAdmin`: a reviewer is refused on both commands; never spend a call on it.
  if (current.role !== "admin") fail("FORBIDDEN");
  if (editorialDiscoveryConfig(dispatch.operation, deps.env).origin !== config.origin) fail("NOT_CONFIGURED");
  const trace = {
    requestId,
    op: "discovery." + dispatch.operation,
    commandKey: dispatch.key,
    target: dispatch.candidateId,
  };
  await warmEngine(deps, config, current, trace);
  const call: EngineCall = {
    method: "POST",
    path: "/api/editorial/v1/discovery/candidates/" + dispatch.candidateId + "/" + dispatch.operation,
    headers: { "Idempotency-Key": dispatch.key, "Content-Type": "application/json" },
    body: dispatch.body,
    timeoutMs: upstreamTimeoutMs("command"),
    maxBytes: 8192,
    trace,
  };
  const upstream = await callEngine(deps, config, current, call);
  const value = settle(call, upstream, () =>
    dispatch.interpret(
      {
        status: upstream.status,
        ok: upstream.ok,
        result: upstream.result,
        requestId: upstream.headers?.get("x-request-id") ?? null,
        retryAfter: upstream.headers?.get("retry-after") ?? null,
      },
      current,
    ),
  );
  return { value, requestId };
}

// ---------------------------------------------------------------------------------------------------------------
// Candidate maintenance (Engine #383, `45940ab`): REQUERY asks to query the source again, REPROCESS to run the
// candidate through Engine processing again. Both only record an idempotent, audited request; neither touches the
// candidate nor launches work. Admin only. Its own switch, pinned to the reviewed Engine commit.
// ---------------------------------------------------------------------------------------------------------------

/** Engine `45940ab` (#396, engine #383): `POST /api/editorial/v1/candidates/{id}/{requery|reprocess}`. */
export const editorialMaintenanceReviewedSha = "45940ab990605823154168831ce6fc66167f499c";
export const maintenanceActions = ["REQUERY", "REPROCESS"] as const;
export type MaintenanceAction = (typeof maintenanceActions)[number];
const maintenanceOutcomes = ["QUEUED", "ALREADY_QUEUED"] as const;
const maintenanceJobStates: Record<MaintenanceAction, readonly string[]> = {
  REQUERY: ["ACTIVE", "PAUSED", "INACTIVE"],
  REPROCESS: ["NOT_SCHEDULED"],
};

export interface MaintenanceReceipt {
  commandKey: string;
  action: MaintenanceAction;
  candidateId: string;
  candidateVersion: number;
  outcome: (typeof maintenanceOutcomes)[number];
  queuedCommandKey: string;
  jobState: string;
  recordedAt: string;
}

/** Only the approved STAGING deployment, a valid editorial runtime, the reviewed Engine commit and its own switch. */
export function editorialMaintenanceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (
    !editorialB1Enabled(env) ||
    env.EDITORIAL_MAINTENANCE_ENABLED !== "enabled" ||
    env.EDITORIAL_ENGINE_MAINTENANCE_REVIEWED_SHA !== editorialMaintenanceReviewedSha
  )
    return false;
  try {
    editorialConfig(env);
    return true;
  } catch {
    return false;
  }
}
function editorialMaintenanceConfig(env: NodeJS.ProcessEnv): EditorialConfig {
  const config = editorialConfig(env);
  if (!editorialMaintenanceEnabled(env)) fail("NOT_CONFIGURED");
  return config;
}

/** Engine contract: `{expectedVersion ≥ 1, reason?: 1..500 chars without controls}`; any other field is invalid. */
export function validateMaintenanceInput(value: unknown): {
  action: MaintenanceAction;
  engineBody: { expectedVersion: number; reason?: string };
} {
  if (!isRecord(value)) fail("INVALID_REQUEST");
  const keys = Object.keys(value);
  if (keys.some((key) => !["action", "expectedVersion", "reason"].includes(key))) fail("INVALID_REQUEST");
  const action = value.action;
  if (!maintenanceActions.includes(action as MaintenanceAction)) fail("INVALID_REQUEST");
  // The Engine requires expectedVersion ≥ 1 (`isPositiveVersion` also admits revision 0).
  if (!isPositiveVersion(value.expectedVersion) || value.expectedVersion < 1) fail("INVALID_REQUEST");
  const engineBody: { expectedVersion: number; reason?: string } = { expectedVersion: value.expectedVersion };
  if (value.reason !== undefined) {
    const reason = value.reason;
    if (!str(reason) || reason.trim().length === 0 || reason.length > 500 || /[\p{Cc}]/u.test(reason))
      fail("INVALID_REQUEST");
    engineBody.reason = reason;
  }
  return { action: action as MaintenanceAction, engineBody };
}

export function normalizeMaintenanceReceipt(
  raw: unknown,
  action: MaintenanceAction,
  candidateId: string,
  key: string,
  expectedVersion: number,
): MaintenanceReceipt {
  if (
    !isRecord(raw) ||
    raw.commandKey !== key ||
    raw.action !== action ||
    raw.candidateId !== candidateId ||
    raw.candidateVersion !== expectedVersion ||
    !maintenanceOutcomes.includes(raw.outcome as MaintenanceReceipt["outcome"]) ||
    !isUuid(raw.queuedCommandKey) ||
    (raw.outcome === "QUEUED" && raw.queuedCommandKey !== key) ||
    !maintenanceJobStates[action].includes(String(raw.jobState)) ||
    !str(raw.recordedAt)
  )
    fail("INCOMPATIBLE_CONTRACT");
  return {
    commandKey: key,
    action,
    candidateId,
    candidateVersion: expectedVersion,
    outcome: raw.outcome as MaintenanceReceipt["outcome"],
    queuedCommandKey: raw.queuedCommandKey as string,
    jobState: String(raw.jobState),
    recordedAt: raw.recordedAt as string,
  };
}

export async function handleEditorialMaintenance(
  request: Request,
  candidateId: string,
  deps: Dependencies = defaults,
): Promise<Response> {
  const requestId = randomUUID();
  try {
    const config = editorialMaintenanceConfig(deps.env);
    if (!isUuid(candidateId)) fail("INVALID_REQUEST");
    validateRequest(request, "POST", deps.env);
    const key = request.headers.get("idempotency-key");
    if (!isUuid(key)) fail("INVALID_REQUEST");
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? ""))
      fail("INVALID_REQUEST");
    const { action, engineBody } = validateMaintenanceInput(JSON.parse(await bounded(request, 2048)));
    // Engine refuses reviewers with 403: never spend a call on them.
    const current = await authorizeTwice(deps, (access) => {
      if (access.role !== "admin") fail("FORBIDDEN");
    });
    if (editorialMaintenanceConfig(deps.env).origin !== config.origin) fail("NOT_CONFIGURED");
    const trace = { requestId, op: "maintenance." + action.toLowerCase(), commandKey: key, target: candidateId };
    await warmEngine(deps, config, current, trace);
    const call: EngineCall = {
      method: "POST",
      path: "/api/editorial/v1/candidates/" + candidateId + "/" + action.toLowerCase(),
      headers: { "Idempotency-Key": key, "Content-Type": "application/json" },
      body: JSON.stringify(engineBody),
      timeoutMs: upstreamTimeoutMs("command"),
      maxBytes: 4096,
      trace,
    };
    const upstream = await callEngine(deps, config, current, call);
    return settle(call, upstream, () => {
      // The Engine answers 404 NOT_CONFIGURED while its own maintenance opt-in is off.
      if (upstream.status === 404 && isRecord(upstream.result) && upstream.result.code === "NOT_CONFIGURED")
        fail("NOT_CONFIGURED");
      if (!upstream.ok) return engineFailure(upstream, requestId);
      return respond(
        normalizeMaintenanceReceipt(upstream.result, action, candidateId, key, engineBody.expectedVersion),
        200,
        requestId,
      );
    });
  } catch (error) {
    return failure(error, requestId);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Discovery query configuration (Engine #385 phase A, `adc7ff2`): read one query with its configurationVersion,
// create (always paused and unscheduled), update the definition, pause, resume and set or remove the schedule.
// No command runs a search, reserves quota or claims a slot. Admin only. Its own switch, pinned to the reviewed
// Engine commit; the Engine needs EDITORIAL_DISCOVERY_QUERY_COMMANDS_ENABLED=true as well.
// ---------------------------------------------------------------------------------------------------------------

/** Engine `adc7ff2` (#411, engine #385): `GET|POST /api/editorial/v1/discovery/queries[/{id}[/{operation}]]`. */
export const editorialDiscoveryQueriesReviewedSha = "adc7ff2fbb85c71e5a16ac543c1a644c549208a2";

/** Only the approved STAGING deployment, a valid editorial runtime, the reviewed Engine commit and its own switch. */
export function editorialDiscoveryQueriesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (
    !editorialB1Enabled(env) ||
    env.EDITORIAL_DISCOVERY_QUERIES_ENABLED !== "enabled" ||
    env.EDITORIAL_ENGINE_DISCOVERY_QUERIES_REVIEWED_SHA !== editorialDiscoveryQueriesReviewedSha
  )
    return false;
  try {
    editorialConfig(env);
    return true;
  } catch {
    return false;
  }
}
function editorialDiscoveryQueriesConfig(env: NodeJS.ProcessEnv): EditorialConfig {
  const config = editorialConfig(env);
  if (!editorialDiscoveryQueriesEnabled(env)) fail("NOT_CONFIGURED");
  return config;
}

const definitionKeys = [
  "providerKey",
  "queryText",
  "activityContext",
  "geographicScope",
  "localeHint",
  "resultLimit",
  "requestBudget",
];
const versionKey = "expectedConfigurationVersion";

/** Strict body per command, exactly as the Engine's controller: unknown or missing keys are INVALID_REQUEST. */
export function validateDiscoveryQueryInput(
  command: DiscoveryQueryCommand,
  value: unknown,
): {
  engineBody: Record<string, unknown>;
  expectedVersion: number | null;
} {
  if (!isRecord(value)) fail("INVALID_REQUEST");
  const allowed =
    command === "create"
      ? definitionKeys
      : command === "update"
        ? [...definitionKeys, versionKey]
        : command === "schedule"
          ? [versionKey, "scheduleExpression"]
          : [versionKey];
  if (Object.keys(value).some((key) => !allowed.includes(key))) fail("INVALID_REQUEST");
  let expectedVersion: number | null = null;
  const engineBody: Record<string, unknown> = {};
  if (command !== "create") {
    const version = value[versionKey];
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) fail("INVALID_REQUEST");
    expectedVersion = version;
    engineBody[versionKey] = version;
  }
  if (command === "create" || command === "update") {
    if (invalidDefinitionField(value) !== null) fail("INVALID_REQUEST");
    Object.assign(engineBody, toDefinition(value));
  }
  if (command === "schedule") {
    if (!(versionKey in value) || !("scheduleExpression" in value)) fail("INVALID_REQUEST");
    const schedule = value.scheduleExpression;
    if (schedule !== null && !isDiscoverySchedule(schedule)) fail("INVALID_REQUEST");
    engineBody.scheduleExpression = schedule;
  }
  // The Engine refuses a body over its byte limit; say so here, before any call (`discoveryQueryMaxBodyBytes`).
  if (discoveryQueryBodyBytes(engineBody) > discoveryQueryMaxBodyBytes) fail("INVALID_REQUEST");
  return { engineBody, expectedVersion };
}

function nullableText(value: unknown, max: number): value is string | null {
  return value === null || isDiscoveryText(value, max);
}

/** Current configuration of the query asked for; any other shape is INCOMPATIBLE_CONTRACT. */
export function normalizeDiscoveryQueryState(raw: unknown, queryId: string): DiscoveryQueryState {
  if (
    !isRecord(raw) ||
    raw.queryId !== queryId ||
    typeof raw.configurationVersion !== "number" ||
    !Number.isSafeInteger(raw.configurationVersion) ||
    raw.configurationVersion < 1 ||
    typeof raw.enabled !== "boolean" ||
    !(raw.scheduleExpression === null || isDiscoveryText(raw.scheduleExpression, 256)) ||
    invalidDefinitionField(raw) !== null ||
    !nullableText(raw.activityContext, 128) ||
    !nullableText(raw.geographicScope, 256) ||
    !nullableText(raw.localeHint, 35) ||
    // Engine #432: an instant, `null`, or the key absent (option off = unknown). `undefined` as a value is not JSON.
    (Object.hasOwn(raw, "pendingRunRequest") &&
      raw.pendingRunRequest !== null &&
      !isPendingRunRequestInstant(raw.pendingRunRequest))
  )
    fail("INCOMPATIBLE_CONTRACT");
  return {
    queryId,
    configurationVersion: raw.configurationVersion,
    ...toDefinition(raw),
    enabled: raw.enabled,
    scheduleExpression: raw.scheduleExpression as string | null,
    // Absent stays absent: never turned into `null` ("no request"), which would invent a state.
    ...(Object.hasOwn(raw, "pendingRunRequest") ? { pendingRunRequest: raw.pendingRunRequest as string | null } : {}),
  };
}

/**
 * The receipt of THIS command: same key, action and query, versions consistent with the one sent (a command that
 * changes nothing keeps the version and lists no field) and the resulting state the command implies.
 */
export function normalizeDiscoveryQueryReceipt(
  raw: unknown,
  command: DiscoveryQueryCommand,
  queryId: string | null,
  key: string,
  expectedVersion: number | null,
  scheduleExpression?: string | null,
): DiscoveryQueryReceipt {
  if (!isRecord(raw)) fail("INCOMPATIBLE_CONTRACT");
  const changed = raw.changedFields;
  const version = raw.configurationVersion;
  const previous = raw.previousConfigurationVersion;
  const fields: readonly unknown[] = Array.isArray(changed) ? changed : [];
  if (
    raw.commandKey !== key ||
    raw.action !== discoveryQueryActions[command] ||
    !isUuid(raw.queryId) ||
    (queryId !== null && raw.queryId !== queryId) ||
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    typeof raw.enabled !== "boolean" ||
    typeof raw.scheduled !== "boolean" ||
    !Array.isArray(changed) ||
    new Set(fields).size !== fields.length ||
    !fields.every((field) => discoveryQueryFields.includes(field as DiscoveryQueryField)) ||
    !str(raw.recordedAt) ||
    !Number.isFinite(Date.parse(raw.recordedAt))
  )
    fail("INCOMPATIBLE_CONTRACT");
  if (command === "create") {
    if (previous !== null || version !== 1 || raw.enabled || raw.scheduled || fields.length !== 7)
      fail("INCOMPATIBLE_CONTRACT");
  } else if (
    previous !== expectedVersion ||
    (fields.length === 0 ? version !== expectedVersion : version <= expectedVersion!) ||
    (command === "pause" && (raw.enabled || fields.some((field) => field !== "enabled"))) ||
    (command === "resume" && (!raw.enabled || fields.some((field) => field !== "enabled"))) ||
    (command === "schedule" &&
      (raw.scheduled !== (scheduleExpression !== null) || fields.some((field) => field !== "scheduleExpression"))) ||
    (command === "update" && fields.some((field) => field === "enabled" || field === "scheduleExpression"))
  )
    fail("INCOMPATIBLE_CONTRACT");
  return {
    commandKey: key,
    action: raw.action as string,
    queryId: raw.queryId as string,
    previousConfigurationVersion: previous as number | null,
    configurationVersion: version,
    enabled: raw.enabled,
    scheduled: raw.scheduled,
    changedFields: fields as DiscoveryQueryField[],
    recordedAt: raw.recordedAt,
  };
}

/**
 * `GET` reads one query (no key, no body, no receipt); `POST` sends one command with the user's Idempotency-Key.
 * Same chain as the other editorial commands: approved deployment, same-origin request, admin checked twice on the
 * live session, readiness probe before a write, bounded call, closed error list and a contract-checked answer.
 */
export async function handleEditorialDiscoveryQuery(
  request: Request,
  command: DiscoveryQueryCommand | "read",
  queryId: string | null,
  deps: Dependencies = defaults,
): Promise<Response> {
  const requestId = randomUUID();
  try {
    const config = editorialDiscoveryQueriesConfig(deps.env);
    if (command === "create" ? queryId !== null : !isUuid(queryId)) fail("INVALID_REQUEST");
    if (command === "read") {
      validateRequest(request, "GET", deps.env);
      if (request.headers.has("idempotency-key") || request.body !== null) fail("INVALID_REQUEST");
      const current = await authorizeTwice(deps, (access) => {
        if (access.role !== "admin") fail("FORBIDDEN");
      });
      if (editorialDiscoveryQueriesConfig(deps.env).origin !== config.origin) fail("NOT_CONFIGURED");
      const call: EngineCall = {
        method: "GET",
        path: "/api/editorial/v1/discovery/queries/" + queryId,
        headers: {},
        timeoutMs: upstreamTimeoutMs("inspect"),
        maxBytes: 8192,
        trace: { requestId, op: "discovery_query.read", commandKey: null, target: queryId },
      };
      const upstream = await callEngine(deps, config, current, call);
      return settle(call, upstream, () => {
        if (upstream.status === 404 && isRecord(upstream.result) && upstream.result.code === "NOT_CONFIGURED")
          fail("NOT_CONFIGURED");
        if (!upstream.ok) return engineFailure(upstream, requestId);
        return respond(normalizeDiscoveryQueryState(upstream.result, queryId!), 200, requestId);
      });
    }
    validateRequest(request, "POST", deps.env);
    const key = request.headers.get("idempotency-key");
    if (!isUuid(key)) fail("INVALID_REQUEST");
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? ""))
      fail("INVALID_REQUEST");
    const { engineBody, expectedVersion } = validateDiscoveryQueryInput(
      command,
      JSON.parse(await bounded(request, 4096)),
    );
    // The Engine refuses reviewers with 403: never spend a call on them.
    const current = await authorizeTwice(deps, (access) => {
      if (access.role !== "admin") fail("FORBIDDEN");
    });
    if (editorialDiscoveryQueriesConfig(deps.env).origin !== config.origin) fail("NOT_CONFIGURED");
    const trace = { requestId, op: "discovery_query." + command, commandKey: key, target: queryId };
    await warmEngine(deps, config, current, trace);
    const call: EngineCall = {
      method: "POST",
      path: "/api/editorial/v1/discovery/queries" + (command === "create" ? "" : "/" + queryId + "/" + command),
      headers: { "Idempotency-Key": key, "Content-Type": "application/json" },
      body: JSON.stringify(engineBody),
      timeoutMs: upstreamTimeoutMs("command"),
      maxBytes: 4096,
      trace,
    };
    const upstream = await callEngine(deps, config, current, call);
    return settle(call, upstream, () => {
      // The Engine answers 404 NOT_CONFIGURED while its own query-commands opt-in is off.
      if (upstream.status === 404 && isRecord(upstream.result) && upstream.result.code === "NOT_CONFIGURED")
        fail("NOT_CONFIGURED");
      if (!upstream.ok) return engineFailure(upstream, requestId);
      return respond(
        normalizeDiscoveryQueryReceipt(
          upstream.result,
          command,
          queryId,
          key,
          expectedVersion,
          command === "schedule" ? (engineBody.scheduleExpression as string | null) : undefined,
        ),
        200,
        requestId,
      );
    });
  } catch (error) {
    return failure(error, requestId);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Discovery run requests (Engine #419 phase B, `d3f4f03`): an admin asks for one run of a query. The Engine only
// records the request; the operator's Job (action `requested`) serves it with the atomic quota reservation. No
// search, execution or reservation happens here. Admin only. Its own switch on top of the query-commands one, pinned
// to the reviewed Engine commit; the Engine needs EDITORIAL_DISCOVERY_QUERY_RUN_REQUESTS_ENABLED=true as well.
// ---------------------------------------------------------------------------------------------------------------

/** Engine `d3f4f03` (#422, engine #419): `POST /api/editorial/v1/discovery/queries/{id}/run-request`. */
export const editorialDiscoveryRunRequestsReviewedSha = "d3f4f0382752eac76027db3a497ad2c174d844db";

/** Query commands open, plus its own switch and the reviewed Engine commit. */
export function editorialDiscoveryRunRequestsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    editorialDiscoveryQueriesEnabled(env) &&
    env.EDITORIAL_DISCOVERY_RUN_REQUESTS_ENABLED === "enabled" &&
    env.EDITORIAL_ENGINE_DISCOVERY_RUN_REQUESTS_REVIEWED_SHA === editorialDiscoveryRunRequestsReviewedSha
  );
}
function editorialDiscoveryRunRequestsConfig(env: NodeJS.ProcessEnv): EditorialConfig {
  const config = editorialConfig(env);
  if (!editorialDiscoveryRunRequestsEnabled(env)) fail("NOT_CONFIGURED");
  return config;
}

/** Exactly `{"expectedConfigurationVersion": n}`, as the Engine's controller. */
export function validateDiscoveryRunRequestInput(value: unknown): number {
  if (!isRecord(value)) fail("INVALID_REQUEST");
  exactKeys(value, [versionKey]);
  const version = value[versionKey];
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) fail("INVALID_REQUEST");
  return version;
}

/**
 * The receipt of THIS request: same key, action and query, the version sent unchanged (a run request changes no
 * configuration), no changed field, and a queued key that is this command (QUEUED) or another pending one.
 */
export function normalizeDiscoveryRunRequestReceipt(
  raw: unknown,
  queryId: string,
  key: string,
  expectedVersion: number,
): DiscoveryRunRequestReceipt {
  if (
    !isRecord(raw) ||
    raw.commandKey !== key ||
    raw.action !== discoveryRunRequestAction ||
    raw.queryId !== queryId ||
    raw.previousConfigurationVersion !== expectedVersion ||
    raw.configurationVersion !== expectedVersion ||
    raw.enabled !== true ||
    typeof raw.scheduled !== "boolean" ||
    !Array.isArray(raw.changedFields) ||
    raw.changedFields.length !== 0 ||
    !discoveryRunRequestOutcomes.includes(raw.outcome as DiscoveryRunRequestOutcome) ||
    !isUuid(raw.queuedCommandKey) ||
    (raw.outcome === "QUEUED") !== (raw.queuedCommandKey === key) ||
    !str(raw.recordedAt) ||
    !Number.isFinite(Date.parse(raw.recordedAt))
  )
    fail("INCOMPATIBLE_CONTRACT");
  return {
    commandKey: key,
    action: discoveryRunRequestAction,
    queryId,
    configurationVersion: expectedVersion,
    outcome: raw.outcome as DiscoveryRunRequestOutcome,
    queuedCommandKey: raw.queuedCommandKey as string,
    recordedAt: raw.recordedAt as string,
  };
}

/** Same chain as the query commands. A refusal (409 with its fixed code) is relayed by code only. */
export async function handleEditorialDiscoveryRunRequest(
  request: Request,
  queryId: string,
  deps: Dependencies = defaults,
): Promise<Response> {
  const requestId = randomUUID();
  try {
    const config = editorialDiscoveryRunRequestsConfig(deps.env);
    if (!isUuid(queryId)) fail("INVALID_REQUEST");
    validateRequest(request, "POST", deps.env);
    const key = request.headers.get("idempotency-key");
    if (!isUuid(key)) fail("INVALID_REQUEST");
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? ""))
      fail("INVALID_REQUEST");
    const expectedVersion = validateDiscoveryRunRequestInput(JSON.parse(await bounded(request, 1024)));
    const current = await authorizeTwice(deps, (access) => {
      if (access.role !== "admin") fail("FORBIDDEN");
    });
    if (editorialDiscoveryRunRequestsConfig(deps.env).origin !== config.origin) fail("NOT_CONFIGURED");
    const trace = { requestId, op: "discovery_query.run_request", commandKey: key, target: queryId };
    await warmEngine(deps, config, current, trace);
    const call: EngineCall = {
      method: "POST",
      path: "/api/editorial/v1/discovery/queries/" + queryId + "/run-request",
      headers: { "Idempotency-Key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ [versionKey]: expectedVersion }),
      timeoutMs: upstreamTimeoutMs("command"),
      maxBytes: 4096,
      trace,
    };
    const upstream = await callEngine(deps, config, current, call);
    return settle(call, upstream, () => {
      // The Engine answers 404 NOT_CONFIGURED while its own run-requests opt-in is off.
      if (upstream.status === 404 && isRecord(upstream.result) && upstream.result.code === "NOT_CONFIGURED")
        fail("NOT_CONFIGURED");
      if (
        upstream.status === 409 &&
        isRecord(upstream.result) &&
        discoveryRunRequestRefusals.includes(upstream.result.code as (typeof discoveryRunRequestRefusals)[number])
      )
        return respond({ code: upstream.result.code }, 409, requestId);
      if (!upstream.ok) return engineFailure(upstream, requestId);
      return respond(
        normalizeDiscoveryRunRequestReceipt(upstream.result, queryId, key, expectedVersion),
        200,
        requestId,
      );
    });
  } catch (error) {
    return failure(error, requestId);
  }
}
