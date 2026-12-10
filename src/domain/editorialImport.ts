/**
 * Client-side pre-check of the B1 editorial import (`POST /api/editorial/v1/imports`). It mirrors the
 * Engine's `EditorialImportParser` limits so an admin sees mistakes before sending; the Engine stays the
 * only authority and revalidates everything (dates, UUIDs, prices, currencies, observedAt in the past).
 */
export const importMaxBytes = 262_144;
export const importMaxRows = 100;
export const importMaxCell = 2000;
export const importMaxReason = 1000;

export const importRequiredFields = ["sourceId", "externalId", "sourceUrl", "title", "observedAt"] as const;
export const importOptionalFields = [
  "organizerId",
  "localStart",
  "localEnd",
  "registrationUrl",
  "language",
  "municipality",
  "pointName",
  "priceType",
  "priceAmount",
  "priceCurrency",
  "conflictingFields",
  "temporal_status",
] as const;
const allowed = new Set<string>([...importRequiredFields, ...importOptionalFields]);

export type ImportFormat = "json" | "csv";
export const importContentType: Record<ImportFormat, string> = {
  json: "application/json",
  csv: "text/csv",
};

export type ImportCheck = { ok: true; rows: number; bytes: number } | { ok: false; error: string };

type Row = Record<string, string>;

function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/** A cell the Engine would reject: too long, control characters, or a spreadsheet formula prefix. */
function cellError(field: string, value: string, row: number): string | null {
  if (value.length > importMaxCell) return `Fila ${row}: «${field}» supera ${importMaxCell} caracteres.`;
  if (/[\x00-\x1f]/.test(value)) return `Fila ${row}: «${field}» contiene saltos de línea o caracteres de control.`;
  if (/^[=+@-]/.test(value.trimStart()))
    return `Fila ${row}: «${field}» empieza por = + - o @; el Engine lo rechaza como posible fórmula.`;
  return null;
}

function checkRows(rows: Row[]): string | null {
  if (rows.length === 0) return "El fichero no tiene filas de datos.";
  if (rows.length > importMaxRows) return `Máximo ${importMaxRows} filas por importación (hay ${rows.length}).`;
  for (const [index, row] of rows.entries()) {
    const number = index + 1;
    const unknown = Object.keys(row).filter((key) => !allowed.has(key));
    if (unknown.length) return `Fila ${number}: campos no admitidos: ${unknown.join(", ")}.`;
    for (const field of importRequiredFields)
      if (!row[field]?.trim()) return `Fila ${number}: falta el campo obligatorio «${field}».`;
    for (const [field, value] of Object.entries(row)) {
      const error = cellError(field, value, number);
      if (error) return error;
    }
  }
  return null;
}

function jsonRows(text: string): Row[] | string {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return "El JSON no es válido.";
  }
  if (!Array.isArray(root)) return "El JSON debe ser una lista de filas: [ {…}, {…} ].";
  const rows: Row[] = [];
  for (const [index, item] of root.entries()) {
    if (item === null || typeof item !== "object" || Array.isArray(item))
      return `Fila ${index + 1}: cada fila debe ser un objeto.`;
    const row: Row = {};
    for (const [key, value] of Object.entries(item)) {
      if (value !== null && typeof value !== "string")
        return `Fila ${index + 1}: «${key}» debe ser texto o null (también números y fechas, entre comillas).`;
      row[key] = value ?? "";
    }
    rows.push(row);
  }
  return rows;
}

