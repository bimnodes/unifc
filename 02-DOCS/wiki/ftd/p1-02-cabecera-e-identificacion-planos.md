---
title: "P1-02 — Cabecera FILE_NAME válida e Identification estable en planos"
status: shipped
created: 2026-11-18
author: bimnodes
branch: feat/p1-02-cabecera-e-identificacion-planos
---

# P1-02 — Cabecera FILE_NAME válida e Identification estable en planos

## Intent
Corregir dos hallazgos del informe P0 v0.2 que P1-01 dejó diagnosticados: D4 (la cabecera `FILE_NAME` escribía `$` en `authorization`, que IFC4 exige como texto) y D5 (un plano solo se identificaba por el número STEP de su `IfcDocumentReference`, que cambia si otra herramienta renumera el archivo).

## Scope
- `src/newProject/generateProjectIfc.ts`:
  - `FILE_NAME` escribe `authorization` = `''`.
  - Las referencias de **planos nuevos** (adjunto de planta con colocación) llevan en `Identification` un identificador de 22 caracteres con forma de GlobalId. Los adjuntos sin plano y los modelos vinculados siguen con `$`.
- `src/projectSetup/ifcPlans.ts`: `PlanRef` gana `identification` (`''` en archivos antiguos). El `id` (número STEP) se mantiene sin cambios: los archivos y la interfaz lo siguen usando.
- Pruebas (`ifcIdentity.test.ts`, `ifcIdentityFixture.ts`): las dos pruebas de diagnóstico de P1-01 se sustituyen por cuatro de P1-02 y una de compatibilidad (`preP102` reproduce el formato anterior). 14 pruebas en total: 11 pasan, 3 `todo` sin cuerpo.

## Compatibilidad
Los archivos anteriores se leen igual: mismos planos, página, escala y offset, mismos documentos y mismo GlobalId de proyecto; `identification` queda `''`. Guardar posiciones sobre ellos funciona. **No se migra ningún archivo antiguo**: no se le añade Identification (eso no es P1-02).

## Non-Goals
Corregir el writer del catálogo (P1-05), usar `identification` para localizar planos en vez del número STEP, migrar archivos antiguos, tocar Cloudflare o el diseño.

## Tasks
- [x] Cabecera `FILE_NAME` válida
- [x] `Identification` en planos nuevos y lectura en `PlanRef`
- [x] Pruebas de diagnóstico actualizadas y prueba de compatibilidad
- [x] `tsc -b`, lint (0 errores, avisos que ya existían), `npm test` (312: 309 OK, 3 todo, 0 fallos), build
- [x] E2E del recorrido de proyecto nuevo (`--phase all`, Chromium): OK, `exit=0`
- [x] Validación independiente con IfcOpenShell: el IFC nuevo tiene 0 errores de esquema; el antiguo, 1 (la cabecera)
- [x] Revisión y merge por la persona responsable

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-02-cabecera-identificacion/`: `tsc`, `lint`, `test`, `build` (todos `exit=0`), `ifcopenshell.txt` y los dos IFC validados (`nuevo_p1-02.ifc`, `antiguo_pre-p1-02.ifc`). `e2e-journey.txt` (recorrido completo, `exit=0`).

## Next step
P1-03 según el plan del informe P0 v0.2. Cuando P1-05 corrija el writer, borrar las pruebas «DEFECTO CONOCIDO» y quitar el `todo` de las de «OBJETIVO».

## Resultado
Fusionado en `main` (PR #78); rama borrada.
