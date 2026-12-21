import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminReadError } from "@/domain/adminRead";
import type { DiscoveryTokenResult } from "@/integrations/auth/discoveryToken";
import { SupabaseAdminReadRepository } from "./supabaseAdminRead";
import { createRemoteAdminRepository, isAdminSupabaseReadEnabled } from "./remoteAdminRepository";

vi.mock("server-only", () => ({}));
vi.mock("@/integrations/auth/discoveryToken", () => ({ getDiscoveryAccessToken: vi.fn() }));

const origin = "https://yfytzogjrhwstcnzspdv.supabase.co";
const ids = {
  candidate: "0a0a0a0a-1111-4000-8000-000000000001",
  publication: "0a0a0a0a-1111-4000-8000-000000000002",
  source: "0a0a0a0a-1111-4000-8000-000000000003",
  organizer: "0a0a0a0a-1111-4000-8000-000000000004",
  run: "0a0a0a0a-1111-4000-8000-000000000005",
};
const staging = {
  NODE_ENV: "production",
  APP_ENV: "staging",
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_TARGET_ENV: "production",
  VERCEL_PROJECT_ID: "prj_MU4pprIXpAdKUGcBPx8uWztULHxb",
  VERCEL_GIT_COMMIT_REF: "develop",
  APP_ORIGIN: "https://sports-events-web-staging.vercel.app",
  NEXT_PUBLIC_SUPABASE_URL: origin,
  ADMIN_DEV_AUTH_MODE: "disabled",
  ADMIN_READ_MODE: "SUPABASE_READ",
} as NodeJS.ProcessEnv;

const candidateRow = {
  id: ids.candidate,
  kind: "candidate",
  version: 3,
  status: "in_review",
  title: "Yoga en la playa",
  category: "yoga",
  localStart: "2026-12-20T10:00:00",
  localEnd: null,
  dateStart: null,
  dateEnd: null,
  startInstant: "2026-12-20T09:00:00Z",
  endInstant: null,
  organizerId: ids.organizer,
  organizerName: "Club",
  sourceId: ids.source,
  sourceName: "Fuente",
  temporalStatus: "upcoming",
  lastCheckedAt: "2026-12-10T09:00:00Z",
  reasonCodes: ["missing_registration"],
  publicationId: null,
  publicationStatus: null,
};
const publicationRow = {
  ...candidateRow,
  id: ids.publication,
  kind: "published",
  status: "suspended",
  category: "swimming",
};

type Reply = { status?: number; body?: unknown };
function setup(replies: Reply[], auth: DiscoveryTokenResult = authorized("admin")) {
  const calls: Array<{ url: string; init: RequestInit; body: Record<string, unknown> }> = [];
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) });
    const reply = replies.shift() ?? { status: 500 };
    return new Response(reply.body === undefined ? "boom" : JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  });
  const reader = new SupabaseAdminReadRepository({
    origin,
    publishableKey: "sb_publishable_offline",
    fetcher: fetcher as unknown as typeof fetch,
    authorize: async () => auth,
  });
  return { reader, calls, fetcher };
}
function authorized(role: "admin" | "reviewer"): DiscoveryTokenResult {
  return { status: "authorized", accessToken: "user-jwt", subject: ids.organizer, role };
}
function page(items: unknown[], extra: Record<string, unknown> = {}) {
  return { contractVersion: 1, items, page: 1, pageSize: 25, total: items.length, ...extra };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Admin Supabase read gate", () => {
  it("is enabled only on the approved STAGING deployment with ADMIN_READ_MODE=SUPABASE_READ", () => {
    expect(isAdminSupabaseReadEnabled(staging)).toBe(true);
    expect(isAdminSupabaseReadEnabled({ ...staging, ADMIN_READ_MODE: undefined })).toBe(false);
    expect(isAdminSupabaseReadEnabled({ ...staging, ADMIN_READ_MODE: "enabled" })).toBe(false);
    expect(isAdminSupabaseReadEnabled({ ...staging, VERCEL_GIT_COMMIT_REF: "feature/x" })).toBe(false);
    expect(isAdminSupabaseReadEnabled({ ...staging, APP_ENV: "production" })).toBe(false);
  });

  it("rejects non-Supabase origins and non-publishable keys", () => {
    const base = { fetcher: fetch, authorize: async () => authorized("admin") };
    expect(
      () =>
        new SupabaseAdminReadRepository({
          ...base,
          origin: "https://evil.example",
          publishableKey: "sb_publishable_x",
        }),
    ).toThrow(AdminReadError);
    expect(() => new SupabaseAdminReadRepository({ ...base, origin, publishableKey: "service_role" })).toThrow(
      AdminReadError,
    );
  });
});

