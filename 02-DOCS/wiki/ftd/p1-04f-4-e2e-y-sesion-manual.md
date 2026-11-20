---
title: "P1-04f-4 — E2E del flujo versionado, regresión y sesión manual"
status: in-progress
created: 2026-11-20
author: bimnodes
branch: feat/p1-04f-4-e2e-and-manual
---

# P1-04f-4 — E2E, regresión y sesión manual

## Intent
Cerrar P1-04f con las pruebas de navegador pendientes y la preparación de la sesión manual (plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04f_Plan_Interfaz_v0.1.md` v0.3, §§7.1–7.4, D30, §9). **No cambia el código de producción** (el único cambio de código es la corrección acotada de H1 en la zona experimental).

## Scope
- `scripts/e2e/versioned-folder.mjs`: 12 escenarios en navegador real (Chromium) con OPFS como carpeta, selector simulado y una capa de control (permiso `prompt`/`denied`, corte de acceso, escritura retenida) sobre los manejadores reales.
- Evidencias: `02-DOCS/wiki/sdd/evidence/p1-04f-4/` (E2E ×3 idiomas, puerta en 3 navegadores, F02/F14, tsc, lint, tests, builds y control positivo).
- Guía para la sesión manual (`GUIA-SESION-MANUAL.md`) y tabla de resultados (`RESULTADOS-SESION-MANUAL.md`, todo «NO EJECUTADO»).
- **Sin cambios:** `folderBinding.ts`, `migration.ts`, el almacén, los escritores IFC, `composeIfc.ts`, Cloudflare, PR #95, E4. **Cambia** (H1) solo la zona experimental: `versions.ts`, `messages.ts`, `VersionedFolderCard.tsx` y los textos.

## Tasks
- [x] `versioned-folder.mjs`: permisos, migración, adopción, `advanced-by-other`, `unknown`, reintentos, cierre de pestaña, IndexedDB ausente, sección
- [x] F12 (3 navegadores), F14 (bytes de «Guardar IFC» idénticos), aislamiento de producción verificado una vez
- [x] tsc, lint (17 advertencias = `main`), 949/952 pruebas, builds y `check:dist`
- [x] Guía M-F1…M-F9 y plantilla de resultados
- [ ] **Sesión manual real (D30), por una persona** — en curso: M-F1 y M-F2 PASS; M-F3 FAIL en la 1.ª ejecución (incidencia I-1, corregida), a repetir; M-F4…M-F9 pendientes
- [x] I-1 corregida: al montar la tarjeta se recupera sola el vínculo registrado (`binding.open`, una vez por sesión y proyecto, tras la sonda de durabilidad, sin selector ni petición de permiso fuera de un gesto)
- [x] H1 corregido de forma acotada (decisión del auditor): «Terminar el guardado interrumpido con los mismos datos» solo con prueba de propiedad; límite L1 documentado (pestaña cerrada)
- [ ] Decisión pendiente sobre L1 (recuperar tras cerrar o recargar exige `repair` de P1-04d o ampliar el controlador; no implementado)
- [ ] Auditoría y fusión solo con autorización expresa

## H1 — corregido de forma acotada
Un guardado interrumpido tras escribir el commit y antes de publicar HEAD dejaba la tarjeta sin salida. Ahora, con los bytes exactos aún en la pestaña, la comprobación puede demostrar que el commit pendiente es el propio (`finishable`, distinto de `not-published`) y la tarjeta ofrece «Terminar el guardado interrumpido con los mismos datos»: mismos bytes, sin recomponer, con todas las revalidaciones y solo éxito tras `ok` del controlador. Cambios en `versions.ts`, `messages.ts`, `VersionedFolderCard.tsx` y textos; **nada** en `folderBinding.ts`, el almacén, `migration.ts` ni los escritores. Si el navegador ya perdió los bytes (cierre o recarga) no se reconstruye nada: límite L1, detalle y tabla en `evidence/p1-04f-4/README.md`.

## I-1 — incidencia de la sesión manual (M-F3)
Al reabrir un proyecto ya vinculado la tarjeta mostraba `idle` porque nada llamaba a `binding.open()` al montar. Corregido solo en `versions.ts` (zona experimental) con regresión de integración y E2E; sin tocar `folderBinding.ts`, el almacén ni los escritores. Las pruebas previas lo ocultaban (llamaban a `open` a mano o volvían a elegir carpeta). Detalle y límites en `evidence/p1-04f-4/README.md`: la reapertura automática es simulada y **M-F3 debe repetirse en Chrome**.

## I-2 — `queryPermission` no responde en Chrome real (M-F3 repetida)
Tras I-1, en Chrome real `binding.open()` se quedaba en `dir.queryPermission({mode:'readwrite'})` del handle persistido, que no responde (3 comprobaciones manuales). La causa interna de Chrome es desconocida. Salida segura solo en la zona experimental: tras un plazo (solo visual) la tarjeta dice que el navegador no responde, no permite guardar y ofrece «Reconectar» y «Elegir otra carpeta»; cada uno libera el controlador con su API pública (`switchProject`) antes de actuar y conserva el gesto; las respuestas tardías quedan `stale`. Pruebas de integración y E2E S12 con promesas que nunca se resuelven (simulado). **M-F3 debe repetirse en Chrome real.** Hallazgo corregido (I-2b, con autorización expresa): una operación invalidada ya no puede asignar `entry.record`, `entry.dir` ni `entry.decision` (guardas `alive` en `open` y `verify` de `folderBinding.ts`, con pruebas negativas). Detalle en `evidence/p1-04f-4/README.md`.

## I-2c — `isSameEntry` del handle persistido no responde (M-F3 repetida)
Tras I-2b, en Chrome real `isSameEntry(registrado, seleccionado)` no respondía al elegir de nuevo la misma carpeta y la tarjeta quedaba en `working` sin salida. Corrección autorizada: plazo de 5 s para `sameEntry` (`bindingPolicy.ts`/`folderBinding.ts`); sin respuesta = «identidad no comprobable» (`comparable:false`), nunca «misma» ni «distinta»: decisión humana explícita, línea base no heredada, `bindingHolds` conservador, verificación de manifiesto/cadena/HEAD antes de guardar. Pruebas negativas, mutaciones y E2E S13 (simulado). **M-F3 debe repetirse en Chrome real.** Límite: `choose()` no se libera de forma genérica ante otras esperas. Detalle en `evidence/p1-04f-4/README.md`.

## Non-Goals
Benchmarks, pruebas de estrés, lista de versiones/restaurar (E4), concurrencia real entre navegadores, activar la función en producción.

## Next step
Una persona ejecuta la sesión manual con la guía; con sus resultados (y la decisión sobre L1) se cierra P1-04f-4. **No está validada hasta entonces.**
