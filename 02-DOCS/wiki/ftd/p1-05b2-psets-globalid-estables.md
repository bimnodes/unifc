---
title: "P1-05b′ — Los conjuntos de propiedades conservan su GlobalId (D-4)"
status: shipped
created: 2026-11-22
author: bimnodes
branch: feat/p1-05b2-psets-globalid
---

# P1-05b′ — Conjuntos de propiedades con GlobalId estable

## Intent
Quinta pieza de P1-05 (plan `02-DOCS/wiki/sdd/p1-05/UniFC_P1-05_Plan_Tecnico_v0.1.md`, decisión D-4; spec AC-02; autorizada el 2026-11-22): los conjuntos de propiedades que la app posee (panel de proyecto, unidades, vistas) se quitaban y se volvían a escribir en cada guardado con **GlobalId nuevos** para el conjunto y para su relación (plan P1-04f-1b §3.4). Ahora el conjunto y la relación nuevos **toman los GlobalId de los que sustituyen**.

## Scope
- `src/projectSetup/psetIdentity.ts` (nuevo, sin dependencias): `guidsOfOldSet` (GlobalId del conjunto antiguo y de su relación) y `reuseGuids` (entrega primero los conservados, en el orden en que los escritores los piden, y luego los nuevos).
- `ifcSetup.ts` (`writeSetupText`) e `ifcProjectPset.ts` (`replacePset`, que usan unidades y vistas): envuelven el generador con `reuseGuids`. **No se toca la eliminación** (la ruta rápida y la cadena de respaldo de O1 quedan como están).
- Un GlobalId antiguo que no tenga forma de GlobalId (22 caracteres del alfabeto IFC) no se copia: se genera uno nuevo.
- Pruebas: `psetIdentity.test.ts` (5, cada una con control contra la copia congelada del escritor anterior). Las pruebas O1, que comparan el escritor con esa copia congelada, comparan ahora **tras ocultar esos dos GlobalId** (`blindGuids`, solo en la copia de pruebas; la eliminación y el formato siguen fijados byte a byte) y los hashes dorados de `o1Golden.json` se regeneraron (cambian por diseño). Evidencia: `02-DOCS/wiki/sdd/evidence/p1-05b2/`.

## Non-Goals
Conservar la identidad si el conjunto se quita del todo y se vuelve a poner (se genera nueva); planos, documentos y grupos del catálogo (ya conservados en P1-05b); cambiar qué se escribe.

## Cambio visible
**Cada guardado que reescribe esos conjuntos cambia en bytes respecto a `main`** (el del panel se reescribe en cada guardado): solo difieren esos GlobalId y la secuencia del generador. Un archivo sin conjuntos previos se escribe igual (primer guardado idéntico). Es la consecuencia buscada de AC-02.

## Verificación
- `tsc -b` 0 · `oxlint` 0 errores · `npm test` **1039 pasan, 0 fallan, 0 `todo`** · build + `check:dist` limpios.
- E2E sobre producción: en tres guardados sucesivos (B-1, B-2, B-3) los tres conjuntos y sus tres relaciones mantienen el mismo GlobalId mientras los valores cambian (tabla en la evidencia); F02 re-anclado (3 ejecuciones idénticas, primeros guardados idénticos a p1-05b, oráculo en verde); `successive-saves.mjs` 32/32, `copy-offer.mjs` 10/10 y `retained-notice.mjs` 9/9.

## Límites
- Si el conjunto antiguo tiene un GlobalId con forma válida pero repetido en otra entidad del archivo, se conserva tal cual (no se comprueba unicidad).
- Si el archivo tenía varios conjuntos con el mismo nombre, se reutiliza el identificador del último (el que leen los lectores).
- No se midió rendimiento: la búsqueda de la relación añade un barrido del texto solo cuando ya existía un conjunto.

## Reversión
Revert del PR; los archivos ya escritos siguen siendo válidos.
