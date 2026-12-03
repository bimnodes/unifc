---
author: bimnodes
branch: work/2026-12-03-1056
status: done
merged: 2026-12-03
pr: pendiente
---

# Concepto: Planta con punto cero, plano adjunto (PDF/DXF/DWG), escala en mm y punto cero asignable

## Intención
Dar contenido útil al modo «Planta» de la vista del nivel del prototipo «Concepto» (continuación de `concepto-niveles-vista.md` y `concepto-vista-cabecera.md`): una planta que ya no está en blanco sin referencia, sino con el punto 0,0 visible, y sobre la que se puede adjuntar un plano, ponerlo a escala y decidir qué punto suyo es el 0,0.

## Alcance
- **Punto cero:** punto de mira (círculo, cruz con hueco, punto central) en el 0,0 del nivel con el texto «Nullpunkt» / «Origin» / «Punto cero» debajo, centrado. Tamaño fijo en pantalla con cualquier zoom; solo en Planta (no en 3D ni en Esquema). Con la planta vacía el 0,0 queda centrado; con geometría o plano se centra todo y «Zoom a todo» incluye siempre el 0,0.
- **Controles de la planta:** solo el clic izquierdo mueve la vista; la rueda hace zoom; botón central y derecho no hacen nada (y se bloquea el autoscroll del navegador con la rueda). Zoom acotado (de 1/20 a 400 veces el encuadre) para que la geometría no se pierda. En 3D se restauran los controles originales.
- **Clip de adjuntar:** botón circular bajo «Zoom a todo». Al pasar el ratón (o con foco) se despliegan a su izquierda tres botones circulares: **Abrir** (selector `.pdf` `.dwg` `.dxf`), **Escalar** y **Seleccionar punto cero** (los dos últimos desactivados sin plano). Un clic en el clip los deja fijos hasta otro clic; se quedan abiertos mientras hay una herramienta activa. Tras terminar una acción (abrir archivo, escalar, asignar el cero) se repliegan solos y nada queda activado. Cancelar solo apaga la herramienta. Tooltips en de/en/es.
- **Plano adjunto:** se dibuja solo en Planta, con su esquina inferior izquierda en el 0,0, reutilizando `buildPlanMesh`/`renderPlan` de `src/newProject/underlay/` (PDF con `pdfjs-dist`; DXF/DWG como líneas nítidas). DXF/DWG a la escala que declara el archivo o una verosímil; un PDF no trae escala real: su lado largo mide 20 m hasta calibrarlo. PDF multipágina: solo la primera. Aviso rojo localizado si el archivo no se puede dibujar.
- **Ajuste a puntos (cuadradito naranja de 14 px):** con Escalar o Seleccionar punto cero activos, sigue al ratón hasta la esquina, extremo o línea más cercana del plano (esquina hasta 14 px, línea hasta 8 px); el clic toma ese punto o, si no hay ninguno cerca, el punto libre. Reutiliza `SnapIndex` y `getPdfSnapGeometry`. Las líneas se leen al activar una herramienta, no al abrir el archivo. Aviso localizado si el archivo no tiene puntos de ajuste o tiene demasiadas líneas.
- **Seleccionar punto cero:** el punto marcado del plano pasa a ser el 0,0. **El 0,0 es inmutable: se mueve el plano entero.** La escala no cambia.
- **Escalar:** se marcan dos puntos y se escribe la distancia real **en mm**; la escala (m por unidad) se calcula con `scaleFromTwoPoints`. El plano crece o se encoge **alrededor del 0,0**, así que el punto del dibujo que está sobre el cero lo sigue estando. El cuadro muestra primero «Distancia actual: N mm» y abre con ese valor: aplicar sin cambiarlo o cancelar deja el plano como está.
- **Cabecera:** el grupo «3D / Planta / Esquema» tiene borde y fondo gris propios (se confundía con el fondo blanco); colores derivados del color de texto del tema.
- Fuera de alcance: guardar el plano, su escala o el cero (se pierden al salir de la vista del nivel; nada va al IFC); páginas de un PDF distintas de la primera; dibujar Räume sobre el plano; reencuadre automático tras escalar (se hace con «Zoom a todo»).

