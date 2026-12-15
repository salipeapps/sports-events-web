import { describe, expect, it, vi } from "vitest";
import type { DiscoveryTokenResult } from "@/integrations/auth/discoveryToken";
import {
  editorialDiscoveryQueriesReviewedSha,
  editorialDiscoveryRunRequestsEnabled,
  editorialDiscoveryRunRequestsReviewedSha,
  handleEditorialDiscoveryRunRequest,
  normalizeDiscoveryRunRequestReceipt,
  validateDiscoveryRunRequestInput,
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
  EDITORIAL_DISCOVERY_RUN_REQUESTS_ENABLED: "enabled",
  EDITORIAL_ENGINE_DISCOVERY_RUN_REQUESTS_REVIEWED_SHA: editorialDiscoveryRunRequestsReviewedSha,
};
const queued = {
  commandKey: key,
  action: "DISCOVERY_QUERY_RUN",
  queryId: id,
  previousConfigurationVersion: 4,
  configurationVersion: 4,
  enabled: true,
  scheduled: false,
  changedFields: [],
  outcome: "QUEUED",
  queuedCommandKey: key,
  recordedAt: "2026-12-15T10:00:00.123456Z",
};
const already = { ...queued, outcome: "ALREADY_QUEUED", queuedCommandKey: other };

