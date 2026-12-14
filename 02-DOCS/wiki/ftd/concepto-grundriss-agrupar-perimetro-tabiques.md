---
author: bimnodes
branch: sesion/2026-12-14_18-48
status: done
merged: 2026-12-14
pr: #165
---

# Concepto: habitaciones en el Grundriss, Agrupar, Perímetro del edificio y tabiques finos

## Intención
Tres mejoras de la herramienta «Räume» de la planta (FTD `concepto-grundriss-habitaciones` y siguientes): poder unir varias habitaciones en una, sacar el contorno exterior del edificio con un botón, y que un clic no se salga de la sala cuando una tubería cruza un tabique fino.

## Alcance
- **Agrupar** (cabecera del panel de Räume, icono con etiqueta al pasar el ratón): modo de selección con casillas en la lista y clic en el plano (la selección se pinta en violeta); «Hacer una sola habitación (n)» queda fijo bajo la lista, que es lo único que hace scroll. La primera de la lista conserva nombre y número y recibe el contorno unido; las demás se borran en un solo cambio (`RoomsApi.merge`). Si no son contiguas avisa y no cambia nada. `mergeOutlines` (pura): dibuja los contornos en una rejilla, cierra el hueco de los muros (0,3 / 0,6 / 1,2 m, el menor que deja una sola pieza) y traza el borde.
- **Perímetro** (icono propio en una columna bajo el clip de adjuntar, fuera de su desplegable, junto al botón de Räume): calcula el contorno exterior del edificio y lo pinta en rojo; pulsado otra vez lo quita. `findPerimeter` (pura): quita tuberías, arcos de puerta y parejas de líneas a menos de 16 cm (`dropLinePairs`, geométrica: la versión por rejilla dependía del tamaño de celda), dibuja las líneas con aire alrededor, inunda desde fuera cerrando huecos de 0,3 m, se queda con la pieza mayor (mín. 4 m²) y ajusta el borde a las líneas. Se guarda como `outline` de la **Ebene** y va al IFC como huella de la `IfcBuildingStorey` (extruida hasta la planta siguiente); se lee al abrir (`spatialIfc.ts`).
- **Tabiques finos** (`dropPipes`): una pareja de líneas finas cuyos dos extremos terminan en líneas de ≥ 0,5 m que no son el lado de un pilar es un tabique y se conserva aunque una tubería de tres líneas lo cruce. Antes se borraba como tubería, la sala se abría y el contorno rodeaba la planta por la cara exterior del muro.
- Fuera de alcance: perímetro de plantas sin muros cerrados (la cubierta DG da un contorno sin sentido); el borde inferior de las salas junto a un haz de tres líneas de tubería (cae sobre la línea de la tubería, no sobre la banda de muro de debajo); perímetro por Gebäude con varias Ebenen.

## Dónde cambiar (traspaso)
- `src/concept/roomDetect.ts` (+ `.test.ts`): `mergeOutlines`, `findPerimeter`, `dropLinePairs`; en `dropPipes` el bloque `onWall`. Constantes: `MERGE_GAPS`, `PERIMETER_GAP`, `PAIR`, `MIN_BUILDING`.
- `src/concept/PlanRooms.tsx`: modo agrupar, `togglePerimeter`, columna de botones (`lv-tools-col`); `LevelView.tsx`/`.css`: el botón de Räume ya no está en el desplegable de adjuntar.
- `src/concept/StructurePanel.tsx`: `merge` y `setPerimeter` sobre las mismas filas. `src/anlagen/spatialIfc.ts` (+ test): huella también para `storey`.

## Checklist
- ✅ Agrupar dos y tres habitaciones contiguas (rectángulo y L con su rincón); no contiguas no se unen
- ✅ Botón de unir siempre visible, scroll solo en la lista; botones de cabecera como icono con etiqueta
- ✅ Perímetro de UG, EG y OG sobre las líneas reales del DWG (12 lados, 0 mm); la tubería del UG queda fuera
- ✅ Perímetro de un edificio que ocupa toda la hoja (borde del dibujo) y línea suelta sin edificio
- ✅ Huella de la Ebene escrita y leída en el IFC
- ✅ Tabiques de EG y OG que una tubería cruzaba se conservan; en UG no cambia nada
- ✅ Clic en la sala de arriba a la izquierda de la planta 1: 22,4 m² entre caras interiores (antes 146–166 m²)
- ☐ Probar las tres funciones en el navegador (solo el perímetro del UG y la columna de botones se vieron en pantalla)
- ☐ Borde inferior de las columnas centrales de la planta 1: sobre la banda de muro y no sobre la tubería
- ☐ Perímetro de plantas de cubierta

## Evidence
- DWG reales (UG, EG, OG, DG de `ejemplos unifc/dwgs`) leídos con `readDwgShapes`, el mismo código que la app; capturas con PIL y comprobación numérica de que cada lado del perímetro cae sobre una línea del plano.
- El test de tabique cruzado por una tubería falla con el código anterior (conserva 7 de 9 líneas) y pasa con el nuevo; el test del perímetro exige un 0,2 % de área (con el 2 % no detectaba el borde 212 mm fuera).
- `tsc -b` limpio; `npm run build` y `check:dist` limpios («none of 31 experimental markers»); `npm test`: 1381 tests, 1377 ok, 0 fallos (los 4 restantes no son fallos).
- El usuario probó en :5173 Agrupar, los botones y el perímetro del UG ("ahora se ajusta bien"); la sala de la planta 1 y la columna de botones no se vieron en pantalla tras el arreglo.

## Next
Revisar a mano el borde inferior junto a las tuberías y probar el perímetro en más plantas.
