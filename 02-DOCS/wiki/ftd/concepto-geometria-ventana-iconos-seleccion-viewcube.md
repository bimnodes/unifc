---
author: bimnodes
branch: sesion/2026-12-10_18-13
status: done
merged: 2026-12-10
pr: #160
---

# Concepto: ventana de geometría con iconos, buscador aparte, selección por rectángulo, ViewCube y propiedades con peso e ID (prototipo)

## Intención
Seguir puliendo Kategorien (modo Konzept): que la ventana de geometría de un Objekt se vea igual con o sin geometría, con todos los botones como iconos en la fila del título, borrar piezas directamente, seleccionar varias de golpe en la vista 3D, orientarse con un ViewCube, y que la barra de Eigenschaften muestre el peso de la geometría y el ID editable en la línea del título.

## Alcance
- **Eigenschaften**: el recuadro de geometría (109 px, el alto interior de la barra) se puede pulsar también con geometría y abre la misma ventana; fila «Peso en el modelo» (estimación del IFC, siempre KB, MB desde 1 MB); el ID pasa a la línea del título (`PROPERTIES | ID: 1.1.2.1`, editable con el mismo `CodeBox` y las mismas reglas que en el árbol); Nombre arriba e IFC-Typ debajo en la primera columna, el resto en columnas de dos filas.
- **Ventana de geometría**: título con nombre y `(triángulos · medidas)` en gris; aviso de cambios pendientes junto al título; todos los botones son iconos arriba a la derecha (carpeta abierta, papelera de la selección, reset, guardar, cerrar), ninguno abajo; la vista 3D y la lista de elementos ganan alto (308 px). Cerrar con cambios abre el pop-up «Cambios sin guardar» (`DiscardDialog`, con etiqueta propia «Volver a la geometría»).
- **Concepto de acceso**: con o sin geometría se ve la misma ventana; el icono de carpeta la sustituye por la pantalla de búsqueda e importación (buscadores, importar IFC, volver). Importar con éxito vuelve a la vista 3D con Guardar.
- **Borrar**: Supr y Retroceso borran lo seleccionado al momento; papelera por pieza y por grupo; sigue siendo vista previa hasta Guardar; guardar sin piezas quita la geometría del Objekt. Quitados los botones Eliminar n, Dividir, Sustituir y Quitar.
- **Selección por rectángulo**: Shift + arrastrar con el botón izquierdo en la vista 3D, suma a la selección; izquierda a derecha = piezas enteras dentro, derecha a izquierda = también las que toca (convención CAD). No tiene en cuenta oclusión.
- **ViewCube** en la vista 3D (`ViewCubeBase`, reutiliza piezas y estilo del cubo del visor principal con los ejes z arriba convertidos), 15 % del lado menor de la vista (33 a 84 px), 14 px del borde superior y 20 px del derecho.
- Fuera de alcance: guardar unidades y aspecto en el IFC (ver el FTD anterior); un test automático de la selección por rectángulo y del clic en el recuadro; el peso exacto de un IFC cargado (solo se estima el de la geometría); Safari.

## Dónde cambiar (traspaso)
- `src/anlagen/GeometryPanel.tsx`: `MeshPreview` (rectángulo, ViewCube por portal), `GeometryPanel` (iconos, `searching`, `asking`, `deletePieces`, `boxSelect`), `IconButton`, `DeleteButton`.
- `src/anlagen/AnlagenTree.tsx`: `properties`, `idLine`, `formatBytes`, recuadro pulsable.
- `src/ViewCube.tsx`: `ViewCubeBase`. `src/anlagen/DiscardDialog.tsx`: `stayLabel`, `testId`.
- `src/anlagen/anlagen.css`, `src/anlagen/texts.ts` (de/en/es).

## Checklist
- ✅ Recuadro de geometría pulsable con geometría — Playwright: abre la ventana
- ✅ Peso en el modelo en KB/MB — 0.4 KB y 0.9 KB medidos
- ✅ ID editable en el título, Nombre e IFC-Typ en la primera columna, barra 135 px / recuadro 109 px — medido
- ✅ Iconos arriba, nada abajo, pop-up de cambios sin guardar (volver y descartar) — Playwright
- ✅ Carpeta → buscador; importar un IFC con geometría vuelve a la vista con Guardar; sin geometría se queda con el error — Playwright
- ✅ Borrar con Supr, por pieza y guardar (24 → 12 triángulos) — Playwright
- ✅ Rectángulo: ventana 3 piezas, cruce 13, todo 15 — Playwright
- ✅ ViewCube: seis caras correctas, 46 px en 308 px de vista — Playwright
- ✅ Revisor de contexto limpio (tier 1): 2 fallos y 2 detalles, corregidos (ver Evidence)
- ✅ `npm test`, `oxlint` y `npm run build` completos
- ☐ Probar en Safari y con una pantalla táctil (el rectángulo usa Shift)

## Evidence
- `tsc -b` limpio tras cada cambio; `node --test src/anlagen/*.test.ts`: 87 de 87.
- `rsc risk`: tier 1, un revisor.
- Tras las correcciones del revisor: `tsc -b` limpio; `oxlint` sin avisos nuevos; `node --test --test-timeout=180000 "src/**/*.test.ts"`: 1332 tests, 1328 ok, 0 fallos, 0 canceladas, 4 saltados (no son de este trabajo, no se añadieron tests); `npm run build`: construido y `check-dist` limpio. Un primer intento de `npm test` sin tiempo límite no terminó en 10 minutos y se paró a mano (el cuelgue ocasional que ya anota el FTD anterior; con `--test-timeout` terminó).
- Playwright manual (Chromium, `.env.development` con `VITE_UNIFC_P2_ANLAGEN=1`), 0 errores de consola en todas las pasadas, con la Vorlage HLS y un IFC de prueba con una caja (y con dos cajas) y con `scripts/plan2ifc/demo-piso.ifc` (15 piezas).
- `oxlint`: los únicos avisos de `ViewCube.tsx` son los 2 que ya había.

- Revisor (agente de contexto limpio, solo lectura), 4 hallazgos:
  - Shift + clic sin mover dejó de sumar a la selección (el rectángulo se quedaba la pulsación). Corregido: el clic sin movimiento hace el pick aditivo en `endBox`. Comprobado: clic simple 1 pieza, Shift + clic en otra 2 piezas.
  - Supr y Retroceso borraban con el pop-up de «cambios sin guardar» o el buscador abiertos, y Retroceso se tragaba la tecla sin selección. Corregido: solo actúan con la vista visible y algo marcado. Comprobado con pop-up abierto y con el buscador abierto: la selección sigue y no se borra nada.
  - Borrar una pieza reconstruía la escena y perdía el ángulo y el cubo parpadeaba. Corregido: si las piezas nuevas son un subconjunto de las anteriores se conserva la cámara; Reset (más piezas) vuelve al encuadre inicial. Comprobado: diferencia máxima del cubo antes y después 0.0000.
  - Anotado, no cambiado: Guardar tras importar un archivo y borrar todas sus piezas descarta la importación sin mensaje y deja la geometría anterior.

## Next
Fusionado en main el 2026-12-10 (dfb422e).
