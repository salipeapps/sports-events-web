import "server-only";

import {
  activityListStatuses,
  known,
  unknown,
  type ActivityCategory,
  type ActivityFilters,
  type ActivityListItem,
  type CandidateFilters,
  type DashboardSummary,
  type EditorialStatus,
  type EngineRun,
  type FieldValue,
  type Organizer,
  type PageResult,
  type PublicationPolicy,
  type SourceConfig,
  type SourceStatus,
  type TemporalStatus,
} from "@/domain/admin";
import { decodePublishedRegistration, type PublishedRegistration } from "@/domain/registration";
import { AdminReadError } from "@/domain/adminRead";
import type { DiscoveryTokenResult } from "@/integrations/auth/discoveryToken";
import { jsonBounded } from "@/integrations/discovery/readContract";

/**
 * Engine admin read contracts v1 (#382 B1, #383 B2): fixed RPCs in schema `api`, called with the publishable
 * key and the user's own verified bearer, never `service_role`. PostgreSQL revalidates issuer, audience, expiry
 * and the active membership on every call. No generic SQL or resource dispatcher.
 */
const rpc = {
  dashboard: "admin_dashboard_v1",
  candidates: "admin_candidates_v1",
  activities: "admin_activities_v1",
  candidatePublication: "admin_candidate_publication_v1",
  organizers: "admin_organizers_v1",
  organizer: "admin_organizer_v1",
  sources: "admin_sources_v1",
  source: "admin_source_v1",
  runs: "admin_runs_v1",
  run: "admin_run_v1",
} as const;
type Operation = keyof typeof rpc;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const maxPageSize = 100;
const maxWindow = 10_000;
/** Bounded inventories for screens whose repository methods return arrays (sources, runs, organizers). */
const inventoryLimit = 100;

// ---------------------------------------------------------------------------------------------- vocabularies

/** Engine candidate status → Web status. `accepted` (approved, not yet published) keeps its own Web status. */
const candidateStatusToWeb: Record<string, EditorialStatus> = {
  candidate: "candidate",
  in_review: "review",
  blocked: "blocked",
  accepted: "accepted",
  rejected: "rejected",
  superseded: "archived",
};
const publicationStatusToWeb: Record<string, EditorialStatus> = {
  published: "published",
  suspended: "suspended",
  cancelled: "cancelled",
  archived: "archived",
};
const webToCandidateStatus: Partial<Record<EditorialStatus, string>> = {
  candidate: "candidate",
  review: "in_review",
  blocked: "blocked",
  accepted: "accepted",
  rejected: "rejected",
  archived: "superseded",
};
const webToPublicationStatus: Partial<Record<EditorialStatus, string>> = {
  published: "published",
  suspended: "suspended",
  cancelled: "cancelled",
  archived: "archived",
};
/** Only exact equivalents; `swimming`, `dance` and `other` have none in the Web taxonomy and stay unknown. */
const engineCategories: Partial<Record<string, ActivityCategory>> = {
  yoga: "yoga",
  running: "running",
  hiking: "hiking",
  cycling: "cycling",
  fitness: "fitness",
};
const candidateReasons = new Set([
  "open_conflict",
  "missing_organizer",
  "missing_schedule",
  "date_only_schedule",
  "missing_registration",
  "unverified_location",
  "past_occurrence",
  "pending_publication_change",
]);
const urgentReasonLabels: Record<string, string> = {
  open_conflict: "Conflicto abierto entre evidencias",
  pending_publication_change: "Cambio pendiente sobre una actividad publicada",
  run_failed: "Ejecución de captura fallida",
  run_partial: "Ejecución de captura parcial",
};
const sourceStatusToWeb: Record<string, SourceStatus> = {
  active: "active",
  paused: "paused",
  blocked: "blocked",
  untrusted: "proposed",
  retired: "retired",
};
const processingModeToPolicy: Record<string, PublicationPolicy> = {
  capture_only: "capture_only",
  capture_and_evaluate: "capture_and_evaluate",
  human_review_required: "human_review",
  auto_policy_eligible: "auto_publish",
};
const runTypeToKind: Record<string, EngineRun["kind"]> = {
  discovery: "discovery",
  capture: "capture",
  recheck: "capture",
  seed_import: "capture",
  reprocess: "reprocess",
};
const runStatusToWeb: Record<string, EngineRun["status"]> = {
  pending: "queued",
  running: "running",
  succeeded: "succeeded",
  partial: "partial",
  failed: "failed",
  cancelled: "cancelled",
};
const temporalStatuses = new Set<TemporalStatus>(["upcoming", "ongoing", "past", "unknown"]);

