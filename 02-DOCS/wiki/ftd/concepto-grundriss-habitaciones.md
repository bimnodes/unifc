---
author: bimnodes
branch: work/2026-12-14-1119
status: done
merged: 2026-12-14
pr: "#PR"
---

# Concepto: habitaciones en el Grundriss (detección por clic, edición y contorno en el IFC)

## Intención
Con un plano (PDF, DXF o DWG) adjunto al Grundriss de una Ebene, poder crear, editar y borrar las Räume sobre él: un clic dentro de un recinto cerrado da su contorno; las Räume son las mismas filas de la Projektstruktur, así que lo que se hace en un sitio se ve en el otro. El contorno se guarda en el IFC.

## Alcance
- **Herramienta «Räume»** en la fila del clip (`PlanRooms.tsx`): panel con las Räume de la Ebene (número, nombre, punto lleno = tiene contorno), «Raum hinzufügen», y por fila rehacer contorno, editar nombre/número y borrar. Los contornos se pintan sobre el plano (SVG que sigue a la cámara) con número y nombre.
- **Dos caminos:** clic en el plano sin nada elegido crea una Raum nueva con el contorno que encuentra (nombre por defecto, número libre de la Ebene); o se elige una Raum de la lista (sin contorno o con el botón de la mira) y el siguiente clic le da el contorno. Clic dentro de un contorno la selecciona. Con la plantilla bloqueada las acciones están desactivadas.
- **Detección** (`roomDetect.ts`, pura): rasteriza las líneas del plano, rellena desde el clic y traza el contorno, en dos pasadas (la completa, para encontrar la habitación; una segunda solo sobre ella, a ~3 mm por celda). Cierra huecos de puerta de hasta 1,1 m (el mayor que deja al punto una habitación propia; si uno menor no añade más de 1,2 m², se usa ese). Luego: rellena entrantes estrechos (< 0,8 m: pozos, pilares pegados al muro), toma como parte de la sala cualquier caja dibujada con X (pozo/abertura) que la toque, endereza escalones de muro < 0,25 m, nivela salientes y hornacinas < 0,5 m, absorbe una franja estrecha (≤ 0,6 m) detrás de un muro doble, y apoya cada arista en la línea real del plano (esquinas a < 4 mm). Un clic entre las dos líneas de un muro avisa «Eso es una pared».
- **IFC** (`spatialIfc.ts`): `SpatialRow.outline` (metros respecto al punto 0,0 de la Ebene) se escribe como huella del `IfcSpace` (`IfcExtrudedAreaSolid` sobre la altura de la Ebene, `IfcLocalPlacement` a su cota) y se lee al abrir.
- **Persistencia del plano entre sesiones** (`conceptPlanStore.ts`, IndexedDB propia `unifc-concept-plans`): archivo y posición (escala, punto cero) por Konzept + ruta Gelände/Gebäude/Ebene. Se subió con esta rama aunque el tema se aparcó a petición: queda sin validar en el navegador.
- Fuera de alcance: dibujar el contorno a mano cuando la detección no cierra; huecos interiores (pilares) en el contorno; Räume en Gebäude y Gelände; ver las Räume en 3D; releer el plano del disco con un handle (se decidió dejarlo para más adelante).

## Dónde cambiar (traspaso)
- `src/concept/roomDetect.ts` (+ `.test.ts`): `rasterize`, `detectRoom`, `findRoom` (entrada), `snapOutline`, `absorbStrips`, `flattenSmallFeatures`, `findCrossBoxes`. Las constantes del comportamiento están arriba: `GAPS`, `CLOSE`, `MAX_POCKET`, `STEP`, `DEPTH`, `WALL`, `STRIP`, `MAX_REACH`.
- `src/concept/PlanRooms.tsx`: capa, panel y clics. `src/concept/LevelView.tsx`/`.css`: herramienta `rooms` y montaje. `src/concept/StructurePanel.tsx`: `gridRoomsApi` (crear, cambiar, borrar sobre las mismas filas) y la ruta del plano.
- `src/anlagen/spatialIfc.ts` (+ test): escritura y lectura de la huella; `vorlageIfc.ts` exporta el tipo `Arg`.

## Checklist
- ✅ Crear una Raum con un clic; asignar contorno a una existente; rehacer contorno; editar nombre y número; borrar (se refleja en la Projektstruktur)
- ✅ Contorno exacto a las caras de los muros (< 4 mm en los tests) con doble línea y puerta abierta
- ✅ Pozo con X, pilares, cajas en la pared, saltos de muro, hornacinas, franja detrás del muro, aberturas anchas que no parten un espacio: cada caso con test
- ✅ Huella del `IfcSpace` escrita y leída (también en sentido horario)
- ☐ Probar con PDF y DWG reales (los casos se reconstruyeron como DXF a partir de capturas)
- ☐ Contorno a mano como alternativa cuando la detección no cierra
- ☐ Rincones de menos de 1,1 m junto a un pozo en habitaciones con puerta (pueden quedar fuera)
- ☐ Validar en el navegador la persistencia del plano (IndexedDB) y decidir si se relee con un handle

## Evidence
- Playwright (Chromium, `npm run dev`): con DXF de dos habitaciones y puerta abierta, un clic da un contorno que cierra el hueco; crear dos, editar la segunda (`01.20 · Technik`), añadir una con el botón, borrar la primera, y la Projektstruktur muestra «2 Räume». Reconstrucciones de los planos de las capturas (pozo con X, franja detrás de muro doble, inversión en T) con el contorno esperado.
- `tsc -b` limpio; `npm run build` y `check:dist` limpios («none of 31 experimental markers»); `npm test`: 1359 de 1359 ok (18 en `roomDetect.test.ts`, 4 en `spatialIfc.test.ts`).
- oxlint: solo avisos `react(set-state-in-effect)` / `immutability` / `refs` del mismo tipo que los ya existentes en `LevelView.tsx`; ningún error.

## Next
Probar con PDF/DWG reales, valorar el contorno a mano y retomar la persistencia del plano.