function upstream(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function post(body: unknown = { expectedConfigurationVersion: 4 }, headers: Record<string, string> = {}) {
  return new Request(origin + "/api/internal/editorial/discovery/queries/" + id + "/run-request", {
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
function setup(role: "admin" | "reviewer" = "admin", deployment: NodeJS.ProcessEnv = { ...env }) {
  const getAccess = vi
    .fn<() => Promise<DiscoveryTokenResult>>()
    .mockResolvedValue({ status: "authorized", role, subject: actor, accessToken: "private-jwt" });
  const fetcher = vi.fn<typeof fetch>();
  const warmup = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
  const deps = {
    env: deployment,
    getAccess,
    getWorkloadToken: async () => "private-workload-token",
    fetcher: ((input, init) =>
      String(input).endsWith("/actuator/health/readiness")
        ? warmup(input, init)
        : fetcher(input, init)) as typeof fetch,
  };
  const run = (answer: Response, request = post()) => {
    fetcher.mockResolvedValueOnce(answer);
    return handleEditorialDiscoveryRunRequest(request, id, deps);
  };
  return { getAccess, fetcher, warmup, run };
}

describe("discovery run requests gate", () => {
  it("opens only on top of the query commands, with its own switch and the reviewed Engine commit", () => {
    expect(editorialDiscoveryRunRequestsEnabled(env)).toBe(true);
    expect(editorialDiscoveryRunRequestsEnabled({ ...env, EDITORIAL_DISCOVERY_RUN_REQUESTS_ENABLED: "true" })).toBe(
      false,
    );
    expect(
      editorialDiscoveryRunRequestsEnabled({
        ...env,
        EDITORIAL_ENGINE_DISCOVERY_RUN_REQUESTS_REVIEWED_SHA: editorialDiscoveryQueriesReviewedSha,
      }),
    ).toBe(false);
    expect(editorialDiscoveryRunRequestsEnabled({ ...env, EDITORIAL_DISCOVERY_QUERIES_ENABLED: "disabled" })).toBe(
      false,
    );
    expect(editorialDiscoveryRunRequestsEnabled({ ...env, VERCEL_GIT_COMMIT_REF: "feature/x" })).toBe(false);
  });

  it("answers NOT_CONFIGURED without authorizing or calling the Engine when closed", async () => {
    const ctx = setup("admin", { ...env, EDITORIAL_DISCOVERY_RUN_REQUESTS_ENABLED: undefined });
    const response = await ctx.run(upstream(queued));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: "NOT_CONFIGURED" });
    expect(ctx.getAccess).not.toHaveBeenCalled();
    expect(ctx.warmup).not.toHaveBeenCalled();
    expect(ctx.fetcher).not.toHaveBeenCalled();
  });
});

describe("discovery run request", () => {
  it.each([
    {},
    { expectedConfigurationVersion: 0 },
    { expectedConfigurationVersion: "4" },
    { expectedConfigurationVersion: 4, queryId: id },
    [],
  ])("rejects the body %j", (body) => {
    expect(() => validateDiscoveryRunRequestInput(body)).toThrow("INVALID_REQUEST");
  });

  it("sends only the version to the run-request endpoint, with the same key, after a readiness probe", async () => {
    const ctx = setup();
    const response = await ctx.run(upstream(queued));
    expect(response.status).toBe(200);
    expect(ctx.warmup).toHaveBeenCalledOnce();
    const [url, init] = ctx.fetcher.mock.calls[0];
    expect(String(url)).toBe(engine + "/api/editorial/v1/discovery/queries/" + id + "/run-request");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>)["Idempotency-Key"]).toBe(key);
    expect(JSON.parse(String(init?.body))).toEqual({ expectedConfigurationVersion: 4 });
    expect(await response.json()).toEqual({
      commandKey: key,
      action: "DISCOVERY_QUERY_RUN",
      queryId: id,
      configurationVersion: 4,
      outcome: "QUEUED",
      queuedCommandKey: key,
      recordedAt: queued.recordedAt,
    });
  });

  it("relays ALREADY_QUEUED with the key of the pending request", async () => {
    const response = await setup().run(upstream(already));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: "ALREADY_QUEUED", queuedCommandKey: other });
  });

  it("refuses reviewers, cross-site requests and requests without a key before calling the Engine", async () => {
    const reviewer = setup("reviewer");
    expect((await reviewer.run(upstream(queued))).status).toBe(403);
    expect(reviewer.fetcher).not.toHaveBeenCalled();
    const ctx = setup();
    expect((await ctx.run(upstream(queued), post(undefined, { Origin: "https://evil.example" }))).status).toBe(403);
    expect((await ctx.run(upstream(queued), post(undefined, { "Idempotency-Key": "x" }))).status).toBe(400);
    expect(ctx.getAccess).not.toHaveBeenCalled();
    expect(ctx.warmup).not.toHaveBeenCalled();
  });

  it.each([
    { ...queued, commandKey: other },
    { ...queued, action: "DISCOVERY_QUERY_RESUME" },
    { ...queued, queryId: other },
    { ...queued, previousConfigurationVersion: 3 },
    { ...queued, configurationVersion: 5 },
    { ...queued, enabled: false },
    { ...queued, changedFields: ["enabled"] },
    { ...queued, outcome: "EXECUTED" },
    { ...queued, queuedCommandKey: other },
    { ...already, queuedCommandKey: key },
    { ...queued, queuedCommandKey: "nope" },
    { ...queued, recordedAt: "ayer" },
  ])("treats a receipt that does not match the request as incompatible: %j", (bad) => {
    expect(() => normalizeDiscoveryRunRequestReceipt(bad, id, key, 4)).toThrow("INCOMPATIBLE_CONTRACT");
  });

  it("never relays a field outside the receipt", async () => {
    const response = await setup().run(upstream({ ...queued, queryText: "secreto" }));
    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty("queryText");
  });

  it.each([
    [409, "QUERY_DISABLED"],
    [409, "PROVIDER_DISABLED"],
    [409, "EXECUTION_IN_PROGRESS"],
    [409, "QUOTA_EXHAUSTED"],
    [409, "CONFLICT"],
    [400, "INVALID_REQUEST"],
    [404, "NOT_FOUND"],
    [404, "NOT_CONFIGURED"],
    [429, "RATE_LIMITED"],
    [503, "WRITE_UNAVAILABLE"],
  ])("relays Engine %s %s by code only", async (statusCode, code) => {
    const response = await setup().run(upstream({ code, requestId: "engine-internal" }, statusCode));
    expect(response.status).toBe(statusCode);
    expect(await response.json()).toEqual({ code });
  });

  it("treats an unknown 409 code as incompatible", async () => {
    const response = await setup().run(upstream({ code: "QUOTA_LOW" }, 409));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: "INCOMPATIBLE_CONTRACT" });
  });
});