/** Same grammar as the Engine: RFC 4180-style quotes, comma separator, CRLF or LF. */
function csvRows(text: string): Row[] | string {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else cell += c;
    } else if (c === '"' && cell === "" && !closed) quoted = true;
    else if (c === "," || c === "\n" || c === "\r") {
      row.push(cell);
      cell = "";
      closed = false;
      if (c !== ",") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        records.push(row);
        row = [];
      }
    } else {
      if (closed || c === '"')
        return `CSV mal formado en la línea ${records.length + 1}: comillas sin cerrar o sobrantes.`;
      cell += c;
    }
  }
  if (quoted) return "CSV mal formado: hay comillas sin cerrar.";
  if (row.length || cell || closed) {
    row.push(cell);
    records.push(row);
  }
  const header = records.shift();
  if (!header) return "El CSV no tiene cabecera.";
  if (new Set(header).size !== header.length) return "La cabecera del CSV tiene columnas repetidas.";
  const unknown = header.filter((field) => !allowed.has(field));
  if (unknown.length) return `Columnas no admitidas en la cabecera: ${unknown.join(", ")}.`;
  const missing = importRequiredFields.filter((field) => !header.includes(field));
  if (missing.length) return `Faltan columnas obligatorias: ${missing.join(", ")}.`;
  const rows: Row[] = [];
  for (const [index, record] of records.entries()) {
    if (record.length !== header.length)
      return `Fila ${index + 1}: tiene ${record.length} columnas y la cabecera ${header.length}.`;
    rows.push(Object.fromEntries(header.map((field, column) => [field, record[column]])));
  }
  return rows;
}

export function checkImport(format: ImportFormat, text: string): ImportCheck {
  const bytes = byteLength(text);
  if (bytes === 0 || !text.trim()) return { ok: false, error: "Pega o carga el contenido a importar." };
  if (bytes > importMaxBytes) return { ok: false, error: `El contenido supera ${importMaxBytes / 1024} KB.` };
  const rows = format === "json" ? jsonRows(text) : csvRows(text);
  if (typeof rows === "string") return { ok: false, error: rows };
  const error = checkRows(rows);
  return error ? { ok: false, error } : { ok: true, rows: rows.length, bytes };
}

/**
 * The reason travels in a header, and a header is not a UTF-8 channel: in STAGING (10/12/2026) an «ó» sent as-is
 * reached the Engine as «ï¿½». So `X-Editorial-Reason` only takes printable ASCII and any other text travels in
 * `X-Editorial-Reason-Encoded` as an RFC 8187 ext-value (Engine contract, sports-events-engine#387).
 */
export function isAsciiReason(reason: string): boolean {
  return /^[\x20-\x7e]*$/.test(reason);
}

/** ASCII keeps the plain header, which an Engine without #387 also understands. */
export function reasonHeader(reason: string): Record<string, string> {
  if (isAsciiReason(reason)) return { "X-Editorial-Reason": reason };
  // encodeURIComponent leaves ' ( ) * as they are, and RFC 8187 does not allow them.
  const encoded = encodeURIComponent(reason).replace(
    /['()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );
  return { "X-Editorial-Reason-Encoded": "UTF-8''" + encoded };
}

/** Same strictness as the Engine; null when the value is not a well-formed UTF-8 ext-value. */
export function decodeReason(value: string): string | null {
  const match = /^UTF-8''((?:%[0-9A-F]{2}|[A-Z0-9!#$&+.^_`|~-])*)$/i.exec(value);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function reasonError(reason: string): string | null {
  if (!reason) return "Escribe el motivo de la importación.";
  if (reason.length > importMaxReason) return `El motivo no puede superar ${importMaxReason} caracteres.`;
  if (/[\x00-\x1f\x7f]/.test(reason)) return "El motivo debe ser una sola línea, sin caracteres de control.";
  if (/\p{Surrogate}/u.test(reason)) return "El motivo contiene un carácter incompleto; vuelve a escribirlo.";
  return null;
}

export interface ImportReceipt {
  commandKey: string;
  candidateIds: string[];
  status: string;
  recordedAt: string;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Success only with a receipt for THIS key; anything else stays uncertain. */
export function isImportReceipt(value: unknown, key: string): value is ImportReceipt {
  if (value === null || typeof value !== "object") return false;
  const receipt = value as Record<string, unknown>;
  return (
    receipt.commandKey === key &&
    receipt.status === "IMPORTED_FOR_REVIEW" &&
    Array.isArray(receipt.candidateIds) &&
    receipt.candidateIds.length <= importMaxRows &&
    receipt.candidateIds.every((id) => typeof id === "string" && uuid.test(id)) &&
    typeof receipt.recordedAt === "string"
  );
}
