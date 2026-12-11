import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiscoveryTokenResult } from "@/integrations/auth/discoveryToken";
import {
  dispatchEditorialDiscoveryCommand,
  editorialDiscoveryCommandsEnabled,
  editorialDiscoveryReviewedSha,
  engineWarmupTimeoutMs,
} from "@/integrations/editorial/boundary";
import { commandsEnabled, type PromotionCommand } from "./commandApi";
import { ActorCommandBudget, handleDiscoveryCommand } from "./commandBoundary";
import { createEditorialCommandClient } from "./editorialCommandClient";

vi.mock("server-only", () => ({}));
vi.mock("@/integrations/auth/supabaseServer", () => ({ createAuthClient: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

const id = "ca73b0ff-8001-4000-8000-111111111111";
const key = "11a2a2a2-1111-4000-8000-111111111111";
const actor = "20a2a2a2-1111-4000-8000-111111111111";
const reviewId = "3afeef88-1111-4000-8000-111111111111";
const sourceId = "5b0c0c0c-1111-4000-8000-111111111111";
const engineRequestId = "43ade75d-0216-4cfd-a515-f1bcfdf062ef";
const origin = "https://sports-events-web-staging.vercel.app";
const engine = "https://moumeet-editorial-staging-test.a.run.app";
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
  EDITORIAL_ENGINE_ID_TOKEN_AUDIENCE: engine,
  ENGINE_STAGING_BASE_URL: "https://reader.a.run.app",
  EDITORIAL_ENGINE_DISCOVERY_REVIEWED_SHA: editorialDiscoveryReviewedSha,
  EDITORIAL_DISCOVERY_REJECTION_ENABLED: "enabled",
  EDITORIAL_DISCOVERY_PROMOTION_ENABLED: "enabled",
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
const rejectionReceipt = {
  candidateId: id,
  reviewId,
  reviewStatus: "REJECTED",
  reasonCode: "OUT_OF_SCOPE",
  reviewerRef: actor,
  reviewedAt: "2026-12-10T10:00:00Z",
};
const promotionReceipt = {
  candidateId: id,
  sourceId,
  reviewId,
  reusedSource: false,
  promotedAt: "2026-12-10T10:00:00.123456Z",
};
type Operation = "rejection" | "promotion";

function engineAnswer(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Request-ID": engineRequestId,
      ...headers,
    },
  });
}
function req(operation: Operation = "rejection", body: unknown = operation === "rejection" ? rejection : promotion) {
  return new Request(`${origin}/api/internal/discovery/candidates/${id}/${operation}`, {
    method: "POST",
    headers: {
      Host: new URL(origin).host,
      Origin: origin,
      "Content-Type": "application/json",
      "Sec-Fetch-Site": "same-origin",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}
function setup(role: "admin" | "reviewer" = "admin", deployment: NodeJS.ProcessEnv = { ...env }) {
  const getAccess = vi
    .fn<() => Promise<DiscoveryTokenResult>>()
    .mockResolvedValue({ status: "authorized", role, subject: actor, accessToken: "private-user-jwt" });
  const getWorkloadToken = vi.fn(async () => "header.payload.signature");
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (input) =>
      engineAnswer(String(input).endsWith("/promotion") ? promotionReceipt : rejectionReceipt),
    );
  const warmup = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
  const route: typeof fetch = (input, init) =>
    String(input).endsWith("/actuator/health/readiness") ? warmup(input, init) : fetcher(input, init);
  const editorialDeps = { env: deployment, getAccess, getWorkloadToken, fetcher: route };
  const deps = {
    env: deployment,
    getAccess,
    createClient: (access: Extract<DiscoveryTokenResult, { status: "authorized" }>) =>
      createEditorialCommandClient(access, (a, d) => dispatchEditorialDiscoveryCommand(a, d, editorialDeps)),
    commandsEnabled,
    budget: new ActorCommandBudget(),
  };
  const run = (operation: Operation = "rejection", request = req(operation)) =>
    handleDiscoveryCommand(request, id, operation, deps);
  return { getAccess, getWorkloadToken, fetcher, warmup, run };
}

describe("Web gate for Discovery commands on the editorial runtime", () => {
  it("opens each operation only on approved STAGING with the reviewed Engine commit and its own switch", () => {
    expect(commandsEnabled("rejection", env)).toBe(true);
    expect(commandsEnabled("promotion", env)).toBe(true);
    expect(commandsEnabled("rejection", { ...env, EDITORIAL_DISCOVERY_PROMOTION_ENABLED: undefined })).toBe(true);
    expect(commandsEnabled("promotion", { ...env, EDITORIAL_DISCOVERY_PROMOTION_ENABLED: undefined })).toBe(false);
    expect(commandsEnabled("rejection", { ...env, EDITORIAL_DISCOVERY_REJECTION_ENABLED: "true" })).toBe(false);
    expect(editorialDiscoveryCommandsEnabled("search", env)).toBe(false);
  });
  it.each<Partial<NodeJS.ProcessEnv>>([
    { NODE_ENV: "development" },
    { APP_ENV: "production" },
    { VERCEL_ENV: "preview" },
    { VERCEL_TARGET_ENV: "preview" },
    { VERCEL_PROJECT_ID: "prj_production" },
    { VERCEL_GIT_COMMIT_REF: "master" },
    { ADMIN_DEV_AUTH_MODE: "enabled" },
    { EDITORIAL_B1_ENABLED: "disabled" },
    { DISCOVERY_STAGING_SMOKE_ENABLED: "enabled" },
    { EDITORIAL_ENGINE_DISCOVERY_REVIEWED_SHA: undefined },
    { EDITORIAL_ENGINE_DISCOVERY_REVIEWED_SHA: "eb4f4f5604a27ec410cdb5342ea5ef89a8b4378c" },
    { EDITORIAL_ENGINE_VERIFIED_ORIGIN: "https://other.a.run.app" },
    { EDITORIAL_ENGINE_STAGING_ORIGIN: "https://reader.a.run.app" },
    { EDITORIAL_ENGINE_ID_TOKEN_AUDIENCE: "https://other.a.run.app" },
  ])("stays closed for %j", (change) => {
    for (const operation of ["rejection", "promotion"] as const)
      expect(commandsEnabled(operation, { ...env, ...change } as NodeJS.ProcessEnv)).toBe(false);
  });
  it("is closed with only the retired writer flags, locally and in tests", () => {
    const legacy = { ...env, EDITORIAL_DISCOVERY_REJECTION_ENABLED: undefined };
    expect(commandsEnabled("rejection", { ...legacy, DISCOVERY_REJECTION_ENABLED: "enabled" })).toBe(false);
    expect(commandsEnabled("rejection", { NODE_ENV: "test" })).toBe(false);
    expect(commandsEnabled("promotion", process.env)).toBe(false);
  });
  it("a closed switch answers 404 before Auth, the workload token or any HTTP call", async () => {
    const f = setup("admin", { ...env, EDITORIAL_DISCOVERY_REJECTION_ENABLED: "disabled" });
    const response = await f.run();
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "NOT_CONFIGURED" });
    expect(f.getAccess).not.toHaveBeenCalled();
    expect(f.getWorkloadToken).not.toHaveBeenCalled();
    expect(f.warmup).not.toHaveBeenCalled();
    expect(f.fetcher).not.toHaveBeenCalled();
  });
});

