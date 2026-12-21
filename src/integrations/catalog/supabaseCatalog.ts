import "server-only";
import { decodePublicRegistration, isSafeRegistrationUrl } from "@/domain/registration";

import {
  catalogCategories,
  catalogFilterLimits,
  catalogLanguages,
  isCatalogInstant,
  isCatalogMaxPrice,
  isCatalogSearchText,
  unsafeCatalogText,
} from "@/domain/publicCatalog";

import type {
  CatalogPage,
  CatalogQuery,
  PublicCatalogRepository,
  PublicLocation,
  PublicOccurrence,
  PublicPrice,
  CatalogTranslations,
} from "@/domain/publicCatalog";

const maxBytes = 1024 * 1024;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cursorPattern = /^[A-Za-z0-9_-]{1,2048}$/;

/**
 * Coarse failure cause for operational logs (#53): an enumeration or HTTP status class, never a URL,
 * body, header or key. `contract` means the projection answered with something the Web does not accept.
 */
export type CatalogReadCause =
  "config" | "http_4xx" | "http_5xx" | "timeout" | "network" | "too_large" | "malformed" | "contract" | "none";

export class CatalogReadError extends Error {
  constructor(
    public readonly code: "INVALID_REQUEST" | "NOT_FOUND" | "READ_UNAVAILABLE" | "INCOMPATIBLE_CONTRACT",
    public readonly reason: CatalogReadCause = code === "INCOMPATIBLE_CONTRACT" ? "contract" : "none",
  ) {
    super(code);
  }
}

function incompatible(): never {
  throw new CatalogReadError("INCOMPATIBLE_CONTRACT");
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return incompatible();
  return value as Record<string, unknown>;
}

function text(value: unknown, max = 500): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u001f\u007f<>]/.test(value))
    return incompatible();
  return value;
}

function nullableText(value: unknown, max = 500): string | null {
  return value === null ? null : text(value, max);
}

function instant(value: unknown): string {
  const result = text(value, 40);
  if (!isCatalogInstant(result)) return incompatible();
  return result;
}

function enumValue<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) return incompatible();
  return value as T;
}

function array<T>(value: unknown, max: number, decode: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > max) return incompatible();
  return value.map(decode);
}

/** Never turn arbitrary provider URLs, credentials or tracking tokens into public links. */
function registrationUrl(value: unknown): string | null {
  if (value === null) return null;
  const candidate = text(value, 2048);
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) return incompatible();
    for (const name of url.searchParams.keys()) {
      if (/token|secret|key|auth|email|session|signature|password/i.test(name)) return incompatible();
    }
    return url.href;
  } catch {
    return incompatible();
  }
}

function location(value: unknown): PublicLocation {
  const item = record(value);
  const latitude = item.latitude,
    longitude = item.longitude;
  if ((latitude === null) !== (longitude === null)) return incompatible();
  if (
    latitude !== null &&
    (typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90)
  )
    return incompatible();
  if (
    longitude !== null &&
    (typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180)
  )
    return incompatible();
  return {
    role: enumValue(item.role, ["activity", "meeting_point", "departure", "destination"]),
    municipality: nullableText(item.municipality),
    neighborhood: nullableText(item.neighborhood),
    pointName: nullableText(item.pointName),
    address: nullableText(item.address),
    latitude: latitude as number | null,
    longitude: longitude as number | null,
  };
}

function translations(value: unknown): CatalogTranslations {
  const item = record(value);
  return { es: nullableText(item.es), en: nullableText(item.en) };
}

function priceDate(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !isCatalogInstant(`${value}T00:00:00Z`))
    return incompatible();
  return value;
}

