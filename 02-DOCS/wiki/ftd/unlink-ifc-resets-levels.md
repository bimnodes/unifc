---
author: bimnodes
branch: fix/unlink-ifc-resets-levels
status: shipped
merged: 2026-11-16
merged_by: bimnodes
---

# Fix: quitar el IFC vinculado libera las plantas del recorrido

## Intent
En «Crear proyecto», si se cargaba un .ifc y luego se quitaba, las plantas tomadas del modelo se quedaban para los pasos siguientes y ya no se podía indicar el número de plantas (inferiores y superiores): la lista seguía atada al IFC anterior.

## Causa
`unlinkIfc` solo borraba el archivo vinculado y conservaba las plantas adoptadas. Esas plantas no tienen una a cota 0, y `setCounters` se niega a redimensionar sin esa planta de anclaje, así que los contadores quedaban muertos.

## Scope
- El estado recuerda si la lista de plantas vino del IFC (`levelsFromIfc`, al adoptarla o confirmar el reemplazo).
- Al quitar el IFC con plantas adoptadas: vuelven las plantas por defecto (0 inferiores, 2 superiores) y los contadores funcionan otra vez. Se pierden también los cambios a mano hechos sobre esas plantas.
- Si las plantas nunca vinieron del IFC (las puso el usuario o no se adoptaron), no se tocan.

## Checklist
- [x] Test: con plantas del IFC los contadores no hacen nada; al quitarlo, vuelven los valores por defecto y los contadores redimensionan
- [x] Test: quitar un IFC cuyas plantas no se adoptaron respeta las del usuario
- [x] `npx tsc -b`, `npm run lint` (0 errores), `npm test` (158) verdes

## Evidence
- `src/newProject/journeyState.ts` (`unlinkIfc`, `levelsFromIfc`) y `journeyState.test.ts`.

## Next step
Ninguno. Sustituye la decisión anterior de que las plantas del modelo se quedaban como lista propia del usuario.
