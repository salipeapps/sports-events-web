# Piloto E2E Valencia (#54): estado, matriz de aceptación y runbook

Estado al **16/12/2026, 08:35 Europe/Madrid**. Fuentes: la issue #54 y sus comentarios, las issues y PR enlazadas,
`develop` de Engine y Web, Admin STAGING (sesión admin, solo lectura) y la API pública anónima.
Este documento **no autoriza** ninguna operación: cada paso del §5 necesita su propio GO, y lo ejecuta el operador.

## 1. Versiones en STAGING

| Componente                      | Versión                                                                          | Evidencia                                           |
| ------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------- |
| Web `sports-events-web-staging` | `fab0aa4` (= `develop`)                                                          | Despliegue Vercel 16/12 07:22Z                      |
| Engine editorial                | `54dbd05` (= `develop`), revisión `00063-vog`                                    | Engine #432 y runs `STAGING deploy` 15–16/12        |
| Job `moumeet-capture-staging`   | Imagen `66e8f508` (último dato: preflight H5 del 04/12)                          | `docs/h5-346-fdm-acceptance-evidence-2026-12-04.md` |
| Flyway                          | V039 (#419)                                                                      | Engine #425                                         |
| Interruptor H5                  | `f/f/f/0`, FDM en `capture_only` (último dato: 04/12)                            | Engine #346                                         |
| Flags editoriales               | Mantenimiento, comandos de Discovery, consultas y solicitudes de ejecución en ON | Engine #383, #384, #385, #419                       |
| Proveedor Discovery (SerpAPI)   | Deshabilitado (`PROVIDER_DISABLED`)                                              | Engine #432                                         |
| Cloud Scheduler                 | Ninguno (captación y Discovery)                                                  | Engine #126 (10/12), #421 diferida a PROD           |
| Métricas públicas               | `PUBLIC_METRICS_MODE=log` desde el 05/12                                         | Web #98                                             |

El Job, el interruptor H5 y la ausencia de Scheduler son el último dato registrado; el preflight del §5.0 los confirma.

## 2. Inventario operativo (16/12, solo lectura)

- **Catálogo público:** `catalog_occurrences_v3` devuelve **0** ocurrencias a 7, 14 y 31 días
  (`npm run staging:pilot:coverage -- --execute`, 07:33Z). Portada 200 con vacío honesto, `noindex`, `robots.txt`
  `Disallow: /`. La ficha suspendida `2aa6cdd9-…` da 404.
- **Captación:** la situación detectada el 15/12 **sigue vigente**. Últimas ejecuciones: FDM 04/12 11:40; Momoyoga
  y Valencia Ciudad del Running (VCR) 26/11 20:00. **Ninguna captación en 12 días.** 39 ejecuciones en total.
- **Fuentes:** 51 registradas; 4 activas: FDM (`30 */6 * * *`, solo captación), Momoyoga (`0 */6 * * *`, solo
  captación), VCR (`15 7 * * *`, revisión humana) y Yoga con Rocío (**sin configuración de captura**). Las 47
  restantes están pendientes y sin ninguna ejecución. Las frecuencias son declarativas: no hay Scheduler.
- **Publicaciones:** 2 en estado `published`, ninguna visible:
  - Pas Ras al Port de València 2026 (13/12): ya celebrada.
  - 10K València Ibercaja (10/01/2027): verificación caducada el 05/12 10:16Z (H5 en OFF).
- **Suspendidas:** 4 (Carrera per la Solidaritat, València contra el Càncer, Yoga y cuencos tibetanos, Clínic Lola
  Riera). **Canceladas:** 0.
- **Cola:** 118 candidatas, 12 en revisión (9 bloqueadas, 1 en revisión, 2 aprobadas), 61 conflictos. La gran
  mayoría son del dataset de octubre (ya pasadas).
- **Candidatas futuras** (todas de las 3 fuentes conocidas):

| Fecha    | Actividad                                               | Fuente | Organizador     |
| -------- | ------------------------------------------------------- | ------ | --------------- |
| 19/12    | Esports al Barri 2026 – Patraix                         | FDM    | FDM             |
| 27/12    | II San Silvestre CVN Carpesa                            | FDM    | sin organizador |
| 30/12    | San Silvestre València El Corte Inglés 2026             | FDM    | FDM             |
| 10/01    | 10K Valencia Ibercaja (duplicado de la publicación FDM) | VCR    | sin organizador |
| 23–28/01 | Marxa en Ruta, Clàssica CV 1969, Meeting Maratón        | FDM    | sin organizador |

Sin yoga, fitness ni excursiones futuras: Momoyoga no se capta desde el 26/11.

- **Mantenimiento:** la única `REQUERY` real (12/12) apunta a un candidato de **Yoga con Rocío**, fuente sin
  configuración de captura y con un evento del 31/10. El recibo dijo `jobState=ACTIVE`, pero **ninguna captación
  podrá atenderla** (ver G1). No hay ningún `REPROCESS` con consumidor.
- **Runtime editorial:** disponible; inspector, panel de mantenimiento y lecturas B1/B2 verificados el 16/12 (#112,
  #114).

## 3. Matriz de aceptación

Leyenda: **C** cumplido · **CL** cumplido con límites · **P** pendiente · **B** bloqueante para el piloto ·
**D** diferible a PROD.

| Requisito #54                                                                       | Estado | Evidencia                                                                                                                                                         | Entorno           | Qué falta                                                                                      | Tipo                |
| ----------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------- | ------------------- |
| Admin lee de Supabase, sin Cloud Run reader ni fixtures remotos                     | C      | Web #55 (07/12), Engine #382/#383 (12/12)                                                                                                                         | STAGING           | Retirada remota del legacy: Engine #126 (toma formal 19/12)                                    | D                   |
| Permisos admin/reviewer y revocación                                                | CL     | Lectura: admin, reviewer, no miembro y revocado denegados (#55, 07/12); reviewer en B1/B2 (#382/#383); comandos: tests (`EditorialMaintenanceSecurityTest`, #384) | STAGING + offline | Sesión revocada **durante** un comando editorial en navegador; reviewer en el inspector (#112) | B (prueba corta)    |
| Candidato no revisado jamás visible                                                 | C      | #122; hoy 128 pendientes y 0 públicas                                                                                                                             | STAGING           | Repetir con inventario                                                                         | —                   |
| Editorial auditado (APPROVE/PUBLISH/SUSPEND)                                        | C      | QA navegador 07/11 (recibos en #54)                                                                                                                               | STAGING           | —                                                                                              | —                   |
| Política automática selectiva auditada                                              | CL     | Engine #346: FDM publica y reverifica (04/12)                                                                                                                     | STAGING           | Solo FDM; H5 en OFF                                                                            | —                   |
| 3 fuentes / 2 ciclos / sin duplicados                                               | CL     | Engine #124 (28/10), #346 (FDM, 04/12)                                                                                                                            | STAGING           | **Repetir cerca del lanzamiento**: Momoyoga y VCR sin captar desde el 26/11                    | B                   |
| Cambios y cancelaciones detectados                                                  | CL     | Cancelación Momoyoga (#124); cambios FDM (#124, #346)                                                                                                             | STAGING           | Cancelación FDM real no acreditada (no se fabrica)                                             | —                   |
| Duplicados entre fuentes                                                            | P      | VCR y FDM generan candidatos del mismo evento (Bimbo, Mini Maratón, 10K, Pas Ras)                                                                                 | STAGING           | Confirmar que la revisión impide publicar dos veces el mismo evento                            | B                   |
| Reverificación                                                                      | CL     | H5 ciclo 2 (04/12); REVERIFY humano existe (V023, inspector Web)                                                                                                  | STAGING           | REVERIFY humano desde la Web sin evidencia en #54                                              | B                   |
| Suspensión y retirada                                                               | C      | 07/11: SUSPEND → 404, fuera del listado y del sitemap                                                                                                             | STAGING           | —                                                                                              | —                   |
| Umbral 20 / 4 / 3 en 14 días                                                        | **P**  | Sonda 16/12: **0 / 0 / 0**                                                                                                                                        | STAGING           | Inventario real. Si no se alcanza, declarar menor cobertura (decisión del responsable)         | B                   |
| Visitante yoga/fitness y excursión, móvil/escritorio, filtro, CTA HTTPS, sin plazas | CL     | Running 07/11 (v1)                                                                                                                                                | STAGING           | Yoga/fitness y excursión **nunca publicados**; contrato v3 en navegador con inventario         | B                   |
| ES/EN, SEO                                                                          | C      | Web #53 (cerrada 05/12)                                                                                                                                           | STAGING           | Indexación real tras dominio                                                                   | D                   |
| Métricas públicas                                                                   | P      | Modo `log` (Web #98)                                                                                                                                              | STAGING           | `detail_view`, `outbound_click`, `catalog_view` con una ficha real                             | B                   |
| E2E y seguridad                                                                     | CL     | CI verde; QA #112/#114                                                                                                                                            | offline + STAGING | Revocación en comando (fila 2)                                                                 | B                   |
| Costes y observabilidad                                                             | P      | Admin B2 (ejecuciones); SerpAPI apagado                                                                                                                           | STAGING           | Hoja de costes del piloto; horas editoriales                                                   | B (registro manual) |
| Rollback independiente                                                              | CL     | `PUBLIC_CATALOG_MODE=disabled`, `ADMIN_READ_MODE`, `disable` H5                                                                                                   | STAGING           | Restauración de backup: Engine #208                                                            | D                   |
| Aprobación de despliegue y dominio                                                  | P      | —                                                                                                                                                                 | —                 | Registro del GO                                                                                | D                   |
| Medición de 4 semanas                                                               | P      | —                                                                                                                                                                 | —                 | Solo tras el GO                                                                                | D                   |

## 4. Trabajo realmente pendiente (priorizado)

1. **Recuperar inventario vigente** con captaciones controladas de FDM, Momoyoga y VCR (§5.1–5.3).
2. **Validar el mantenimiento** con una `REQUERY` sobre un candidato FDM futuro, atendida por la captación siguiente
   (§5.1).
3. **Revisión editorial y publicación** de las candidatas elegibles, con fuentes oficiales comprobadas (§5.5).
4. **Visitante y métricas** con una ficha real: yoga/fitness si Momoyoga aporta clases; Web #98 (§5.6).
5. **Segundo ciclo** de captación y reverificación (§5.7).
6. **Decisiones del responsable** (§6): sostenibilidad sin Scheduler, cobertura frente a 20/4/3 y duplicados entre
   fuentes.
7. Pruebas cortas pendientes: sesión revocada durante un comando editorial y reviewer en el inspector.

## 5. Runbook (STAGING, cada paso con su GO; lo ejecuta el operador)

Reglas comunes: una ejecución por GO; no relanzar si falla; Scheduler, Job, variables e IAM sin cambios; H5 en OFF
salvo en §5.7 opción B; no PROD. Si algo no coincide: **STOP**.

### 5.0 Preflight (solo lectura)

```bash
gcloud run jobs describe moumeet-capture-staging --project=moumeet-staging --region=europe-west9
gcloud run jobs executions list --job=moumeet-capture-staging --project=moumeet-staging --region=europe-west9 --limit=3
gcloud scheduler jobs list --project=moumeet-staging --location=europe-west9
```

Esperado: etiqueta `commit-sha` `54dbd05…` (o la de un despliegue posterior revisado), sin `args`, ninguna ejecución en curso, ningún Scheduler. Con `MIGRATOR` como en la
quinta ventana FDM: `scripts/check-h5-fdm-eligibility.sql` con `control` en `f/f/f/0`, y
`npm run staging:pilot:coverage -- --execute` como línea base.

### 5.1 Mantenimiento + captación FDM (GO A y GO B)

**GO A · REQUERY:** desde `/admin/editorial/{id}` de **Esports al Barri 2026 – Patraix** (o San Silvestre València),
«Reconsultar la fuente» con motivo `#54 validación mantenimiento`. Anotar `commandKey`, `observedAt` y `jobState`
(esperado `ACTIVE`, `QUEUED`).

**GO B · Captación FDM** (solo captación; el publicador queda apagado por argumento y por la base):

```bash
gcloud run jobs execute moumeet-capture-staging --project=moumeet-staging --region=europe-west9 --wait \
  --args=--spring.profiles.active=staging,--app.capture.enabled=true,--app.capture.source-id=e37b522f-9d13-30e2-99ec-bffd47f2b228,--app.capture.trust.enabled=true,--app.due-capture.enabled=false,--app.source-control.enabled=false,--app.valencia-bootstrap.enabled=false,--app.due-discovery.enabled=false,--app.h5.fdm-publication.enabled=false,--spring.flyway.enabled=false,--spring.jpa.hibernate.ddl-auto=none,--spring.sql.init.mode=never
```

| Comprobación                    | Esperado                                                                                          | STOP                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Resumen `Manual source capture` | `SUCCEEDED`, `failed=0`, sin `CAPTURE_TRUST_UNAVAILABLE`                                          | Otro estado (`PARTIAL` se analiza antes de nada) |
| `/admin/runs`                   | Una ejecución FDM nueva                                                                           | Más de una                                       |
| Publicaciones                   | Ninguna nueva; sonda de cobertura igual a la línea base                                           | Cualquier publicación                            |
| REQUERY de GO A                 | El candidato tiene una observación posterior a `observedAt`: la solicitud deja de estar pendiente | Sigue pendiente con observación nueva            |

Impacto: refresca y puede crear candidatos FDM. Sin efecto público. Rollback: no aplica (no publica); un candidato
erróneo se rechaza desde Admin.

### 5.2 Captación Momoyoga (GO C)

Mismo comando con `--app.capture.source-id=5dd1232e-4503-3281-a68e-6b892c5b1512` y
`--app.capture.trust.enabled=false`. La confianza es global y `momoyoga.com` es un host de terceros pendiente de
revisión (`docs/staging-fdm-capture-trust-gate.md` §3): sin confianza, los candidatos quedan para revisión humana.
Esperado: `SUCCEEDED`, clases de yoga futuras como candidatas, cero publicaciones.

### 5.3 Captación VCR (GO D)

Mismo comando con `--app.capture.source-id=e4debd76-0da9-22b6-6bcd-bbc5d2d1716a` y `--app.capture.trust.enabled=false`.
Esperado: `SUCCEEDED`, cero publicaciones. Sus candidatos duplican eventos FDM: no se publican sin resolver §6.3.

### 5.4 Verificación (solo lectura, sin GO)

Admin: Ejecuciones, Candidatos y Actividades. Sonda de cobertura (sigue en 0: la captación no publica). Recuento de
candidatas futuras por fuente, organizador y categoría.

### 5.5 Revisión y publicación (GO E, por actividad)

Por cada candidata futura: comprobar en solo lectura la convocatoria oficial (fecha, hora, lugar, inscripción,
organizador) y presentar la lista. Con GO, desde el inspector: `CORRECT` si hace falta, `APPROVE` y `PUBLISH` como
admin. Sin relajar ninguna regla de evidencia, organizador o URL. Rollback: `SUSPEND` desde el inspector.
La verificación humana vence a las 24 h: planificar §5.7 el mismo día o el siguiente.

### 5.6 Visitante y métricas (GO F)

Con al menos una ficha visible: plan §6 del comentario del 07/11 (móvil 390 y escritorio 1440, filtros v3, CTA HTTPS,
sin «Reservar» ni plazas, 404 tras SUSPEND) y Web #98: abrir la ficha, seguir el enlace del organizador y revisar en
Vercel Logs las líneas `MOUMEET_PUBLIC_` (`catalog_view`, `detail_view`, `outbound_click`) sin PII, tokens ni query
sensible.

### 5.7 Segundo ciclo y reverificación (GO G)

- **Opción A (humana):** repetir §5.1-B, §5.2 y §5.3 al día siguiente y `REVERIFY` desde el inspector de cada
  publicación vigente. Comprobar `verifiedUntil` renovado por la API, sin publicaciones nuevas ni duplicados.
- **Opción B (H5 solo FDM):** runbook `docs/staging-h5-fdm-activation.md` (GO 3 → ciclo → `disable`). Reverifica las
  publicaciones FDM automáticas; no las humanas.

## 6. Decisiones del responsable

1. **Sostenibilidad.** Sin Scheduler de captación y con 24 h de vigencia, el catálogo se vacía al día siguiente de
   cada publicación. Opciones: operación diaria manual durante el piloto (A), H5 FDM en ON con capturas diarias (B) o un
   Scheduler de captación de fuentes conocidas en STAGING (infraestructura nueva). El Scheduler requiere validar antes
   los derechos de reutilización de las fuentes (`docs/recurring-capture-engine.md`, aviso de cumplimiento). Es
   distinto de Engine #421, el programador de Discovery.
2. **Cobertura.** Con FDM, Momoyoga y VCR, el máximo realista en 14 días (vacaciones de Navidad incluidas) queda lejos
   de 20/4/3. No se reduce el umbral: o se amplían las fuentes captables o se comunica un piloto de menor cobertura.
3. **Duplicados entre fuentes.** VCR repite eventos FDM. Decidir si VCR se usa solo como señal o si se publica desde
   ella con resolución de duplicados.

## 7. Carencias detectadas (fuera del alcance de #54)

- **G1 · Engine** (salipeapps/sports-events-engine#434)**:** `REQUERY` responde `jobState=ACTIVE` para una fuente activa **sin configuración de captura**. La
  solicitud nunca se atenderá. Propuesta: un estado propio (p. ej. `NOT_CAPTURABLE`) o rechazo, y su reflejo en Web.
- **G2 · Web + Engine** (#116)**:** Admin no distingue una publicación vigente de una con verificación caducada o ya celebrada
  (2 «Publicadas» frente a 0 visibles). Hace falta `verifiedUntil` en la lectura B1.
- **G3 · Operación** (salipeapps/sports-events-engine#435)**:** Scheduler de captación de fuentes conocidas y validación de derechos (decisión §6.1).
- **G4 · Engine** (salipeapps/sports-events-engine#436)**:** `APPROVE` exige inscripción con evidencia (`registration().orElseThrow()`). Una actividad abierta
  sin inscripción (Esports al Barri, run clubs gratuitos) no puede publicarse. Propuesta: modo «acceso libre» con su
  propia evidencia.
- **G5 · Engine + Web + BD** (salipeapps/sports-events-engine#437)**:** `Registration.safePublicUrl` rechaza cualquier URL con 7 o más dígitos. `requirePublishable`
  la aplica también a la **URL canónica** del candidato, que ningún comando editorial cambia. Toda lección de Momoyoga
  (`/lesson/<id numérico>/…`) es, por tanto, impublicable. Propuesta: distinguir identificadores de ruta de teléfonos
  o tokens con una lista de patrones por host revisada, sin relajar la regla general.

## 8. Registro de ejecuciones

| Fecha      | Paso                                          | Resultado                                                                                                                                                                                                                                   | Evidencia                 |
| ---------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 16/12/2026 | §5.0 preflight                                | PASS; Job en `54dbd05` (no `66e8f508`): sin cambios de captación entre ambas                                                                                                                                                                | #54, comentario del 16/12 |
| 16/12/2026 | §5.1 GO A, REQUERY sobre Patraix `7a62ff7c-…` | `QUEUED`, `jobState=ACTIVE`                                                                                                                                                                                                                 | `commandKey` `3be36f07-…` |
| 16/12/2026 | §5.1 GO B, captación FDM `lftgs`              | `SUCCEEDED`, 16 capturados, 7 creados, 0 fallidos, 0 publicaciones                                                                                                                                                                          | ejecución `722a61cb-…`    |
| 16/12/2026 | Mantenimiento                                 | REQUERY atendida: observación 04/12 10:40Z → 16/12 07:44Z                                                                                                                                                                                   | inspector Admin           |
| 16/12/2026 | §5.2 GO C, captación Momoyoga `q4xvx`         | `SUCCEEDED`, 1 capturada, 1 creada (Vinyasa 16/12 18:30, sin organizador), 0 publicaciones. El adaptador solo ve la próxima clase                                                                                                           | ejecución `900fb484-…`    |
| 16/12/2026 | §5.3 GO D, captación VCR `kr2vt`              | `SUCCEEDED`, 3 capturados, 2 creados, 0 publicaciones. Los 3 duplican eventos FDM; el 10K difiere en la hora (09:30 frente a 08:15)                                                                                                         | ejecución `dfac0c09-…`    |
| 16/12/2026 | GO E, Vinyasa Yoga `02753645-…`               | CORRECT organizador (`bf0516a8-…`), CORRECT inscripción con la agenda `flowwithgiulia/schedule`, VERIFY ubicación: v4 `in_review`. `APPROVE` rechazado (`CONFLICT`): URL canónica de la lección incumple `safePublicUrl` (G5). Nada público | inspector Admin           |