function price(value: unknown): PublicPrice {
  const item = record(value);
  const type = enumValue(item.type, [
    "free",
    "fixed",
    "donation",
    "trial",
    "early_bird",
    "from",
    "membership",
    "subscription",
  ]);
  const scope = enumValue(item.scope, [
    "per_session",
    "first_session_only",
    "per_month",
    "per_year",
    "membership",
    "transport",
    "other",
  ]);
  const amount = item.amount;
  const currency = nullableText(item.currency, 3);
  if (currency !== null && !/^[A-Z]{3}$/.test(currency)) return incompatible();
  if (amount !== null && (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0)) return incompatible();
  if ((amount === null) !== (currency === null)) return incompatible();
  if (type === "free" && amount !== null) return incompatible();
  if (type !== "free" && type !== "donation" && amount === null) return incompatible();
  const validFrom = priceDate(item.validFrom),
    validTo = priceDate(item.validTo);
  if (validFrom !== null && validTo !== null && validTo < validFrom) return incompatible();
  return {
    type,
    scope,
    amount: amount as number | null,
    currency,
    conditions: nullableText(item.conditions),
    validFrom,
    validTo,
    transportCost: enumValue(item.transportCost, ["included", "excluded", "not_applicable", "unknown"]),
  };
}

function occurrence(
  value: unknown,
  version: 1 | 2,
): PublicOccurrence & {
  status: "upcoming" | "in_progress";
  lastVerifiedAt: string;
  verifiedUntil: string;
} {
  const item = record(value);
  // Only explicitly public fields are reconstructed; never spread provider objects into the page.
  if (item.contractVersion !== version || item.timeZone !== "Europe/Madrid" || !uuid.test(text(item.id)))
    return incompatible();
  if (version === 1 && Object.hasOwn(item, "registration")) incompatible();
  const registration =
    version === 2
      ? (() => {
          try {
            return decodePublicRegistration(item.registration);
          } catch {
            return incompatible();
          }
        })()
      : undefined;
  if (registration?.method === "OPEN_ACCESS" && item.registrationUrl != null) incompatible();
  const startInstant = instant(item.startInstant);
  const endInstant = item.endInstant === null ? null : instant(item.endInstant);
  const status = enumValue(item.status, ["upcoming", "in_progress"]);
  const lastVerifiedAt = instant(item.lastVerifiedAt);
  const verifiedUntil = instant(item.verifiedUntil);
  if (endInstant !== null && Date.parse(endInstant) <= Date.parse(startInstant)) return incompatible();
  if (Date.parse(verifiedUntil) <= Date.parse(lastVerifiedAt)) return incompatible();
  return {
    id: item.id as string,
    title: text(item.title),
    organizerName: nullableText(item.organizerName),
    startInstant,
    endInstant,
    status,
    registrationUrl: version === 1 ? registrationUrl(item.registrationUrl) : null,
    ...(version === 2
      ? {
          registration,
          sourceUrl: isSafeRegistrationUrl(item.sourceUrl) ? item.sourceUrl : incompatible(),
        }
      : {}),
    activityLanguage: nullableText(item.activityLanguage, 100),
    category: enumValue(item.category, [
      "yoga",
      "running",
      "hiking",
      "cycling",
      "fitness",
      "swimming",
      "dance",
      "other",
    ]),
    level: translations(item.level),
    titleTranslations: translations(item.titleTranslations),
    requirements: translations(item.requirements),
    lastVerifiedAt,
    verifiedUntil,
    locations: array(item.locations, 8, location),
    prices: array(item.prices, 8, price),
    updatedAt: instant(item.updatedAt),
  };
}

function validValues(values: unknown, max: number, valid: (value: string) => boolean): boolean {
  return (
    values === undefined ||
    (Array.isArray(values) &&
      values.length >= 1 &&
      values.length <= max &&
      values.every((value) => typeof value === "string" && valid(value)))
  );
}

const freeText = (value: string) =>
  value.trim() !== "" && value.length <= catalogFilterLimits.valueLength && !unsafeCatalogText.test(value);

