import { describe, expect, it } from "vitest";
import { checkImport, isImportReceipt, reasonError } from "./editorialImport";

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
  it("accepts a single printable ASCII line", () => {
    expect(reasonError("Importacion revisada del dataset de diciembre: ano, senal (QA #101)")).toBeNull();
  });

  // Latin-1 reached the Engine as U+FFFD mojibake in STAGING (10/12/2026), so accents are rejected too.
  it.each(["", "dos\nlineas", "Importación", "año", "coste 5 €", "guion — largo", "😀", "x".repeat(1001)])(
    "rejects %j",
    (reason) => {
      expect(reasonError(reason)).not.toBeNull();
    },
  );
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
