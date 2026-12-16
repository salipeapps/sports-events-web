// #54 — Pilot coverage probe: measures the 20 / 4 / 3 threshold (14 days) from the anonymous public catalog.
// Offline by default. With --execute it only POSTs to `api.catalog_occurrences_v3` with the publishable key,
// exactly as an anonymous visitor would. No login, no service_role, no SQL, no writes. The key is never printed.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

export const STAGING_URL = "https://yfytzogjrhwstcnzspdv.supabase.co";
export const WINDOWS = [7, 14, 31];
/** #54 acceptance: 20 current occurrences in the next 14 days, 4 organizers, 3 categories. */
export const THRESHOLD = { days: 14, occurrences: 20, organizers: 4, categories: 3 };
const PAGE_LIMIT = 100;
const MAX_PAGES = 20;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseArgs(argv) {
  for (const arg of argv) assert(arg === "--execute" || arg === "--json", "UNKNOWN_OPTION");
  return { execute: argv.includes("--execute"), json: argv.includes("--json") };
}

export function validateTarget(env) {
  assert.equal(env.PILOT_COVERAGE_SUPABASE_URL, STAGING_URL, "WRONG_SUPABASE_TARGET");
  assert.match(env.PILOT_COVERAGE_PUBLISHABLE_KEY ?? "", /^sb_publishable_[A-Za-z0-9_-]+$/, "PUBLISHABLE_KEY_REQUIRED");
}

const CATEGORIES = ["yoga", "running", "hiking", "cycling", "fitness", "swimming", "dance", "other"];
const ACTIONS = { WEB: "OPEN_HTTPS", WHATSAPP: "COPY_NUMBER", PHONE: "CALL", EMAIL: "COMPOSE_EMAIL" };
const isoInstant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

