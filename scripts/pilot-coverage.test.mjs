import assert from "node:assert/strict";
import test from "node:test";
import {
  isSafePublicUrl,
  parseArgs,
  run,
  STAGING_URL,
  summarize,
  THRESHOLD,
  validateTarget,
  verdict,
} from "./pilot-coverage.mjs";

const now = new Date("2026-12-16T09:00:00.000Z");
const env = { PILOT_COVERAGE_SUPABASE_URL: STAGING_URL, PILOT_COVERAGE_PUBLISHABLE_KEY: "sb_publishable_fixturetest" };

function item(n, overrides = {}) {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    startInstant: new Date(now.getTime() + n * 3_600_000).toISOString(),
    status: "upcoming",
    lastVerifiedAt: "2026-12-16T08:00:00.000Z",
    verifiedUntil: "2026-12-17T08:00:00.000Z",
    endInstant: null,
    updatedAt: "2026-12-16T08:00:00.000Z",
    organizerName: `Org ${n % 5}`,
    category: ["running", "yoga", "hiking"][n % 3],
    contractVersion: 2,
    timeZone: "Europe/Madrid",
    title: `Actividad ${n}`,
    registration: { method: "WEB", destination: "https://example.org/inscripcion", action: "OPEN_HTTPS" },
    sourceUrl: "https://example.org/convocatoria",
    locations: [],
    prices: [],
    ...overrides,
  };
}

test("default invocation is offline and never calls the network", async () => {
  let called = false;
  const report = await run([], {}, { request: () => (called = true) });
  assert.equal(report.mode, "OFFLINE");
  assert.equal(called, false);
  assert.throws(() => parseArgs(["--help"]), /UNKNOWN_OPTION/);
});

test("only the STAGING project and a publishable key are accepted", () => {
  assert.doesNotThrow(() => validateTarget(env));
  assert.throws(
    () => validateTarget({ ...env, PILOT_COVERAGE_SUPABASE_URL: "https://other.supabase.co" }),
    /WRONG_SUPABASE_TARGET/,
  );
  assert.throws(
    () => validateTarget({ ...env, PILOT_COVERAGE_PUBLISHABLE_KEY: "eyJhbGciOi.service_role" }),
    /PUBLISHABLE_KEY_REQUIRED/,
  );
});

test("expired, in-progress, out-of-window and future-verified items are not counted", () => {
  const summary = summarize(
    [
      item(1),
      item(2, { verifiedUntil: "2026-12-16T08:30:00.000Z" }),
      item(3, { status: "in_progress" }),
      item(4, { startInstant: "2027-01-10T07:15:00.000Z" }),
      item(5, { lastVerifiedAt: "2026-12-16T10:00:00.000Z" }),
    ],
    now,
    14,
  );
  assert.deepEqual(
    summary.items.map((entry) => entry.id),
    [item(1).id],
  );
});

test("unknown organizers are listed but never counted as distinct organizers", () => {
  const summary = summarize([item(1, { organizerName: null }), item(2, { organizerName: " " }), item(3)], now, 14);
  assert.equal(summary.occurrences, 3);
  assert.equal(summary.organizers, 1);
  assert.equal(summary.unknownOrganizer, 2);
});

test("duplicate ids fail closed", () => {
  assert.throws(() => summarize([item(1), item(1)], now, 14), /DUPLICATE_ID/);
});

test("threshold 20 / 4 / 3 is met only when all three hold", () => {
  const met = summarize(
    Array.from({ length: 20 }, (_, n) => item(n + 1)),
    now,
    14,
  );
  assert.equal(verdict(met).result, "MET");
  assert.ok(met.visitorFlow.yogaOrFitness && met.visitorFlow.hiking);
  const few = summarize(
    Array.from({ length: 19 }, (_, n) => item(n + 1)),
    now,
    14,
  );
  assert.deepEqual(verdict(few), { result: "NOT_MET", missing: ["occurrences 19/20"] });
  const oneOrg = summarize(
    Array.from({ length: 20 }, (_, n) => item(n + 1, { organizerName: "FDM" })),
    now,
    14,
  );
  assert.deepEqual(verdict(oneOrg).missing, ["organizers 1/4"]);
  assert.throws(() => verdict(summarize([], now, 7)), /THRESHOLD_WINDOW/);
  assert.equal(THRESHOLD.days, 14);
});

