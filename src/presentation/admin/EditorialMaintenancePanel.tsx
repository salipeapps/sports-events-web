"use client";

import { useRef, useState } from "react";

type Action = "REQUERY" | "REPROCESS";

const actionLabels: Record<Action, string> = {
  REQUERY: "Reconsultar la fuente",
  REPROCESS: "Reprocesar el candidato",
};
const outcomeLabels: Record<string, string> = {
  QUEUED: "Solicitud registrada.",
  ALREADY_QUEUED: "Ya había una solicitud equivalente pendiente; no se ha encolado trabajo nuevo.",
};
const jobStateLabels: Record<string, string> = {
  ACTIVE: "La fuente está activa: se atenderá en su próximo ciclo.",
  PAUSED: "La fuente está en pausa operativa: la solicitud esperará a que se reanude.",
  INACTIVE: "La fuente no está activa: la solicitud no se atenderá mientras siga así.",
  NOT_SCHEDULED: "Todavía no hay un trabajo de reprocesado que la atienda.",
};
const errorLabels: Record<string, string> = {
  CONFLICT: "El candidato ha cambiado o ya no admite esta solicitud. Recarga la ficha y vuelve a intentarlo.",
  FORBIDDEN: "Solo un admin puede pedir reconsultas o reprocesados.",
  NOT_FOUND: "El candidato no existe.",
  NOT_CONFIGURED: "Las solicitudes de mantenimiento no están activadas en este entorno.",
  INVALID_REQUEST: "Revisa el motivo: hasta 500 caracteres, sin saltos de línea.",
  RATE_LIMITED: "Hay demasiadas solicitudes a la vez. Espera un segundo y reinténtalo.",
  UNAUTHENTICATED: "La sesión ha caducado. Vuelve a iniciar sesión.",
  INCOMPATIBLE_CONTRACT: "La respuesta del Engine no es la esperada. No se ha podido confirmar la solicitud.",
};
const definitive = ["INVALID_REQUEST", "FORBIDDEN", "NOT_FOUND", "CONFLICT", "NOT_CONFIGURED"];

/**
 * Admin-only requery/reprocess requests for one candidate version. The Engine records an idempotent request and
 * answers with its queue state; it never changes the candidate. An uncertain outcome keeps the same key so an
 * identical retry cannot queue twice.
 */
export function EditorialMaintenancePanel({
  candidateId,
  candidateVersion,
}: {
  candidateId: string;
  candidateVersion: number;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);

  async function send(action: Action) {
    if (busy) return;
    const payload: Record<string, unknown> = { action, expectedVersion: candidateVersion };
    if (reason.trim()) payload.reason = reason.trim();
    const fingerprint = JSON.stringify(payload);
    if (!pending.current || pending.current.fingerprint !== fingerprint)
      pending.current = { fingerprint, key: crypto.randomUUID() };
    const key = pending.current.key;
    setBusy(action);
    setResult("");
    setError("");
    try {
      const response = await fetch("/api/internal/editorial/candidates/" + candidateId + "/maintenance", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: fingerprint,
      });
      const value = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        const code = String(value.code ?? "");
        if (definitive.includes(code)) pending.current = null;
        setError(
          errorLabels[code] ??
            "No se ha podido confirmar la solicitud. Puedes reintentarla: no se registrará dos veces.",
        );
        return;
      }
      if (value.commandKey !== key || value.action !== action) {
        setError(errorLabels.INCOMPATIBLE_CONTRACT);
        return;
      }
      pending.current = null;
      setReason("");
      setResult(
        [actionLabels[action] + ":", outcomeLabels[String(value.outcome)], jobStateLabels[String(value.jobState)]]
          .filter(Boolean)
          .join(" "),
      );
    } catch {
      setError("No se ha podido confirmar la solicitud. Puedes reintentarla: no se registrará dos veces.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="admin-workbench-card" aria-labelledby="editorial-maintenance-title">
      <h2 id="editorial-maintenance-title">Mantenimiento</h2>
      <p>
        Pide al Engine que vuelva a consultar la fuente de este candidato o que lo vuelva a procesar. Solo se registra
        la solicitud: el candidato no cambia hasta que el Engine la atienda.
      </p>
      <label>
        Motivo (opcional)
        <input
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          disabled={busy !== null}
        />
      </label>
      <p className="admin-workbench-actions">
        {(["REQUERY", "REPROCESS"] as const).map((action) => (
          <button key={action} type="button" disabled={busy !== null} onClick={() => void send(action)}>
            {busy === action ? "Enviando…" : actionLabels[action]}
          </button>
        ))}
      </p>
      {result && <p role="status">{result}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
