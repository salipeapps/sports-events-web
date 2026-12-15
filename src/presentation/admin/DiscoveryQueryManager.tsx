"use client";

import Link from "next/link";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { formatDiscoverySlot, nextDiscoverySlot, parseDiscoveryCron } from "@/domain/discoveryCron";
import {
  discoveryQueryBodyBytes,
  discoveryQueryMaxBodyBytes,
  discoveryTextLimits,
  invalidDefinitionField,
  isDiscoverySchedule,
  type DiscoveryQueryDefinition,
  type DiscoveryQueryField,
  type DiscoveryQueryState,
} from "@/domain/discoveryQueries";

export interface DiscoveryProviderOption {
  providerKey: string;
  displayName: string;
  enabled: boolean;
  maxRequestsPerExecution: number | null;
}

type Command = "create" | "update" | "pause" | "resume" | "schedule" | "run-request";

const base = "/api/internal/editorial/discovery/queries";
const fieldLabels: Record<DiscoveryQueryField, string> = {
  providerKey: "proveedor",
  queryText: "texto de búsqueda",
  enabled: "estado",
  activityContext: "contexto de actividad",
  geographicScope: "ámbito geográfico",
  localeHint: "idioma",
  resultLimit: "límite de resultados",
  requestBudget: "presupuesto de solicitudes",
  scheduleExpression: "programación",
};
const invalidField: Record<keyof DiscoveryQueryDefinition, string> = {
  providerKey: "Elige un proveedor válido (minúsculas, números, guion o guion bajo).",
  queryText: "El texto de búsqueda es obligatorio: hasta 1024 caracteres, sin espacios al principio o al final.",
  activityContext: "El contexto admite hasta 128 caracteres, sin espacios al principio o al final.",
  geographicScope: "El ámbito admite hasta 256 caracteres, sin espacios al principio o al final.",
  localeHint: "El idioma admite hasta 35 caracteres (por ejemplo, «es»).",
  resultLimit: "El límite de resultados es un entero entre 1 y 1000.",
  requestBudget: "El presupuesto es un entero entre 1 y 100, y no puede superar el máximo del proveedor.",
};
const errorLabels: Record<string, string> = {
  CONFLICT: "La consulta ha cambiado desde que la abriste. Se ha recargado: revisa los datos y vuelve a intentarlo.",
  FORBIDDEN: "Solo un admin puede gestionar consultas de Discovery.",
  NOT_FOUND: "La consulta no existe.",
  NOT_CONFIGURED: "La gestión de consultas no está activada en este entorno.",
  INVALID_REQUEST:
    "El Engine ha rechazado los datos: revisa el proveedor (debe existir) y que el presupuesto no supere su máximo por ejecución.",
  RATE_LIMITED: "Hay demasiadas solicitudes a la vez. Espera un segundo y reinténtalo.",
  UNAUTHENTICATED: "La sesión ha caducado. Vuelve a iniciar sesión.",
  INCOMPATIBLE_CONTRACT: "La respuesta del Engine no es la esperada. No se ha podido confirmar el cambio.",
  QUERY_DISABLED: "La consulta está en pausa: reanúdala para solicitar una ejecución.",
  PROVIDER_DISABLED:
    "El proveedor está desactivado o su máximo por ejecución es menor que el presupuesto de la consulta. No se ha registrado la solicitud.",
  EXECUTION_IN_PROGRESS: "La consulta ya tiene una ejecución en curso. No se ha registrado la solicitud.",
  QUOTA_EXHAUSTED: "No queda cuota del proveedor hoy o este mes para esta consulta. No se ha registrado la solicitud.",
};
const uncertain = "No se ha podido confirmar el cambio. Puedes reintentarlo: no se registrará dos veces.";
const definitive = [
  "INVALID_REQUEST",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "NOT_CONFIGURED",
  "QUERY_DISABLED",
  "PROVIDER_DISABLED",
  "EXECUTION_IN_PROGRESS",
  "QUOTA_EXHAUSTED",
];
const madridTime = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  dateStyle: "short",
  timeStyle: "short",
});

