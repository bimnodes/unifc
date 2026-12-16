---
author: bimnodes
branch: rama-20261216-0850
status: done
merged: 2026-12-16
pr: #167
---

# Concepto: un único muro por tramo y selección de muros con rectángulo (Ctrl)

## Intención
Los muros automáticos entre perímetro y habitaciones salían dobles (dos tiras paralelas y solapadas) donde las caras de las habitaciones no estaban alineadas, y dejaban huecos donde el perímetro sale hacia fuera. Un único muro por tramo, sin huecos, y poder seleccionar varios muros con un rectángulo para borrarlos.

## Alcance
- **Un solo muro** (`src/concept/wallFill.ts`): el muro exterior incluye las celdas hacia dentro mientras tengan muro al lado (un muro exterior más grueso que una celda); cada capa se corta en «losas» que cruzan todo el grosor y se cortan solo a lo largo (`slabs`), así un muro que cambia de grosor es un muro por tramo, nunca tiras paralelas. Cada celda va con la dirección de su tirada más larga.
- **Sin huecos**: un muro exterior admite hasta 2 m de grosor (`MAX_THICK_EXTERIOR`) porque el perímetro puede salir hacia fuera; los interiores siguen en 0,8 m (más es una zona sin habitación y se avisa).
- **Documentación**: la cabecera de `wallFill.ts` describe cada paso, los límites y quién la llama; el módulo es puro y se llama solo desde el botón «Crear muros».
- **Selección con rectángulo** (`src/concept/wallPick.ts`, usado en `LevelView.tsx`): con Ctrl/Cmd pulsado y arrastrando, en planta y en 3D, se seleccionan los muros que el rectángulo toca (su caja vista por la cámara); la cámara no se mueve; se suma a la selección. Ctrl+clic sin arrastrar sigue sumando/quitando un muro. Se borra con Supr/Retroceso o el botón.
- Fuera de alcance: muros no ortogonales; recalcular muros al cambiar habitaciones; seleccionar habitaciones o perímetro con rectángulo; selección solo de lo visible (en 3D coge también lo tapado).

## Dónde cambiar (traspaso)
- `src/concept/wallFill.ts` (+ `.test.ts`): `fillWalls`, `slabs`, `join`; constantes `SNAP`, `MIN_THICK`, `MAX_THICK`, `MAX_THICK_EXTERIOR`, `MIN_LENGTH`.
- `src/concept/wallPick.ts` (+ `.test.ts`): `wallsInRect`. `LevelView.tsx`: gestor de Ctrl+arrastre (`onDownCapture`) y el rectángulo (`lv-marquee` en `LevelView.css`).

## Checklist
- ✅ Muro exterior con cara interior desalineada: un solo muro; lado con tres grosores: losas sin solaparse
- ✅ Perímetro que sale hacia fuera: el hueco se rellena con un muro; zona grande sin habitación sigue sin rellenar
- ✅ Proyección del rectángulo sobre los muros (test con cámara ortográfica)
- ✅ Comprobado por la persona en el navegador con el DWG real: huecos rellenos y sin dobles
- ☐ Comprobar el rectángulo con Ctrl en el navegador (planta y 3D) y que la cámara no se mueva

## Evidence
- `tsc -b` limpio; `npm test`: 1392 tests, 0 fallos. Los muros se vieron en el navegador con el plano real; el rectángulo no se ha probado con el ratón.

## Next
Probar el rectángulo y decidir si también selecciona habitaciones y perímetro.
