import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { POST } from "./route";

const body = JSON.stringify({
  event: "outbound_click",
  locale: "en",
  occurrence: "00000000-0000-4000-8000-0000000000ab",
  kind: "source",
  channel: "LINK",
  surface: "card",
});
const beacon = (payload: string, headers: Record<string, string> = {}) =>
  new Request("http://127.0.0.1/api/public/metrics", {
    method: "POST",
    body: payload,
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers },
  });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("outbound beacon endpoint (#53)", () => {
  it("accepts nothing and writes nothing while metrics are disabled", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await POST(beacon(body))).status).toBe(204);
    expect(info).not.toHaveBeenCalled();
  });

  it("records a valid same-origin click and sets no cookie", async () => {
    vi.stubEnv("PUBLIC_METRICS_MODE", "log");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await POST(beacon(body, { "user-agent": "Mozilla/5.0", cookie: "sb-access-token=secret" }));
    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(info.mock.calls[0][0]).toContain("event=outbound_click locale=en");
    expect(info.mock.calls[0][0]).not.toMatch(/secret|Mozilla/);
  });

  it.each([
    [beacon(body, { "sec-fetch-site": "cross-site" }), 403],
    [beacon("x".repeat(600)), 413],
    [beacon("{not json"), 400],
    [beacon(JSON.stringify({ event: "outbound_click", token: "jwt" })), 400],
  ])("rejects hostile or malformed beacons (%#)", async (request, status) => {
    vi.stubEnv("PUBLIC_METRICS_MODE", "log");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await POST(request)).status).toBe(status);
    expect(info).not.toHaveBeenCalled();
  });
});
