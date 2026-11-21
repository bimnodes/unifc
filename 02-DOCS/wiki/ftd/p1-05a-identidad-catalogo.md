---
title: "P1-05a — Identidad estable del catálogo HLSK (`catalogNodeId`) y lectura por identidad"
status: shipped
created: 2026-11-21
author: bimnodes
branch: feat/p1-05a-catalog-identity
---

# P1-05a — Identidad estable del catálogo HLSK y lectura por identidad

## Intent
Primera entrega de P1-05 (spec §12 M-02, ADR-02; plan `02-DOCS/wiki/sdd/p1-05/UniFC_P1-05_Plan_Tecnico_v0.1.md`): dar a cada nodo del catálogo un identificador que no se mueva (`catalogNodeId`) y hacer que el lector use la identidad que los grupos ya llevan en su `Description`, en lugar del texto de la etiqueta. **No cambia ningún byte que se escriba.**

## Scope
- `src/newProject/catalog/catalogIds.ts` (nuevo): versión `hlsk-1`, tabla congelada `legacyPathId ↔ catalogNodeId` (245 nodos, `hlsk.0001`…`hlsk.0245`, en orden de recorrido con el padre antes que los hijos), huella SHA-256 de la forma del catálogo y `resolveCatalogRef` (acepta un `catalogNodeId` o la ruta que escriben los archivos actuales).
- `src/projectSetup/ifcCatalog.ts`: el lector resuelve la identidad de cada grupo (`CatalogGroup.nodeId`).
- `src/newProject/catalog/hlsk.ts`: `matchCatalog` usa la identidad cuando existe y la etiqueta cuando no.
- Pruebas: `catalogIds.test.ts` (5) y `ifcCatalogIdentity.test.ts` (8).

## Non-Goals
Cambiar `writeCatalog` o `catalogIfc.ts` (P1-05b), el backup (P1-05c), el aviso de grupos retenidos (P1-05d), los conjuntos de propiedades (P1-05b′), completar el gas (P2). Los ficheros del writer y de `composeIfc.ts` no se tocan (diff = 0).

## Decisiones aplicadas (plan §5)
D-1 ids explícitos congelados · D-2 id en `Description` (pero en 05a el writer sigue escribiendo la ruta; el lector ya acepta ambos) · D-3 id primero con respaldo por etiqueta.

## Tasks
- [x] Tabla de ids, huella y reglas de edición del catálogo (la prueba de huella falla si el catálogo cambia de forma sin ampliar la tabla ni subir la versión).
- [x] Lector por identidad con respaldo por etiqueta.
- [x] Pruebas: biyección 245↔245, sin ids repetidos, códigos DIN repetidos con ids distintos; equivalencia con el lector anterior (oráculo por etiqueta) en selecciones deterministas de 1 a todo el catálogo; la identidad manda sobre una etiqueta cambiada; `catalogNodeId` reconocido; vuelta a la etiqueta sin identidad utilizable; discrepancia identidad/texto; otras marcas y archivos sin catálogo; la salida no cambia.
- [x] Control de la propia prueba: con el lector anterior fallan las 4 pruebas de identidad y las de equivalencia siguen pasando (no hay cambio de comportamiento en archivos existentes).
- [x] Comprobación histórica: las 71 rutas del árbol anterior (`85e9019`, PR #66) existen en el actual con la misma etiqueta; leer por ruta es coherente con todos los archivos que se hayan escrito.

## Evidence
`tsc -b` 0 · `oxlint` 17 avisos y 0 errores (los de `main`) · `npm test` 1005 pruebas: 1002 pasan, 0 fallan, 3 `todo` históricos (13 nuevas) · `npm run build` y `check:dist` limpios · F02/F14 sobre producción (build y `vite preview` del propio worktree), 3 ejecuciones: `A-download` = `B-1` = `97ccf567…2442` (la referencia), `B-2` = `177f2c03…7354`, oráculo en verde · E2E `new-project-journey.mjs --phase all` en EN, DE y ES: OK.

## Next step
P1-05b (writer que preserva GlobalId, activa los `todo` de `ifcIdentity.test.ts`): requiere su propia autorización.