export function validateCatalogQuery(query: CatalogQuery) {
  const from = Date.parse(query.desde);
  const to = Date.parse(query.hasta);
  if (
    !isCatalogInstant(query.desde) ||
    !isCatalogInstant(query.hasta) ||
    to <= from ||
    to - from > 31 * 86_400_000 ||
    !Number.isInteger(query.limit) ||
    query.limit < 1 ||
    query.limit > 100 ||
    (query.cursor !== null && !cursorPattern.test(query.cursor)) ||
    (query.q !== undefined && !isCatalogSearchText(query.q)) ||
    !validValues(query.categorias, catalogFilterLimits.categorias, (value) => catalogCategories.includes(value)) ||
    !validValues(query.idiomas, catalogFilterLimits.idiomas, (value) => catalogLanguages.includes(value)) ||
    !validValues(query.municipios, catalogFilterLimits.municipios, freeText) ||
    !validValues(query.barrios, catalogFilterLimits.barrios, freeText) ||
    !validValues(query.niveles, catalogFilterLimits.niveles, freeText) ||
    (query.gratis !== undefined && query.gratis !== true) ||
    (query.precioMax !== undefined && !isCatalogMaxPrice(query.precioMax)) ||
    (query.precioComparable !== undefined && typeof query.precioComparable !== "boolean")
  )
    throw new CatalogReadError("INVALID_REQUEST");
}

/**
 * RPC body for the configured contract. v1/v2 take one scalar per dimension; a query they cannot
 * express exactly fails as INVALID_REQUEST instead of being widened by dropping a filter.
 */
export function catalogRpcBody(query: CatalogQuery, version: 1 | 2 | 3): Record<string, unknown> {
  const base = { desde: query.desde, hasta: query.hasta, cursor: query.cursor, limit: query.limit };
  const optional = (entries: [string, unknown][]) =>
    Object.fromEntries(entries.filter(([, value]) => value !== undefined));
  if (version === 3)
    return {
      ...base,
      ...optional([
        ["q", query.q],
        ["categorias", query.categorias],
        ["municipios", query.municipios],
        ["barrios", query.barrios],
        ["idiomas", query.idiomas],
        ["niveles", query.niveles],
        ["gratis", query.gratis],
        ["precioMax", query.precioMax],
        ["precioComparable", query.precioComparable],
      ]),
    };
  if (
    query.q !== undefined ||
    query.barrios !== undefined ||
    query.niveles !== undefined ||
    query.gratis !== undefined ||
    query.precioMax !== undefined ||
    [query.categorias, query.municipios, query.idiomas].some((values) => values !== undefined && values.length !== 1)
  )
    throw new CatalogReadError("INVALID_REQUEST");
  return {
    ...base,
    ...optional([
      ["municipio", query.municipios?.[0]],
      ["categoria", query.categorias?.[0]],
      ["idioma", query.idiomas?.[0]],
      ["precioComparable", query.precioComparable],
    ]),
  };
}

/** v3 only changes the list envelope (filters and cursor); its items keep the exact v2 shape. */
export function decodeCatalogPage(value: unknown, query: CatalogQuery, now: Date, version: 1 | 2 | 3 = 1): CatalogPage {
  const data = record(value);
  if (data.contractVersion !== version) return incompatible();
  const itemVersion = version === 3 ? 2 : version;
  const items = array(data.items, query.limit, (value) => occurrence(value, itemVersion));
  const nextCursor = data.nextCursor === null ? null : text(data.nextCursor, 2048);
  if (nextCursor !== null && (!cursorPattern.test(nextCursor) || nextCursor === query.cursor || items.length === 0))
    return incompatible();
  const seen = new Set<string>();
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const previous = items[index - 1];
    if (
      seen.has(item.id) ||
      Date.parse(item.startInstant) < Date.parse(query.desde) ||
      Date.parse(item.startInstant) >= Date.parse(query.hasta)
    )
      return incompatible();
    if (
      previous &&
      (Date.parse(item.startInstant) < Date.parse(previous.startInstant) ||
        (Date.parse(item.startInstant) === Date.parse(previous.startInstant) && item.id <= previous.id))
    )
      return incompatible();
    seen.add(item.id);
  }
  // The public list promises upcoming starts. Past/ongoing events belong to a later detail experience.
  return {
    items: items.filter(
      (item) =>
        item.status === "upcoming" &&
        Date.parse(item.startInstant) >= now.getTime() &&
        Date.parse(item.lastVerifiedAt) <= now.getTime() &&
        Date.parse(item.verifiedUntil) > now.getTime(),
    ),
    nextCursor,
  };
}

/**
 * Detail envelope `{contractVersion, item}`. The database already restricts the projection to
 * published, verified and current rows; this read-time guard additionally treats a stale, finished
 * or mismatched item as not found instead of rendering it as a bookable activity.
 */
