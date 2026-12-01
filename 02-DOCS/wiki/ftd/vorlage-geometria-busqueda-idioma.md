---
author: bimnodes
branch: sesion/2026-12-01_10-30
status: done
merged: 2026-12-01
pr: pendiente
---

# Vorlage: duplicar al final, idioma de clases IFC, búsqueda y geometría 3D (fase 1)

**Date:** 2026-12-01 · **Branch:** `sesion/2026-12-01_10-30` · **Author:** Claude Code

## Intención
Pulir la Vorlage: que un duplicado quede al final de su grupo, que las clases IFC se vean en el idioma de la app, poder buscar por nombre y asociar a cada Objekt una geometría 3D de fabricante (spec `asdd/vorlage-geometria-3d.md`, fase 1).

## Alcance
- **Duplicar**: la copia recibe el siguiente número de su grupo (el usuario puede cambiarlo).
- **Idioma**: 48 clases IFC con nombre de/en/es y el nombre IFC en gris entre paréntesis (`classNames.ts`).
- **Búsqueda**: cuadro junto al desplegable de categorías; busca Kategorie, Untergruppe, tipo y Objekt, resalta y muestra antecesores y descendientes (`search.ts`).
- **Geometría 3D** por Objekt: carga un IFC de fabricante, vista previa, selección y borrado de piezas, dividir, restaurar, doble clic con la rueda para encuadrar, aplicar. Se guarda en la Vorlage como `IfcRepresentationMap` del tipo y se relee al abrir (máx. 100 000 triángulos; simplificación por agrupación de vértices).
- **Fuera**: fase 2 (biblioteca local con buscador y miniaturas), STEP, catálogos. Valores `PredefinedType` siguen en inglés.

## Checklist
- ✅ Duplicado al final, número editable — prueba en `model.test.ts`
- ✅ Clases en de/en/es — `classNames.test.ts`
- ✅ Búsqueda — `search.test.ts`
- ✅ Geometría: lectura, mm→m, piezas, ida y vuelta en IFC, web-ifc abre el fichero — `geometry.test.ts`, `vorlageIfc.test.ts`
- ✅ `tsc -b`, `oxlint`, build, suite completa
- ☐ Prueba con un IFC real de fabricante (solo se usaron ejemplos sintéticos)

## Evidence
- `npm test`: 1302 pruebas, 1301 ok, 0 fallos, 1 omitida. `tsc -b` y `oxlint` sin errores; `npm run build` + `check:dist` correctos.
- Playwright (de/en/es): carga, aplicar, guardar y reabrir geometría; selección/borrado/dividir/restaurar; encuadre con rueda; búsqueda sobre la plantilla HLS (430 filas).
- `vorlagen/Vorlage-Anlagenstruktur-HLS.ifc` no cambia: una copia con geometría de pruebas (5 MB) quedó fuera del commit y respaldada fuera del repo.
