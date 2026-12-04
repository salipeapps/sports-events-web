import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { parseOutboundClick } from "@/domain/publicMetrics";
import { CatalogReadError } from "@/integrations/catalog/supabaseCatalog";
import { catalogMetricShape, selectCatalog } from "@/presentation/public/catalogQuery";
import {
  recordCatalogView,
  recordDetailView,
  recordOutboundClick,
  recordPublicReadFailure,
  requestTraits,
} from "./publicMetrics";

const on = { PUBLIC_METRICS_MODE: "log" };
const human = { bot: false, prefetch: false };
const id = "00000000-0000-4000-8000-0000000000ab";
const click = {
  event: "outbound_click",
  locale: "es",
  occurrence: id,
  kind: "registration",
  channel: "WEB",
  surface: "detail",
};

afterEach(() => vi.restoreAllMocks());

describe("privacy-first usage metrics (#53)", () => {
  it("writes nothing unless PUBLIC_METRICS_MODE=log", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    recordCatalogView("es", catalogMetricShape(null), { status: "invalid" }, 1, human, {});
    recordDetailView("es", id, { status: "not_found" }, human, { PUBLIC_METRICS_MODE: "on" });
    recordOutboundClick(parseOutboundClick(click)!, human, {});
    expect(info).not.toHaveBeenCalled();
  });

  it("records the search shape and a zero-result bucket, never what the visitor typed", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const selection = selectCatalog(
      { q: "yoga playa", municipio: "València,Alboraia", categoria: "yoga", periodo: "hoy" },
      new Date("2026-11-11T10:00:00Z"),
    );
    recordCatalogView(
      "en",
      catalogMetricShape(selection),
      { status: "ready", items: [], nextCursor: null },
      3,
      human,
      on,
    );
    const line = info.mock.calls[0][0] as string;
    expect(line).toBe(
      "MOUMEET_PUBLIC_METRIC event=catalog_view locale=en outcome=ready scope=hoy page=first filters=q,categoria,municipio results=0 contract=v3 bot=0",
    );
    expect(line).not.toMatch(/playa|Val|Alboraia/);
  });

  it("skips prefetches, flags automated agents and never keeps the user agent", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const bot = requestTraits(new Headers({ "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }));
    expect(bot).toEqual({ bot: true, prefetch: false });
    expect(requestTraits(new Headers({ "sec-purpose": "prefetch" })).prefetch).toBe(true);
    recordDetailView("es", id, { status: "not_found" }, { bot: false, prefetch: true }, on);
    expect(info).not.toHaveBeenCalled();
    recordDetailView("es", id.toUpperCase(), { status: "not_found" }, bot, on);
    expect(info.mock.calls[0][0]).toBe(
      "MOUMEET_PUBLIC_METRIC event=detail_view locale=es outcome=not_found occurrence=none bot=1",
    );
    expect(info.mock.calls[0][0]).not.toContain("Googlebot");
  });

  it("records an outbound click as a visit to the organiser, without its destination", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    recordOutboundClick(parseOutboundClick(click)!, human, on);
    expect(info.mock.calls[0][0]).toBe(
      `MOUMEET_PUBLIC_METRIC event=outbound_click locale=es occurrence=${id} kind=registration channel=WEB surface=detail bot=0`,
    );
  });

  it.each([
    { ...click, occurrence: "not-a-uuid" },
    { ...click, channel: "SMS" },
    { ...click, event: "lead" },
    { ...click, url: "https://club.example/?token=x" },
    { ...click, email: "visitor@example.org" },
    { ...click, locale: "fr" },
    [click],
    null,
  ])("rejects anything outside the allowlist: %j", (payload) => expect(parseOutboundClick(payload)).toBeNull());
});

describe("public read diagnostics (#53)", () => {
  it("logs outages with an enumerated reason and ignores expected answers", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    recordPublicReadFailure("list", new CatalogReadError("READ_UNAVAILABLE", "timeout"), 3);
    recordPublicReadFailure("detail", new CatalogReadError("INCOMPATIBLE_CONTRACT"), 2);
    recordPublicReadFailure("detail", new CatalogReadError("NOT_FOUND"), 2);
    recordPublicReadFailure("list", new CatalogReadError("INVALID_REQUEST"), 3);
    expect(error.mock.calls.map(([line]) => line)).toEqual([
      "MOUMEET_PUBLIC_READ_FAILURE surface=list code=READ_UNAVAILABLE reason=timeout contract=v3",
      "MOUMEET_PUBLIC_READ_FAILURE surface=detail code=INCOMPATIBLE_CONTRACT reason=contract contract=v2",
    ]);
  });
});