describe("editorial transport (HTTP contract)", () => {
  it("sends one rejection with the user's JWT, the invoker ID token and the user's key, after a readiness probe", async () => {
    const f = setup();
    const response = await f.run();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(rejectionReceipt);
    expect(response.headers.get("X-Request-ID")).toBe(engineRequestId);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(f.warmup).toHaveBeenCalledTimes(1);
    expect(f.warmup.mock.calls[0][0]).toBe(engine + "/actuator/health/readiness");
    expect(f.warmup.mock.calls[0][1]?.headers).not.toHaveProperty("Authorization");
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = f.fetcher.mock.calls[0];
    expect(url).toBe(`${engine}/api/editorial/v1/discovery/candidates/${id}/rejection`);
    expect(init).toMatchObject({ method: "POST", cache: "no-store", redirect: "error" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.headers).toEqual({
      Accept: "application/json",
      Authorization: "Bearer private-user-jwt",
      "X-Serverless-Authorization": "Bearer header.payload.signature",
      "Idempotency-Key": key,
      "Content-Type": "application/json",
    });
    expect(init?.body).toBe('{"reasonCode":"OUT_OF_SCOPE"}');
    expect(f.getWorkloadToken).toHaveBeenCalledWith(expect.anything(), engine);
    // Boundary + executor: two live reads of the same session.
    expect(f.getAccess).toHaveBeenCalledTimes(2);
  });
  it("sends the exact promotion body and returns only the validated receipt", async () => {
    const f = setup();
    f.fetcher.mockResolvedValue(engineAnswer({ ...promotionReceipt, internal: "dropped" }));
    const response = await f.run("promotion");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(promotionReceipt);
    const [url, init] = f.fetcher.mock.calls[0];
    expect(url).toBe(`${engine}/api/editorial/v1/discovery/candidates/${id}/promotion`);
    expect(JSON.parse(String(init?.body))).toEqual(promotion);
    expect(Object.keys(JSON.parse(String(init?.body)))).toEqual(Object.keys(promotion));
  });
  it("omits X-Serverless-Authorization only when the Engine does not enforce invoker IAM", async () => {
    const f = setup("admin", { ...env, EDITORIAL_ENGINE_ID_TOKEN_AUDIENCE: "" });
    expect((await f.run()).status).toBe(200);
    expect(f.getWorkloadToken).not.toHaveBeenCalled();
    expect(f.fetcher.mock.calls[0][1]?.headers).not.toHaveProperty("X-Serverless-Authorization");
  });
  it("uses a BFF request ID when the Engine sends none", async () => {
    const f = setup();
    f.fetcher.mockResolvedValue(
      new Response(JSON.stringify(rejectionReceipt), {
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      }),
    );
    const response = await f.run();
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Request-ID")).toMatch(/^[0-9a-f-]{36}$/);
  });
  it("never dispatches for a reviewer, a different user or a reviewer downgrade during the request", async () => {
    const reviewer = setup("reviewer");
    expect((await reviewer.run()).status).toBe(403);
    expect(reviewer.fetcher).not.toHaveBeenCalled();

    const switched = setup();
    switched.getAccess.mockResolvedValueOnce({
      status: "authorized",
      role: "admin",
      subject: actor,
      accessToken: "private-user-jwt",
    });
    switched.getAccess.mockResolvedValueOnce({
      status: "authorized",
      role: "admin",
      subject: reviewId,
      accessToken: "other-jwt",
    });
    expect((await switched.run()).status).toBe(401);

    const downgraded = setup();
    downgraded.getAccess.mockResolvedValueOnce({
      status: "authorized",
      role: "admin",
      subject: actor,
      accessToken: "private-user-jwt",
    });
    downgraded.getAccess.mockResolvedValueOnce({
      status: "authorized",
      role: "reviewer",
      subject: actor,
      accessToken: "private-user-jwt",
    });
    expect((await downgraded.run()).status).toBe(403);

    const revoked = setup();
    revoked.getAccess.mockResolvedValueOnce({
      status: "authorized",
      role: "admin",
      subject: actor,
      accessToken: "private-user-jwt",
    });
    revoked.getAccess.mockResolvedValueOnce({ status: "denied", code: "FORBIDDEN" });
    expect((await revoked.run()).status).toBe(403);
    for (const f of [switched, downgraded, revoked]) {
      expect(f.warmup).not.toHaveBeenCalled();
      expect(f.fetcher).not.toHaveBeenCalled();
    }
  });
  it("dispatches nothing when the switch closes while the session is reread", async () => {
    const deployment = { ...env };
    const f = setup("admin", deployment);
    // The boundary has already passed the gate; the switch closes during its session read.
    f.getAccess.mockImplementationOnce(async () => {
      deployment.EDITORIAL_DISCOVERY_REJECTION_ENABLED = "disabled";
      return { status: "authorized", role: "admin", subject: actor, accessToken: "private-user-jwt" };
    });
    const response = await f.run();
    expect(response.status).toBe(404);
    expect(f.fetcher).not.toHaveBeenCalled();
  });
});

describe("Engine answers mapped by the BFF", () => {
  it.each<[Operation, number, string]>([
    ["rejection", 400, "INVALID_REQUEST"],
    ["rejection", 403, "FORBIDDEN"],
    ["rejection", 404, "NOT_CONFIGURED"],
    ["rejection", 404, "NOT_FOUND"],
    ["rejection", 409, "REJECTION_CONFLICT"],
    ["rejection", 422, "INVALID_REJECTION_REASON"],
    ["rejection", 503, "WRITE_UNAVAILABLE"],
    ["promotion", 400, "INVALID_REQUEST"],
    ["promotion", 404, "NOT_FOUND"],
    ["promotion", 409, "PROMOTION_CONFLICT"],
    ["promotion", 422, "CLASSIFICATION_NOT_SUPPORTED"],
    ["promotion", 422, "ADAPTER_NOT_REGISTERED"],
    ["promotion", 422, "INVALID_ALLOWED_DOMAINS"],
    ["promotion", 422, "INVALID_REQUEST_BUDGET"],
    ["promotion", 503, "WRITE_UNAVAILABLE"],
  ])("%s %i %s keeps status, code and the Engine request ID", async (operation, status, code) => {
    const f = setup();
    f.fetcher.mockResolvedValue(engineAnswer({ code, requestId: engineRequestId }, status));
    const response = await f.run(operation);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code, requestId: engineRequestId });
    expect(response.headers.get("X-Request-ID")).toBe(engineRequestId);
    // No automatic retry: one Engine call whatever the answer.
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
  it("relays the security chain's 401/403, which carry only the code", async () => {
    for (const [status, code] of [
      [401, "UNAUTHENTICATED"],
      [403, "FORBIDDEN"],
    ] as const) {
      const f = setup();
      f.fetcher.mockResolvedValue(
        new Response(JSON.stringify({ code }), {
          status,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-cache, no-store, max-age=0" },
        }),
      );
      const response = await f.run();
      expect(response.status).toBe(status);
      expect((await response.json()).code).toBe(code);
    }
  });
  it("relays the Engine's 429 with its own Retry-After", async () => {
    const f = setup();
    f.fetcher.mockResolvedValue(
      engineAnswer({ code: "RATE_LIMITED", requestId: engineRequestId }, 429, { "Retry-After": "1" }),
    );
    const response = await f.run();
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("1");
    expect(await response.json()).toEqual({ code: "RATE_LIMITED", requestId: engineRequestId });
  });
  it.each<[string, Operation, () => Response]>([
    ["409 with the other route's code", "promotion", () => engineAnswer({ code: "REJECTION_CONFLICT" }, 409)],
    ["422 code of the other route", "rejection", () => engineAnswer({ code: "INVALID_REQUEST_BUDGET" }, 422)],
    ["404 with an unknown code", "rejection", () => engineAnswer({ code: "GONE" }, 404)],
    ["an unlisted status", "rejection", () => engineAnswer({ code: "INVALID_REQUEST" }, 418)],
    ["extra fields in an error", "rejection", () => engineAnswer({ code: "NOT_FOUND", detail: "SQL" }, 404)],
    ["a non-UUID requestId", "rejection", () => engineAnswer({ code: "NOT_FOUND", requestId: "abc" }, 404)],
    [
      "header and body request IDs that differ",
      "rejection",
      () => engineAnswer({ code: "NOT_FOUND", requestId: reviewId }, 404),
    ],
    ["429 without Retry-After", "rejection", () => engineAnswer({ code: "RATE_LIMITED" }, 429)],
    ["429 with Retry-After 0", "rejection", () => engineAnswer({ code: "RATE_LIMITED" }, 429, { "Retry-After": "0" })],
    [
      "429 with an HTTP-date Retry-After",
      "rejection",
      () => engineAnswer({ code: "RATE_LIMITED" }, 429, { "Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT" }),
    ],
    [
      "Cloud Run IAM HTML",
      "rejection",
      () => new Response("<html>Forbidden</html>", { status: 403, headers: { "Content-Type": "text/html" } }),
    ],
    [
      "a cacheable answer",
      "rejection",
      () =>
        new Response(JSON.stringify(rejectionReceipt), {
          headers: { "Content-Type": "application/json", "Cache-Control": "max-age=60" },
        }),
    ],
    ["a 201 success", "rejection", () => engineAnswer(rejectionReceipt, 201)],
    ["malformed JSON", "rejection", () => engineAnswer("{", 200)],
    ["a non-UUID X-Request-ID", "rejection", () => engineAnswer(rejectionReceipt, 200, { "X-Request-ID": "x" })],
    ["another candidate", "rejection", () => engineAnswer({ ...rejectionReceipt, candidateId: reviewId })],
    ["another reviewer", "rejection", () => engineAnswer({ ...rejectionReceipt, reviewerRef: reviewId })],
    ["another reason", "rejection", () => engineAnswer({ ...rejectionReceipt, reasonCode: "INVALID_SOURCE" })],
    ["another status", "rejection", () => engineAnswer({ ...rejectionReceipt, reviewStatus: "PENDING_REVIEW" })],
    ["a non-UUID reviewId", "rejection", () => engineAnswer({ ...rejectionReceipt, reviewId: "1" })],
    ["an invalid reviewedAt", "rejection", () => engineAnswer({ ...rejectionReceipt, reviewedAt: "yesterday" })],
    ["a numeric reviewedAt", "rejection", () => engineAnswer({ ...rejectionReceipt, reviewedAt: 1765360800 })],
    ["a promotion receipt for a rejection", "rejection", () => engineAnswer(promotionReceipt)],
    ["a rejection receipt for a promotion", "promotion", () => engineAnswer(rejectionReceipt)],
    ["a non-UUID sourceId", "promotion", () => engineAnswer({ ...promotionReceipt, sourceId: "src" })],
    ["a string reusedSource", "promotion", () => engineAnswer({ ...promotionReceipt, reusedSource: "false" })],
    ["a missing promotedAt", "promotion", () => engineAnswer({ ...promotionReceipt, promotedAt: undefined })],
  ])("rejects %s as 503 INCOMPATIBLE_CONTRACT", async (_name, operation, answer) => {
    const f = setup();
    f.fetcher.mockResolvedValue(answer());
    const response = await f.run(operation);
    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe("INCOMPATIBLE_CONTRACT");
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
  it("reports a timeout, a reset or a failed readiness probe as an uncertain 503, never as success", async () => {
    const timeout = setup();
    timeout.fetcher.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    expect(await (await timeout.run()).json()).toMatchObject({ code: "WRITE_UNAVAILABLE" });
    expect(timeout.fetcher).toHaveBeenCalledTimes(1);

    const reset = setup();
    reset.fetcher.mockRejectedValue(new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }));
    const response = await reset.run();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "WRITE_UNAVAILABLE" });

    const cold = setup();
    cold.warmup.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    expect((await cold.run()).status).toBe(503);
    expect(cold.fetcher).not.toHaveBeenCalled();
    expect(engineWarmupTimeoutMs).toBe(38_000);
  });
  it("never logs the user's JWT, the workload token or the body", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const f = setup();
    await f.run();
    f.fetcher.mockResolvedValue(engineAnswer({ ...rejectionReceipt, reviewerRef: reviewId }));
    await f.run();
    const lines = [...info.mock.calls, ...error.mock.calls].map((call) => call.join(" ")).join("\n");
    expect(lines).toContain("op=discovery.rejection");
    expect(lines).toContain("cause=INCOMPATIBLE_CONTRACT");
    expect(lines).not.toMatch(/private-user-jwt|header\.payload\.signature|OUT_OF_SCOPE/);
  });
});
