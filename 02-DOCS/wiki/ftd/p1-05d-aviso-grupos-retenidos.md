---
title: "P1-05d — Aviso de los grupos del catálogo retenidos (D-6)"
status: shipped
created: 2026-11-22
author: bimnodes
branch: feat/p1-05d-aviso-retenidos
---

# P1-05d — Aviso de grupos retenidos en Estructura

## Intent
Cuarta entrega de P1-05 (plan `02-DOCS/wiki/sdd/p1-05/UniFC_P1-05_Plan_Tecnico_v0.1.md`, decisión D-6, autorizada el 2026-11-22): el writer de P1-05b no borra un grupo del catálogo si algo ajeno al catálogo lo referencia; lo **retira** (`unifc:hlsk:retired`). Hasta ahora esa retención era invisible (`needsMappingReview` oculto al usuario). Ahora la pestaña de catálogo de Estructura lo dice.

## Scope
- `src/projectSetup/catalogRetained.ts` (nuevo, puro, solo lectura): `readRetainedGroups(bytes, chosen)` devuelve los grupos retirados del archivo (id del árbol y nombre), una vez por nodo; no incluye los que la persona vuelve a marcar.
- `src/projectSetup/StructureView.tsx`: nota (`role="note"`, `data-testid="structure-catalog-retained"`) encima del árbol del catálogo cuando hay grupos retenidos, con sus nombres. Solo lectura: no cambia el árbol, ni el guardado, ni ningún byte.
- Texto `structure.catalogRetained` en DE/EN/ES, con prueba de que los tres existen y dejan sitio a los nombres.
- Pruebas: `catalogRetained.test.ts` (4). E2E: `scripts/e2e/retained-notice.mjs` (aditivo).

## Non-Goals
Mostrar el informe completo del writer (duplicados, grupos sin nodo: siguen sin mostrarse), ofrecer una acción para liberar un grupo retenido, propiedades (P1-05b′).

## Verificación
- `tsc -b` 0 · `oxlint` 0 errores · `npm test` **1034 pasan, 0 fallan, 0 `todo`** · build + `check:dist` limpios.
- E2E sobre el build de producción: `retained-notice.mjs` **9/9** (en DE, EN y ES: sin aviso en un archivo sin retenidos; aviso con el nombre de la línea en un archivo con un grupo retenido; el aviso desaparece al volver a marcar la línea).
- Sin regresión: `copy-offer.mjs` 10/10, F02 idéntico a la referencia posterior a P1-05b, y `successive-saves.mjs` 32/32.

## Límites
- El nombre que se muestra es el que el archivo guarda en el grupo (el idioma con el que se escribió), no el del idioma de la interfaz; el texto de la nota sí sigue el idioma de la interfaz.
- Solo aparecen los grupos con la marca `retired` que el catálogo reconoce; un grupo sin nodo o duplicado no se avisa.

## Reversión
Revert del PR (solo lectura; no cambia ningún byte).
