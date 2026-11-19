---
title: "P1-04f-1b — Guardados IFC sucesivos sin pérdida"
status: in-review
created: 2026-11-19
author: bimnodes
branch: feat/p1-04f-1b-successive-saves
---

# P1-04f-1b — Guardados IFC sucesivos sin pérdida

## Intent
Corregir un defecto **de producción** descubierto en P1-04f-1: el segundo guardado IFC de una misma sesión perdía el catálogo, las unidades, las vistas o la colocación de planos ya guardados si no se volvían a tocar, porque el editor componía cada archivo desde los bytes de origen más los grupos cambiados desde el último guardado, y tras guardar reiniciaba esa referencia sin actualizar el origen. Debe estar implementado y validado **antes** de que P1-04f-3 guarde versiones IFC reales.

PR de la implementación: **#94** (`feat/p1-04f-1b-successive-saves`).

## Plan y autorización
Plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04f-1b_Plan_Guardados_Sucesivos_v0.1.md` (contenido v0.5), aprobado y fusionado en el PR #93 (merge `5a7d137`). Implementación autorizada por separado; **fusión no autorizada** hasta la auditoría independiente. El presupuesto absoluto de rendimiento (D37) **no está aprobado**.

## Scope
Alternativa A del plan (rebasar el origen con lo escrito tras un guardado confirmado) con las obligaciones P1-P11, las invariantes I1-I9 y las decisiones D36-D49: `src/saveCoordinator.ts` (nuevo), `src/projectSetup/saveSession.ts` (nuevo, puro), `src/IFCViewer.tsx`, `src/App.tsx`, `src/fileAccess.ts`, `src/locales/{de,en,es}.json`, pruebas y evidencias nuevas. `composeIfcBytes()` y el algoritmo de GlobalId **no** cambian.

## Non-Goals
La alternativa B; un writer que preserve GlobalId (P1-05); P1-04f-2/3/4; Cloudflare; D27 (abierta e independiente); la relectura de archivos tras guardar (D45, no añadida).

## Tasks
- [x] Plan v0.5 aprobado y fusionado (PR #93)
- [x] Commit 1: S01-S05, S08 y S10 **en rojo** contra `main` (0/11), evidencia en `evidence/p1-04f-1b/red/`
- [x] Commit 2: corrección (rebase del origen, dos líneas base, adopción condicionada, coordinador por destino, puerta de sesión, textos DE/EN/ES)
- [x] Commits 3-4: dos ajustes hallados al ejecutar los E2E (la copia descargada no borra el bloqueo; fecha de manejador confirmada con una segunda lectura)
- [x] Pruebas: 34 nuevas (`npm test`: 889, 886 pasan, 3 `todo` preexistentes); E2E `successive-saves.mjs` 32/32; oráculo S32; mediciones
- [x] Batería: `tsc`, `lint` (mismas 13 advertencias que `main`), `build`, `check:dist`, E2E existentes (recorrido en/de/es, P1-03, P1-04e, `pdf-snap`)
- [x] Primer guardado byte a byte idéntico a f-1 (`97ccf567…`)
- [ ] Auditoría independiente
- [ ] Aprobación del presupuesto absoluto de rendimiento (D37) tras ver las mediciones
- [ ] Confirmación del auditor sobre la interpretación del reintento tras un fallo de `write()` y los puntos no ejecutados
- [ ] Revisión y merge (solo con autorización expresa)

## Resultados y hallazgos (detalle en `evidence/p1-04f-1b/README.md`)
- **Pérdida corregida:** S01 rojo→verde; el escenario de f-1 conserva en `B-2` y `B-3` el catálogo, las vistas y las unidades; el oráculo suspende el código base.
- **Rendimiento (Node, 1-200 MiB):** lo retenido es **un buffer** (≈1x el tamaño, sin acumulación) y el primer guardado no cambia; **el pico de memoria de los guardados siguientes NO cumple el presupuesto relativo provisional** (a 200 MiB: 3,5 GiB frente a 1,5 GiB; hasta 50 MiB: 939 MiB) y el tiempo sube +13 %…+20 %. No se cambia a la alternativa B: se documenta para revisión.
- **Sin ejecutar** (con el motivo en la evidencia): S29 y los E2E de planos de S11/S22; S33b, S39, S37 (aviso de salida) y S14 en E2E; S16 en el navegador.
- **Límites declarados:** fecha y tamaño no detectan una modificación externa que los conserve; no hay comparar-y-escribir atómico; el simulador de manejadores no es el selector real de Chrome/Edge.

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04f-1b/` (`README.md`, `red/`, `green/`, `f02-successive/`, `perf/`, `regression/`; `diagnostico.md` de la fase documental sin cambios).

## Next step
Auditoría independiente del PR; después, decisión sobre D37 y autorización expresa para fusionar. P1-04f-3 sigue bloqueada hasta entonces; P1-04f-2 no depende de esta entrega; D27 sigue abierta.
