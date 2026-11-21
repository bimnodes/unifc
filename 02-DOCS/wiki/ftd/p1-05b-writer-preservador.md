---
title: "P1-05b — Writer del catálogo que preserva GlobalId (D1–D3)"
status: shipped
created: 2026-11-22
author: bimnodes
branch: feat/p1-05b-preserving-writer
---

# P1-05b — Writer del catálogo que preserva GlobalId

## Intent
Segunda entrega de P1-05 (plan `02-DOCS/wiki/sdd/p1-05/UniFC_P1-05_Plan_Tecnico_v0.1.md`; spec §12 M-02, AC-02 y AC-03; informe P0 D1–D3): que cambiar la selección del catálogo HLSK no regenere los GlobalId de lo que continúa, no borre en silencio relaciones ajenas y no deje referencias colgantes.

## Scope
- `src/projectSetup/ifcCatalogWrite.ts` (reescrito): identidad por nodo (la del grupo primero, la etiqueta como respaldo, las mismas reglas que el lector); conserva los grupos elegidos (en su sitio, mismo GlobalId) y los reactiva si estaban retirados; **retira** (`ObjectType = unifc:hlsk:retired`) en lugar de borrar los que algo ajeno referencia; elimina solo los que nadie referencia; reescribe en su sitio las relaciones internas; escribe el `catalogNodeId` en `Description`; numera tras el máximo del archivo recibido; usa el `newGuid` inyectado; idempotente; no toca ni asigna por intuición los grupos duplicados o sin nodo (los informa). Expone `writeCatalog` (igual firma, más un `newGuid` opcional) y `writeCatalogDetailed` (con informe).
- `src/projectSetup/composeIfc.ts`: pasa su `newGuid` al writer (una línea).
- Pruebas: `ifcCatalogPreserve.test.ts` (18), `ifcIdentity.test.ts` (D1–D3 con sus controles), `composeIfc.test.ts` (separa los 16 casos sin catálogo, idénticos byte a byte a la cadena original, de los 17 con catálogo, con hashes nuevos), copia congelada del writer anterior para las referencias (`ifcCatalogWriteLegacyFixture.ts`).
- Arnés: `save-bytes.mjs --skip-catalog-edit` (aditiva) y una referencia posterior a P1-05b del escenario estándar (`evidence/p1-05b/f02/manifest.json`).

## Non-Goals
El generador de proyectos nuevos (`catalogIfc.ts`), el backup (P1-05c), el aviso en Estructura (P1-05d), los conjuntos de propiedades (P1-05b′), completar el gas (P2).

## Decisiones aplicadas (plan §5)
D-1, D-2 (id en `Description`), D-3, D-4 (solo catálogo), D-7 (sin interruptor en tiempo de ejecución; reversión por revert del PR). **Aviso de diseño [R] no previsto en el plan:** un grupo referenciado desde fuera que deja de estar elegido se **retira** (marca `unifc:hlsk:retired`) en vez de quedarse activo, porque si no el lector lo seguiría contando como elegido. Ningún lector, anterior o actual, lo toma como elección.

## Tasks
- [x] Writer, integración en `composeIfc.ts` y pruebas (1026 pruebas, 0 fallos, 0 `todo`).
- [x] D1–D3 corregidos, cada uno con control que reproduce el defecto con el writer anterior.
- [x] Equivalencia con `main` de los guardados sin cambio de catálogo: unitaria (16 casos byte a byte) y E2E (4 archivos y 10 estados idénticos).
- [x] Nueva referencia de F02 para el escenario con cambio de catálogo (3 ejecuciones idénticas); la de f-1 queda intacta.
- [x] E2E: recorrido EN/DE/ES, guardados sucesivos (32/32), carpeta versionada EN (17/17).
- [x] Revisión independiente de solo lectura: 4 defectos reproducidos (numeración con formatos no estándar, comentarios `/* */`, `DATA;` en la cabecera, duplicado referenciado), corregidos con regresión; puertas y E2E repetidas sobre el SHA final.

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-05b/README.md` (hashes completos, comandos y límites).

## Next step
P1-05c (backup previo y corte durante la escritura, AC-04, D-5) o P1-05d, cada una con su autorización.