// -------------------------------------------------------------------------------------------- strict readers

function incompatible(): never {
  throw new AdminReadError("READ_UNAVAILABLE");
}
function obj(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) incompatible();
  return value as Record<string, unknown>;
}
function arr(value: unknown): unknown[] {
  if (!Array.isArray(value)) incompatible();
  return value;
}
function str(value: unknown): string {
  if (typeof value !== "string") incompatible();
  return value;
}
function optStr(value: unknown): string | null {
  return value === null ? null : str(value);
}
function int(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) incompatible();
  return value as number;
}
function optInt(value: unknown): number | null {
  return value === null ? null : int(value);
}
/** Non-negative finite number; run durations are `round(extract(epoch …), 3)`, i.e. decimal seconds. */
function optSeconds(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) incompatible();
  return value;
}
function bool(value: unknown): boolean {
  if (typeof value !== "boolean") incompatible();
  return value;
}
function uuid(value: unknown): string {
  const text = str(value);
  if (!uuidPattern.test(text)) incompatible();
  return text;
}
function mapped<T>(table: Record<string, T>, value: unknown): T {
  const result = table[str(value)];
  if (result === undefined) incompatible();
  return result;
}
function field<T>(value: T | null, reason: "not_provided" | "not_observed" | "not_applicable" | "not_verified") {
  return value === null ? unknown<T>(reason) : known(value);
}

// ------------------------------------------------------------------------------------------------- mappers

function categoryField(value: unknown): FieldValue<ActivityCategory> {
  const raw = optStr(value);
  if (raw === null) return unknown("not_provided");
  const category = engineCategories[raw];
  return category ? known(category) : unknown("not_applicable", `Categoría del Engine sin equivalente: ${raw}`);
}

function listItem(value: unknown, expectedKind: "candidate" | "published"): ActivityListItem {
  const item = obj(value);
  if (item.kind !== expectedKind) incompatible();
  const temporal = str(item.temporalStatus) as TemporalStatus;
  if (!temporalStatuses.has(temporal)) incompatible();
  const localStart = optStr(item.localStart);
  const dateStart = expectedKind === "candidate" ? optStr(item.dateStart) : null;
  return {
    id: uuid(item.id),
    kind: expectedKind,
    title: field(optStr(item.title), "not_provided"),
    category: categoryField(item.category),
    startLocal:
      localStart !== null
        ? known(localStart)
        : dateStart !== null
          ? unknown("not_provided", `Solo fecha: ${dateStart}`)
          : unknown("not_provided"),
    organizerId: field(item.organizerId === null ? null : uuid(item.organizerId), "not_provided"),
    organizerName: field(optStr(item.organizerName), "not_provided"),
    sourceId: field(item.sourceId === null ? null : uuid(item.sourceId), "not_provided"),
    sourceName: field(optStr(item.sourceName), "not_provided"),
    editorialStatus: mapped(expectedKind === "candidate" ? candidateStatusToWeb : publicationStatusToWeb, item.status),
    temporalStatus: temporal,
    lastCheckedAt: str(item.lastCheckedAt),
    reasonCodes: arr(item.reasonCodes).map(str),
  };
}

