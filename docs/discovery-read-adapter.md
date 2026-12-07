# Discovery read — Cloud Run adapter (retirado)

> **Retirado en #55 (parte A).** La lectura Admin de discovery ya no pasa por Cloud Run, Google STS/IAM ni
> `X-Serverless-Authorization`. El único transporte vivo es Supabase Auth + read-model/RLS:
> [discovery-supabase-read.md](discovery-supabase-read.md) (`DISCOVERY_READ_MODE=SUPABASE_READ`).
> El valor histórico `DISCOVERY_READ_MODE=staging` y la ruta temporal `/api/internal/discovery-read-smoke`
> ya no existen; cualquier valor distinto de `demo` (solo local) o `SUPABASE_READ` deja la lectura en `disabled`.

Se conservan, sin cambios de contrato: DTOs, paginación, validadores y errores (`readContract.ts`) y la
selección fail-closed por despliegue aprobado (`getDiscoveryMode`). La identidad Vercel OIDC → Google
(`src/integrations/engine/workloadIdentity.ts`) sigue existiendo **solo** para los transportes de escritura
(BFF de comandos y editorial) hasta la parte B.

Rollback: `git revert` del PR de #55 parte A y `DISCOVERY_READ_MODE=disabled` mientras tanto. No se tocó ningún
servicio, secreto, IAM ni PROD.
