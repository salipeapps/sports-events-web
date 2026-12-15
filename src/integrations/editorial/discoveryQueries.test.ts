import { describe, expect, it, vi } from "vitest";
import type { DiscoveryTokenResult } from "@/integrations/auth/discoveryToken";
import type { DiscoveryQueryCommand } from "@/domain/discoveryQueries";
import {
  editorialDiscoveryQueriesEnabled,
  editorialDiscoveryQueriesReviewedSha,
  handleEditorialDiscoveryQuery,
  normalizeDiscoveryQueryReceipt,
  validateDiscoveryQueryInput,
} from "./boundary";

vi.mock("server-only", () => ({}));
vi.mock("@/integrations/auth/supabaseServer", () => ({ createAuthClient: vi.fn() }));

const id = "da73b0ff-8001-4000-8000-111111111111";
const actor = "20a2a2a2-1111-4000-8000-111111111111";
const key = "11a2a2a2-1111-4000-8000-111111111111";
const other = "33a2a2a2-1111-4000-8000-111111111111";
const origin = "https://sports-events-web-staging.vercel.app";
const engine = "https://editorial-staging.example.org";
const env: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  APP_ENV: "staging",
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_TARGET_ENV: "production",
  VERCEL_PROJECT_ID: "prj_MU4pprIXpAdKUGcBPx8uWztULHxb",
  VERCEL_GIT_COMMIT_REF: "develop",
  APP_ORIGIN: origin,
  NEXT_PUBLIC_SUPABASE_URL: "https://yfytzogjrhwstcnzspdv.supabase.co",
  ADMIN_DEV_AUTH_MODE: "disabled",
  EDITORIAL_B1_ENABLED: "enabled",
  EDITORIAL_ENGINE_REVIEWED_SHA: "eb4f4f5604a27ec410cdb5342ea5ef89a8b4378c",
  EDITORIAL_ENGINE_STAGING_ORIGIN: engine,
  EDITORIAL_ENGINE_VERIFIED_ORIGIN: engine,
  ENGINE_STAGING_BASE_URL: "https://reader.a.run.app",
  EDITORIAL_DISCOVERY_QUERIES_ENABLED: "enabled",
  EDITORIAL_ENGINE_DISCOVERY_QUERIES_REVIEWED_SHA: editorialDiscoveryQueriesReviewedSha,
};
const definition = {
  providerKey: "serpapi",
  queryText: "carreras populares Valencia",
  activityContext: null,
  geographicScope: "Valencia",
  localeHint: "es",
  resultLimit: 10,
  requestBudget: 1,
};
const state = { queryId: id, configurationVersion: 4, ...definition, enabled: true, scheduleExpression: "0 10 * * *" };
const receipts: Record<DiscoveryQueryCommand, Record<string, unknown>> = {
  create: {
    commandKey: key,
    action: "DISCOVERY_QUERY_CREATE",
    queryId: other,
    previousConfigurationVersion: null,
    configurationVersion: 1,
    enabled: false,
    scheduled: false,
    changedFields: [
      "providerKey",
      "queryText",
      "activityContext",
      "geographicScope",
      "localeHint",
      "resultLimit",
      "requestBudget",
    ],
    recordedAt: "2026-12-14T10:00:00.123456Z",
  },
  update: {
    commandKey: key,
    action: "DISCOVERY_QUERY_UPDATE",
    queryId: id,
    previousConfigurationVersion: 4,
    configurationVersion: 5,
    enabled: true,
    scheduled: true,
    changedFields: ["queryText"],
    recordedAt: "2026-12-14T10:00:00Z",
  },
  pause: {
    commandKey: key,
    action: "DISCOVERY_QUERY_PAUSE",
    queryId: id,
    previousConfigurationVersion: 4,
    configurationVersion: 5,
    enabled: false,
    scheduled: true,
    changedFields: ["enabled"],
    recordedAt: "2026-12-14T10:00:00Z",
  },
  resume: {
    commandKey: key,
    action: "DISCOVERY_QUERY_RESUME",
    queryId: id,
    previousConfigurationVersion: 4,
    configurationVersion: 4,
    enabled: true,
    scheduled: true,
    changedFields: [],
    recordedAt: "2026-12-14T10:00:00Z",
  },
  schedule: {
    commandKey: key,
    action: "DISCOVERY_QUERY_SCHEDULE",
    queryId: id,
    previousConfigurationVersion: 4,
    configurationVersion: 5,
    enabled: true,
    scheduled: false,
    changedFields: ["scheduleExpression"],
    recordedAt: "2026-12-14T10:00:00Z",
  },
};
const bodies: Record<DiscoveryQueryCommand, Record<string, unknown>> = {
  create: definition,
  update: { ...definition, queryText: "carreras Valencia", expectedConfigurationVersion: 4 },
  pause: { expectedConfigurationVersion: 4 },
  resume: { expectedConfigurationVersion: 4 },
  schedule: { expectedConfigurationVersion: 4, scheduleExpression: null },
};