function organizer(value: unknown): Organizer {
  const item = obj(value);
  const officialUrl = optStr(item.officialUrl);
  const verifiedAt = optStr(item.verifiedAt);
  const channels = arr(item.channels).map(str);
  const categories = arr(item.categories)
    .map(str)
    .map((category) => engineCategories[category])
    .filter((category): category is ActivityCategory => category !== undefined);
  return {
    id: uuid(item.id),
    name: optStr(item.name) ?? "Sin nombre verificado",
    categories: [...new Set(categories)],
    city: unknown("not_provided"),
    channels,
    status: bool(item.registered) ? "reviewed" : "candidate",
    sourceUrl: officialUrl ?? channels[0] ?? "",
    checkedAt: verifiedAt ?? str(item.updatedAt),
    confirmedAt: field(verifiedAt, "not_verified"),
    membersObserved: unknown("not_provided"),
    websiteUrl: field(officialUrl, "not_provided"),
    notes: [],
  };
}

function source(value: unknown): SourceConfig {
  const item = obj(value);
  const capture = item.capture === null ? null : obj(item.capture);
  const auto = obj(item.autoPublication);
  const schedule = capture ? optStr(capture.schedule) : null;
  const lastRunAt = optStr(item.lastRunAt);
  return {
    id: uuid(item.id),
    name: optStr(item.name) ?? "Sin nombre verificado",
    type: str(item.kind),
    status: mapped(sourceStatusToWeb, item.status),
    coverage: [],
    accessMethod: (capture && optStr(capture.adapterKey)) ?? "Sin dato",
    observedFields: [],
    allowedUrls: [],
    frequency: field(schedule, "not_provided"),
    // Without capture configuration nothing can be published automatically: show the most restrictive policy.
    publicationPolicy: capture ? mapped(processingModeToPolicy, capture.processingMode) : "human_review",
    // Only both switches on is "enabled"; a single switch is not presented as a simulation.
    autoPublishMode: bool(auto.sourceOptIn) && bool(auto.globalEnabled) ? "enabled" : "disabled",
    lastRunAt: field(lastRunAt, "not_provided"),
    budget: unknown("not_provided", "El presupuesto del Engine es de peticiones y no se expone."),
    budgetStatus: "unknown",
    capabilities: [],
    limitations: [],
    notes: capture ? [] : ["Sin configuración de captura."],
  };
}

function run(value: unknown): EngineRun {
  const item = obj(value);
  const counters = obj(item.counters);
  const finishedAt = optStr(item.finishedAt);
  const failureCode = optStr(item.failureCode);
  return {
    id: uuid(item.id),
    kind: mapped(runTypeToKind, item.type),
    sourceId: field(item.sourceId === null ? null : uuid(item.sourceId), "not_provided"),
    query: unknown("not_applicable"),
    startedAt: optStr(item.startedAt) ?? str(item.createdAt),
    finishedAt: field(finishedAt, "not_provided"),
    durationSeconds: field(optSeconds(item.durationSeconds), "not_provided"),
    status: mapped(runStatusToWeb, item.status),
    counters: {
      discovered: int(counters.discovered),
      created: int(counters.created),
      updated: int(counters.updated),
      // The Engine does not count editorial discards; its `failed` counter is capture/processing failures.
      discarded: unknown("not_provided"),
      failed: known(int(counters.failed)),
      review: unknown("not_provided"),
    },
    cost: unknown("not_applicable"),
    incident: field(failureCode, "not_applicable"),
    retryCount: 0,
  };
}

