---
author: bimnodes
branch: sesion/2026-12-01_10-30
status: done
merged: 2026-12-01
pr: #142
---

# Vorlage: duplicar al final, idioma de clases IFC, bÃºsqueda y geometrÃ­a 3D (fase 1)

**Date:** 2026-12-01 Â· **Branch:** `sesion/2026-12-01_10-30` Â· **Author:** Claude Code

## IntenciÃ³n
Pulir la Vorlage: que un duplicado quede al final de su grupo, que las clases IFC se vean en el idioma de la app, poder buscar por nombre y asociar a cada Objekt una geometrÃ­a 3D de fabricante (spec `asdd/vorlage-geometria-3d.md`, fase 1).

## Alcance
- **Duplicar**: la copia recibe el siguiente nÃºmero de su grupo (el usuario puede cambiarlo).
- **Idioma**: 48 clases IFC con nombre de/en/es y el nombre IFC en gris entre parÃ©ntesis (`classNames.ts`).
- **BÃºsqueda**: cuadro junto al desplegable de categorÃ­as; busca Kategorie, Untergruppe, tipo y Objekt, resalta y muestra antecesores y descendientes (`search.ts`).
- **GeometrÃ­a 3D** por Objekt: carga un IFC de fabricante, vista previa, selecciÃ³n y borrado de piezas, dividir, restaurar, doble clic con la rueda para encuadrar, aplicar. Se guarda en la Vorlage como `IfcRepresentationMap` del tipo y se relee al abrir (mÃ¡x. 100 000 triÃ¡ngulos; simplificaciÃ³n por agrupaciÃ³n de vÃ©rtices).
- **Fuera**: fase 2 (biblioteca local con buscador y miniaturas), STEP, catÃ¡logos. Valores `PredefinedType` siguen en inglÃ©s.

## Checklist
- âœ… Duplicado al final, nÃºmero editable â€” prueba en `model.test.ts`
- âœ… Clases en de/en/es â€” `classNames.test.ts`
- âœ… BÃºsqueda â€” `search.test.ts`
- âœ… GeometrÃ­a: lectura, mmâ†’m, piezas, ida y vuelta en IFC, web-ifc abre el fichero â€” `geometry.test.ts`, `vorlageIfc.test.ts`
- âœ… `tsc -b`, `oxlint`, build, suite completa
- â˜ Prueba con un IFC real de fabricante (solo se usaron ejemplos sintÃ©ticos)

## Evidence
- `npm test`: 1302 pruebas, 1301 ok, 0 fallos, 1 omitida. `tsc -b` y `oxlint` sin errores; `npm run build` + `check:dist` correctos.
- Playwright (de/en/es): carga, aplicar, guardar y reabrir geometrÃ­a; selecciÃ³n/borrado/dividir/restaurar; encuadre con rueda; bÃºsqueda sobre la plantilla HLS (430 filas).
- `vorlagen/Vorlage-Anlagenstruktur-HLS.ifc` no cambia: una copia con geometrÃ­a de pruebas (5 MB) quedÃ³ fuera del commit y respaldada fuera del repo.