function upstream(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function path(command: DiscoveryQueryCommand | "read") {
  return (
    "/api/internal/editorial/discovery/queries" +
    (command === "create" ? "" : "/" + id) +
    (command === "create" || command === "read" ? "" : "/" + command)
  );
}
function post(command: DiscoveryQueryCommand, body: unknown, headers: Record<string, string> = {}) {
  return new Request(origin + path(command), {
    method: "POST",
    headers: {
      Host: new URL(origin).host,
      Origin: origin,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}
function get(headers: Record<string, string> = {}) {
  return new Request(origin + path("read"), { method: "GET", headers: { Host: new URL(origin).host, ...headers } });
}
function setup(role: "admin" | "reviewer" = "admin", deployment: NodeJS.ProcessEnv = { ...env }) {
  const getAccess = vi
    .fn<() => Promise<DiscoveryTokenResult>>()
    .mockResolvedValue({ status: "authorized", role, subject: actor, accessToken: "private-jwt" });
  const getWorkloadToken = vi.fn(async () => "private-workload-token");
  const fetcher = vi.fn<typeof fetch>();
  const warmup = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
  const route: typeof fetch = (input, init) =>
    String(input).endsWith("/actuator/health/readiness") ? warmup(input, init) : fetcher(input, init);
  const deps = { env: deployment, getAccess, getWorkloadToken, fetcher: route };
  const run = (command: DiscoveryQueryCommand, body: unknown = bodies[command], headers = {}) => {
    fetcher.mockResolvedValueOnce(upstream(receipts[command]));
    return handleEditorialDiscoveryQuery(post(command, body, headers), command, command === "create" ? null : id, deps);
  };
  const read = (headers = {}) => handleEditorialDiscoveryQuery(get(headers), "read", id, deps);
  return { getAccess, fetcher, warmup, run, read };
}

describe("discovery queries gate", () => {
  it("opens only with its own switch and the reviewed Engine commit", () => {
    expect(editorialDiscoveryQueriesEnabled(env)).toBe(true);
    expect(editorialDiscoveryQueriesEnabled({ ...env, EDITORIAL_DISCOVERY_QUERIES_ENABLED: "disabled" })).toBe(false);
    expect(
      editorialDiscoveryQueriesEnabled({ ...env, EDITORIAL_ENGINE_DISCOVERY_QUERIES_REVIEWED_SHA: "0".repeat(40) }),
    ).toBe(false);
    expect(editorialDiscoveryQueriesEnabled({ ...env, EDITORIAL_B1_ENABLED: "disabled" })).toBe(false);
    expect(editorialDiscoveryQueriesEnabled({ ...env, VERCEL_GIT_COMMIT_REF: "feature/x" })).toBe(false);
    // Other editorial switches never open it.
    expect(
      editorialDiscoveryQueriesEnabled({
        ...env,
        EDITORIAL_DISCOVERY_QUERIES_ENABLED: undefined,
        EDITORIAL_MAINTENANCE_ENABLED: "enabled",
        EDITORIAL_DISCOVERY_REJECTION_ENABLED: "enabled",
      }),
    ).toBe(false);
  });

  it("answers NOT_CONFIGURED without authorizing or calling the Engine when closed", async () => {
    const ctx = setup("admin", { ...env, EDITORIAL_DISCOVERY_QUERIES_ENABLED: undefined });
    for (const response of [await ctx.run("pause"), await ctx.read()]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: "NOT_CONFIGURED" });
    }
    expect(ctx.getAccess).not.toHaveBeenCalled();
    expect(ctx.warmup).not.toHaveBeenCalled();
  });
});

describe("discovery query input", () => {
  it.each<[DiscoveryQueryCommand, Record<string, unknown>]>([
    ["create", { ...definition, enabled: true }],
    ["create", { ...definition, scheduleExpression: "0 10 * * *" }],
    ["create", { ...definition, providerKey: "SerpApi" }],
    ["create", { ...definition, queryText: " espacio" }],
    ["create", { ...definition, queryText: "" }],
    ["create", { ...definition, queryText: "x".repeat(1025) }],
    ["create", { ...definition, localeHint: "x".repeat(36) }],
    ["create", { ...definition, geographicScope: "a\tb" }],
    ["create", { ...definition, resultLimit: 0 }],
    ["create", { ...definition, resultLimit: 1001 }],
    ["create", { ...definition, requestBudget: 101 }],
    ["create", { ...definition, requestBudget: 1.5 }],
    ["create", { ...definition, expectedConfigurationVersion: 1 }],
    ["update", definition],
    ["update", { ...definition, expectedConfigurationVersion: 0 }],
    ["pause", {}],
    ["pause", { expectedConfigurationVersion: "4" }],
    ["resume", { expectedConfigurationVersion: 4, enabled: true }],
    ["schedule", { expectedConfigurationVersion: 4 }],
    ["schedule", { expectedConfigurationVersion: 4, scheduleExpression: "@daily" }],
    ["schedule", { expectedConfigurationVersion: 4, scheduleExpression: " 0 10 * * *" }],
    ["schedule", { expectedConfigurationVersion: 4, scheduleExpression: "0 10 * JAN *" }],
    ["schedule", { expectedConfigurationVersion: 4, scheduleExpression: 10 }],
  ])("%s rejects %j", (command, body) => {
    expect(() => validateDiscoveryQueryInput(command, body)).toThrow("INVALID_REQUEST");
  });

  it("refuses a definition the Engine could not read whole (4096 bytes), even within its character limits", () => {
    // Codex P2 on #108: 1024 + 128 + 256 CJK characters are valid texts but ~4.3 KB of UTF-8 JSON.
    const wide = {
      ...definition,
      queryText: "赛".repeat(1024),
      activityContext: "跑".repeat(128),
      geographicScope: "城".repeat(256),
    };
    expect(() => validateDiscoveryQueryInput("create", wide)).toThrow("INVALID_REQUEST");
    expect(() =>
      validateDiscoveryQueryInput("create", { ...wide, activityContext: null, geographicScope: null }),
    ).not.toThrow();
  });

  it("forwards exactly the Engine body, with absent optional texts as null", () => {
    const { providerKey, queryText, resultLimit, requestBudget } = definition;
    expect(validateDiscoveryQueryInput("create", { providerKey, queryText, resultLimit, requestBudget })).toEqual({
      engineBody: { ...definition, geographicScope: null, localeHint: null },
      expectedVersion: null,
    });
    expect(
      validateDiscoveryQueryInput("schedule", { expectedConfigurationVersion: 2, scheduleExpression: "0 */6 * * *" }),
    ).toEqual({
      engineBody: { expectedConfigurationVersion: 2, scheduleExpression: "0 */6 * * *" },
      expectedVersion: 2,
    });
  });
});

describe("discovery query commands", () => {
  it.each<DiscoveryQueryCommand>(["create", "update", "pause", "resume", "schedule"])(
    "%s goes to its Engine endpoint with the same Idempotency-Key after a readiness probe",
    async (command) => {
      const ctx = setup();
      const response = await ctx.run(command);
      expect(response.status).toBe(200);
      expect(ctx.warmup).toHaveBeenCalledOnce();
      const [url, init] = ctx.fetcher.mock.calls[0];
      expect(String(url)).toBe(
        engine + "/api/editorial/v1/discovery/queries" + (command === "create" ? "" : "/" + id + "/" + command),
      );
      expect(init?.method).toBe("POST");
      expect((init?.headers as Record<string, string>)["Idempotency-Key"]).toBe(key);
      expect(JSON.parse(String(init?.body))).toEqual(validateDiscoveryQueryInput(command, bodies[command]).engineBody);
      expect(await response.json()).toMatchObject({ commandKey: key, action: receipts[command].action });
    },
  );

  it("refuses reviewers before calling the Engine", async () => {
    const ctx = setup("reviewer");
    expect((await ctx.run("resume")).status).toBe(403);
    expect((await ctx.read()).status).toBe(403);
    expect(ctx.warmup).not.toHaveBeenCalled();
    expect(ctx.fetcher).not.toHaveBeenCalled();
  });

  it("refuses a cross-site request and a request without a key", async () => {
    const ctx = setup();
    expect((await ctx.run("pause", bodies.pause, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await ctx.run("pause", bodies.pause, { "Idempotency-Key": "not-a-uuid" })).status).toBe(400);
    expect(ctx.getAccess).not.toHaveBeenCalled();
  });

  it.each<[DiscoveryQueryCommand, Record<string, unknown>]>([
    ["pause", { ...receipts.pause, commandKey: other }],
    ["pause", { ...receipts.pause, action: "DISCOVERY_QUERY_RESUME" }],
    ["pause", { ...receipts.pause, queryId: other }],
    ["pause", { ...receipts.pause, previousConfigurationVersion: 3 }],
    ["pause", { ...receipts.pause, enabled: true }],
    ["pause", { ...receipts.pause, changedFields: ["queryText"] }],
    ["pause", { ...receipts.pause, configurationVersion: 4 }],
    ["resume", { ...receipts.resume, configurationVersion: 5 }],
    ["schedule", { ...receipts.schedule, scheduled: true }],
    ["update", { ...receipts.update, changedFields: ["enabled"] }],
    ["update", { ...receipts.update, changedFields: ["queryText", "queryText"] }],
    ["create", { ...receipts.create, enabled: true }],
    ["create", { ...receipts.create, configurationVersion: 2 }],
    ["create", { ...receipts.create, previousConfigurationVersion: 1 }],
    ["create", { ...receipts.create, recordedAt: "ayer" }],
  ])("%s treats a receipt that does not match the request as incompatible", (command, bad) => {
    const expected = command === "create" ? null : 4;
    const schedule = command === "schedule" ? null : undefined;
    expect(() =>
      normalizeDiscoveryQueryReceipt(bad, command, command === "create" ? null : id, key, expected, schedule),
    ).toThrow("INCOMPATIBLE_CONTRACT");
  });

  it("never relays a field outside the receipt", async () => {
    const ctx = setup();
    ctx.fetcher.mockReset();
    ctx.fetcher.mockResolvedValueOnce(upstream({ ...receipts.update, queryText: "secreto" }));
    const response = await handleEditorialDiscoveryQuery(post("update", bodies.update), "update", id, {
      env,
      getAccess: ctx.getAccess,
      getWorkloadToken: async () => "private-workload-token",
      fetcher: (input, init) =>
        String(input).endsWith("/actuator/health/readiness")
          ? Promise.resolve(new Response("{}"))
          : ctx.fetcher(input, init),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty("queryText");
  });

  it.each([
    [409, "CONFLICT"],
    [400, "INVALID_REQUEST"],
    [429, "RATE_LIMITED"],
    [404, "NOT_FOUND"],
    [404, "NOT_CONFIGURED"],
    [503, "WRITE_UNAVAILABLE"],
  ])("relays Engine %s %s by code only", async (statusCode, code) => {
    const ctx = setup();
    const response = await handleEditorialDiscoveryQuery(post("pause", bodies.pause), "pause", id, {
      env,
      getAccess: ctx.getAccess,
      getWorkloadToken: async () => "private-workload-token",
      fetcher: async (input) =>
        String(input).endsWith("/actuator/health/readiness")
          ? new Response("{}")
          : upstream({ code, requestId: "engine-internal" }, statusCode),
    });
    expect(response.status).toBe(statusCode);
    expect(await response.json()).toEqual({ code });
  });
});

describe("discovery query read", () => {
  it("reads the query without a key, a body or a readiness probe", async () => {
    const ctx = setup();
    ctx.fetcher.mockResolvedValueOnce(upstream(state));
    const response = await ctx.read();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(state);
    const [url, init] = ctx.fetcher.mock.calls[0];
    expect(String(url)).toBe(engine + "/api/editorial/v1/discovery/queries/" + id);
    expect(init?.method).toBe("GET");
    expect(init?.body).toBeUndefined();
    expect((init?.headers as Record<string, string>)["Idempotency-Key"]).toBeUndefined();
    expect(ctx.warmup).not.toHaveBeenCalled();
  });

  it.each([
    ["an instant", { pendingRunRequest: "2026-12-15T09:30:00Z" }],
    ["an offset instant", { pendingRunRequest: "2026-12-15T10:30:00.123456+01:00" }],
    ["null", { pendingRunRequest: null }],
  ])("keeps pendingRunRequest as %s", async (_name, extra) => {
    const ctx = setup();
    ctx.fetcher.mockResolvedValueOnce(upstream({ ...state, ...extra }));
    const response = await ctx.read();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...state, ...extra });
  });

  it("leaves pendingRunRequest absent when the Engine omits it (unknown, not null)", async () => {
    const ctx = setup();
    ctx.fetcher.mockResolvedValueOnce(upstream(state));
    const body = await (await ctx.read()).json();
    expect(Object.hasOwn(body, "pendingRunRequest")).toBe(false);
  });

  it("drops unknown keys, so no receipt id or actor can reach the page", async () => {
    const ctx = setup();
    ctx.fetcher.mockResolvedValueOnce(
      upstream({ ...state, pendingRunRequest: "2026-12-15T09:30:00Z", commandKey: key, actor }),
    );
    expect(await (await ctx.read()).json()).toEqual({ ...state, pendingRunRequest: "2026-12-15T09:30:00Z" });
  });

  it.each(["", "ayer", "2026-12-15", "2026-13-45T00:00:00Z", 1765791000000, true, {}])(
    "treats pendingRunRequest %j as incompatible",
    async (bad) => {
      const ctx = setup();
      ctx.fetcher.mockResolvedValueOnce(upstream({ ...state, pendingRunRequest: bad }));
      const response = await ctx.read();
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ code: "INCOMPATIBLE_CONTRACT" });
    },
  );

  it("refuses a read that carries an Idempotency-Key", async () => {
    const ctx = setup();
    expect((await ctx.read({ "Idempotency-Key": key })).status).toBe(400);
    expect(ctx.fetcher).not.toHaveBeenCalled();
  });

  it.each([
    { ...state, queryId: other },
    { ...state, configurationVersion: 0 },
    { ...state, enabled: "true" },
    { ...state, queryText: "" },
    { ...state, resultLimit: 5000 },
    { ...state, scheduleExpression: 7 },
  ])("treats an unexpected state as incompatible", async (bad) => {
    const ctx = setup();
    ctx.fetcher.mockResolvedValueOnce(upstream(bad));
    const response = await ctx.read();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: "INCOMPATIBLE_CONTRACT" });
  });
});
