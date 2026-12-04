import "server-only";

import { publicMetricsEnabled } from "@/config/publicMetrics";
import type { ServerEnvironment } from "@/config/env";
import type { CatalogResult, OccurrenceResult } from "@/domain/publicCatalog";
import type { OutboundClick } from "@/domain/publicMetrics";
import { CatalogReadError } from "@/integrations/catalog/supabaseCatalog";

type Locale = "es" | "en";

/** What the visitor asked for, reduced to enumerations (see `catalogMetricShape`). */
export interface CatalogShape {
  scope: "none" | "week" | "month" | "hoy" | "manana" | "finde";
  page: "first" | "next";
  /** Filter dimension names only (`q`, `categoria`, …), never the values. */
  dimensions: string[];
}

/**
 * Privacy-first public metrics and read diagnostics (#53). One log line per event, made only of
 * enumerations, buckets, booleans and public occurrence UUIDs. Never written: IP, user agent,
 * cookies, session or JWT, referrer, search text, filter values, URLs, organiser contacts.
 */
type Line = Record<string, string | number>;

function write(prefix: string, fields: Line, error = false): void {
  const line = [prefix, ...Object.entries(fields).map(([key, value]) => `${key}=${value}`)].join(" ");
  if (error) console.error(line);
  else console.info(line);
}

// Crawlers, link-preview fetchers and headless tools. Only the boolean is kept, never the agent.
const automated =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|headless|lighthouse|python-requests|curl|wget|httpclient|monitor/i;

/** Request traits that matter for metrics, reduced to booleans before anything is recorded. */
export interface RequestTraits {
  bot: boolean;
  prefetch: boolean;
}

export function requestTraits(headers: Pick<Headers, "get">): RequestTraits {
  const purpose = `${headers.get("sec-purpose") ?? ""} ${headers.get("purpose") ?? ""}`;
  return { bot: automated.test(headers.get("user-agent") ?? ""), prefetch: /prefetch|prerender/i.test(purpose) };
}

function resultsBucket(count: number): string {
  return count === 0 ? "0" : count <= 5 ? "1-5" : count < 24 ? "6-23" : "24";
}

export function catalogViewFields(
  locale: Locale,
  shape: CatalogShape,
  result: CatalogResult,
  contract: number,
  traits: RequestTraits,
): Line {
  const dimensions = shape.dimensions.filter((name) => /^[a-z-]{1,20}$/.test(name));
  return {
    event: "catalog_view",
    locale,
    outcome: result.status,
    scope: shape.scope,
    page: shape.page,
    filters: dimensions.length ? dimensions.join(",") : "none",
    results: result.status === "ready" ? resultsBucket(result.items.length) : "none",
    contract: `v${contract}`,
    bot: traits.bot ? 1 : 0,
  };
}

export function recordCatalogView(
  locale: Locale,
  shape: CatalogShape,
  result: CatalogResult,
  contract: number,
  traits: RequestTraits,
  environment: ServerEnvironment = process.env,
): void {
  if (!publicMetricsEnabled(environment) || traits.prefetch) return;
  write("MOUMEET_PUBLIC_METRIC", catalogViewFields(locale, shape, result, contract, traits));
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function recordDetailView(
  locale: Locale,
  id: string,
  result: OccurrenceResult,
  traits: RequestTraits,
  environment: ServerEnvironment = process.env,
): void {
  if (!publicMetricsEnabled(environment) || traits.prefetch) return;
  write("MOUMEET_PUBLIC_METRIC", {
    event: "detail_view",
    locale,
    outcome: result.status,
    // Only a published occurrence's public UUID; a malformed or unknown id is never echoed.
    occurrence: result.status === "ready" && uuid.test(id) ? id.toLowerCase() : "none",
    bot: traits.bot ? 1 : 0,
  });
}

/** A click towards the organiser: not a lead, not a registration and not a completed booking. */
export function recordOutboundClick(
  click: OutboundClick,
  traits: RequestTraits,
  environment: ServerEnvironment = process.env,
): void {
  if (!publicMetricsEnabled(environment)) return;
  write("MOUMEET_PUBLIC_METRIC", { ...click, bot: traits.bot ? 1 : 0 });
}

export type ReadSurface = "list" | "detail" | "sitemap";

/**
 * Operational diagnostic, always on: which public read failed, how, and on which contract. Expected
 * answers (not found, invalid search) are not failures and are not logged.
 */
export function recordPublicReadFailure(surface: ReadSurface, error: unknown, contract: number): void {
  const code = error instanceof CatalogReadError ? error.code : "UNEXPECTED";
  if (code === "NOT_FOUND" || code === "INVALID_REQUEST") return;
  write(
    "MOUMEET_PUBLIC_READ_FAILURE",
    {
      surface,
      code,
      reason: error instanceof CatalogReadError ? error.reason : "none",
      contract: `v${contract}`,
    },
    true,
  );
}
