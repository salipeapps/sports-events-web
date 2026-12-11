# Comandos de Discovery por el runtime editorial (engine #384)

Desde #55 parte B el Admin no podía rechazar ni promover candidatas: el writer Cloud Run se retiró y
`commandsEnabled` devolvía siempre `false`. El Engine expone ahora esos dos comandos en su runtime
editorial ([contrato](https://github.com/salipeapps/sports-events-engine/blob/develop/docs/editorial-discovery-commands.md),
[engine #384](https://github.com/salipeapps/sports-events-engine/issues/384)), y este BFF vuelve a
enviarlos por ahí. **No reactiva el writer Cloud Run ni ninguna variable `ENGINE_COMMAND_*`.**

## Qué cambia en Web

| Pieza                                                                 | Comportamiento                                                                                            |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `commandsEnabled` (`commandApi.ts`)                                   | Delega en `editorialDiscoveryCommandsEnabled` (`integrations/editorial/boundary.ts`). Cerrado por defecto |
| `createEditorialCommandClient` (`editorialCommandClient.ts`)          | El `DiscoveryCommandExecutor` real. Valida errores y recibos del Engine                                   |
| `dispatchEditorialDiscoveryCommand` (`boundary.ts`)                   | Envía el comando por el **mismo transporte** que el resto de la API editorial                             |
| `domain/adminAccess.ts`                                               | `discovery.reject` deja de estar en el rol `reviewer`: los dos comandos son solo de admin                 |
| Ruta `/api/internal/discovery/candidates/{id}/{rejection\|promotion}` | `maxDuration = 60` (sonda de arranque 38 s + comando 12 s)                                                |
| `DiscoveryReviewActions`                                              | Timeout del navegador de 58 s. Un reviewer ve que rechazo y promoción requieren el rol de administrador   |

La ruta pública, el DTO, la clave de idempotencia, la protección CSRF/origen, el presupuesto por actor
y la UI de confirmación no cambian.

## Puerta de activación (apagada por defecto)

Cada comando se abre por separado y solo si se cumplen **todas** estas condiciones:

1. El despliegue STAGING aprobado (`isApprovedStagingDeployment`) y las puertas B1 de siempre
   (`editorialB1Enabled`: `EDITORIAL_B1_ENABLED=enabled` y su SHA revisado).
2. Una configuración editorial válida (`editorialConfig`): `EDITORIAL_ENGINE_STAGING_ORIGIN` igual a
   `EDITORIAL_ENGINE_VERIFIED_ORIGIN` y, si el Engine exige IAM de invocación,
   `EDITORIAL_ENGINE_ID_TOKEN_AUDIENCE` igual a ese origen.
3. `EDITORIAL_ENGINE_DISCOVERY_REVIEWED_SHA=0a4d37e14c0ba8f45c5d174d12a05cb2a0a668f4`: el commit del
   Engine que expone las rutas (#394), el que corre en `moumeet-editorial-staging` revisión `00042-vet`.
   Una cadena SHA no certifica el artefacto desplegado; la imagen se comprueba en el acta del Engine.
4. El interruptor propio de la operación: `EDITORIAL_DISCOVERY_REJECTION_ENABLED=enabled` y/o
   `EDITORIAL_DISCOVERY_PROMOTION_ENABLED=enabled`.

Si falta alguna, la UI queda en solo lectura y la ruta responde `404 NOT_CONFIGURED` antes de leer la
sesión, pedir el token de invocación o llamar al Engine. Producción, previews y local siguen cerrados.
Los flags del writer retirado (`DISCOVERY_REJECTION_ENABLED` / `DISCOVERY_PROMOTION_ENABLED`) no abren
nada; si valen `enabled`, además apagan la lectura `SUPABASE_READ`.

## Transporte

`POST {EDITORIAL_ENGINE_STAGING_ORIGIN}/api/editorial/v1/discovery/candidates/{candidateId}/{rejection|promotion}`

| Cabecera                     | Valor                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `Authorization`              | `Bearer <access token de Supabase del usuario>`, verificado por `getDiscoveryAccessToken`                                |
| `X-Serverless-Authorization` | `Bearer <ID token>` (Vercel OIDC → STS → cuenta de invocación), solo si `EDITORIAL_ENGINE_ID_TOKEN_AUDIENCE` está puesto |
| `Idempotency-Key`            | La clave que envía el navegador, tal cual. El BFF nunca la inventa ni la cambia                                          |
| `Content-Type`               | `application/json`                                                                                                       |

El cuerpo se reconstruye a partir del DTO ya validado, así que no viaja ninguna otra clave. Antes de
enviar, el executor vuelve a leer la sesión: tiene que ser el mismo sujeto y seguir siendo admin, y la
puerta y el origen se comprueban otra vez. Después manda una sonda de arranque sin el JWT del usuario
(`/actuator/health/readiness`, 38 s) y luego **una sola** petición: sin redirecciones, `no-store`,
12 s de timeout y sin reintentos automáticos. Cada llamada deja una línea
`MOUMEET_EDITORIAL_ENGINE_CALL op=discovery.rejection|promotion` con IDs opacos, nunca con tokens ni
cuerpos.

## Respuestas

| Engine                                                                | BFF                                                                                          |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `200` con recibo exacto                                               | `200` con los campos validados; `X-Request-ID` del Engine (o uno del BFF si no hay)          |
| `400 INVALID_REQUEST`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`         | Mismo estado y código                                                                        |
| `404 NOT_CONFIGURED` (flag del Engine apagado) / `404 NOT_FOUND`      | Mismo estado y código; la UI conserva la intención en el primer caso                         |
| `409 REJECTION_CONFLICT` (rechazo) / `PROMOTION_CONFLICT` (promoción) | Mismo estado y código                                                                        |
| `422` con el código de dominio de **esa** ruta                        | Mismo estado y código                                                                        |
| `429 RATE_LIMITED` con `Retry-After: 1..86400`                        | `429` con el mismo `Retry-After` (el Engine manda `1`)                                       |
| `503 WRITE_UNAVAILABLE`, timeout, reset o sonda fallida               | `503 WRITE_UNAVAILABLE`: resultado incierto, reintentar con la misma clave y el mismo cuerpo |
| Cualquier otra cosa                                                   | `503 INCOMPATIBLE_CONTRACT`                                                                  |

«Cualquier otra cosa» incluye: un código que no corresponde a ese estado o a esa ruta, campos de más
en el error, un `requestId` que no es UUID o que no coincide con `X-Request-ID`, un `429` sin
`Retry-After` válido, HTML de Cloud Run, una respuesta sin `no-store`, un éxito distinto de `200` y
cualquier recibo que no cuadre. Rechazo: mismo `candidateId`, `reviewId` UUID,
`reviewStatus=REJECTED`, el mismo `reasonCode` y `reviewerRef` igual al `sub` del usuario verificado.
Promoción: mismo `candidateId`, `sourceId` y `reviewId` UUID y `reusedSource` booleano. Las fechas
tienen que ser instantes ISO-8601. Los campos de más de un recibo válido se descartan.

## Activación en Vercel (paso del operador)

Esta PR no toca Vercel ni ninguna variable remota. Encender los comandos en
`sports-events-web-staging` es un cambio operativo **con su propia autorización**, después de
fusionar y desplegar `develop`:

1. Comprobar que siguen puestas las variables editoriales de STAGING (`EDITORIAL_B1_ENABLED`,
   `EDITORIAL_ENGINE_REVIEWED_SHA`, `EDITORIAL_ENGINE_STAGING_ORIGIN`,
   `EDITORIAL_ENGINE_VERIFIED_ORIGIN`, `EDITORIAL_ENGINE_ID_TOKEN_AUDIENCE` y las de identidad
   `GCP_WORKLOAD_PROVIDER_AUDIENCE`, `GCP_INVOKER_SERVICE_ACCOUNT_EMAIL`, `VERCEL_EXPECTED_OIDC_*`).
2. Añadir `EDITORIAL_ENGINE_DISCOVERY_REVIEWED_SHA=0a4d37e14c0ba8f45c5d174d12a05cb2a0a668f4`.
3. Añadir `EDITORIAL_DISCOVERY_REJECTION_ENABLED=enabled` y, si se autoriza también,
   `EDITORIAL_DISCOVERY_PROMOTION_ENABLED=enabled`. Redesplegar.
4. El primer rechazo o promoción real es otro paso, con su propia autorización y su acta.

**Vuelta atrás:** poner el interruptor afectado en `disabled` y redesplegar. La UI vuelve a solo
lectura y la ruta responde 404 antes de autenticar. La lectura de Discovery no depende de estos flags.

## Pruebas (sin red)

- `src/integrations/discovery/editorialCommandClient.test.ts`: puerta por operación y por entorno,
  cabeceras y cuerpo exactos, una sola llamada tras la sonda, reviewer, cambio de sujeto o de rol y
  puerta cerrada durante la petición, mapeo de todos los errores del Engine, `Retry-After`, contratos
  incompatibles, timeout y reset, y que los logs no llevan tokens ni cuerpos.
- `src/integrations/discovery/commandApi.test.ts`: CSRF/origen, DTO, clave, presupuesto por actor,
  puerta cerrada por defecto y ruta real sin Auth ni HTTP.
- `npm run test:e2e -- --config playwright.discovery.config.ts`: flujos de UI con el BFF simulado.

Nada de esto llama al Engine real ni prueba los permisos de STAGING.

---

> **Histórico.** Lo que sigue describe el BFF original contra el writer Cloud Run (#35/#41), retirado en
> #55 parte B. Sus variables `ENGINE_COMMAND_*` y `GCP_COMMAND_INVOKER_SERVICE_ACCOUNT_EMAIL` ya no existen.
> Las reglas de CSRF, DTO, idempotencia y reintento siguen vigentes; el transporte y los roles son los de
> arriba.

# Private discovery command BFF v1 (#35)

The server-only BFF implements the Engine [rejection v1](https://github.com/salipeapps/sports-events-engine/blob/develop/docs/discovery-rejection-api-v1.md) and [promotion v1](https://github.com/salipeapps/sports-events-engine/blob/develop/docs/discovery-promotion-api-v1.md) contracts. Its gated [confirmation UX (#36)](discovery-review-ux.md) reuses these boundaries. Engine #87 owns writer provisioning, activation approval, shared ingress throttling, bounded live smoke and rollback. This change does not authorize activation, deployment, remote DB grants or mutations.

## Boundary

`POST /api/internal/discovery/candidates/{canonical-lowercase-uuid}/{rejection|promotion}`

Only the dedicated STAGING project/develop deployment allowed by `isApprovedStagingDeployment` is eligible. `DISCOVERY_REJECTION_ENABLED=enabled` and `DISCOVERY_PROMOTION_ENABLED=enabled` independently opt in; both default to disabled. Read mode and the temporary read smoke flag cannot enable either command. Production, generic previews and local development fail closed. Disabled endpoints return 404 before accessing Auth, DB, workload identity or the engine. The engine independently enforces its own admin API and operation gate; a web flag cannot override either gate.

Require an exact `Origin` matching the pinned `APP_ORIGIN`, the same request URL origin and Host, and `Sec-Fetch-Site: same-origin` when supplied. Missing/null/foreign Origin fails; forwarded host headers do not establish authority. Only JSON POSTs without query strings or content encodings are accepted. No CORS opt-in is provided. Input is read as bounded UTF-8 (1024 bytes rejection, 4096 promotion), including chunked bodies. Flat DTO parsing rejects duplicate keys, escaped duplicate aliases, nested values and trailing JSON. Unexpected fields are denied, including actor, role, token, comments, enabled and schedule fields. Headers supplied by the browser never become upstream actor or workload credentials.

Each attempt verifies the current Supabase identity, rereads active `admin_memberships`, verifies the exact asymmetric signed bearer and matches `app_metadata.discovery_role` to that membership through `getDiscoveryAccessToken`. Boundary authorization is checked again immediately before upstream dispatch. `discovery.reject` allows reviewer/admin; `discovery.promote` allows admin only, but promotion is closed in the BFF regardless of its flag because Engine admission covers rejection only. Editable user metadata is never authority. No token is serialized into props or responses or cached between requests. Supabase's [getClaims verification contract](https://supabase.com/docs/reference/javascript/auth-getclaims) underlies the existing bearer verifier.

An in-process actor budget allows 20 attempts per minute (invalid DTOs and replays count), has a bounded 5000-actor map, fails closed when full, and returns 429 with `Retry-After: 60`. It is only an abuse backstop: it does not coordinate across Vercel instances or restarts and is never a quota fallback. The **only** shared admission is Engine's, inside the private writer after JWT/role verification and before SQL ([Engine #102](https://github.com/salipeapps/sports-events-engine/issues/102)). The BFF reserves nothing; see [authoritative admission integration (#41)](discovery-command-quota.md). Engine remains responsible for immutable transactional actor/review audits and serializing rejection races.

## Private transport and configuration

The existing GET transport's Vercel OIDC -> Google STS -> Cloud Run workload exchange is reused. User `Authorization` and `X-Serverless-Authorization` remain independent. All requests use `no-store`, prohibit redirects and have a 30-second timeout. The browser never receives an engine origin or bearer.

Before future activation, #87 must provision, verify and pin these server-only values:

| Variable                                    | Required value                                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `ENGINE_COMMAND_STAGING_BASE_URL`           | Dedicated private HTTPS Cloud Run writer origin, no path/query/fragment/credentials/port |
| `ENGINE_COMMAND_STAGING_VERIFIED_ORIGIN`    | Exact origin independently verified under #87 and recorded by the operator               |
| `ENGINE_COMMAND_STAGING_ID_TOKEN_AUDIENCE`  | Exact writer origin                                                                      |
| `GCP_COMMAND_INVOKER_SERVICE_ACCOUNT_EMAIL` | Dedicated approved writer invoker account                                                |
| `ENGINE_COMMAND_ADMISSION_CONTRACT`         | Exactly `engine-authoritative-rejection-v1` once #87 verifies the writer revision        |
| `ENGINE_COMMAND_ADMISSION_VERIFIED_ORIGIN`  | Exact writer origin for which that admission attestation was recorded                    |

The writer URL/account must differ from `ENGINE_STAGING_BASE_URL` / `GCP_INVOKER_SERVICE_ACCOUNT_EMAIL`. There is no reader fallback. The existing provider audience and fixed STAGING OIDC issuer/audience/project claims are also required. The verified-origin variable records an operational check; assigning it is not proof of a deployed or authorized writer. No writer has been activated by this implementation. Keep both web gates disabled until #87 supplies that evidence and express authorization. Roll back by disabling the affected web gate and engine gate, then follow #87's writer rollback procedure; read mode remains independent.

## DTOs and retry contract for #36

Supply exactly one canonical lowercase UUID `Idempotency-Key`, generated once for each explicit user intent and retained across refresh/uncertain retries. The BFF never invents or replaces the key and never automatically retries, deduplicates in memory or fabricates a successful receipt.

Rejection body contains only `reasonCode`: `UNSUITABLE_SOURCE`, `OUT_OF_SCOPE`, `DUPLICATE_SOURCE` or `INVALID_SOURCE`. Pending review is an implicit engine precondition; no observation counter or classification version belongs to this body.

Promotion body contains exactly `expectedReviewStatus: PENDING_REVIEW`, `expectedClassificationVersion` (classification ruleset integer 1..1000000), `sourceName` (trimmed, nonblank, <=120, no control characters), `sourceKind` (engine enum), `canonicalSourceUrl` (normalized HTTPS URL <=2048), `adapterKey`, `allowedDomain` (exact normalized hostname) and `requestBudget` (integer 1..8). Current compatibility and candidate identity/version are checked atomically by the engine. Use supported offline Momoyoga fixtures; the historical Valencia candidates remain incompatible. New/reused sources must satisfy the engine's disabled, UNTRUSTED, MANUAL_ONLY contract. No search, provider, capture, scheduling or publication command exists here.

Only validated receipt fields are returned. Every response is `no-store` with an `X-Request-ID`. Typed errors contain only `{code, requestId}`; engine correlation IDs are retained when verified. Handle 400/401/403/404/409/422/429/503 explicitly. An invalid upstream contract maps to 503 `INCOMPATIBLE_CONTRACT`; transport/workload failures map to 503 `WRITE_UNAVAILABLE`. Engine HTML, malformed JSON, mismatched IDs/status/reason/actor and oversized responses are rejected. SQL, provider text, tokens, exceptions and additional fields are not forwarded.

On 409 show the conflict and refresh state; do not generate a replacement command automatically. On timeout/503 the outcome can be uncertain: keep the exact operation, candidate, key and payload. A later user-approved retry must use the same intent. Engine persisted receipts provide replay/race semantics across processes; offline HTTP mocks prove BFF forwarding and conflict handling, not real database concurrency.

## Offline validation

- `npm run quality`: formatting, lint, types, unit/HTTP contract and boundary tests, production build.
- `npm run test:e2e -- --config playwright.auth.config.ts`: Supabase Auth HTTP fixtures, cookie sessions, roles, revocation and disabled command routes.
- `ADMIN_DEV_AUTH_MODE=disabled npm run test:e2e -- e2e/admin-auth.spec.ts`: anonymous routes fail closed.
- Codex review before PR delivery.

These checks do not contact a live writer and do not prove STAGING issuance/ingress, shared throttling, DB grants or mutation behavior. Those belong to #87/#34 with approval.
