---
author: bimnodes
branch: work/2026-11-28-1118
status: done
merged: 2026-11-28
pr: #138
---

# Pantalla principal en dos pasos: qué tratar → crear o abrir

**Status:** ✅ Shipped (cierre autorizado por la persona usuaria, 2026-11-28)
**Branch:** `work/2026-11-28-1118`
**Author:** Claude Code
**Date:** 2026-11-28

## Intención
La pantalla principal pregunta primero **con qué se quiere trabajar** (Proyecto o Plantilla/Vorlage). Según la elección, una segunda pantalla ofrece dos tarjetas: crear uno nuevo o abrir uno existente. Sustituye a las tarjetas que se dividían al pasar el ratón (`SplitCard`).

## Alcance
- `HomeScreen.tsx`: estado `kind` (`null` | `project` | `template`); componente `Card`; se elimina `SplitCard`. Se mantienen los `data-testid` finales (`create-project`, `open-existing`, `create-template`, `open-template`); nuevos: `kind-project`, `kind-template`, `home-back`.
- Segunda pantalla: sin selector de idioma (ya elegido en la primera); en su lugar, «Volver al inicio» en el encabezado.
- Colores coherentes: las dos tarjetas de Proyecto en azul, las dos de Plantilla en verde (borde al pasar el ratón incluido).
- Títulos menos secos en las tres pantallas; «(Vorlage)» fuera de los textos en español e inglés (en alemán sigue «Vorlage»).
- `HomeScreen.css` (borrado el CSS de las mitades) y `locales/{es,en,de}.json` (claves `homeKind*`, `homeBack`, `homeProjectHeading`, `homeTemplateHeading`, `openTemplateExistingTitle`).
- Fuera de alcance: la lógica de abrir/crear (sin cambios) y la lista de recientes.

## Checklist
- ✅ Primera pantalla con dos tarjetas; segunda según la elección, con crear / abrir
- ✅ «Volver al inicio» sustituye al selector de idioma en la segunda pantalla
- ✅ Colores por tipo (azul proyecto, verde plantilla)
- ✅ Títulos nuevos y sin «(Vorlage)» en es/en
- ✅ `tsc -b` limpio; test de claves de idiomas 4/4
- ✅ `npm test`: 1257–1259 pasan; 1–2 fallos intermitentes en `versions.test.ts` (tarjeta de carpeta, M-F3), que pasa 55/55 aislado y no toca la pantalla principal
- ☐ Revisión visual hecha por la persona usuaria en localhost:5199 (no verificada por Claude en navegador)
- ☐ Sin ejecutar los E2E de `scripts/e2e` (no usan los ids de las tarjetas divididas)

## Decisiones
- Un cambio de UI sin lógica nueva: tier por defecto en `rsc risk`, sin revisor.

## Evidence
- `npx tsc -b` sin salida de error; `node --test src/locales/keys.test.ts`: pass 4, fail 0.
- `rsc risk`: todos los ficheros «default», aprobación humana no requerida.

## Próximo paso
Fusionado en main el 2026-11-28 (cd94ba2).