export function decodeCatalogDetail(
  value: unknown,
  id: string,
  now: Date,
  version: 1 | 2 = 1,
): PublicOccurrence & { status: "upcoming" | "in_progress" } {
  const data = record(value);
  if (data.contractVersion !== version || Object.hasOwn(data, "items")) return incompatible();
  const item = occurrence(data.item, version);
  if (item.id.toLowerCase() !== id.toLowerCase()) return incompatible();
  const time = now.getTime();
  const start = Date.parse(item.startInstant);
  const finish = item.endInstant === null ? start : Date.parse(item.endInstant);
  if (Date.parse(item.lastVerifiedAt) > time || Date.parse(item.verifiedUntil) <= time || finish <= time)
    throw new CatalogReadError("NOT_FOUND");
  // Derive the visible state from instants so a cached "upcoming" label never outlives the start.
  return { ...item, status: start > time ? "upcoming" : "in_progress" };
}

async function readBoundedJson(response: Response): Promise<unknown> {
  if (Number(response.headers.get("content-length")) > maxBytes || !response.body) {
    await response.body?.cancel();
    throw new CatalogReadError("READ_UNAVAILABLE", "too_large");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new CatalogReadError("READ_UNAVAILABLE", "too_large");
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** H2 public RPC contract, verified directly in STAGING by Engine #139. */
export class SupabasePublicCatalogRepository implements PublicCatalogRepository {
  constructor(
    private readonly config: { url: string; key: string; contractVersion?: 1 | 2 | 3 },
    private readonly request: typeof fetch = fetch,
    private readonly clock: () => Date = () => new Date(),
  ) {
    const url = new URL(config.url);
    if (
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.key) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      !(
        (url.protocol === "https:" && /^[a-z0-9]+\.supabase\.co$/.test(url.hostname)) ||
        (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
      )
    ) {
      throw new CatalogReadError("READ_UNAVAILABLE", "config");
    }
  }

  async list(query: CatalogQuery): Promise<CatalogPage> {
    validateCatalogQuery(query);
    const version = this.config.contractVersion ?? 1;
    return this.post(`catalog_occurrences_v${version}`, catalogRpcBody(query, version), (json) =>
      decodeCatalogPage(json, query, this.clock(), version),
    );
  }

  /** Detail RPC. Unknown and no-longer-public occurrences both surface as NOT_FOUND. */
  async get(id: string): Promise<PublicOccurrence & { status: "upcoming" | "in_progress" }> {
    if (!uuid.test(id)) throw new CatalogReadError("NOT_FOUND");
    // Engine V035 adds no v3 detail: `catalog_occurrence_v2` stays the current detail contract.
    const version = this.config.contractVersion === 3 ? 2 : (this.config.contractVersion ?? 1);
    return this.post(
      `catalog_occurrence_v${version}`,
      { id },
      (json) => decodeCatalogDetail(json, id, this.clock(), version),
      true,
    );
  }

  /** `detail`: only the detail RPC's 404 means "not public"; a missing list RPC is an outage. */
  private async post<T>(rpc: string, body: unknown, decode: (json: unknown) => T, detail = false): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await this.request(`${this.config.url}/rest/v1/rpc/${rpc}`, {
        method: "POST",
        headers: {
          apikey: this.config.key,
          "Content-Type": "application/json",
          "Accept-Profile": "api",
          "Content-Profile": "api",
        },
        body: JSON.stringify(body),
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        // 401/403/5xx and anything unexpected fail closed; no fixture or cached fallback exists.
        throw new CatalogReadError(
          response.status === 400
            ? "INVALID_REQUEST"
            : response.status === 404 && detail
              ? "NOT_FOUND"
              : "READ_UNAVAILABLE",
          response.status >= 500 ? "http_5xx" : response.status >= 400 ? "http_4xx" : "malformed",
        );
      }
      return decode(await readBoundedJson(response));
    } catch (error) {
      if (error instanceof CatalogReadError) throw error;
      throw new CatalogReadError(
        "READ_UNAVAILABLE",
        controller.signal.aborted ? "timeout" : error instanceof SyntaxError ? "malformed" : "network",
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
