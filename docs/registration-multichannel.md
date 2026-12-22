# Inscripción multicanal verificada (Engine #153)

Implementación offline coordinada con [Engine #153](https://github.com/salipeapps/sports-events-engine/issues/153).
Revisar primero `docs/registration-multichannel-adr.md` del Engine y V021. No autoriza
migraciones, grants, despliegue, cambios de env remotos ni publicaciones reales.

Admin detecta el campo explícito `data.registration` en la inspección nueva. No infiere
canal ni destino de registrationUri; el selector empieza sin elección cuando faltan.
CORRECT permite WEB, WHATSAPP, PHONE y EMAIL con destino por tipo, URL de evidencia y
confirmación de que el organizador publica canal/destino para inscripción y permite
su uso público. Guardar sin esa confirmación conserva el candidato no publicable.
APPROVE exige una nueva confirmación humana y manda registrationVerified:true; Engine
valida procedencia, sesión, rol, revisión, hash y transición. La Web no decide publicación. Con el modo multicanal seleccionado, el BFF rechaza
inspecciones de Engine que omitan registration, CORRECT sin ese campo y APPROVE sin
confirmación explícita; no degrada silenciosamente al contrato editorial anterior.
La URI heredada se rotula como información y nunca sustituye el objeto explícito.

El catálogo usa por defecto v1. `PUBLIC_CATALOG_CONTRACT_VERSION=2` selecciona solo
`api.catalog_occurrences_v2`, exige sobre/ítems v2 y valida método, destino, acción y
sourceUrl; errores o RPC ausente cierran catálogo sin fallback. El modo v2 solo admite
APP_ENV=development/staging. No se habilita PROD ni se altera una configuración remota.
V1 mantiene su adaptador y solo recibe WEB verificado tras la migración del Engine.

WhatsApp muestra el número publicado y botón **Copiar número**, con explicación visible:
no abre WhatsApp ni confirma una reserva. No genera wa.me. PHONE usa tel:, EMAIL mailto:
sin asunto/mensaje/otros parámetros, WEB abre la URL HTTPS validada. La convocatoria
informativa tiene enlace separado. Los contactos no pasan por textos generales ni URLs
heredadas; únicamente proceden de la proyección aprobada por Engine.

Antes de activación B1 nueva se requieren EDITORIAL_REGISTRATION_ENABLED=enabled y
EDITORIAL_ENGINE_REVIEWED_SHA igual al SHA coordinado y revisado en boundary.ts, además
de todos los gates STAGING existentes. El flag por sí solo no habilita otro proyecto,
branch, origen o rol. Los valores de ejemplo permanecen deshabilitados. Revisar ambos
SHA y no confundir el pin de compatibilidad con una revisión humana ya concedida.

Pruebas: unitarias y contratos BFF; E2E inspector (corregir WhatsApp sin campo URL,
confirmación humana obligatoria); `playwright.registration.config.ts` (catálogo local,
copia real al portapapeles, tel/mail/web, retirada y fallo upstream). Son fixtures
explícitos offline. Prueba cruzada adicional después de EditorialCommandsIT:
REGISTRATION_ENGINE_CONTRACT_DIR apunta a target/registration-web-contract del Engine;
vitest engineContract.test.ts consume sin transformar las cinco respuestas SQL PG17 (incluida OPEN_ACCESS tras V041).
La captura SQL no reemplaza el futuro smoke HTTP anónimo real STAGING.

Rollback: deshabilitar catálogo y B1, detener publicaciones; mantener el esquema y
la historia. No volver silenciosamente a v1 para esconder un error de v2. Reabrir
requiere revisión de ambos clientes/Engine, contactos y autorización operativa.

## Revisión de compatibilidad del Engine desplegado (19/11/2026; pendiente de aprobación independiente)

Esta revisión prepara, **pero no autoriza**, el uso en STAGING del Engine
`36480eea25d392a90050cf49466cf55dd478e392` (imagen sellada
`sha256:9bde50f0478c9ca69d69054f1f9ae00c91ebee5bd4b499e4ff4bc4a0a0a7a479`).
La revisión del despliegue `44538547684` confirmó promoción editorial y actualización
del Job de captura; no se ejecutó una publicación multicanal por este cambio.

Se compararon los ficheros de código exactos con el pin anterior
`fd593be3d44c48080fd211c2b390e0a055133e3a` (el historial de ambos SHAs
diverge, por lo que NO basta con asumir compatibilidad por ancestro):

Se cotejaron los componentes del contrato:

- **`OccurrenceData` y `db/registration/V021__verified_registration.sql`:** blobs idénticos; se mantiene el objeto `registration` y el contrato V021.
- **`EditorialController`:** la inspección y los comandos existentes mantienen forma; añade rutas separadas de organizador y confianza.
- **`JdbcEditorialCommands`:** agrega `REVERIFY`, altas y comandos de confianza; generaliza los recibos idempotentes sin cambiar el `Receipt` de los comandos editoriales.
- **`EditorialApiConfiguration`:** autoriza el `PUT` exacto de autoridad de ubicación; mantiene denegados los demás verbos.
- **`Registration.safePublicUrl`:** permite el slug FDM legible de cinco o más palabras; conserva el rechazo de segmentos opacos (paridad Web comprobada en #84).
- **`JdbcCatalogProjectionStore`:** acepta `reverify_publication` al reconstruir la proyección sin cambiar `registration` ni `sourceUrl` de catálogo v2.

La PR asociada incorpora el **SHA desplegado exacto** en la lista de compatibilidad
del BFF, solo junto con `EDITORIAL_REGISTRATION_ENABLED=enabled`. No cambia el
pin legado, el gate `EDITORIAL_TRUST_ENABLED`, los roles, la autorización del
origen, el fail-closed, el catálogo v1/v2 ni el default de las variables. Los
tests comprueban que sin opt-in, fuera de STAGING, con B1 deshabilitado o con
SHA distinto, el acceso sigue denegado.

**Antes de fusionar o activar**: revisión independiente de seguridad/contrato
del commit exacto, CI completa, comprobar los permisos IAM y el digest real del
servicio que responderá al BFF, comprobar que el deployment de Web corresponde
a la revisión aprobada, y obtener autorización operacional específica para
modificar las variables remotas. `EDITORIAL_ENGINE_REVIEWED_SHA` es un valor
configurado, **no** prueba criptográfica automática del binario remoto. Si el
Engine cambia de imagen, es obligatorio repetir la revisión. Nunca usar estos
ajustes para habilitar PROD.

Para el E2E real sigue siendo necesaria la confirmación humana del canal y
destino oficial del organizador, y autorización independiente para
CORRECT/APPROVE/PUBLISH/SUSPEND. Ni la nueva captura FDM EMAIL ni la presencia
de RPC v2 son autorización de publicación.

## Acceso libre explícito (Web #120 / Engine #436, V041)

Contrato revisado contra [Engine #442](https://github.com/salipeapps/sports-events-engine/pull/442)
(head inicial `20454e841c6a39559b3038baa37e36df56de573a`, head final
`b9d5b079574520e932998edd11b86d14db71b5bf`, integrado como `b86a58cae1ea1443d1eb4a54def2e3fd1a310c19`),
incluyendo el ADR multicanal y el contrato B1, idénticos entre ambas revisiones.
Coordinación: [Web #120](https://github.com/salipeapps/sports-events-web/issues/120) y
[piloto #54](https://github.com/salipeapps/sports-events-web/issues/54). No implica GO ni cierre del piloto.

- CORRECT: selección expresa del administrador; no hay destino y se borra la URI heredada.
  `correction.registrationUri: null`, `correction.registration: {"method":"OPEN_ACCESS","destination":null,"evidenceUrl":"https://example.org/activity","organizerPublished":true}`.
  La convocatoria oficial debe decir expresamente que no hace falta inscribirse; comprobarlo es una decisión
  humana, no un resultado de la validación sintáctica HTTPS. El precio, organizador, ubicación y horario se conservan.
  Un snapshot del Engine con confirmación falsa se puede inspeccionar como pendiente, nunca aprobar ni reenviar como
  CORRECT de acceso libre hasta confirmarlo. No se infiere de precio cero, ausencia de URI o de inscripción.
- APPROVE (reviewer/admin) y REVERIFY (admin): nueva confirmación expresa, `registrationVerified:true` y
  `verificationUrl` exactamente igual a `evidenceUrl`, sin normalizaciones. El Engine sigue siendo la autoridad de
  igualdad con el contenido vigente, ubicación, fecha, conflictos, versión/revisión, roles e idempotencia.
- Catálogo lista v2/v3 (ítems v2) y detalle v2:
  `registration: {"method":"OPEN_ACCESS","destination":null,"action":"NONE"}`. Texto «Acceso libre · Sin inscripción»,
  no CTA, acción ni métrica de inscripción. `sourceUrl` sigue siendo un enlace informativo independiente.
  V1 sigue WEB-only en Engine; la Web rechaza un objeto de inscripción v2 en un ítem v1. No hay fallback.
- Admin: enlace desde el inspector a una vista separada y de solo lectura de la publicación enlazada, detrás del
  gate existente `ADMIN_READ_MODE=SUPABASE_READ`, usando `admin_candidate_publication_v1` con JWT del usuario,
  no-store y proyección mínima. Admite `registration: {"method":"OPEN_ACCESS","url":null,"verified":true}`, sin
  contactos ni evidencia. Distingue candidato ausente, publicación inexistente y error de lectura; no usa la
  representación legacy de fixture ni confunde información del candidato con la publicación.

### Orden coordinado y QA (pendientes de autorizaciones separadas)

1. Revisiones independientes y CI completa Web. Engine #442 registró inicialmente 96 unitarias y ensayo aislado
   PG17.11; el head final corrigió únicamente EditorialCommandsIT y CI terminó en success
   ([ejecución 50771327409](https://github.com/salipeapps/sports-events-engine/actions/runs/50771327409)).
   Engine #442 ya está integrada por su propio hilo; eso no autoriza despliegue ni publicación aislada.
   Las pruebas Web offline utilizan fixtures etiquetados. El puente de contrato real se ejecuta tras obtener
   las respuestas PG17 sin transformar del Engine, no con datos de STAGING.
2. Antes de fusionar, coordinar ventana porque un push a develop de Web notifica al pipeline Engine y puede
   desplegar la Web. No modificar los gates ni los pines actuales para simular una revisión de un commit cuya
   imagen desplegada no se ha verificado. Revisar el SHA final de Engine, su imagen/digest y compatibilidad exacta, incorporar
   ese SHA a la allowlist B1 en una revisión explícita antes de habilitar los comandos frente a la nueva imagen;
   no usar el SHA de una PR como atestación del despliegue. Mantener H5 y Discovery de pago OFF.
3. Con GO M separado, seguir `docs/staging-v041-open-access-gate.md` del Engine: verificar inventario/ledger de V040,
   backup y hashes; atestación pre → operador (dry-run y aplicación única V041 opt-in) → observe → record.
   El operador ejecuta la SQL; no el agente ni Flyway automático. V041 solo cambia dos cuerpos, no hace backfill.
4. Tras registrar V041 y cerrar su gate, con GO de despliegue separado verificar las revisiones exactas de Web
   compatible y Engine y smoke de lectura anónima (v3 lista, v2 detalle, v1 excluye no WEB), Admin y Reviewer,
   denegaciones, no-store y ausencia de degradación silenciosa. No habilitar PROD; conservar los flags vigentes.
5. Con GO editorial separado, elegir actividad FUTURA, convocatoria oficial con mención expresa de acceso libre,
   ubicación comprobada y organizador. El ejemplo histórico Esports al Barri del 19/12/2026 ya no es elegible.
   CORRECT con URI nula; APPROVE por Reviewer con evidencia exacta; comprobar que no aparece hasta PUBLISH por Admin;
   probar REVERIFY por Admin y finalmente retirada con SUSPEND si se autoriza. Revisar ficha móvil y escritorio,
   mezcla de cinco canales, convocatoria informativa, precio desconocido independiente, ausencia de CTA y métricas
   de inscripción. Negativos: evidencia ausente/insegura, destino no nulo, acción distinta de NONE, evidencia distinta
   al aprobar, confirmación ausente, roles no autorizados, conflicto/revisión obsoleta. Validar explícitamente
   que v1 no muestra la actividad. No contar el piloto como aprobado hasta satisfacer #54.
6. Si hay incompatibilidad, detener escrituras y publicación; antes de volver a una Web anterior, suspender con
   autorización las actividades OPEN_ACCESS, comprobar su retirada y mantener V041 registrada. No clean/repair,
   no downgrade a v1, no cambios de grants ni migraciones históricas; seguir contingencia Engine.

Nada de lo anterior autoriza despliegue, SQL, jobs o publicación real por la PR Web.

### Revisión del pin de Engine para QA (22/12/2026; pendiente de revisión independiente)

- Engine desplegado: `c70e6f62fd5902e7fee7e79c8301f46fd5f44b57`, imagen
  `sha256:2280ca0cdaa5aecd7353c97e52fe20a91d542fbed6a69bab8075334237925dee`,
  revisión editorial `moumeet-editorial-staging-00069-jur` según el
  [despliegue 51000160394](https://github.com/salipeapps/sports-events-engine/actions/runs/51000160394).
  El plan registrado `stg-c70e6f62fd59-51000160394-1` pasó smoke y postverificación;
  V041 consta aplicada por el procedimiento del operador. No se ejecutó el Job de captura.
- La comparación exacta de `b86a58cae1ea1443d1eb4a54def2e3fd1a310c19` (integración #442)
  con el SHA desplegado cambia exclusivamente `deploy/staging/policy.json` y
  `scripts/deploy/test_v041_open_access_gate.py`; no cambia código funcional, SQL ni contratos.
  Se revisaron `EditorialController`, `EditorialApiConfiguration`, `JdbcEditorialCommands`,
  `Registration`, `JdbcCatalogProjectionStore`, V041 y los contratos ADR/B1 del SHA final:
  se conservan el endpoint B1, las precondiciones, autorización y recibos, y el quinto canal
  con destino nulo y proyección NONE; la lectura Admin no devuelve destino de inscripción.
- La propuesta incorpora solo ese SHA completo a la allowlist B1 multicanal. No altera pines
  históricos, roles ni condiciones de STAGING; no habilita H5 ni Discovery por sí misma.
  Las pruebas cubren opt-in, SHA truncado/distinto o SHA de integración no desplegado,
  PROD, B1 deshabilitado y Discovery smoke; se mantienen los formatos multicanal estrictos.
- Antes de fusionar, revisión independiente y CI; coordinar el despliegue automático de Web.
  Con GO específico, comprobar de nuevo ledger, revisión/digest y que no hubo cambios concurrentes,
  configurar el pin exacto `EDITORIAL_ENGINE_REVIEWED_SHA=c70e6f62fd5902e7fee7e79c8301f46fd5f44b57`
  exclusivamente en el proyecto Web STAGING y verificar el deployment resultante. Este pin es
  declarativo: mantener uno antiguo no certifica el runtime nuevo. No ejecutar comandos contra
  la imagen nueva con un pin desactualizado. No modificar otros gates, ni PROD, ni lanzar jobs.
- La revisión de compatibilidad y las pruebas offline no son el GO editorial; sigue pendiente
  la QA real con evidencia oficial de una actividad futura y las autorizaciones del paso 5.