describe("Admin Supabase read transport", () => {
  it("calls the fixed RPC with the user bearer, publishable key, api profile and no-store", async () => {
    const { reader, calls } = setup([{ body: page([candidateRow]) }]);
    await reader.listCandidates({ statuses: ["review", "blocked"], page: 1, pageSize: 25 });
    const [{ url, init, body }] = calls;
    expect(url).toBe(`${origin}/rest/v1/rpc/admin_candidates_v1`);
    expect(init).toMatchObject({ method: "POST", cache: "no-store", redirect: "error" });
    expect(init.headers).toMatchObject({
      "Content-Profile": "api",
      apikey: "sb_publishable_offline",
      Authorization: "Bearer user-jwt",
    });
    expect(body).toEqual({ p_statuses: ["in_review", "blocked"], p_page: 1, p_page_size: 25 });
  });

  it("does not call PostgREST when the membership check denies", async () => {
    const { reader, fetcher } = setup([], { status: "denied", code: "FORBIDDEN" });
    await expect(reader.getDashboardSummary()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    [403, "FORBIDDEN"],
    [401, "READ_UNAVAILABLE"],
    [400, "READ_UNAVAILABLE"],
    [503, "READ_UNAVAILABLE"],
  ])("maps HTTP %s to %s without exposing the upstream message", async (status, code) => {
    const { reader } = setup([{ status, body: { message: "SQL detail" } }]);
    const error = await reader.listSources().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AdminReadError);
    expect((error as AdminReadError).code).toBe(code);
    expect(String((error as Error).message)).not.toContain("SQL");
  });

  it("rejects an unknown contract version instead of falling back", async () => {
    const { reader } = setup([{ body: { ...page([]), contractVersion: 2 } }]);
    await expect(reader.listCandidates()).rejects.toMatchObject({ code: "READ_UNAVAILABLE" });
  });

  it("rejects an unknown status rather than inventing a Web status", async () => {
    const { reader } = setup([{ body: page([{ ...candidateRow, status: "mystery" }]) }]);
    await expect(reader.listCandidates()).rejects.toMatchObject({ code: "READ_UNAVAILABLE" });
  });
});