test("live run paginates, keeps the key out of the report and fails closed on outages", async () => {
  const bodies = [];
  const pages = [
    { contractVersion: 3, items: [item(1)], nextCursor: "c1" },
    { contractVersion: 3, items: [item(2)], nextCursor: null },
  ];
  let call = 0;
  const request = async (url, init) => {
    assert.equal(url, `${STAGING_URL}/rest/v1/rpc/catalog_occurrences_v3`);
    assert.equal(init.headers.Authorization, undefined);
    bodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => pages[call++ % 2] };
  };
  const report = await run(["--execute"], env, { request, now: () => now });
  assert.equal(report.mode, "LIVE_READ_ONLY");
  assert.equal(report.windows.length, 3);
  assert.equal(report.windows[1].occurrences, 2);
  assert.equal(bodies[1].cursor, "c1");
  assert.ok(!JSON.stringify(report).includes("sb_publishable_"));
  await assert.rejects(
    run(["--execute"], env, { request: async () => ({ ok: false, status: 503 }), now: () => now }),
    /CATALOG_HTTP_503/,
  );
  await assert.rejects(
    run(["--execute"], env, {
      request: async () => ({ ok: true, json: async () => ({ contractVersion: 2, items: [] }) }),
      now: () => now,
    }),
    /INCOMPATIBLE_CONTRACT/,
  );
});

test("items the Web decoder would reject fail closed instead of counting as coverage", () => {
  // 20 items across 4 organizers would meet the threshold, but a null category makes the Web catalog unavailable.
  const items = Array.from({ length: 20 }, (_, i) => item(i + 1, { organizerName: `Org ${i % 4}` }));
  assert.equal(verdict(summarize(items, now, 14)).result, "MET");
  for (const broken of [
    { category: null },
    { category: "padel" },
    { contractVersion: 1 },
    { timeZone: "UTC" },
    { title: " " },
    { registration: null },
    { registration: { method: "WEB", destination: "https://example.org/x", action: "CALL" } },
    { registration: { method: "PHONE", destination: "961234567", action: "CALL" } },
    { sourceUrl: "https://example.org/lesson/30172006/clase" },
    { endInstant: "2026-12-16T09:00:00.000Z" },
    { verifiedUntil: "2026-12-16T07:00:00.000Z" },
    { locations: null },
  ]) {
    const page = [...items.slice(1), item(1, broken)];
    assert.throws(() => summarize(page, now, 14), /INCOMPATIBLE_ITEM/, JSON.stringify(broken));
  }
  // An incompatible item fails the probe even when it would be outside the window or expired.
  assert.throws(
    () =>
      summarize(
        [
          item(1, {
            status: "upcoming",
            category: null,
            verifiedUntil: "2026-12-17T00:00:00.000Z",
            startInstant: "2027-03-01T00:00:00.000Z",
          }),
        ],
        now,
        14,
      ),
    /INCOMPATIBLE_ITEM/,
  );
});

test("the public URL guard uses the Web registration validator", () => {
  assert.equal(isSafePublicUrl("https://www.momoyoga.com/flowwithgiulia/schedule"), true);
  assert.equal(
    isSafePublicUrl("https://www.momoyoga.com/flowwithgiulia/lesson/30172006/Vinyasa-Yoga-The-Yoga-Box-studio"),
    true,
  );
  assert.equal(isSafePublicUrl("https://www.momoyoga.com/flowwithgiulia/calendar/export/lesson/30172006"), false);
  assert.equal(isSafePublicUrl("http://example.org/a"), false);
  assert.equal(isSafePublicUrl("https://127.0.0.1/a"), false);
});
