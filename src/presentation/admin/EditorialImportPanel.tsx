"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import {
  checkImport,
  importContentType,
  importMaxBytes,
  importMaxRows,
  importOptionalFields,
  importRequiredFields,
  isImportReceipt,
  reasonError,
  type ImportFormat,
  type ImportReceipt,
} from "@/domain/editorialImport";

const errors: Record<string, string> = {
  NOT_CONFIGURED: "La importación editorial no está habilitada en este entorno.",
  INVALID_REQUEST:
    "El Engine ha rechazado el contenido (formato, UUID, fechas, precios u observedAt en el futuro). No se ha importado nada.",
  UNAUTHENTICATED: "La sesión ha caducado. Inicia sesión de nuevo y reintenta con la misma clave.",
  FORBIDDEN: "Solo un administrador activo puede importar. No se ha importado nada.",
  NOT_FOUND: "El Engine no reconoce alguna referencia (fuente u organizador). No se ha importado nada.",
  CONFLICT: "Conflicto: esta clave ya se usó con otro contenido. No se ha importado nada.",
  RATE_LIMITED: "El Engine está ocupado. Reintenta en unos segundos con la misma clave.",
  WRITE_UNAVAILABLE:
    "Resultado incierto: el Engine no ha confirmado la importación (sin respuesta o error temporal). Puede haberse registrado o no.",
  INCOMPATIBLE_CONTRACT:
    "Resultado incierto: el Engine ha devuelto una respuesta que no se puede verificar. Puede haberse registrado o no.",
};
/** Codes after which the same intention may be retried with the same Idempotency-Key. */
const retryable = new Set(["UNAUTHENTICATED", "RATE_LIMITED", "WRITE_UNAVAILABLE", "INCOMPATIBLE_CONTRACT"]);
const uncertain = new Set(["WRITE_UNAVAILABLE", "INCOMPATIBLE_CONTRACT"]);

interface Prepared {
  format: ImportFormat;
  content: string;
  reason: string;
  rows: number;
  bytes: number;
}
type Outcome = { kind: "receipt"; receipt: ImportReceipt } | { kind: "error"; code: string; key?: string };

function formatFromName(name: string): ImportFormat | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".csv")) return "csv";
  return null;
}

