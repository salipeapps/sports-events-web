import { describe, expect, it, vi } from "vitest";
import type { DiscoveryTokenResult } from "@/integrations/auth/discoveryToken";
import {
  editorialMaintenanceEnabled,
  editorialMaintenanceReviewedSha,
  handleEditorialMaintenance,
  validateMaintenanceInput,
} from "./boundary";

vi.mock("server-only", () => ({}));
vi.mock("@/integrations/auth/supabaseServer", () => ({ createAuthClient: vi.fn() }));

const id = "ca73b0ff-8001-4000-8000-111111111111";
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
  EDITORIAL_MAINTENANCE_ENABLED: "enabled",
  EDITORIAL_ENGINE_MAINTENANCE_REVIEWED_SHA: editorialMaintenanceReviewedSha,
};
const receipt = {
  commandKey: key,
  action: "REQUERY",
  candidateId: id,
  candidateVersion: 3,
  sourceId: other,
  observedAt: "2026-12-10T09:00:00Z",
  outcome: "QUEUED",
  queuedCommandKey: key,
  jobState: "PAUSED",
  reason: "Horario dudoso",
  recordedAt: "2026-12-10T10:00:00.123456Z",
};

function upstream(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request(origin + "/api/internal/editorial/candidates/" + id + "/maintenance", {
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
  const getWorkloadToken = vi.fn(async () => "private-workload-token");
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(upstream(receipt));
  const warmup = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
  const route: typeof fetch = (input, init) =>
    String(input).endsWith("/actuator/health/readiness") ? warmup(input, init) : fetcher(input, init);
  const deps = { env: deployment, getAccess, getWorkloadToken, fetcher: route };
  const run = (body: unknown = { action: "REQUERY", expectedVersion: 3, reason: "Horario dudoso" }, headers = {}) =>
    handleEditorialMaintenance(request(body, headers), id, deps);
  return { getAccess, fetcher, run };
}

describe("maintenance gate", () => {
  it("opens only with its own switch and the reviewed Engine commit", () => {
    expect(editorialMaintenanceEnabled(env)).toBe(true);
    expect(editorialMaintenanceEnabled({ ...env, EDITORIAL_MAINTENANCE_ENABLED: "disabled" })).toBe(false);
    expect(editorialMaintenanceEnabled({ ...env, EDITORIAL_ENGINE_MAINTENANCE_REVIEWED_SHA: "0".repeat(40) })).toBe(
      false,
    );
    expect(editorialMaintenanceEnabled({ ...env, EDITORIAL_B1_ENABLED: "disabled" })).toBe(false);
    expect(editorialMaintenanceEnabled({ ...env, VERCEL_GIT_COMMIT_REF: "feature/x" })).toBe(false);
  });

  it("answers NOT_CONFIGURED without authorizing or calling the Engine when closed", async () => {
    const ctx = setup("admin", { ...env, EDITORIAL_MAINTENANCE_ENABLED: undefined });
    const response = await ctx.run();
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "NOT_CONFIGURED" });
    expect(ctx.getAccess).not.toHaveBeenCalled();
    expect(ctx.fetcher).not.toHaveBeenCalled();
  });
});

describe("maintenance input", () => {
  it.each([
    { action: "REJECT", expectedVersion: 1 },
    { action: "REQUERY", expectedVersion: 0 },
    { action: "REQUERY", expectedVersion: "1" },
    { action: "REQUERY", expectedVersion: 1, reason: "" },
    { action: "REQUERY", expectedVersion: 1, reason: "a\nb" },
    { action: "REQUERY", expectedVersion: 1, reason: "x".repeat(501) },
    { action: "REQUERY", expectedVersion: 1, extra: true },
  ])("rejects %j", (body) => {
    expect(() => validateMaintenanceInput(body)).toThrow("INVALID_REQUEST");
  });

  it("forwards only expectedVersion and an optional reason", () => {
    expect(validateMaintenanceInput({ action: "REPROCESS", expectedVersion: 2 })).toEqual({
      action: "REPROCESS",
      engineBody: { expectedVersion: 2 },
    });
  });
});

describe("maintenance command", () => {
  it("sends the admin's request to the action endpoint with the same Idempotency-Key", async () => {
    const ctx = setup();
    const response = await ctx.run();
    expect(response.status).toBe(200);
    const [url, init] = ctx.fetcher.mock.calls[0];
    expect(String(url)).toBe(engine + "/api/editorial/v1/candidates/" + id + "/requery");
    expect(init?.body).toBe(JSON.stringify({ expectedVersion: 3, reason: "Horario dudoso" }));
    expect((init?.headers as Record<string, string>)["Idempotency-Key"]).toBe(key);
    const body = await response.json();
    expect(body).toMatchObject({ commandKey: key, action: "REQUERY", outcome: "QUEUED", jobState: "PAUSED" });
    // The free-text reason and the source id are not relayed back to the browser.
    expect(body).not.toHaveProperty("reason");
    expect(body).not.toHaveProperty("sourceId");
  });

  it("refuses reviewers before calling the Engine", async () => {
    const ctx = setup("reviewer");
    const response = await ctx.run();
    expect(response.status).toBe(403);
    expect(ctx.fetcher).not.toHaveBeenCalled();
  });

  it("accepts an ALREADY_QUEUED receipt pointing at the pending request", async () => {
    const ctx = setup();
    ctx.fetcher.mockResolvedValueOnce(
      upstream({
        ...receipt,
        action: "REPROCESS",
        outcome: "ALREADY_QUEUED",
        queuedCommandKey: other,
        jobState: "NOT_SCHEDULED",
      }),
    );
    const response = await ctx.run({ action: "REPROCESS", expectedVersion: 3 });
    expect(await response.json()).toMatchObject({ outcome: "ALREADY_QUEUED", queuedCommandKey: other });
  });

  it.each([
    { ...receipt, commandKey: other },
    { ...receipt, candidateVersion: 4 },
    { ...receipt, action: "REPROCESS" },
    { ...receipt, jobState: "NOT_SCHEDULED" },
    { ...receipt, outcome: "QUEUED", queuedCommandKey: other },
  ])("treats a receipt that does not match the request as incompatible", async (bad) => {
    const ctx = setup();
    ctx.fetcher.mockResolvedValueOnce(upstream(bad));
    const response = await ctx.run();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "INCOMPATIBLE_CONTRACT" });
  });

  it.each([
    [409, "CONFLICT"],
    [429, "RATE_LIMITED"],
    [404, "NOT_FOUND"],
    [404, "NOT_CONFIGURED"],
  ])("relays Engine %s %s by code only", async (statusCode, code) => {
    const ctx = setup();
    ctx.fetcher.mockResolvedValueOnce(upstream({ code, requestId: "engine-internal" }, statusCode));
    const response = await ctx.run();
    expect(response.status).toBe(statusCode);
    expect(await response.json()).toEqual({ code });
  });
});
