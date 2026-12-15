import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PendingRunRequestNotice } from "./DiscoveryQueryManager";

const render = (pendingRunRequest: string | null | undefined) =>
  renderToStaticMarkup(createElement(PendingRunRequestNotice, { pendingRunRequest }));

describe("pending run request notice (engine #432)", () => {
  it("shows the time in Europe/Madrid", () => {
    // 09:30Z is 10:30 in Madrid in winter, 11:30 in summer.
    expect(render("2026-12-15T09:30:00Z")).toContain("Solicitud pendiente desde 15/12/26, 10:30.");
    expect(render("2026-07-15T09:30:00Z")).toContain("Solicitud pendiente desde 15/7/26, 11:30.");
  });

  it("shows nothing when there is no request (null)", () => {
    expect(render(null)).toBe("");
  });

  it("shows nothing when the field is absent (unknown state)", () => {
    expect(render(undefined)).toBe("");
  });

  it("shows nothing for an unreadable instant", () => {
    expect(render("no es una fecha")).toBe("");
  });
});