function dashboard(body: Record<string, unknown>): DashboardSummary {
  const metrics = obj(body.metrics);
  const candidateCounts = obj(body.candidateStatusCounts);
  const publicationCounts = obj(body.publicationStatusCounts);
  const tally = (counts: Record<string, unknown>, table: Record<string, EditorialStatus>) => {
    const result = new Map<EditorialStatus, number>();
    for (const [status, web] of Object.entries(table)) result.set(web, (result.get(web) ?? 0) + int(counts[status]));
    return result;
  };
  const candidates = tally(candidateCounts, candidateStatusToWeb);
  const publications = tally(publicationCounts, publicationStatusToWeb);
  const distribution = new Map(candidates);
  for (const [status, count] of publications) distribution.set(status, (distribution.get(status) ?? 0) + count);
  const list = (counts: Map<EditorialStatus, number>) => [...counts].map(([status, count]) => ({ status, count }));
  const coverage = obj(body.coverageNext14Days);
  return {
    metrics: {
      publishedActivities: known(int(metrics.publishedActivities)),
      pendingCandidates: known(int(metrics.pendingCandidates)),
      conflicts: known(int(metrics.openConflicts)),
      // Admin-only aggregates: null for reviewers.
      activeSources: field(optInt(metrics.activeSources), "not_applicable"),
      runsToday: field(optInt(metrics.runsToday), "not_applicable"),
      coverageNext14Days:
        coverage.target === null
          ? unknown("not_provided", `Sin objetivo de cobertura definido (${int(coverage.published)} publicadas).`)
          : incompatible(),
    },
    // next14Days is a forecast, not a historical series: never present it as a trend.
    coverageTrend: unknown("not_provided", "El Engine ofrece una previsión de 14 días, no una serie histórica."),
    statusDistribution: list(distribution),
    statusDistributionByInventory: { candidates: list(candidates), publications: list(publications) },
    categoryCoverage: arr(body.categoryCoverage).flatMap((value) => {
      const item = obj(value);
      const category = engineCategories[str(item.category)];
      return category
        ? [
            {
              category,
              candidateCount: int(item.candidateCount),
              publishedCount: int(item.publishedCount),
              target: unknown<number>("not_provided"),
            },
          ]
        : [];
    }),
    urgentItems: arr(body.urgentItems).map((value) => {
      const item = obj(value);
      const kind = str(item.kind);
      if (kind !== "conflict" && kind !== "change" && kind !== "source_incident") incompatible();
      const reasonCode = str(item.reasonCode);
      return {
        id: str(item.id),
        kind,
        title: optStr(item.title) ?? "Sin título verificado",
        candidateId: field(item.candidateId === null ? null : uuid(item.candidateId), "not_applicable"),
        sourceId: field(item.sourceId === null ? null : uuid(item.sourceId), "not_applicable"),
        reason: urgentReasonLabels[reasonCode] ?? `Incidencia: ${reasonCode}`,
      };
    }),
  };
}

// ------------------------------------------------------------------------------------------------ requests

type Params = Record<string, string | number | boolean | string[]>;

function pagination(page: number | undefined, pageSize: number | undefined) {
  const size = Number.isSafeInteger(pageSize) && pageSize! >= 1 ? Math.min(pageSize!, maxPageSize) : 25;
  const requested = Number.isSafeInteger(page) && page! >= 1 ? page! : 1;
  return { p_page: Math.min(requested, Math.floor(maxWindow / size)), p_page_size: size };
}

/** A filter value that cannot match any Engine row yields an honest empty page, never a wider query. */
class NoMatch extends Error {}

function commonFilters(filters: ActivityFilters): Params {
  const params: Params = {};
  if (filters.category !== undefined) {
    const engine = Object.entries(engineCategories).find(([, web]) => web === filters.category)?.[0];
    if (!engine) throw new NoMatch();
    params.p_category = engine;
  }
  for (const [key, param] of [
    ["sourceId", "p_source_id"],
    ["organizerId", "p_organizer_id"],
  ] as const) {
    const value = filters[key];
    if (value === undefined || value === "") continue;
    if (!uuidPattern.test(value)) throw new NoMatch();
    params[param] = value.toLowerCase();
  }
  for (const [key, param] of [
    ["dateFrom", "p_date_from"],
    ["dateTo", "p_date_to"],
  ] as const) {
    const value = filters[key];
    if (value === undefined || value === "") continue;
    if (!datePattern.test(value)) throw new NoMatch();
    params[param] = value;
  }
  if (params.p_date_from && params.p_date_to && params.p_date_from > params.p_date_to) throw new NoMatch();
  const search = filters.search?.trim();
  if (search) {
    if (search.length > 200 || /[\p{Cc}]/u.test(search)) throw new NoMatch();
    params.p_search = search;
  }
  return params;
}

