---
title: "P1-01 — Pruebas de regresión y diagnóstico de la identidad IFC"
status: in-review
created: 2026-11-18
author: bimnodes
branch: test/p1-01-identidad-ifc
---

# P1-01 — Pruebas de regresión y diagnóstico de la identidad IFC

## Intent
Dejar fijado en el sistema de tests habitual lo que hoy conserva y lo que pierde UniFC al reescribir el catálogo HLSK de un IFC, antes de corregirlo (P1-05). Origen: informe P0 v0.2 (`02-DOCS/wiki/sdd/p0-unifc/`), hallazgos D1-D5.

## Scope
Solo pruebas. **No se toca ningún código de producción.**
- `src/projectSetup/ifcIdentityFixture.ts`: proyecto ficticio generado con `generateProjectIfc`, PRNG con semilla (GlobalId reproducibles) e inventario de identidades. Solo lo importa el test.
- `src/projectSetup/ifcIdentity.test.ts`: 11 pruebas en 3 grupos:
  - **CONSERVA / DIAGNÓSTICO (5):** GlobalId de proyecto, plantas, actores, planos y documentos tras el writer; plano (página, escala, offset) tras 5 ciclos guardar+reabrir; id de plano = número STEP; cabecera `FILE_NAME` sin `authorization`.
  - **DEFECTO CONOCIDO D1-D3 (3):** el mismo catálogo regenera los 17 GlobalId de grupos y las 10 relaciones; una relación externa a un grupo se borra; una referencia externa a un grupo eliminado queda colgante. **Pasan mientras el defecto exista**, para no romper la integración continua.
  - **OBJETIVO P1-05 (3, `todo`):** el comportamiento deseado. Se ejecutan, no hacen fallar nada.

## Non-Goals
Corregir el writer, el id de plano o la cabecera (P1-02 y P1-05); Hub, carpetas, blobs.

## Tasks
- [x] Fixture y tests
- [x] `tsc -b`, lint (0 errores, 13 avisos que ya existían), `npm test` (309: 306 OK, 3 todo, 0 fallos), build, E2E recorrido (25 OK) y `pdf-snap`
- [x] Evidencias en `02-DOCS/wiki/sdd/evidence/p1-01-identidad-ifc/`
- [ ] Revisión y merge por la persona responsable

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-01-identidad-ifc/` (tsc, lint, test, build, e2e-journey, e2e-pdfsnap; todos con `exit=0`).

## Next step
P1-02: cabecera `FILE_NAME` válida (D4) e `Identification` estable en planos nuevos (D5). Cuando P1-05 corrija el writer, borrar las pruebas «DEFECTO CONOCIDO» y quitar el `todo` de las de «OBJETIVO».
