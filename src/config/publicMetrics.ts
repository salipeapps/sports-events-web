import type { ServerEnvironment } from "./env";

/**
 * `PUBLIC_METRICS_MODE=log` writes privacy-first usage lines to the server log (#53). Absent, unknown or
 * any other value: no usage metric is written or beaconed. Read-failure diagnostics are always written.
 * Activating it in a deployment is an operator decision, not part of a code change.
 */
export function publicMetricsEnabled(environment: ServerEnvironment = process.env): boolean {
  return environment.PUBLIC_METRICS_MODE === "log";
}
