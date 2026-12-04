---
author: bimnodes
branch: work/2026-12-04-1146
status: done
merged: 2026-12-04
pr: #157
---

# Concepto: filas de Kategorien más altas, contadores en la línea del nivel, raíl reordenado y Einstellungen › Einheiten (prototipo)

## Intención
Pulir la pantalla Konzept (continuación de `concepto-pantalla-completa-categorias-navegables.md`): que el árbol de Kategorien y el de Projektstruktur se lean igual de bien (mismas alturas de fila, iconos cuadrados del alto del texto), que los contadores vivan en la línea de arriba de cada fila con el mismo separador `|`, y dar a la persona una sección de Einstellungen donde elegir las unidades de longitud.

## Alcance
- **Kategorien** (`AnlagenTree`, solo en la página Konzept): icono cuadrado de 44 px, el alto del bloque de texto (etiqueta del nivel 14 px + número y nombre 29 px); fila con 12 × 14 px de relleno y esquinas de 16 px, de modo que mide 70 px como las de Projektstruktur (70,2). Fuera de la página Konzept el árbol no cambia. El panel de propiedades de un Objekt empieza en el margen de las tarjetas de Objekt de la lista y termina en su mismo borde derecho. La ✕ de la ruta navegable pasa a la izquierda de «Kategorie» y mide 30 px.
- **Projektstruktur** (`StructurePanel`): el número de Gebäude va a la derecha del norte verdadero del Gelände y el de Ebenen en la línea del Gebäude, ambos tras un `|`; el de Räume va a la derecha de la cota de la Ebene (y pone «0 Räume» cuando no hay). Singular correcto con uno («1 Raum», «1 building», «1 planta»). Las cotas ocupan todas el ancho de la más larga y se alinean a la derecha (una copia invisible del valor más largo fija el ancho); el código de nivel tiene ancho fijo para que las cotas queden alineadas de una fila a otra.
- **Raíl**: Kategorien, Projektstruktur, Einstellungen (icono de engranaje). Abre en Projektstruktur, como antes; «Übernehmen» sigue llevando a Kategorien.
- **Einstellungen › Einheiten**: una lista para las cotas de las plantas (por defecto mm) y otra para la altitud del Gelände (por defecto m), con mm, cm, m, km, in, ft, yd y mi. Cerrada muestra solo la unidad; abierta, cada opción con su nombre entre paréntesis y dos grupos (métrico, angloamericano). Ambas empiezan en la misma columna, tras el texto más largo. Todo se guarda en metros: cambiar la unidad convierte lo que ya hay, y se puede escribir la unidad detrás del número (`10 ft`, `25 cm`, `4"`, `10'`). Se guarda con precisión de una milésima de milímetro para que una cantidad escrita en pulgadas o pies vuelva igual; abrir y cerrar una caja sin cambiarla no redondea lo guardado.
- Fuera de alcance: **guardar la unidad elegida en el archivo IFC** (hoy vuelve a mm y m al abrir otra vez, y no cuenta como cambio sin guardar); la forma compuesta `5' 3"`; qué más contiene Einstellungen.

## Dónde cambiar (traspaso)
- `src/anlagen/units.ts` (+ `units.test.ts`): unidades, conversión, `formatHeight`, `plainLength`, `parseLength`.
- `src/anlagen/UnitSelect.tsx`: la lista a mano (un `<select>` nativo escribe el mismo texto cerrado y abierto).
- `src/anlagen/VorlageView.tsx`: estado `units`, vista `settings` del raíl, `aside(..., units)`, cuadrícula `vorlage-unit-grid`.
- `src/anlagen/AnlagenTree.tsx` + `anlagen.css`: ✕ de la ruta, margen del panel de propiedades, filas altas de Kategorien (`.vorlage-stage .anl ...`), estilos de la lista y de la sección.
- `src/concept/StructurePanel.tsx` / `.css`: contadores en la línea del nivel, `counted` (singular), cotas de ancho común (`sp-sizer` / `sp-val`), `units` en cotas y altitud.
- `src/concept/ConceptScreen.tsx`: pasa `units` al `StructurePanel`.
- `src/anlagen/texts.ts`: `viewSettings`, `settingsUnits`, `unitHeights`, `unitAltitude`, `unitNames`, `unitMetric`, `unitImperial` en de/en/es.

## Checklist
- ✅ Panel de propiedades alineado con las tarjetas de Objekt; ✕ de la ruta a la izquierda y más pequeña
- ✅ Iconos de Kategorien cuadrados del alto del texto; filas de 70 px como las de Projektstruktur
- ✅ Contadores de Gebäude, Ebenen y Räume en la línea del nivel con `|`; «0 Räume» y singulares
- ✅ Cotas del mismo ancho y alineadas a la derecha
- ✅ Raíl en el orden pedido y sección Einstellungen con su icono
- ✅ Unidades mm, cm, m, km, in, ft, yd, mi para cotas y altitud, con conversión y teclado (flechas, Enter, Escape)
- ✅ `tsc -b`, `npm run build`, `check:dist`, `npm test`
- ☐ Guardar la unidad elegida (en el IFC o en el navegador)
- ☐ Contenido de Einstellungen aparte de Einheiten
- ☐ Probar en Safari (la cuadrícula usa `subgrid`, que pide Chrome 117 o Safari 16)
- ☐ Con la ventana baja, la lista de la altitud puede cortarse por abajo (cabe a 700 px de alto)

## Evidence
- Playwright manual (Chromium, servidor con `VITE_UNIFC_P2_ANLAGEN=1`), 0 errores de consola en todas las pasadas: iconos de Kategorien 35 × 35 con el bloque de texto de 35 (luego 44 × 44 y filas de 70 frente a 70,2 de Projektstruktur); contadores `GELÄNDE | 112.7 m üNN | ↑ N | 1 BUILDING` y `BUILDING | 3 LEVELS`, `LEVEL | 00 | +3000 mm | 2 ROOMS`; cotas `−3500 mm` / `+3000 mm` / `+12000 mm` con el mismo borde derecho (cajas de 69 px); raíl `categories, project, settings`.
- Unidades: 3 m → `+9.8425 ft` / `+120 in`; 112,7 m → `123.2502 yd` / `0.070029 mi`; escribir `10 ft` con cotas en mm deja `+3048 mm`; abrir una caja y salir sin tocar no cambia el valor; teclado: dos flechas abajo y Enter eligen `km`, Escape cierra; los dos botones de la lista empiezan en x = 308.
- `tsc -b`, `npm run build` y `check:dist` limpios («none of 31 experimental markers»). `npm test`: 1317, 1317 ok, 0 fallos, 0 omitidas (7 tests nuevos de unidades). `oxlint`: solo los avisos que ya había (`LevelView.tsx`, `ViewCube.tsx`, `IFCViewer.tsx`…), ninguno en los archivos tocados.
- No se pasó el flujo completo con un `.ifc` real ni en Safari.

## Next
Decidir dónde se guarda la unidad elegida y qué otros ajustes entran en Einstellungen.
