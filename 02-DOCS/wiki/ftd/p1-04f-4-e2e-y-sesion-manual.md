---
title: "P1-04f-4 — E2E del flujo versionado, regresión y sesión manual"
status: in-progress
created: 2026-11-20
author: bimnodes
branch: feat/p1-04f-4-e2e-and-manual
---

# P1-04f-4 — E2E, regresión y sesión manual

## Intent
Cerrar P1-04f con las pruebas de navegador pendientes y la preparación de la sesión manual (plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04f_Plan_Interfaz_v0.1.md` v0.3, §§7.1–7.4, D30, §9). **No cambia la funcionalidad ni el código de producción.**

## Scope
- `scripts/e2e/versioned-folder.mjs`: 12 escenarios en navegador real (Chromium) con OPFS como carpeta, selector simulado y una capa de control (permiso `prompt`/`denied`, corte de acceso, escritura retenida) sobre los manejadores reales.
- Evidencias: `02-DOCS/wiki/sdd/evidence/p1-04f-4/` (E2E ×3 idiomas, puerta en 3 navegadores, F02/F14, tsc, lint, tests, builds y control positivo).
- Guía para la sesión manual (`GUIA-SESION-MANUAL.md`) y tabla de resultados (`RESULTADOS-SESION-MANUAL.md`, todo «NO EJECUTADO»).
- **Sin cambios:** `folderBinding.ts`, `migration.ts`, el almacén, los escritores IFC, `composeIfc.ts`, la zona experimental, Cloudflare, PR #95, E4.

## Tasks
- [x] `versioned-folder.mjs`: permisos, migración, adopción, `advanced-by-other`, `unknown`, reintentos, cierre de pestaña, IndexedDB ausente, sección
- [x] F12 (3 navegadores), F14 (bytes de «Guardar IFC» idénticos), aislamiento de producción verificado una vez
- [x] tsc, lint (17 advertencias = `main`), 949/952 pruebas, builds y `check:dist`
- [x] Guía M-F1…M-F9 y plantilla de resultados
- [ ] **Sesión manual real (D30), por una persona** — pendiente
- [ ] Decisión sobre el hallazgo H1 (guardado interrumpido antes de HEAD)
- [ ] Auditoría y fusión solo con autorización expresa

## Hallazgo H1
Un guardado interrumpido antes de publicar HEAD deja la tarjeta sin salida (sin «Reintentar con los mismos datos»; los bytes nuevos los rechaza el controlador), aunque el controlador sí lo completa con los mismos bytes. Detalle y opciones en `evidence/p1-04f-4/README.md`. No se corrige en este PR.

## Non-Goals
Benchmarks, pruebas de estrés, lista de versiones/restaurar (E4), concurrencia real entre navegadores, activar la función en producción.

## Next step
Una persona ejecuta la sesión manual con la guía; con sus resultados (y la decisión de H1) se cierra P1-04f-4. **No está validada hasta entonces.**