## Dónde cambiar (traspaso)
- `src/concept/LevelView.tsx`: `TEXT` (textos de/en/es), `PLAN_SPAN`/`ORIGIN_SIZE`/`SNAP_SQUARE`, efectos de cámara (controles y encuadre en `frame`), marcador del 0,0 (rAF con proyección), efecto del plano adjunto (`buildPlanMesh`/`placePlanMesh`), efectos de ajuste y de clic (`snapAt`, `onUp`), `applyScale`, estado `pinned`/`hovered`/`tool`/`placement`, fila de botones.
- `src/concept/LevelView.css`: `.lv-origin*`, `.lv-attach*`, `.lv-snap`, `.lv-pick*`, `.lv-hint`, `.lv-scale-form`, `.lv-modes`.
- Reutilizado sin tocar: `src/newProject/underlay/{planMesh,planRender,pdfSnapGeometry,snap,scale,dxfShapes}.ts`.
- El lienzo expone `data-plan` (escala y posición del plano) y `data-tool` para pruebas.

## Checklist
- ✅ Punto 0,0 con punto de mira y rótulo por idioma, centrado; encuadre con y sin geometría
- ✅ Solo clic izquierdo mueve, rueda hace zoom, zoom acotado; 3D intacto
- ✅ Clip con fila de tres botones: despliegue al pasar el ratón, fijado con clic, repliegue tras cada acción
- ✅ Plano adjunto (DXF y PDF) dibujado solo en Planta
- ✅ Cuadradito de ajuste a esquinas, extremos y líneas
- ✅ Seleccionar punto cero: el plano se mueve, el 0,0 no
- ✅ Escalar en mm alrededor del 0,0, con la distancia actual por delante
- ✅ Contraste del grupo 3D/Planta/Esquema
- ☐ Probar un DWG real y un PDF real de obra (se probaron un DXF y un PDF hechos a mano)
- ☐ Probar el tema oscuro y móvil/táctil
- ☐ Guardar plano, escala y cero (hoy se pierden al salir)
- ☐ Calibrar la escala de un PDF por defecto (hoy 20 m de lado largo)

## Evidence
- Playwright manual (Chromium, `npm run dev`, DXF de 10×6 m en mm y PDF 600×400 pt): plano en Planta con el 0,0 en su esquina inferior izquierda; cuadradito sobre la esquina del plano (1164,279); asignar el cero en una esquina mueve el plano y esa esquina queda bajo el punto de mira; escalar a 20000 mm duplica la escala (0,001→0,002) y la esquina sigue bajo el punto de mira; tras escalar dos veces (20000 y 5000 mm) el punto del dibujo bajo el 0,0 es el mismo (10200, 6200); sigue igual tras 3D→Planta; «Distancia actual: 10000 mm» y aplicar sin cambios no modifica el plano; fila: 0 botones al inicio, 3 al pasar el ratón, 0 al salir, 3 fijada con clic, 0 al volver a pulsar, 3 con una herramienta activa; tras asignar el cero, escalar o abrir un archivo: 0 botones y clip sin marcar.
- `tsc -b`, `npm run build` y `check:dist` limpios («none of 31 experimental markers»). `npm test`: 1310 ok, 0 fallos.
- oxlint: avisos de `react(...)` (refs, set-state-in-effect, immutability) en `LevelView.tsx`, del mismo tipo que los ya anotados en este archivo, `IFCViewer.tsx` y `PropertiesDock.tsx`; ningún error.
- Reproducción de «el punto cero se pierde al reescalar»: no reproducida (se mantuvo en DXF y PDF); la causa real, escalar alrededor del primer punto marcado, estaba corregida. El usuario confirmó que funciona.
- No se pasó `rsc risk`.

## Next
Pendiente de fusionar al cerrar este documento.