/** Port of `isSafeRegistrationUrl` (src/domain/registration.ts), itself the Engine `Registration.safePublicUrl`. */
export function isSafePublicUrl(value) {
  if (
    typeof value !== "string" ||
    value.length > 500 ||
    !/^https:\/\/[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?([.][a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+(\/[a-zA-Z0-9/_.~-]*)?$/.test(
      value,
    ) ||
    /([0-9][ .()/_~-]*){7}/.test(value) ||
    /token|secret|password|api[_-]?key|[.]local(\/|$)|[.]internal(\/|$)/i.test(value) ||
    /^[0-9.]+$/.test(new URL(value).hostname)
  )
    return false;
  const readableSlug = /^[a-z]{3,24}(-[a-z]{3,24}){4,12}$/;
  const distanceSlug = /^([a-z]{2,24}|[0-9]{1,3}k)(-([a-z]{2,24}|[0-9]{1,3}k|20[2-9][0-9])){3,12}-20[2-9][0-9]$/;
  const distanceToken = /(^|-)[0-9]{1,3}k(-|$)/;
  return !value
    .split("/")
    .some(
      (segment) =>
        /[A-Za-z0-9_-]{32}/.test(segment) &&
        !/^[a-z]{2,24}(-[a-z]{2,24}){3,12}-20[2-9][0-9]$/.test(segment) &&
        !readableSlug.test(segment) &&
        !(distanceSlug.test(segment) && distanceToken.test(segment)),
    );
}

function isRegistration(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 3) return false;
  const { method, destination, action } = value;
  if (ACTIONS[method] === undefined || action !== ACTIONS[method] || typeof destination !== "string") return false;
  if (method === "WEB")
    return isSafePublicUrl(destination) && !/(^|\.)(wa\.me|whatsapp\.com)$/i.test(new URL(destination).hostname);
  if (method === "EMAIL")
    return (
      destination.length <= 254 &&
      destination.indexOf("@") <= 64 &&
      /^[A-Za-z0-9]+([._+-][A-Za-z0-9]+)*@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?([.][A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(
        destination,
      )
    );
  return /^\+[1-9][0-9]{6,14}$/.test(destination);
}

/**
 * Item contract the Web list decoder (`occurrence(..., 2)` in supabaseCatalog.ts) enforces before rendering.
 * The Web rejects the whole page when one item fails, so the probe fails closed too: a response the visitor
 * cannot see is never counted as acceptance evidence. Locations, prices and translations are checked for
 * shape only (arrays of at most 8 / objects); their inner fields are the Web decoder's concern.
 */
export function assertCompatibleItem(item) {
  const ok =
    item !== null &&
    typeof item === "object" &&
    !Array.isArray(item) &&
    item.contractVersion === 2 &&
    item.timeZone === "Europe/Madrid" &&
    uuid.test(item.id ?? "") &&
    typeof item.title === "string" &&
    item.title.trim() !== "" &&
    (item.organizerName === null || typeof item.organizerName === "string") &&
    isoInstant.test(item.startInstant ?? "") &&
    (item.endInstant === null ||
      (isoInstant.test(item.endInstant ?? "") && Date.parse(item.endInstant) > Date.parse(item.startInstant))) &&
    ["upcoming", "in_progress"].includes(item.status) &&
    isoInstant.test(item.lastVerifiedAt ?? "") &&
    isoInstant.test(item.verifiedUntil ?? "") &&
    Date.parse(item.verifiedUntil) > Date.parse(item.lastVerifiedAt) &&
    isoInstant.test(item.updatedAt ?? "") &&
    CATEGORIES.includes(item.category) &&
    isRegistration(item.registration) &&
    isSafePublicUrl(item.sourceUrl) &&
    [item.locations, item.prices].every((list) => Array.isArray(list) && list.length <= 8);
  assert(ok, "INCOMPATIBLE_ITEM");
}

/** Same read-time guard as the Web list: upcoming, inside the window and with a current verification. */
export function isVisible(item, from, to) {
  const start = Date.parse(item?.startInstant);
  const verified = Date.parse(item?.lastVerifiedAt);
  const until = Date.parse(item?.verifiedUntil);
  return (
    uuid.test(item?.id ?? "") &&
    item.status === "upcoming" &&
    start >= from.getTime() &&
    start < to.getTime() &&
    verified <= from.getTime() &&
    until > from.getTime()
  );
}

/** Pure summary of one window. Unknown organizers are listed but never counted as distinct organizers. */
export function summarize(items, from, days) {
  const to = new Date(from.getTime() + days * 86_400_000);
  for (const item of items) assertCompatibleItem(item);
  const visible = items.filter((item) => isVisible(item, from, to));
  const ids = new Set();
  for (const item of visible) {
    assert(!ids.has(item.id), "DUPLICATE_ID");
    ids.add(item.id);
  }
  const organizers = new Set(
    visible.map((item) => (typeof item.organizerName === "string" ? item.organizerName.trim() : "")).filter(Boolean),
  );
  const byCategory = {};
  for (const item of visible) byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
  return {
    days,
    occurrences: visible.length,
    organizers: organizers.size,
    unknownOrganizer: visible.filter((item) => !organizers.has(item.organizerName?.trim?.() ?? "")).length,
    categories: Object.keys(byCategory).length,
    byCategory,
    // Visitor-flow criterion of #54: yoga/fitness and an excursion (hiking) departure.
    visitorFlow: {
      yogaOrFitness: (byCategory.yoga ?? 0) + (byCategory.fitness ?? 0) > 0,
      hiking: (byCategory.hiking ?? 0) > 0,
    },
    items: visible.map((item) => ({
      id: item.id,
      start: item.startInstant,
      category: item.category,
      organizer: item.organizerName ?? null,
      verifiedUntil: item.verifiedUntil,
    })),
  };
}

export function verdict(summary) {
  assert.equal(summary.days, THRESHOLD.days, "THRESHOLD_WINDOW");
  const missing = [];
  if (summary.occurrences < THRESHOLD.occurrences)
    missing.push(`occurrences ${summary.occurrences}/${THRESHOLD.occurrences}`);
  if (summary.organizers < THRESHOLD.organizers)
    missing.push(`organizers ${summary.organizers}/${THRESHOLD.organizers}`);
  if (summary.categories < THRESHOLD.categories)
    missing.push(`categories ${summary.categories}/${THRESHOLD.categories}`);
  return { result: missing.length === 0 ? "MET" : "NOT_MET", missing };
}

async function fetchWindow(env, from, days, request) {
  const to = new Date(from.getTime() + days * 86_400_000);
  const items = [];
  let cursor = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const response = await request(`${STAGING_URL}/rest/v1/rpc/catalog_occurrences_v3`, {
      method: "POST",
      headers: {
        apikey: env.PILOT_COVERAGE_PUBLISHABLE_KEY,
        "Content-Type": "application/json",
        "Accept-Profile": "api",
        "Content-Profile": "api",
      },
      body: JSON.stringify({ desde: from.toISOString(), hasta: to.toISOString(), cursor, limit: PAGE_LIMIT }),
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });
    // Fail closed: an outage is never reported as an empty catalog.
    assert(response.ok, `CATALOG_HTTP_${response.status}`);
    const body = await response.json();
    assert.equal(body?.contractVersion, 3, "INCOMPATIBLE_CONTRACT");
    assert(Array.isArray(body.items), "INCOMPATIBLE_CONTRACT");
    items.push(...body.items);
    cursor = body.nextCursor ?? null;
    if (cursor === null) return items;
  }
  throw new Error("TOO_MANY_PAGES");
}

export async function run(argv, env, { request = fetch, now = () => new Date() } = {}) {
  const options = parseArgs(argv);
  if (!options.execute)
    return {
      mode: "OFFLINE",
      result: "NOT_RUN",
      plan: `anonymous POST api.catalog_occurrences_v3 for ${WINDOWS.join("/")} days; threshold ${THRESHOLD.occurrences}/${THRESHOLD.organizers}/${THRESHOLD.categories} in ${THRESHOLD.days} days`,
    };
  validateTarget(env);
  const from = now();
  const windows = [];
  for (const days of WINDOWS) windows.push(summarize(await fetchWindow(env, from, days, request), from, days));
  const pilot = windows.find((window) => window.days === THRESHOLD.days);
  return { mode: "LIVE_READ_ONLY", measuredAt: from.toISOString(), threshold: THRESHOLD, ...verdict(pilot), windows };
}

function print(report, json) {
  if (json) return console.log(JSON.stringify(report, null, 2));
  if (report.mode === "OFFLINE") return console.log(`OFFLINE · ${report.plan}`);
  console.log(
    `Pilot coverage · ${report.measuredAt} · ${report.result}${report.missing.length ? ` (${report.missing.join(", ")})` : ""}`,
  );
  for (const window of report.windows) {
    const categories = Object.entries(window.byCategory)
      .map(([category, count]) => `${category}=${count}`)
      .join(" ");
    console.log(
      `${String(window.days).padStart(2)} d · ${window.occurrences} occurrences · ${window.organizers} organizers · ${window.categories} categories ${categories ? `(${categories})` : ""} · unknown organizer ${window.unknownOrganizer} · yoga/fitness ${window.visitorFlow.yogaOrFitness ? "yes" : "no"} · hiking ${window.visitorFlow.hiking ? "yes" : "no"}`,
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const argv = process.argv.slice(2);
    print(await run(argv, process.env), parseArgs(argv).json);
  } catch (error) {
    // Fixed codes only: never echo env values or response bodies.
    console.error(`PILOT_COVERAGE_FAILED ${error instanceof Error ? error.message.split("\n")[0] : "UNKNOWN"}`);
    process.exitCode = 1;
  }
}