/** What the admin knows of the pending request: from the receipt of this page's last request (engine #419). */
interface RunRequestStatus {
  outcome: "QUEUED" | "ALREADY_QUEUED";
  queuedCommandKey: string;
  recordedAt: string;
}

interface Draft {
  providerKey: string;
  queryText: string;
  activityContext: string;
  geographicScope: string;
  localeHint: string;
  resultLimit: string;
  requestBudget: string;
}
const emptyDraft: Draft = {
  providerKey: "",
  queryText: "",
  activityContext: "",
  geographicScope: "",
  localeHint: "",
  resultLimit: "10",
  requestBudget: "1",
};
/** What a refresh replaces: after a command, only the part it changed, so other unsaved edits survive. */
type Refresh = { definition: boolean; schedule: boolean };
const refreshAll: Refresh = { definition: true, schedule: true };
const refreshAfter: Record<Command, Refresh> = {
  create: refreshAll,
  update: { definition: true, schedule: false },
  pause: { definition: false, schedule: false },
  resume: { definition: false, schedule: false },
  schedule: { definition: false, schedule: true },
  "run-request": { definition: false, schedule: false },
};
function sameDraft(a: Draft, b: Draft) {
  return (Object.keys(a) as (keyof Draft)[]).every((name) => a[name] === b[name]);
}

function toDraft(state: DiscoveryQueryState): Draft {
  return {
    providerKey: state.providerKey,
    queryText: state.queryText,
    activityContext: state.activityContext ?? "",
    geographicScope: state.geographicScope ?? "",
    localeHint: state.localeHint ?? "",
    resultLimit: String(state.resultLimit),
    requestBudget: String(state.requestBudget),
  };
}
/** Optional texts left empty are sent as null; numbers that are not plain integers stay invalid. */
function fromDraft(draft: Draft): Record<string, unknown> {
  const optional = (text: string) => (text === "" ? null : text);
  const integer = (text: string) => (/^\d{1,4}$/.test(text) ? Number(text) : NaN);
  return {
    providerKey: draft.providerKey,
    queryText: draft.queryText,
    activityContext: optional(draft.activityContext),
    geographicScope: optional(draft.geographicScope),
    localeHint: optional(draft.localeHint),
    resultLimit: integer(draft.resultLimit),
    requestBudget: integer(draft.requestBudget),
  };
}

function describeReceipt(value: Record<string, unknown>): string {
  const fields = Array.isArray(value.changedFields) ? (value.changedFields as DiscoveryQueryField[]) : [];
  if (value.previousConfigurationVersion === null) return "Consulta creada en pausa y sin programación.";
  if (fields.length === 0)
    return "Sin cambios: la consulta ya estaba así (versión " + value.configurationVersion + ").";
  return (
    "Cambio registrado (versión " +
    value.previousConfigurationVersion +
    " → " +
    value.configurationVersion +
    "): " +
    fields.map((field) => fieldLabels[field] ?? field).join(", ") +
    "."
  );
}

/**
 * Admin form for one Discovery query (engine #385 phase A). Every change goes to the Engine with the version the
 * admin saw; a 409 reloads it. An uncertain outcome keeps the same Idempotency-Key so a retry cannot apply twice.
 * Nothing here runs a search: a query only runs when the operator launches the Discovery Job.
 */
