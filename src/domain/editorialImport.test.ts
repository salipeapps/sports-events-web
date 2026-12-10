import { describe, expect, it } from "vitest";
import { checkImport, decodeReason, isImportReceipt, reasonError, reasonHeader } from "./editorialImport";

const row = {
  sourceId: "11111111-1111-4111-8111-111111111111",
  externalId: "ext-1",
  sourceUrl: "https://example.org/evento",
  title: "Carrera popular",
  observedAt: "2026-12-01T09:30:00Z",
};
const header = "sourceId,externalId,sourceUrl,title,observedAt";
const csvLine = `${row.sourceId},ext-1,https://example.org/evento,"Carrera, popular",2026-12-01T09:30:00Z`;

describe("checkImport JSON", () => {
  it("accepts a list of string/null rows", () => {
    expect(checkImport("json", JSON.stringify([row, { ...row, externalId: "ext-2", language: null }]))).toEqual({
      ok: true,
      rows: 2,
      bytes: expect.any(Number),
    });
  });

  it.each([
    ["{", "no es válido"],
    [JSON.stringify(row), "lista de filas"],
    ["[]", "no tiene filas"],
    [JSON.stringify([{ ...row, priceAmount: 10 }]), "debe ser texto"],
    [JSON.stringify([{ ...row, category: "yoga" }]), "no admitidos: category"],
    [JSON.stringify([{ ...row, title: " " }]), "obligatorio «title»"],
    [JSON.stringify([{ ...row, title: "=HYPERLINK()" }]), "fórmula"],
    [JSON.stringify([{ ...row, title: "a\nb" }]), "control"],
    [JSON.stringify(Array.from({ length: 101 }, () => row)), "Máximo 100"],
  ])("rejects %s", (text, message) => {
    const result = checkImport("json", text);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(message);
  });

  it("rejects content over 256 KB", () => {
    const result = checkImport("json", JSON.stringify([{ ...row, title: "x".repeat(270_000) }]));
    expect(result).toEqual({ ok: false, error: expect.stringContaining("256 KB") });
  });
});

describe("checkImport CSV", () => {
  it("accepts quoted cells, CRLF and a trailing newline", () => {
    expect(checkImport("csv", `${header}\r\n${csvLine}\r\n`)).toMatchObject({ ok: true, rows: 1 });
  });

  it.each([
    [`${header}`, "no tiene filas"],
    [`${header},${header.split(",")[0]}\n${csvLine}`, "repetidas"],
    [`${header},category\n${csvLine},yoga`, "no admitidas en la cabecera: category"],
    [`sourceId,externalId\n${row.sourceId},x`, "Faltan columnas obligatorias"],
    [`${header}\n${csvLine},extra`, "columnas"],
    [`${header}\n"abierta`, "sin cerrar"],
    [`${header}\n${row.sourceId},ext,"a"b,t,o`, "mal formado"],
  ])("rejects %s", (text, message) => {
    const result = checkImport("csv", text);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(message);
  });
});

describe("reasonError", () => {
  it.each(["Importacion revisada (QA #101)", "Importación año €", "guion — largo 😀", "€".repeat(1000)])(
    "accepts the single line %j",
    (reason) => {
      expect(reasonError(reason)).toBeNull();
    },
  );

  it.each(["", "dos\nlineas", "medio emoji \ud83d", "x".repeat(1001)])("rejects %j", (reason) => {
    expect(reasonError(reason)).not.toBeNull();
  });
});

describe("reason headers", () => {
  it("keeps ASCII in the plain header, literally", () => {
    expect(reasonHeader("Reviewed 100% 'ok' %C3%B3")).toEqual({ "X-Editorial-Reason": "Reviewed 100% 'ok' %C3%B3" });
  });

  it("sends anything else as an RFC 8187 value", () => {
    expect(reasonHeader("Importación año €")).toEqual({
      "X-Editorial-Reason-Encoded": "UTF-8''Importaci%C3%B3n%20a%C3%B1o%20%E2%82%AC",
    });
    expect(reasonHeader("ñ ('*')")).toEqual({
      "X-Editorial-Reason-Encoded": "UTF-8''%C3%B1%20%28%27%2A%27%29",
    });
  });

  it("round-trips", () => {
    const reason = "Revisión (año) 100% — 😀 !#$&+-.^_`|~";
    expect(decodeReason(reasonHeader(reason)["X-Editorial-Reason-Encoded"])).toBe(reason);
  });

  it.each([
    "",
    "Reviewed",
    "ISO-8859-1''a%F1o",
    "UTF-8'es'Reviewed",
    "UTF-8''a%F1o",
    "UTF-8''a%C3",
    "UTF-8''%C0%AF",
    "UTF-8''%ED%A0%80",
    "UTF-8''a%",
    "UTF-8''two words",
    "UTF-8''it's",
    "UTF-8''año",
  ])("refuses to decode %j", (value) => {
    expect(decodeReason(value)).toBeNull();
  });
});

describe("isImportReceipt", () => {
  const key = "22222222-2222-4222-8222-222222222222";
  const receipt = {
    commandKey: key,
    candidateIds: ["33333333-3333-4333-8333-333333333333"],
    publicationId: null,
    decisionId: null,
    candidateVersion: 0,
    revision: 0,
    status: "IMPORTED_FOR_REVIEW",
    recordedAt: "2026-12-10T10:00:00Z",
  };

  it("accepts only the receipt of this key", () => {
    expect(isImportReceipt(receipt, key)).toBe(true);
    expect(isImportReceipt(receipt, "44444444-4444-4444-8444-444444444444")).toBe(false);
  });

  it("rejects other statuses and malformed ids", () => {
    expect(isImportReceipt({ ...receipt, status: "APPROVED" }, key)).toBe(false);
    expect(isImportReceipt({ ...receipt, candidateIds: ["nope"] }, key)).toBe(false);
    expect(isImportReceipt(null, key)).toBe(false);
  });
});
