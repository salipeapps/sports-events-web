const candidateUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Only Admin screens that list candidates. Anything else, including external URLs, is dropped. */
const returnPath = /^\/admin(?:\/(?:candidates|activities)|\/runs\/[A-Za-z0-9-]+)?(?:\?[^#\\\s]*)?$/;

export function isCandidateUuid(value: string): boolean {
  return candidateUuid.test(value);
}

/**
 * Engine candidates (B1/B2 UUIDs) are inspected in `/admin/editorial/[id]`. Local demo fixtures have no
 * UUID and keep their own screen under `/admin/candidates/[id]`.
 */
export function candidateDetailHref(candidateId: string, from?: string): string {
  if (!isCandidateUuid(candidateId)) return `/admin/candidates/${encodeURIComponent(candidateId)}`;
  return `/admin/editorial/${candidateId}${from ? `?from=${encodeURIComponent(from)}` : ""}`;
}

export function candidateReturnLink(from: unknown): { href: string; label: string } | null {
  if (typeof from !== "string" || !returnPath.test(from)) return null;
  const path = from.split("?")[0];
  const label =
    path === "/admin/candidates"
      ? "Volver a Candidatos"
      : path === "/admin/activities"
        ? "Volver a Actividades"
        : path === "/admin"
          ? "Volver al Resumen"
          : "Volver a la ejecución";
  return { href: from, label };
}