export function DiscoveryQueryManager({
  queryId,
  providers,
  runRequests = false,
}: {
  /** `null` creates a new query. */
  queryId: string | null;
  providers: DiscoveryProviderOption[];
  /** Run requests are open in this deployment (engine #419, its own switch). */
  runRequests?: boolean;
}) {
  const [state, setState] = useState<DiscoveryQueryState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [schedule, setSchedule] = useState("");
  const [busy, setBusy] = useState<Command | null>(null);
  const [result, setResult] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [runRequest, setRunRequest] = useState<RunRequestStatus | null>(null);
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  const saved = useRef<DiscoveryQueryState | null>(null);

  const load = useCallback(
    async (refresh: Refresh = refreshAll) => {
      if (!queryId) return;
      setLoadError("");
      try {
        const response = await fetch(base + "/" + queryId, { credentials: "same-origin", cache: "no-store" });
        const value = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        if (!response.ok || value.queryId !== queryId) {
          setLoadError(errorLabels[String(value.code ?? "")] ?? "No se ha podido leer la consulta. Recarga la página.");
          return;
        }
        const next = value as unknown as DiscoveryQueryState;
        const previous = saved.current;
        saved.current = next;
        setState(next);
        // A field the admin edited and has not saved is kept, unless this refresh is for the command that saved it
        // or a conflict asks to review the Engine's values. The version always comes from the Engine.
        setDraft((current) =>
          refresh.definition || !previous || sameDraft(current, toDraft(previous)) ? toDraft(next) : current,
        );
        setSchedule((current) =>
          refresh.schedule || !previous || current === (previous.scheduleExpression ?? "")
            ? (next.scheduleExpression ?? "")
            : current,
        );
      } catch {
        setLoadError("No se ha podido leer la consulta. Recarga la página.");
      }
    },
    [queryId],
  );

  useEffect(() => {
    // The form opens with the configuration the Engine has now: its version is the concurrency token.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function send(command: Command, payload: Record<string, unknown>) {
    if (busy) return;
    const path = command === "create" ? base : base + "/" + queryId + "/" + command;
    const fingerprint = command + " " + JSON.stringify(payload);
    if (!pending.current || pending.current.fingerprint !== fingerprint)
      pending.current = { fingerprint, key: crypto.randomUUID() };
    const key = pending.current.key;
    setBusy(command);
    setResult("");
    setError("");
    try {
      const response = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify(payload),
      });
      const value = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        const code = String(value.code ?? "");
        if (definitive.includes(code)) pending.current = null;
        setError(errorLabels[code] ?? uncertain);
        if (code === "CONFLICT") await load(refreshAll);
        return;
      }
      if (value.commandKey !== key) {
        setError(errorLabels.INCOMPATIBLE_CONTRACT);
        return;
      }
      pending.current = null;
      if (command === "run-request") {
        const status = value as unknown as RunRequestStatus;
        setRunRequest(status);
        setResult(
          status.outcome === "QUEUED"
            ? "Solicitud registrada. Queda pendiente hasta que el operador lance el Job de Discovery."
            : "Ya había una solicitud pendiente de esta consulta: no se ha registrado otra.",
        );
        return;
      }
      setResult(describeReceipt(value));
      if (command === "create") setCreated(String(value.queryId));
      else await load(refreshAfter[command]);
    } catch {
      setError(uncertain);
    } finally {
      setBusy(null);
    }
  }

  function submitDefinition(event: React.FormEvent) {
    event.preventDefault();
    const definition = fromDraft(draft);
    const invalid = invalidDefinitionField(definition);
    if (invalid) {
      setResult("");
      setError(invalidField[invalid]);
      return;
    }
    const provider = providers.find((item) => item.providerKey === definition.providerKey);
    if (provider?.maxRequestsPerExecution && (definition.requestBudget as number) > provider.maxRequestsPerExecution) {
      setResult("");
      setError(
        "El presupuesto supera el máximo por ejecución del proveedor (" + provider.maxRequestsPerExecution + ").",
      );
      return;
    }
    const payload =
      queryId === null ? definition : { expectedConfigurationVersion: state?.configurationVersion, ...definition };
    if (discoveryQueryBodyBytes(payload) > discoveryQueryMaxBodyBytes) {
      setResult("");
      setError(
        "La consulta ocupa demasiado: el Engine admite hasta 4096 bytes por petición. Acorta los textos (los " +
          "caracteres no latinos ocupan más de un byte).",
      );
      return;
    }
    if (queryId === null) void send("create", definition);
    else if (state) void send("update", payload);
  }

  function submitSchedule(expression: string | null) {
    if (!state) return;
    if (expression !== null && !isDiscoverySchedule(expression)) {
      setResult("");
      setError("La programación es un cron numérico de cinco campos, por ejemplo «0 10 * * *».");
      return;
    }
    void send("schedule", { expectedConfigurationVersion: state.configurationVersion, scheduleExpression: expression });
  }

  const set =
    (name: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setDraft((current) => ({ ...current, [name]: event.target.value }));
  const disabled = busy !== null || (queryId !== null && !state) || created !== null;
  const preview = schedule.trim() === "" ? null : schedule;
  // The preview depends only on the schedule, and is computed off the urgent render so typing stays responsive.
  const deferredPreview = useDeferredValue(preview);
  const previewSlot = useMemo(
    () =>
      deferredPreview && parseDiscoveryCron(deferredPreview) ? nextDiscoverySlot(deferredPreview, new Date()) : null,
    [deferredPreview],
  );

  if (queryId && loadError && !state) return <p role="alert">{loadError}</p>;
  if (queryId && !state) return <p role="status">Leyendo la consulta…</p>;

  return (
    <div className="admin-workbench">
      {state ? (
        <section className="admin-workbench-card" aria-labelledby="discovery-query-state">
          <h2 id="discovery-query-state">Estado</h2>
          <p>
            {state.enabled ? "Activa" : "En pausa"} · versión {state.configurationVersion} ·{" "}
            {state.scheduleExpression ? <code>{state.scheduleExpression}</code> : "sin programación"}
          </p>
          <p className="admin-workbench-actions">
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                void send(state.enabled ? "pause" : "resume", {
                  expectedConfigurationVersion: state.configurationVersion,
                })
              }
            >
              {busy === "pause" || busy === "resume" ? "Enviando…" : state.enabled ? "Pausar" : "Reanudar"}
            </button>
          </p>
          <p className="admin-muted-copy">
            Reanudar o programar no lanza búsquedas: la consulta solo se ejecuta si el operador lanza el Job de
            Discovery, que vuelve a aplicar la cuota del proveedor.
          </p>
        </section>
      ) : null}

      {state && runRequests ? (
        <section className="admin-workbench-card" aria-labelledby="discovery-query-run">
          <h2 id="discovery-query-run">Ejecución</h2>
          {runRequest ? (
            <p role="status">
              {runRequest.outcome === "QUEUED"
                ? "Solicitud pendiente desde " + madridTime.format(new Date(runRequest.recordedAt)) + "."
                : "Hay una solicitud pendiente anterior (comprobado a las " +
                  madridTime.format(new Date(runRequest.recordedAt)) +
                  ")."}{" "}
              <span className="admin-muted-copy">
                Clave <code>{runRequest.queuedCommandKey}</code>
              </span>
            </p>
          ) : null}
          <p className="admin-workbench-actions">
            <button
              type="button"
              disabled={disabled || !state.enabled}
              onClick={() => void send("run-request", { expectedConfigurationVersion: state.configurationVersion })}
            >
              {busy === "run-request" ? "Enviando…" : "Solicitar ejecución"}
            </button>
          </p>
          <p className="admin-muted-copy">
            {state.enabled
              ? "Solicitar no lanza la búsqueda: queda pendiente hasta que el operador lance el Job de Discovery, que " +
                "atiende una solicitud cada vez y gasta como máximo " +
                state.requestBudget +
                (state.requestBudget === 1 ? " búsqueda" : " búsquedas") +
                " del proveedor si queda cuota. Solo puede haber una solicitud pendiente por consulta."
              : "La consulta está en pausa: reanúdala para solicitar una ejecución."}
          </p>
        </section>
      ) : null}

      <form
        className="admin-workbench-card admin-workbench-fields"
        onSubmit={submitDefinition}
        aria-labelledby="discovery-query-definition"
      >
        <h2 id="discovery-query-definition">{queryId ? "Definición" : "Nueva consulta"}</h2>
        {queryId ? null : (
          <p className="admin-muted-copy">
            La consulta nace en pausa y sin programación. Crearla no lanza ninguna búsqueda.
          </p>
        )}
        <label>
          Proveedor
          {providers.length > 0 ? (
            <select value={draft.providerKey} onChange={set("providerKey")} disabled={disabled} required>
              <option value="">Elige un proveedor</option>
              {providers.map((provider) => (
                <option key={provider.providerKey} value={provider.providerKey}>
                  {provider.displayName} ({provider.providerKey}){provider.enabled ? "" : " · deshabilitado"}
                  {provider.maxRequestsPerExecution ? " · máx. " + provider.maxRequestsPerExecution + "/ejecución" : ""}
                </option>
              ))}
            </select>
          ) : (
            <input
              value={draft.providerKey}
              onChange={set("providerKey")}
              disabled={disabled}
              maxLength={64}
              required
            />
          )}
        </label>
        <label>
          Texto de búsqueda
          <textarea
            value={draft.queryText}
            onChange={set("queryText")}
            disabled={disabled}
            maxLength={discoveryTextLimits.queryText}
            required
          />
        </label>
        <label>
          Contexto de actividad (opcional)
          <input
            value={draft.activityContext}
            onChange={set("activityContext")}
            disabled={disabled}
            maxLength={discoveryTextLimits.activityContext}
          />
        </label>
        <label>
          Ámbito geográfico (opcional)
          <input
            value={draft.geographicScope}
            onChange={set("geographicScope")}
            disabled={disabled}
            maxLength={discoveryTextLimits.geographicScope}
          />
        </label>
        <label>
          Idioma (opcional)
          <input
            value={draft.localeHint}
            onChange={set("localeHint")}
            disabled={disabled}
            maxLength={discoveryTextLimits.localeHint}
          />
        </label>
        <label>
          Límite de resultados
          <input
            type="number"
            min={1}
            max={1000}
            step={1}
            value={draft.resultLimit}
            onChange={set("resultLimit")}
            disabled={disabled}
            required
          />
        </label>
        <label>
          Presupuesto de solicitudes por ejecución
          <input
            type="number"
            min={1}
            max={100}
            step={1}
            value={draft.requestBudget}
            onChange={set("requestBudget")}
            disabled={disabled}
            required
          />
        </label>
        <p className="admin-workbench-actions">
          <button type="submit" disabled={disabled}>
            {busy === "create" || busy === "update" ? "Enviando…" : queryId ? "Guardar definición" : "Crear consulta"}
          </button>
        </p>
      </form>

      {state ? (
        <section className="admin-workbench-card" aria-labelledby="discovery-query-schedule">
          <h2 id="discovery-query-schedule">Programación</h2>
          <label>
            Cron numérico de cinco campos, hora de Madrid
            <input
              value={schedule}
              onChange={(event) => setSchedule(event.target.value)}
              disabled={disabled}
              maxLength={256}
              placeholder="0 10 * * *"
            />
          </label>
          <p className="admin-muted-copy">
            {preview === null
              ? "Sin programación."
              : previewSlot
                ? "Próxima ranura: " +
                  formatDiscoverySlot(previewSlot) +
                  " · solo se ejecuta si el operador lanza el Job."
                : parseDiscoveryCron(preview)
                  ? "Expresión válida; la próxima ranura no se puede calcular aquí."
                  : "Expresión no válida: usa cinco campos numéricos (minuto, hora, día, mes, día de la semana)."}
          </p>
          <p className="admin-workbench-actions">
            <button type="button" disabled={disabled || preview === null} onClick={() => submitSchedule(preview)}>
              {busy === "schedule" ? "Enviando…" : "Guardar programación"}
            </button>{" "}
            <button
              type="button"
              disabled={disabled || state.scheduleExpression === null}
              onClick={() => submitSchedule(null)}
            >
              Quitar programación
            </button>
          </p>
        </section>
      ) : null}

      {result && (
        <p role="status">
          {result}{" "}
          {created ? (
            <Link href={"/admin/discovery/queries/" + encodeURIComponent(created)}>Abrir la consulta →</Link>
          ) : null}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