export function EditorialImportPanel() {
  const [format, setFormat] = useState<ImportFormat | "">("");
  const [content, setContent] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // The key belongs to the intention: kept across uncertain retries of the identical payload only.
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  const locked = prepared !== null || busy;

  async function load(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    if (file.size > importMaxBytes) return setError(`El fichero supera ${importMaxBytes / 1024} KB.`);
    const detected = formatFromName(file.name);
    if (!detected) return setError("Solo se admiten ficheros .json o .csv.");
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      setFormat(detected);
      setContent(text.replace(/^﻿/, ""));
    } catch {
      setError("El fichero no está en UTF-8. Guárdalo como UTF-8 y vuelve a cargarlo.");
    }
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!format) return setError("Elige el formato: JSON o CSV.");
    const trimmed = reason.trim();
    const invalidReason = reasonError(trimmed);
    if (invalidReason) return setError(invalidReason);
    const check = checkImport(format, content);
    if (!check.ok) return setError(check.error);
    setPrepared({ format, content, reason: trimmed, rows: check.rows, bytes: check.bytes });
    setConfirmed(false);
    setOutcome(null);
  }

  function edit() {
    setPrepared(null);
    setConfirmed(false);
  }

  async function send() {
    if (!prepared || !confirmed || busy) return;
    const fingerprint = JSON.stringify([prepared.format, prepared.reason, prepared.content]);
    if (!pending.current || pending.current.fingerprint !== fingerprint)
      pending.current = { fingerprint, key: crypto.randomUUID() };
    const key = pending.current.key;
    setBusy(true);
    setOutcome(null);
    try {
      const response = await fetch("/api/internal/editorial/imports", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": importContentType[prepared.format] + "; charset=utf-8",
          "Idempotency-Key": key,
          "X-Editorial-Reason": prepared.reason,
        },
        body: prepared.content,
      });
      let value: Record<string, unknown> = {};
      try {
        value = (await response.json()) as Record<string, unknown>;
      } catch {
        value = { code: "INCOMPATIBLE_CONTRACT" };
      }
      if (!response.ok) {
        const code = typeof value.code === "string" && value.code in errors ? value.code : "INCOMPATIBLE_CONTRACT";
        if (!retryable.has(code)) {
          // A definite answer ends this intention: another send needs a fresh, explicit confirmation.
          pending.current = null;
          setConfirmed(false);
        }
        setOutcome({ kind: "error", code, key: retryable.has(code) ? key : undefined });
        return;
      }
      if (!isImportReceipt(value, key)) {
        setOutcome({ kind: "error", code: "INCOMPATIBLE_CONTRACT", key });
        return;
      }
      pending.current = null;
      setOutcome({ kind: "receipt", receipt: value });
      setPrepared(null);
      setConfirmed(false);
      setContent("");
      setReason("");
      setFormat("");
    } catch {
      setOutcome({ kind: "error", code: "WRITE_UNAVAILABLE", key });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>Importar candidatos B1</h1>
      <p>
        <Link href="/admin/editorial">Volver a la revisión editorial</Link>
      </p>
      <p>
        Carga un JSON o CSV normalizado (máximo {importMaxRows} filas y {importMaxBytes / 1024} KB). Cada fila entra
        como candidato <strong>en revisión</strong>: nunca se publica, y la fecha de observación es evidencia histórica,
        no una verificación. Importar dos veces la misma fila no la duplica.
      </p>
      <p role="note">
        Atención: si una fila nueva concilia con un candidato ya aprobado o publicado, el Engine retira la aprobación y
        la publicación vinculada y lo devuelve a revisión. Comprueba antes que no reimportas actividades publicadas.
      </p>
      <details>
        <summary>Campos admitidos</summary>
        <p>
          Obligatorios: <code>{importRequiredFields.join(", ")}</code>.
        </p>
        <p>
          Opcionales: <code>{importOptionalFields.join(", ")}</code>.
        </p>
        <p>
          Todos los valores son texto. <code>sourceId</code> y <code>organizerId</code> son UUID;{" "}
          <code>observedAt</code> es un instante ISO en UTC (por ejemplo <code>2026-12-01T09:30:00Z</code>);{" "}
          <code>localStart</code> y <code>localEnd</code> son hora local de Valencia sin zona (
          <code>2026-12-20T10:00:00</code>). Una celda no puede empezar por = + - o @. <code>temporal_status</code> se
          ignora.
        </p>
      </details>
      <form onSubmit={review} aria-label="Importación editorial">
        <p>
          <label htmlFor="import-file">Fichero (.json o .csv, UTF-8)</label>
          <input id="import-file" type="file" accept=".json,.csv" disabled={locked} onChange={(e) => void load(e)} />
        </p>
        <fieldset disabled={locked}>
          <legend>Formato</legend>
          <p>
            <input
              id="import-json"
              type="radio"
              name="format"
              checked={format === "json"}
              onChange={() => setFormat("json")}
            />
            <label htmlFor="import-json">JSON (lista de objetos)</label>
          </p>
          <p>
            <input
              id="import-csv"
              type="radio"
              name="format"
              checked={format === "csv"}
              onChange={() => setFormat("csv")}
            />
            <label htmlFor="import-csv">CSV (con cabecera, separado por comas)</label>
          </p>
        </fieldset>
        <p>
          <label htmlFor="import-content">Contenido</label>
          <textarea
            id="import-content"
            required
            rows={12}
            spellCheck={false}
            value={content}
            disabled={locked}
            onChange={(event) => setContent(event.target.value)}
          />
        </p>
        <p>
          <label htmlFor="import-reason">Motivo editorial (obligatorio, una línea, sin tildes ni ñ)</label>
          <input
            id="import-reason"
            required
            maxLength={1000}
            value={reason}
            disabled={locked}
            onChange={(event) => setReason(event.target.value)}
          />
        </p>
        {error ? <p role="alert">{error}</p> : null}
        {!prepared ? <button type="submit">Revisar importación antes de enviar</button> : null}
      </form>

      {prepared ? (
        <div role="group" aria-label="Revisión: importación">
          <h2>Revisa exactamente lo que se enviará</h2>
          <dl>
            <div>
              <dt>Operación</dt>
              <dd>POST /api/editorial/v1/imports</dd>
            </div>
            <div>
              <dt>Formato</dt>
              <dd>{prepared.format.toUpperCase()}</dd>
            </div>
            <div>
              <dt>Filas</dt>
              <dd>{prepared.rows}</dd>
            </div>
            <div>
              <dt>Tamaño</dt>
              <dd>{(prepared.bytes / 1024).toFixed(1)} KB</dd>
            </div>
            <div>
              <dt>Motivo registrado</dt>
              <dd>{prepared.reason}</dd>
            </div>
          </dl>
          <p>
            No hay simulación: enviar ejecuta una escritura real en el Engine. Esta pantalla no concede la autorización
            operativa necesaria para hacerlo; asegúrate de tenerla antes de confirmar.
          </p>
          <p>
            <input
              id="import-confirm"
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <label htmlFor="import-confirm">
              He revisado las filas y confirmo que quiero importarlas como candidatos en revisión.
            </label>
          </p>
          <button type="button" disabled={!confirmed || busy} onClick={() => void send()}>
            {busy
              ? "Enviando…"
              : outcome?.kind === "error" && outcome.key
                ? "Reintentar con la misma clave"
                : "Importar"}
          </button>{" "}
          <button type="button" disabled={busy} onClick={edit}>
            Volver a editar
          </button>
        </div>
      ) : null}

      {outcome?.kind === "error" ? (
        <div role="alert">
          <p>{errors[outcome.code]}</p>
          {uncertain.has(outcome.code) ? (
            <p>
              No lo des por importado ni por fallido. Reintenta con la misma clave (el Engine devuelve el mismo recibo
              si ya lo registró) antes de cualquier otra acción.
            </p>
          ) : null}
          {outcome.key ? (
            <p>
              Clave de idempotencia de esta intención: <code>{outcome.key}</code>. Si cambias el contenido o el motivo
              se tratará como una importación nueva con otra clave.
            </p>
          ) : null}
        </div>
      ) : null}

      {outcome?.kind === "receipt" ? (
        <section role="status" aria-label="Recibo del Engine">
          <h2>Recibo del Engine</h2>
          <dl>
            <div>
              <dt>Estado</dt>
              <dd>IMPORTED_FOR_REVIEW: candidatos en revisión, sin publicar.</dd>
            </div>
            <div>
              <dt>Clave del comando</dt>
              <dd>
                <code>{outcome.receipt.commandKey}</code>
              </dd>
            </div>
            <div>
              <dt>Registrado en</dt>
              <dd>{outcome.receipt.recordedAt}</dd>
            </div>
          </dl>
          <h3>Candidatos ({outcome.receipt.candidateIds.length})</h3>
          <p>Guarda estos enlaces: hasta que exista la cola editorial, son la forma de volver a cada candidato.</p>
          <ul aria-label="Candidatos importados">
            {outcome.receipt.candidateIds.map((id) => (
              <li key={id}>
                <Link href={"/admin/editorial/" + id}>{id}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