describe("Admin B1 mapping", () => {
  it("maps candidate rows and keeps unknown categories unknown", async () => {
    const { reader } = setup([
      { body: page([candidateRow, { ...candidateRow, id: ids.publication, category: "dance", status: "accepted" }]) },
    ]);
    const result = await reader.listCandidates();
    expect(result.items[0]).toMatchObject({
      id: ids.candidate,
      kind: "candidate",
      editorialStatus: "review",
      category: { state: "known", value: "yoga" },
      startLocal: { state: "known", value: "2026-12-20T10:00:00" },
      reasonCodes: ["missing_registration"],
    });
    expect(result.items[1]).toMatchObject({ editorialStatus: "accepted", category: { state: "unknown" } });
    expect(result.total).toBe(2);
  });

  it("reads publications for activity tabs and candidates for candidate-only tabs", async () => {
    const { reader, calls } = setup([{ body: page([publicationRow]) }, { body: page([candidateRow]) }]);
    const publications = await reader.listActivities({ statuses: ["cancelled", "suspended"] });
    expect(publications.items[0]).toMatchObject({ kind: "published", editorialStatus: "suspended" });
    await reader.listActivities({ statuses: ["review", "blocked"] });
    expect(calls.map((call) => call.url.split("/").pop())).toEqual(["admin_activities_v1", "admin_candidates_v1"]);
    expect(calls[0].body.p_statuses).toEqual(["cancelled", "suspended"]);
  });

  it("returns an honest empty page without a query when a filter cannot match Engine data", async () => {
    const { reader, fetcher } = setup([]);
    await expect(reader.listCandidates({ category: "padel" })).resolves.toMatchObject({ items: [], total: 0 });
    await expect(reader.listCandidates({ sourceId: "fixture-source" })).resolves.toMatchObject({ total: 0 });
    await expect(reader.listCandidates({ statuses: ["published"] })).resolves.toMatchObject({ total: 0 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("binds run candidates through the execution filter and clamps the page window", async () => {
    const { reader, calls } = setup([{ body: page([], { page: 100, pageSize: 100 }) }]);
    await reader.listRunCandidates(ids.run, { page: 999, pageSize: 500 });
    expect(calls[0].body).toEqual({ p_execution_id: ids.run, p_page: 100, p_page_size: 100 });
  });

  it("maps the dashboard without inventing targets, trends or reviewer-only metrics", async () => {
    const { reader } = setup(
      [
        {
          body: {
            contractVersion: 1,
            generatedAt: "2026-12-12T08:00:00Z",
            timeZone: "Europe/Madrid",
            today: "2026-12-12",
            metrics: {
              publishedActivities: 4,
              pendingCandidates: 7,
              blockedCandidates: 1,
              openConflicts: 2,
              candidatesWithOpenConflicts: 2,
              activeSources: null,
              runsToday: null,
            },
            candidateStatusCounts: { candidate: 3, in_review: 3, blocked: 1, accepted: 0, rejected: 2, superseded: 1 },
            publicationStatusCounts: { published: 4, suspended: 0, cancelled: 1, archived: 2 },
            categoryCoverage: [
              { category: "yoga", candidateCount: 2, publishedCount: 1, target: null },
              { category: "swimming", candidateCount: 1, publishedCount: 0, target: null },
            ],
            uncategorized: { candidateCount: 0, publishedCount: 0 },
            next14Days: [],
            coverageNext14Days: { published: 3, candidates: 2, target: null, percent: null },
            urgentItems: [
              {
                id: `conflict:${ids.candidate}`,
                kind: "conflict",
                title: null,
                candidateId: ids.candidate,
                sourceId: ids.source,
                executionId: null,
                reasonCode: "open_conflict",
                at: "2026-12-11T10:00:00Z",
              },
            ],
            urgentItemsTotal: 1,
          },
        },
      ],
      authorized("reviewer"),
    );
    const summary = await reader.getDashboardSummary();
    expect(summary.metrics.publishedActivities).toEqual({ state: "known", value: 4 });
    expect(summary.metrics.activeSources.state).toBe("unknown");
    expect(summary.metrics.coverageNext14Days.state).toBe("unknown");
    expect(summary.coverageTrend.state).toBe("unknown");
    expect(summary.statusDistribution).toContainEqual({ status: "archived", count: 3 });
    // Catalog tabs count each inventory separately: archived publications are 2, not 2 + 1 superseded.
    expect(summary.statusDistributionByInventory?.publications).toContainEqual({ status: "archived", count: 2 });
    expect(summary.statusDistributionByInventory?.candidates).toContainEqual({ status: "rejected", count: 2 });
    expect(summary.categoryCoverage).toEqual([
      { category: "yoga", candidateCount: 2, publishedCount: 1, target: { state: "unknown", reason: "not_provided" } },
    ]);
    expect(summary.urgentItems[0]).toMatchObject({ kind: "conflict", title: "Sin título verificado" });
  });

  it("maps organizers and treats a missing detail as null", async () => {
    const organizer = {
      id: ids.organizer,
      name: "Club",
      aliases: [],
      aliasesTruncated: false,
      channels: ["https://club.example/agenda"],
      channelsTruncated: false,
      registered: true,
      officialUrl: "https://club.example",
      verifiedAt: "2026-12-01T00:00:00Z",
      categories: ["running", "other"],
      pendingCandidateCount: 1,
      publishedCount: 2,
      createdAt: "2026-11-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    };
    const { reader } = setup([
      { body: { ...page([organizer]), pageSize: 100 } },
      { body: { contractVersion: 1, item: null } },
    ]);
    const [mapped] = await reader.listOrganizers();
    expect(mapped).toMatchObject({ status: "reviewed", categories: ["running"], websiteUrl: { state: "known" } });
    await expect(reader.getOrganizer(ids.organizer)).resolves.toBeNull();
    await expect(reader.getOrganizer("not-a-uuid")).resolves.toBeNull();
  });
});

describe("Admin B2 mapping", () => {
  const sourceItem = {
    id: ids.source,
    name: "Agenda municipal",
    kind: "municipal",
    status: "untrusted",
    canonicalUrl: "https://agenda.example",
    capture: {
      adapterKey: "agenda-html",
      processingMode: "human_review_required",
      enabled: true,
      schedule: "0 6 * * *",
    },
    autoPublication: { sourceOptIn: true, globalEnabled: false },
    editorialPolicy: null,
    locationAuthority: { authoritative: false, reviewedAt: null },
    activeRun: null,
    lastRunAt: null,
    lastSucceededAt: null,
    recentRuns: [],
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  };
  const runItem = {
    id: ids.run,
    sourceId: ids.source,
    sourceName: "Agenda municipal",
    type: "recheck",
    status: "pending",
    createdAt: "2026-12-12T07:00:00Z",
    startedAt: null,
    finishedAt: null,
    durationSeconds: null,
    counters: { discovered: 1, captured: 1, created: 0, updated: 1, failed: 2 },
    failureCode: null,
    candidateCount: 1,
  };

  it("maps sources conservatively", async () => {
    const { reader } = setup([{ body: { ...page([sourceItem]), pageSize: 100 } }]);
    const [mapped] = await reader.listSources();
    expect(mapped).toMatchObject({
      status: "proposed",
      accessMethod: "agenda-html",
      publicationPolicy: "human_review",
      autoPublishMode: "disabled",
      frequency: { state: "known", value: "0 6 * * *" },
      budget: { state: "unknown" },
    });
    expect(mapped.priority).toBeUndefined();
  });

  it("accepts decimal run durations, as the Engine rounds them to milliseconds", async () => {
    const finished = {
      ...runItem,
      status: "succeeded",
      startedAt: "2026-12-12T07:00:00Z",
      finishedAt: "2026-12-12T07:00:12.345Z",
      durationSeconds: 12.345,
    };
    const { reader } = setup([{ body: { ...page([finished]), pageSize: 100 } }]);
    const [mapped] = await reader.listRuns();
    expect(mapped.durationSeconds).toEqual({ state: "known", value: 12.345 });
  });

  it.each([-1, "12"])("rejects an invalid duration %s", async (durationSeconds) => {
    const { reader } = setup([{ body: { ...page([{ ...runItem, durationSeconds }]), pageSize: 100 } }]);
    await expect(reader.listRuns()).rejects.toMatchObject({ code: "READ_UNAVAILABLE" });
  });

  it("maps runs and never reports an unmodelled review counter as zero", async () => {
    const { reader, calls } = setup([
      { body: { ...page([runItem]), pageSize: 100 } },
      { body: { contractVersion: 1, item: runItem } },
    ]);
    const [mapped] = await reader.listRuns({ sourceId: ids.source });
    expect(calls[0].body).toEqual({ p_source_id: ids.source, p_page: 1, p_page_size: 100 });
    expect(mapped).toMatchObject({
      kind: "capture",
      status: "queued",
      startedAt: "2026-12-12T07:00:00Z",
      counters: {
        discovered: 1,
        created: 0,
        updated: 1,
        discarded: { state: "unknown" },
        failed: { state: "known", value: 2 },
        review: { state: "unknown" },
      },
    });
    await expect(reader.getRun(ids.run)).resolves.toMatchObject({ id: ids.run });
  });
});

describe("Remote Admin repository", () => {
  it("keeps the candidate file and every command unavailable", async () => {
    const { reader, fetcher } = setup([]);
    const repository = createRemoteAdminRepository(reader);
    await expect(repository.getCandidate(ids.candidate)).rejects.toMatchObject({ code: "NOT_AVAILABLE" });
    await expect(repository.getLinkedPublishedOccurrence(ids.candidate)).rejects.toMatchObject({
      code: "NOT_AVAILABLE",
    });
    await expect(
      repository.requestRequery(ids.candidate, {
        actor: { id: "a", role: "admin", displayName: "A" },
        expectedVersion: "1",
      }),
    ).rejects.toThrow("WRITE_UNAVAILABLE");
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("Admin linked publication registration", () => {
  const registration = { method: "OPEN_ACCESS", url: null, verified: true };
  const body = { contractVersion: 1, candidateFound: true, item: { ...publicationRow, registration } };
  it.each(["admin", "reviewer"] as const)("reads the redacted registration via the fixed RPC for %s", async (role) => {
    const { reader, calls } = setup([{ body }], authorized(role));
    expect(await reader.getLinkedPublicationRegistration(ids.candidate)).toEqual({
      candidateFound: true,
      item: { id: ids.publication, status: "suspended", registration },
    });
    expect(calls[0]).toMatchObject({
      url: origin + "/rest/v1/rpc/admin_candidate_publication_v1",
      body: { p_candidate_id: ids.candidate },
      init: { cache: "no-store", headers: { Authorization: "Bearer user-jwt", "Content-Profile": "api" } },
    });
  });
  it.each([
    { method: "WEB", url: "https://example.org/book", verified: true },
    { method: "WHATSAPP", url: null, verified: true },
    { method: "PHONE", url: null, verified: true },
    { method: "EMAIL", url: null, verified: true },
    { method: null, url: null, verified: false },
  ])("preserves the existing redacted shapes %j", async (registration) => {
    const { reader } = setup([{ body: { ...body, item: { ...body.item, registration } } }]);
    expect((await reader.getLinkedPublicationRegistration(ids.candidate)).item?.registration).toEqual(registration);
  });
  it.each([
    { ...registration, url: "https://example.org/book" },
    { ...registration, verified: false },
    { ...registration, url: undefined },
    { ...registration, destination: null },
    { ...registration, method: "UNKNOWN" },
  ])("fails closed on invalid publication registration %j", async (registration) => {
    const { reader } = setup([{ body: { ...body, item: { ...body.item, registration } } }]);
    await expect(reader.getLinkedPublicationRegistration(ids.candidate)).rejects.toMatchObject({
      code: "READ_UNAVAILABLE",
    });
  });
  it("keeps candidate missing distinct from no linked publication and rejects unauthorized reads", async () => {
    const { reader } = setup([
      { body: { ...body, candidateFound: false, item: null } },
      { body: { ...body, item: null } },
    ]);
    expect(await reader.getLinkedPublicationRegistration(ids.candidate)).toEqual({ candidateFound: false, item: null });
    expect(await reader.getLinkedPublicationRegistration(ids.candidate)).toEqual({ candidateFound: true, item: null });
    const denied = setup([], { status: "denied", code: "FORBIDDEN" });
    await expect(denied.reader.getLinkedPublicationRegistration(ids.candidate)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(denied.fetcher).not.toHaveBeenCalled();
  });
});