function engineStatuses(statuses: EditorialStatus[] | undefined, table: Partial<Record<EditorialStatus, string>>) {
  if (statuses === undefined) return undefined;
  return [...new Set(statuses.map((status) => table[status]).filter((value): value is string => !!value))];
}

interface Transport {
  origin: string;
  publishableKey: string;
  fetcher: typeof fetch;
  authorize: () => Promise<DiscoveryTokenResult>;
}

export class SupabaseAdminReadRepository {
  constructor(private readonly transport: Transport) {
    const url = new URL(transport.origin);
    if (
      url.origin !== transport.origin ||
      url.protocol !== "https:" ||
      !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname) ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(transport.publishableKey)
    )
      throw new AdminReadError("NOT_AVAILABLE");
  }

  private async call(operation: Operation, params: Params): Promise<Record<string, unknown>> {
    try {
      // Fresh online identity, active membership and exact bearer on EVERY RPC.
      const auth = await this.transport.authorize();
      if (auth.status === "denied")
        throw new AdminReadError(auth.code === "FORBIDDEN" ? "FORBIDDEN" : "READ_UNAVAILABLE");
      const response = await this.transport.fetcher(`${this.transport.origin}/rest/v1/rpc/${rpc[operation]}`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Content-Profile": "api",
          apikey: this.transport.publishableKey,
          Authorization: `Bearer ${auth.accessToken}`,
        },
        body: JSON.stringify(params),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        // Never parse or expose upstream messages, SQL details or hints.
        await response.body?.cancel();
        throw new AdminReadError(response.status === 403 ? "FORBIDDEN" : "READ_UNAVAILABLE");
      }
      const body = obj(await jsonBounded(response));
      if (body.contractVersion !== 1) incompatible();
      return body;
    } catch (error) {
      if (error instanceof AdminReadError) throw error;
      throw new AdminReadError("READ_UNAVAILABLE");
    }
  }

  private async page(
    operation: "candidates" | "activities",
    params: Params,
    paging: ReturnType<typeof pagination>,
  ): Promise<PageResult<ActivityListItem>> {
    const body = await this.call(operation, { ...params, ...paging });
    const items = arr(body.items);
    const page = int(body.page);
    const pageSize = int(body.pageSize);
    if (page !== paging.p_page || pageSize !== paging.p_page_size || items.length > pageSize) incompatible();
    const kind = operation === "candidates" ? "candidate" : "published";
    const ids = new Set<string>();
    const mappedItems = items.map((item) => {
      const row = listItem(item, kind);
      if (ids.has(row.id)) incompatible();
      ids.add(row.id);
      return row;
    });
    return { items: mappedItems, total: int(body.total), page, pageSize };
  }

  private empty(paging: ReturnType<typeof pagination>): PageResult<ActivityListItem> {
    return { items: [], total: 0, page: paging.p_page, pageSize: paging.p_page_size };
  }

  /** Narrow, read-only view of the linked publication; do not coerce it into the legacy fixture DTO. */
  async getLinkedPublicationRegistration(candidateId: string): Promise<
    | { candidateFound: false; item: null }
    | {
        candidateFound: true;
        item: null | {
          id: string;
          status: EditorialStatus;
          registration: PublishedRegistration;
        };
      }
  > {
    if (!uuidPattern.test(candidateId)) incompatible();
    const body = await this.call("candidatePublication", { p_candidate_id: candidateId });
    const candidateFound = bool(body.candidateFound);
    if (!candidateFound) {
      if (body.item !== null) incompatible();
      return { candidateFound: false, item: null };
    }
    if (body.item === null) return { candidateFound: true, item: null };
    const item = obj(body.item);
    if (item.kind !== "published") incompatible();
    try {
      return {
        candidateFound: true,
        item: {
          id: uuid(item.id),
          status: mapped(publicationStatusToWeb, item.status),
          registration: decodePublishedRegistration(item.registration),
        },
      };
    } catch {
      return incompatible();
    }
  }

  async getDashboardSummary(): Promise<DashboardSummary> {
    return dashboard(await this.call("dashboard", {}));
  }

  async listCandidates(filters: CandidateFilters = {}): Promise<PageResult<ActivityListItem>> {
    const paging = pagination(filters.page, filters.pageSize);
    try {
      const params = commonFilters(filters);
      const statuses = engineStatuses(filters.statuses, webToCandidateStatus);
      if (statuses !== undefined) {
        if (statuses.length === 0) throw new NoMatch();
        params.p_statuses = statuses;
      }
      if (filters.executionId) {
        if (!uuidPattern.test(filters.executionId)) throw new NoMatch();
        params.p_execution_id = filters.executionId.toLowerCase();
      }
      if (filters.reason) {
        if (!candidateReasons.has(filters.reason)) throw new NoMatch();
        params.p_reason = filters.reason;
      }
      return await this.page("candidates", params, paging);
    } catch (error) {
      if (error instanceof NoMatch) return this.empty(paging);
      throw error;
    }
  }

  /**
   * The Engine lists publications and candidates separately (merging two paginated lists would break the total).
   * Publication statuses are read from publications; a tab that only asks for candidate statuses reads candidates.
   */
  async listActivities(filters: ActivityFilters = {}): Promise<PageResult<ActivityListItem>> {
    const paging = pagination(filters.page, filters.pageSize);
    // Same rule the catalog uses to count tabs, so a tab never advertises rows its query cannot return.
    if (filters.statuses !== undefined && activityListStatuses(filters.statuses).inventory === "candidates")
      return this.listCandidates(filters);
    const publications = engineStatuses(filters.statuses, webToPublicationStatus);
    try {
      const params = commonFilters(filters);
      if (publications !== undefined) params.p_statuses = publications;
      return await this.page("activities", params, paging);
    } catch (error) {
      if (error instanceof NoMatch) return this.empty(paging);
      throw error;
    }
  }

  listRunCandidates(runId: string, page: { page?: number; pageSize?: number } = {}) {
    return this.listCandidates({ executionId: runId, ...page });
  }

  async listOrganizers(): Promise<Organizer[]> {
    const body = await this.call("organizers", { p_page: 1, p_page_size: inventoryLimit });
    return arr(body.items).map(organizer);
  }

  async getOrganizer(organizerId: string): Promise<Organizer | null> {
    if (!uuidPattern.test(organizerId)) return null;
    const body = await this.call("organizer", { p_id: organizerId.toLowerCase() });
    return body.item === null ? null : organizer(body.item);
  }

  async listSources(): Promise<SourceConfig[]> {
    const body = await this.call("sources", { p_page: 1, p_page_size: inventoryLimit });
    return arr(body.items).map(source);
  }

  async getSource(sourceId: string): Promise<SourceConfig | null> {
    if (!uuidPattern.test(sourceId)) return null;
    const body = await this.call("source", { p_id: sourceId.toLowerCase() });
    return body.item === null ? null : source(body.item);
  }

  async listRuns(filters: { sourceId?: string } = {}): Promise<EngineRun[]> {
    if (filters.sourceId !== undefined && !uuidPattern.test(filters.sourceId)) return [];
    const body = await this.call("runs", {
      ...(filters.sourceId ? { p_source_id: filters.sourceId.toLowerCase() } : {}),
      p_page: 1,
      p_page_size: inventoryLimit,
    });
    return arr(body.items).map(run);
  }

  async getRun(runId: string): Promise<EngineRun | null> {
    if (!uuidPattern.test(runId)) return null;
    const body = await this.call("run", { p_id: runId.toLowerCase() });
    return body.item === null ? null : run(body.item);
  }
}
