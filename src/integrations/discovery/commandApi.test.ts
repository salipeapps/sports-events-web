import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiscoveryTokenResult } from "@/integrations/auth/discoveryToken";
import { commandsEnabled, validateCommand, type PromotionCommand, type RejectionReceipt } from "./commandApi";
import { ActorCommandBudget, handleDiscoveryCommand } from "./commandBoundary";
import { POST } from "@/app/api/internal/discovery/candidates/[id]/[operation]/route";

vi.mock("server-only", () => ({}));
vi.mock("@/integrations/auth/supabaseServer", () => ({ createAuthClient: vi.fn() }));

const id = "ca73b0ff-8001-4000-8000-111111111111";
const key = "11a2a2a2-1111-4000-8000-111111111111";
const actor = "20a2a2a2-1111-4000-8000-111111111111";
const reviewId = "3afeef88-1111-4000-8000-111111111111";
const requestId = "43ade75d-0216-4cfd-a515-f1bcfdf062ef";
const origin = "https://sports-events-web-staging.vercel.app";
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
  DISCOVERY_REJECTION_ENABLED: "enabled",
  DISCOVERY_PROMOTION_ENABLED: "enabled",
};
const rejection = { reasonCode: "OUT_OF_SCOPE" } as const;
const promotion: PromotionCommand = {
  expectedReviewStatus: "PENDING_REVIEW",
  expectedClassificationVersion: 1,
  sourceName: "Reviewed studio",
  sourceKind: "BOOKING_PLATFORM",
  canonicalSourceUrl: "https://www.momoyoga.com/studio/schedule",
  adapterKey: "momoyoga",
  allowedDomain: "www.momoyoga.com",
  requestBudget: 8,
};
const receipt: RejectionReceipt = {
  candidateId: id,
  reviewId,
  reviewStatus: "REJECTED",
  reasonCode: "OUT_OF_SCOPE",
  reviewerRef: actor,
  reviewedAt: "2026-10-14T12:00:00Z",
};
// Boundary rules with an injected executor; the editorial transport itself is covered in editorialCommandClient.test.
function setup(role: "admin" | "reviewer" = "admin") {
  const getAccess = vi
    .fn<() => Promise<DiscoveryTokenResult>>()
    .mockResolvedValue({ status: "authorized", accessToken: "user-secret", subject: actor, role });
  const execute = vi.fn(async () => ({ receipt, requestId }));
  const createClient = vi.fn(() => ({ execute }) as never);
  const deps = { env, getAccess, createClient, commandsEnabled: () => true, budget: new ActorCommandBudget() };
  const run = (request: Request = req(), operation: string = "rejection", candidateId = id) =>
    handleDiscoveryCommand(request, candidateId, operation, deps);
  return { getAccess, execute, createClient, deps, run };
}
function req(
  body: unknown = rejection,
  headers: Record<string, string> = {},
  url = `${origin}/api/internal/discovery/candidates/${id}/rejection`,
) {
  return new Request(url, {
    method: "POST",
    headers: {
      Host: new URL(origin).host,
      Origin: origin,
      "Content-Type": "application/json",
      "Sec-Fetch-Site": "same-origin",
      "Idempotency-Key": key,
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
afterEach(() => vi.unstubAllEnvs());

describe("command deployment gates (closed by default, fail-closed)", () => {
  it.each(["rejection", "promotion"] as const)(
    "%s stays disabled for legacy flags and every read mode",
    (operation) => {
      for (const mode of ["demo", "SUPABASE_READ", "disabled", undefined])
        expect(commandsEnabled(operation, { ...env, DISCOVERY_READ_MODE: mode })).toBe(false);
      expect(commandsEnabled(operation, { NODE_ENV: "test" })).toBe(false);
    },
  );
  it("the default boundary refuses before authenticating and never reports success", async () => {
    const getAccess = vi.fn();
    const createClient = vi.fn();
    const result = await handleDiscoveryCommand(req(), id, "rejection", {
      env,
      getAccess,
      createClient,
      commandsEnabled,
      budget: new ActorCommandBudget(),
    });
    expect(result.status).toBe(404);
    expect(getAccess).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
  });
  it("actual route touches neither Auth, DB nor HTTP", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch");
    const { createAuthClient } = await import("@/integrations/auth/supabaseServer");
    const result = await POST(req(), { params: Promise.resolve({ id, operation: "rejection" }) });
    expect(result.status).toBe(404);
    expect(createAuthClient).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockRestore();
  });
});

describe("command boundary rules", () => {
  it("hands an admin rejection to the executor built for that access and returns a safe receipt", async () => {
    const f = setup();
    const result = await f.run();
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual(receipt);
    expect(result.headers.get("X-Request-ID")).toBe(requestId);
    expect(f.createClient).toHaveBeenCalledWith(expect.objectContaining({ subject: actor, role: "admin" }));
    expect(f.execute).toHaveBeenCalledWith("rejection", id, key, rejection);
  });
  it("denies a reviewer rejection and promotion before dispatch (engine #384 is admin only)", async () => {
    const f = setup("reviewer");
    expect((await f.run()).status).toBe(403);
    expect((await f.run(req(promotion, {}, req().url.replace("rejection", "promotion")), "promotion")).status).toBe(
      403,
    );
    expect(f.createClient).not.toHaveBeenCalled();
    expect(f.execute).not.toHaveBeenCalled();
  });
  it.each(["UNAUTHENTICATED", "FORBIDDEN"] as const)("maps denied access %s without dispatch", async (code) => {
    const f = setup();
    f.getAccess.mockResolvedValue({ status: "denied", code });
    expect((await f.run()).status).toBe(code === "FORBIDDEN" ? 403 : 401);
    expect(f.execute).not.toHaveBeenCalled();
  });
  it.each<Record<string, string>>([
    { Origin: "https://evil.test" },
    { Origin: "null" },
    { Origin: "" },
    { Host: "evil.test" },
    { "Sec-Fetch-Site": "cross-site" },
    { "Sec-Fetch-Site": "same-site" },
    { "Sec-Fetch-Site": "none" },
  ])("denies CSRF/forged origin before authentication %j", async (headers) => {
    const f = setup();
    expect((await f.run(req(rejection, headers))).status).toBe(403);
    expect(f.getAccess).not.toHaveBeenCalled();
  });
  it("denies forged request URL, method, queries and unsupported operation", async () => {
    const f = setup();
    expect((await f.run(req(rejection, {}, "https://evil.test/path"))).status).toBe(403);
    expect((await f.run(new Request(req().url, { method: "GET", headers: req().headers }))).status).toBe(403);
    expect((await f.run(req(rejection, {}, req().url + "?actor=admin"))).status).toBe(400);
    expect((await f.run(req(), "search")).status).toBe(404);
    expect(f.getAccess).not.toHaveBeenCalled();
  });
  it.each([
    "{}",
    "[]",
    "null",
    '{"reasonCode":null}',
    '{"reasonCode":"OUT_OF_SCOPE","reviewerRef":"attacker"}',
    '{"reasonCode":"OUT_OF_SCOPE","reasonCode":"INVALID_SOURCE"}',
    '{"reasonCode":"OUT_OF_SCOPE","reason\\u0043ode":"INVALID_SOURCE"}',
    '{"reasonCode":"OUT_OF_SCOPE"} {}',
    '{"reasonCode":{"nested":true}}',
    '{"reasonCode":"OUT_OF_SCOPE",}',
    '{"reasonCode":"OUT_OF_SCOPE","comment":"secret"}',
    '{"reasonCode":"OUT_OF_SCOPE","__proto__":null}',
  ])("rejects malformed/spoofed JSON %s", async (body) => {
    const f = setup();
    expect((await f.run(req(body))).status).toBe(400);
    expect(f.execute).not.toHaveBeenCalled();
    expect(f.createClient).not.toHaveBeenCalled();
  });
  it.each(["", key.toUpperCase(), `${key}, ${key}`, "not-a-uuid"])(
    "requires exactly one canonical idempotency key %s",
    async (invalidKey) => {
      const f = setup();
      expect((await f.run(req(rejection, { "Idempotency-Key": invalidKey }))).status).toBe(400);
      expect(f.execute).not.toHaveBeenCalled();
    },
  );
  it("validates candidate ID, reason, UTF8 bytes and body limits including chunked", async () => {
    const f = setup();
    expect((await f.run(req(), "rejection", "../promotion")).status).toBe(400);
    expect((await f.run(req({ reasonCode: "SUITABLE_SOURCE" }))).status).toBe(422);
    expect((await f.run(req(rejection, { "Content-Type": "text/plain" }))).status).toBe(400);
    expect((await f.run(req(rejection, { "Content-Encoding": "gzip" }))).status).toBe(400);
    expect((await f.run(req(rejection, { "Content-Length": "1025" }))).status).toBe(400);
    expect((await f.run(req(" ".repeat(1025)))).status).toBe(400);
    expect((await f.run(req(JSON.stringify({ reasonCode: "ñ".repeat(600) })))).status).toBe(400);
    const badUtf8 = new Request(req().url, { method: "POST", headers: req().headers, body: new Uint8Array([0xff]) });
    expect((await f.run(badUtf8)).status).toBe(400);
    expect(f.execute).not.toHaveBeenCalled();
  });
  it.each([
    { expectedReviewStatus: "APPROVED" },
    { expectedClassificationVersion: 0 },
    { expectedClassificationVersion: 1.5 },
    { expectedClassificationVersion: 1000001 },
    { expectedClassificationVersion: undefined },
    { sourceName: " " },
    { sourceName: "x\nsecret" },
    { sourceName: "x".repeat(121) },
    { sourceKind: "UNKNOWN" },
    { requestBudget: 0 },
    { requestBudget: 9 },
    { requestBudget: 1.5 },
    { canonicalSourceUrl: "http://www.momoyoga.com/studio" },
    { canonicalSourceUrl: "https://user:pass@www.momoyoga.com/studio" },
    { canonicalSourceUrl: "https://www.momoyoga.com/studio#fragment" },
    { allowedDomain: "*.momoyoga.com" },
    { allowedDomain: "evil.test" },
    { adapterKey: "../other" },
    { reviewerRef: actor },
    { initiallyEnabled: true },
    { scheduleExpression: "* * * * *" },
    { role: "admin" },
  ])("validates promotion allowlist/expected state/version/config %j", async (override) => {
    const f = setup();
    expect((await f.run(req({ ...promotion, ...override }), "promotion")).status).toBeGreaterThanOrEqual(400);
    expect(f.execute).not.toHaveBeenCalled();
  });
  it("bounds actor attempts, isolates actors, and resets after one minute", async () => {
    const f = setup();
    for (let i = 0; i < 20; i++) expect((await f.run(req("{}"))).status).toBe(400);
    const limited = await f.run();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
    expect(f.execute).not.toHaveBeenCalled();
    let now = 0;
    const budget = new ActorCommandBudget(() => now);
    for (let i = 0; i < 20; i++) expect(budget.take(actor)).toBe(true);
    expect(budget.take(actor)).toBe(false);
    expect(budget.take(key)).toBe(true);
    now = 60000;
    expect(budget.take(actor)).toBe(true);
  });
});

describe("direct validation", () => {
  it("requires UUIDs and expected classification even when called directly", () => {
    expect(() => validateCommand("rejection", id.toUpperCase(), key, rejection)).toThrow("INVALID_REQUEST");
    expect(() =>
      validateCommand("promotion", id, key, { ...promotion, expectedClassificationVersion: undefined }),
    ).toThrow("INVALID_REQUEST");
  });
});
