---
title: "P1-04f-1 — Composición compartida del IFC"
status: shipped
created: 2026-11-19
author: bimnodes
branch: feat/p1-04f-1-compose-ifc
---

# P1-04f-1 — Composición compartida del IFC

## Intent
Primera entrega de P1-04f (plan `UniFC_P1-04f_Plan_Interfaz_v0.1.md` v0.3, §9, decisión D20): sacar de `saveIfc()` la cadena que compone los bytes del IFC y dejarla en una función compartida, **sin cambiar ni un byte** de lo que «Guardar IFC» escribe, para que el guardado versionado de P1-04f-3 parta del mismo código en lugar de copiarlo.

## Scope
- `src/projectSetup/composeIfc.ts` (nuevo): `composeIfcBytes({ ifcBytes, values, catalog?, plans?, units?, views?, newGuid })` → `{ data, native }`. Orden original: `writeProject` → `writeCatalog` → `writePlanPlacements` → `writeUnits` → `writeViews`; cada parte tras la primera solo si su grupo se entrega (`undefined` = no cambió; una lista vacía es un cambio). `newGuid` sigue inyectado.
- `src/IFCViewer.tsx`: `saveIfc()` llama a la función (en el mismo punto, con los mismos valores) y se quitan los cinco imports de escritores que quedan sin uso. Nada más cambia: estados `savedSetup/savedCatalog/savedUnits/savedViewsKey/planDirty/structureDirty/savedOnce`, `hasUnsaved`, `beforeunload`, guardia `hugeFile`, modos y manejo de errores quedan como estaban.
- Pruebas: `composeIfc.test.ts` y `composeIfcFixture.ts` (F01, F14 a nivel de fuentes); `scripts/e2e/save-bytes.mjs` y `compare-save-bytes.mjs` (F02).
- Evidencias en `02-DOCS/wiki/sdd/evidence/p1-04f-1/`.

## Non-Goals
Botones, tarjetas, estados de interfaz experimental, integración de `FolderBinding`, indicador D5, `check-dist` y `noIntegration` (P1-04f-2); versión guardada (P1-04f-3); E2E del guardado versionado y sesión manual (P1-04f-4). No se toca `folderBinding.ts`, el almacén, la migración, el algoritmo de GlobalId ni Cloudflare. D27 sigue abierta.

## Tasks
- [x] Rama desde `main` @ `3f2d1a5`
- [x] Pruebas de caracterización F01 **antes** del refactor (commit `a1e9480`): copia congelada de la cadena y 33 hashes dorados
- [x] Extracción a `composeIfc.ts` y `saveIfc()` la usa
- [x] F01: la función reproduce los 33 hashes dorados y coincide byte a byte con la copia congelada
- [x] F02: guardado byte a byte, base frente a refactor (descarga, guardar, escritura fallida, sobrescribir, guardar como), con controles negativos
- [x] F14: E2E existentes del recorrido (3 idiomas), de la carpeta de P1-03 y del almacenamiento de P1-04e; pruebas de fuentes
- [x] `tsc -b`, `lint` (13 advertencias, las mismas que en la base), `npm test` (855: 852 pasan, 3 `todo` previos), `build`, `check:dist`
- [x] Auditoría independiente: aprobado técnicamente
- [x] Revisión y merge (PR #92, merge `ae443bc7bce41de2ed99bd07f2f821b5aa623f78`, HEAD aprobado `e380530d5a4e213cf4d2210606391813dd3725e8`, 2026-11-19)

## Hallazgos (detalle en la evidencia)
1. **`writeCatalog` usa el generador global de GlobalId**, no el `newGuid` inyectado: para comparar bytes hay que fijar ambos. No se modificó.
2. **No se pudo provocar `native === false`:** esa rama (dentro de `writeProject`) no tiene prueba ejecutada; `composeIfcBytes` devuelve el indicador tal cual.
3. **Comportamiento previo, sin cambiar y fuera de alcance — requiere decisión:** el segundo guardado de una misma sesión (sobrescribir) **no vuelve a escribir** el catálogo, las vistas ni las unidades ya guardados en el primero (el editor no actualiza `ifcBytes` tras guardar y reinicia las líneas base); en el escenario del E2E el archivo pasa de 122 a 83 líneas `IFCGROUP` y de 5 a 0 de vistas. Es idéntico antes y después del refactor. **Afecta a P1-04f-3:** una segunda «versión» compuesta con este mismo estado arrastraría la misma pérdida, y el plan v0.3 no lo recoge. **Registrado como bloqueante de P1-04f-3**; se trata en el plan `UniFC_P1-04f-1b_Plan_Guardados_Sucesivos_v0.1.md` (ver `p1-04f-1b-successive-saves.md`), sin tocarlo en f-1.

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04f-1/README.md` (resultados, método, hashes, controles negativos, límites). Reproducir: `npx tsc -b`; `npm run lint`; `npm test`; `npm run build && npm run check:dist`; con `npm run dev`: `node scripts/e2e/save-bytes.mjs --out <carpeta>` en el código base y en el refactor, y `node scripts/e2e/compare-save-bytes.mjs <A> <B>`; `node scripts/e2e/new-project-journey.mjs --phase all --lang en|de|es`; `node scripts/e2e/project-folder.mjs --lang de,en,es`.

## Next step
P1-04f-1b (corrección de los guardados sucesivos, bloqueante de f-3): ver `p1-04f-1b-successive-saves.md`. P1-04f-2 (puerta experimental y aislamiento), con autorización expresa, exige antes cerrar D27.
