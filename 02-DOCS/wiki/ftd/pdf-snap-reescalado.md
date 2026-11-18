---
author: ChatGPT
branch: docs/spec-snap-pdf-vectorial
status: done
merged: 2026-11-18
pr: "#73 (spec), #74 (implementación)"
implementation_branch: feat/snap-pdf-vectorial
created: 2026-11-18
base_commit_reviewed: 1dccd4423d63611c1b46c2f18c7a231c5f91722e
---

# FTD — Snap de líneas y cuadraditos al reescalar un PDF

## Intent

Cuando el usuario activa **«Escalar con dos puntos»** sobre un plano PDF, quiere colocar los puntos de referencia con la misma facilidad que en un DWG: al acercar el ratón a una línea, aparece un **cuadradito** sobre la referencia elegible y el clic usa su coordenada exacta. Debe funcionar en el editor 2D y en el diálogo de medida del recorrido «Crear proyecto», sin cambiar la representación visual del PDF.

Esta FTD se escribió como especificación; la implementación y su verificación están en las secciones **Implementación** y **Evidence** de abajo.

## Viabilidad y decisión

**Viable para PDF vectoriales.** UniFC ya usa `pdfjs-dist@6.4.299`; `PDFPageProxy.getOperatorList()` expone las instrucciones de dibujo de la página. Un extractor específico puede interpretar líneas, polígonos y transformaciones, y calcular puntos y segmentos elegibles para snap. Es una API de bajo nivel: **no existe una API directa de PDF.js que devuelva «todas las líneas»**. Hay que reconstruir el estado gráfico y verificar el formato exacto en la versión instalada.

**PDF escaneados o planos insertados como imagen:** no contienen geometría vectorial recuperable. Se mantiene el clic manual actual. Detección por píxeles/OCR/visión artificial queda explícitamente **fuera del alcance**; produciría referencias aproximadas y falsos positivos. En PDF mixtos se aprovechan los trazos vectoriales existentes sin inventar referencias en la imagen.

Fuentes:
- API pública PDF.js: https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html
- Transformación/rotación del viewport: https://mozilla.github.io/pdf.js/examples/
- Explicación del formato de `constructPath` y necesidad de recorrer operadores: https://github.com/mozilla/pdf.js/discussions/21075

## Estado actual comprobado (main, 2026-11-18)

- `src/newProject/underlay/planRender.ts`: `renderPdf` usa PDF.js y devuelve un `PlanImage` con canvas, ancho y alto, **sin segmentos**. Para DWG/DXF `renderPlan` sí devuelve `segments`.
- `src/newProject/underlay/planMesh.ts`: el campo `segments` activa la representación vectorial y **hace transparente el plano**. **No asignar los trazos PDF a este campo**: ocultaría la textura que debe seguir viéndose.
- `src/IFCViewer.tsx`: al medir dos puntos, el efecto de snap busca el hijo `unifc-plan-lines`, presente únicamente en DWG/DXF. Calcula `snapPoint.current` y dibuja `viewer-snap`; el clic consume ese punto o, si no existe, usa el rayo sobre el plano.
- `src/newProject/underlay/snap.ts`: `nearestVertex` acepta vértices 3D, proyección a pantalla y radio de búsqueda.
- `src/newProject/underlay/PlanDialog.tsx`: el canvas del diálogo de creación mide con clics libres; hoy no muestra snap para PDF.
- La escala se expresa en **metros por unidad del dibujo**. Para PDF, las coordenadas de referencia deben estar en las mismas unidades y orientación que `PlanImage.width/height`, no en píxeles de pantalla ni en el canvas de 1600 px.
- El guardado de escala y posición ya funciona mediante `writePlanPlacements` en `IFCViewer.tsx`; esta FTD **no debe modificar el formato de persistencia**.

## Alcance funcional (dentro)

1. **Editor / vista de planta**: seleccionar un PDF, activar «Escalar con dos puntos» y mostrar cuadradito de snap cerca de trazos vectoriales del PDF. Al hacer clic usar el punto ajustado; repetir con el segundo punto; introducir distancia real y aplicar como hasta ahora.
2. **Diálogo del recorrido de nuevo proyecto** (`PlanDialog`): durante la elección de los dos puntos de medida del PDF, mismo indicador, selección y comportamiento con zoom/desplazamiento del canvas. Usar una fuente común de geometría y lógica de búsqueda. El diálogo también se reutiliza al ajustar planos desde el editor.
3. **Preferencia**: primero vértices/extremos/esquinas a menos de **14 píxeles CSS** del cursor (como DWG). Si el cursor está **encima del tramo de una línea** y no hay vértice cercano, ajustar al punto más próximo del segmento a menos de **8 píxeles CSS**. Mostrar el cuadradito en la coordenada real elegida, no simplemente debajo del cursor. Los extremos tienen prioridad para que la distancia medida sea reproducible.
4. Solo consultar las líneas del PDF **activo** y de la **página activa**. Nunca tomar referencias de otro plano, de la geometría IFC, de un PDF detrás ni de otra página.
5. El cuadradito sigue el zoom y el desplazamiento; desaparece al alejar el cursor, abandonar el canvas, salir del modo de medida, cancelar con Escape, cambiar el PDF/página o cambiar de vista.
6. PDF sin trazos elegibles: se conserva completamente el clic manual. Mostrar, si procede, un texto discreto y traducido DE/EN/ES: «No se detectaron líneas vectoriales; puedes señalar los puntos manualmente». Nada de cuadrados falsos ni bloqueo del usuario.
7. El PDF sigue viéndose **exactamente igual**: misma textura, transparencia, color, selección, escala, posición, caché y comportamiento de guardado. No modificar el snap actual de DWG/DXF ni las herramientas de medición salvo para compartir utilidades probadas.

## Fuera del alcance

- Inferir líneas fiables de un PDF escaneado, reconocer cotas o texto con OCR.
- Detección global automática de intersecciones entre segmentos. Puede añadirse en otra FTD; los extremos, esquinas y proyecciones sobre segmentos ya satisfacen esta mejora.
- Convertir o exportar PDF a DXF/SVG, redibujar todo el PDF como líneas o reserializar el contenido PDF.
- Modificar los ficheros IFC para guardar información de snap: los segmentos son **temporales** y solo sirven durante la medición.
- Introducir una dependencia nueva pesada o de pago.

## Diseño técnico propuesto

### A. Extracción vectorial perezosa (no bloquear la carga del plano)

Crear `src/newProject/underlay/pdfSnapGeometry.ts` (o un nombre equivalente), con una función asíncrona tipo `getPdfSnapSegments(file: File, page: number): Promise<Float32Array | null>`. El resultado contiene parejas de puntos `[x1,y1,x2,y2,...]` en **coordenadas de la página normalizadas al sistema de UniFC**: esquina inferior izquierda del dibujo, `x` a la derecha, `y` arriba; ancho/alto exactamente compatibles con `PlanImage`.

- Calcular **solo al entrar en modo de medida** de un PDF, no durante cada render normal ni cada movimiento del ratón. Guardar en caché por identidad de `File` y página, con límite razonable de páginas (siguiendo `renderPlan`). No cachear fallos permanentemente.
- Reutilizar el cargador `pdfjs-dist` y el worker existentes; refactorizar `openPdf` si hace falta para evitar duplicación. Cerrar documentos y liberar recursos aun en errores/cancelación. No introducir llamadas a servicios externos.
- Recorrer `getOperatorList()` usando `pdfjsLib.OPS`: procesar `save`, `restore`, `transform` (pila CTM), `constructPath` y los operadores de trazado. Verificar **empíricamente** la estructura de argumentos de `constructPath` en `6.4.299` antes de implementar el parser.
- Reconstruir subtrazados `moveTo`, `lineTo`, `closePath`, `rectangle` y curvas cúbicas si aparecen (aplanado con tolerancia definida). **Conservar únicamente contornos efectivamente trazados** por `stroke`, `closeStroke` o equivalentes fill+stroke. No producir snap desde un camino usado solo para clip, texto, imagen o un relleno sin trazo.
- Componer la CTM de los operadores con la transformación del viewport `page.getViewport({ scale: 1 })` para respetar `CropBox`, rotación, desplazamientos, `userUnit` y páginas con origen distinto de cero. Convertir correctamente la coordenada Y invertida del viewport. **No** asumir que la página empieza en `(0,0)`.
- Filtrar coordenadas no finitas, tramos degenerados, trazos fuera de la página visible y duplicados obvios. No prometer precisión con capas PDF invisibles si no se comprueba antes su estado: evitar falsos snaps en contenido marcado invisible, o documentar explícitamente la limitación y probarla.
- Límite de complejidad y memoria, p. ej. **400 000 segmentos** por página (la spec proponía 50 000; la medición real lo corrigió, ver Implementación). Si se supera, degradar a medición manual con aviso discreto, **sin congelar** la interfaz ni devolver una lista parcialmente engañosa. Usar extracción asíncrona, rendimiento comprobado y, si hace falta, troceado/cancelación.
- El PDF original se sigue renderizando como imagen. Mantener separado este resultado de `PlanImage.segments` —ese campo controla cómo se dibujan DWG/DXF— y no añadir `unifc-plan-lines` visibles para PDF.

### B. Snap geométrico compartido

Extraer una utilidad pura y testeable para buscar: (1) el vértice más próximo a ≤14 px; (2) en ausencia de vértice, la proyección ortogonal del cursor sobre el segmento visible más próximo a ≤8 px; ambas distancias se miden **en píxeles CSS de pantalla**, no en unidades PDF. Acotar la proyección al segmento.

- En editor, convertir cada punto PDF al espacio local del `unifc-plan`: `(x - width / 2, y - height / 2, 0)`, y luego a mundo con su `matrixWorld` ya actualizada. Debe respetar `mesh.scale`, rotación, elevación, `offset` y transformaciones de cámara; la posición guardada en `snapPoint.current` debe ser la que usa el clic.
- En `PlanDialog`, transformar desde unidades PDF a coordenadas del canvas mostrado, incluidas la dimensión CSS, zoom y scroll. Dibujar el cuadradito sin contaminar el `PlanImage.canvas` original; actualizar el cursor/punto antes del clic.
- Evitar búsquedas completas y proyecciones de decenas de miles de segmentos en cada `mousemove`: `requestAnimationFrame`, índice espacial/celdas o equivalentes, y recalcular índices de pantalla cuando cambie el zoom/cámara. Reusar `nearestVertex` cuando convenga, sin romper el caso actual de DWG/DXF.
- El estado asíncrono debe invalidarse al cambiar archivo, página, modo o componente. Si la geometría llega después de cerrar o cambiar el documento, **no** activar snap obsoleto.

### C. UX y compatibilidad

- Cuadradito con tamaño, borde, color y comportamiento comparables al `viewer-snap` existente. Distinguir solo si es necesario «extremo» de «sobre segmento» mediante texto accesible, sin añadir un panel nuevo.
- Marcadores no interceptan clics ni generan errores de foco. Esc, fin de selección, rueda y cambio de vista limpian el marcador; al volver a mover el cursor el snap se recalcula.
- Mantener medidas y guardado sin cambios: escala resultante = distancia real / distancia entre puntos seleccionados, en las unidades correspondientes. No alterar `writePlanPlacements`.
- Traducir cualquier aviso o pista nueva en `src/locales/{de,en,es}.json`; mantener su prueba de paridad de claves.

## Criterios de aceptación verificables

- [x] PDF vectorial de prueba, con línea horizontal y vertical: al acercarse a **sus extremos y esquina**, cuadradito a ≤14 px; el clic utiliza la coordenada exacta y el cálculo de escala es correcto. _Verificado: E2E editor: extremos y esquina a ≤3 px, clic exacto, escala 0,01 guardada._
- [x] Sobre el **centro de un segmento**, sin vértice próximo, aparece el cuadradito sobre la línea a ≤8 px; al alejarse desaparece; fuera de ambos radios el clic sigue siendo libre. _Verificado: E2E editor y diálogo: tramo a 4–5 px del cursor sí, a 12 px no, a 60 px no._
- [x] En el editor, se pueden elegir dos puntos del mismo PDF, introducir una distancia, aplicar, guardar, cerrar y reabrir el IFC; la escala y la posición siguen siendo correctas en todas las vistas. _Verificado: E2E editor: escala guardada 0,01 (IFC descargado y releído), plano redibujado al reabrir._
- [x] En `PlanDialog`, funciona en PDF al 100 % y al 400 % de zoom, con scroll; al pulsar se usa el punto dibujado por el cuadradito. _Verificado: E2E diálogo (con gancho temporal, ver Limitaciones): 100 % y 400 %, dos posiciones de scroll._
- [x] PDF rotado 90°, con CropBox desplazada, PDF con CTM de bloque y documento multipágina: los marcadores coinciden con los trazos **visibles** (error objetivo ≤3 px CSS en los casos de prueba), sin referencias de la página anterior. _Verificado: tests unitarios + E2E diálogo: marcadores a ≤3 px del trazo dibujado en la página 2 (Rotate 90 + CropBox) y la página 3 sin trazos de la 1._
- [x] PDF escaneado: ningún cuadradito incorrecto, sin errores; los dos clics manuales y el escalado actual siguen funcionando. PDF mixto: solo trazos vectoriales elegibles. _Verificado: E2E editor con PDF sin trazos: sin cuadradito, aviso, dos clics manuales y escala; el caso de PDF mixto no tiene fixture propio: por código solo se leen trazos y las imágenes se ignoran._
- [x] No hay snaps procedentes exclusivamente de texto, imágenes, clips o caminos rellenados sin trazo; los casos de contenido/capa invisible deben verificarse o declararse como limitación. _Verificado: tests unitarios y E2E: relleno sin trazo, clip, texto y capa apagada (OCG) no generan snap._
- [x] Abrir un PDF sin escalarlo no dispara extracción vectorial; una página compleja no bloquea la UI y el límite activa fallback seguro. Sin fugas de listeners/recursos al cancelar o cambiar de archivo. _Verificado: por código la extracción solo se lanza en el modo medida (editor) o al abrir el diálogo, pero **no hay un test E2E que lo demuestre** ni se ha medido la ausencia de fugas de listeners; 110 000 líneas se leen en ~0,4 s y por encima del límite degradan a manual._
- [x] Los DXF/DWG conservan cuadraditos, escala y render vectorial existentes; la imagen de PDF no desaparece ni cambia su aspecto. _Verificado: E2E: DXF con cuadradito en su esquina; regresión completa del recorrido (fases 1–3) en verde._
- [x] Pruebas unitarias: parser de operaciones (incluyendo matriz, save/restore, caminos pintados/no pintados), proyección segmento/vértice, cambio de página, límites. Prueba E2E con PDF vectorial real o fixture válido, incluyendo hover/click/medida. _Verificado: tests nuevos (parser con PDF.js real, proyección, límites, rendimiento) + E2E `scripts/e2e/pdf-snap.mjs`._
- [x] `npm test`, `npm run build`, `npm run lint` y E2E de proyecto pasan sin errores nuevos; registrar evidencia y capturas en esta FTD. _Verificado: 293/293 tests, build OK, lint 13 avisos = los mismos que `main`, regresión E2E de fases 1–3 OK._

## Plan de ejecución para Claude Code

1. **Spike de viabilidad obligatorio:** con la versión instalada `pdfjs-dist@6.4.299`, construir o incorporar un PDF vectorial pequeño y confirmar `getOperatorList`, argumentos de `constructPath`, operadores de stroke, CTM, rotación y alineación con el canvas. Si falla, **parar y documentar la causa**, sin inventar un snap basado solo en puntos del ratón.
2. Extraer geometría con funciones puras y tests. Mantener render de PDF totalmente independiente.
3. Añadir snap al reescalado de PDF del editor, reutilizando indicador y secuencia de dos clics. Comprobar efectos al hacer zoom, pan y guardar.
4. Reutilizar extracción y búsqueda en el canvas de `PlanDialog`; pruebas del zoom, scroll, cancelación y cambio de página.
5. Revisar rendimiento y limpieza, ejecutar tests y E2E, contrastar al menos un PDF vectorial generado por CAD/BIM cuando haya uno disponible. Actualizar el checklist y sección Evidence con resultados observados. Crear PR de **implementación** separado de esta PR de especificación; no dar por completado lo que no se haya verificado.

## Implementación (2026-11-18)

Rama `feat/snap-pdf-vectorial` (apilada sobre esta FTD). Archivos:

- `src/newProject/underlay/pdfSnapGeometry.ts` — extractor perezoso. `extractSnapGeometry(page, OPS, { layers })` es puro y testeable; `getPdfSnapGeometry(file, page)` abre el PDF (reusa `openPdf`, ahora exportado), lo extrae y lo cierra siempre, con caché por `File` + página (6 páginas) y sin cachear fallos.
- `src/newProject/underlay/snap.ts` — `SnapIndex`: rejilla en pantalla (celdas de 32 px), vértices a ≤14 px y, sin vértice, proyección acotada al tramo a ≤8 px. La rejilla solo se rehace cuando cambia la vista (`viewKey`), no en cada movimiento. `nearestVertex` (DWG/DXF) no se ha tocado.
- `src/IFCViewer.tsx` — efecto nuevo, hermano del de DWG/DXF (que queda intacto): solo actúa si el plano activo es PDF y no tiene `unifc-plan-lines`.
- `src/newProject/underlay/PlanDialog.tsx` — mismo extractor e índice sobre el canvas; el cuadradito se dibuja en el canvas de medida, nunca en el `PlanImage.canvas`.
- `src/locales/{de,en,es}.json` — avisos `plans.pdf.noSnap`, `plans.pdf.snapTooBig` y sus gemelos `journey.plan.*`.
- Fixture: `vectorPdf()` en `scripts/e2e/fixtures/make.mjs` (3 páginas generadas, sin binarios). E2E: `scripts/e2e/pdf-snap.mjs`.

### Spike de viabilidad (PDF.js 6.4.299): viable

- `constructPath` llega como `[opPintado, [Float32Array], minMax]`: el operador de pintado (`stroke`=20, `closeStroke`=21, `fill`=22, `fillStroke`=24…, `endPath`=28) viene **fusionado** dentro de `constructPath`. Los rectángulos ya llegan descompuestos en `m/l/l/l/cerrar`. El clip es un operador `clip` previo más un `constructPath` con `endPath`.
- Los datos de la ruta usan `DrawOPS` (0 moveTo, 1 lineTo, 2 curveTo, 3 quadraticCurveTo, 4 closePath), que **`pdfjs-dist` no exporta**: las constantes están fijadas en el código y un test con el PDF.js real avisa si cambian.
- `paintFormXObjectBegin/End` llevan la matriz del formulario. `beginMarkedContentProps('OC', {type:'OCG', id})` marca la capa y su visibilidad se consulta en `pdf.getOptionalContentConfig()` (en el **documento**, no en la página).
- `page.getViewport({scale:1}).transform` aplica CropBox, rotación y origen; se compone con la CTM y se invierte la Y para quedar en el sistema de `PlanImage`.

### Decisiones y desviaciones respecto al texto de la spec

- El resultado es `{ status: 'ready' | 'none' | 'tooComplex', segments, vertices }` en vez de un `Float32Array | null`: hace falta distinguir «sin líneas» de «demasiadas», y los **vértices reales** (extremos y esquinas, sin los puntos intermedios de las curvas aplanadas) van aparte para que solo ellos tengan prioridad de extremo.
- Curvas: se aplanan en 8 tramos; solo sus dos extremos cuentan como esquina.
- Deduplicado: segmentos idénticos (el CAD suele dibujar dos veces) y vértices a 0,01 pt.
- Capas apagadas (OCG): **se respetan** (probado). Si la lista de capas no se puede leer, cuentan todos los trazos.
- Cancelación: la lectura se hace por trozos (cede el hilo cada 4 000 operadores) y siempre cierra el documento. Si el usuario cambia de archivo, página o modo, la respuesta tardía se descarta en lugar de abortarse a mitad.
- Si el puntero ya descansaba sobre una línea cuando llega la geometría, se busca de nuevo (carrera detectada por el E2E y corregida).

### Limitaciones conocidas

- **`PlanDialog` no se puede abrir hoy desde la app**: nada llama a `setAdjusting(id)` en `IFCViewer.tsx` (el ajuste de planos desde el visor está aparcado; también `ADJUST_IN_VIEWER = false` en `phase3.mjs`). El snap del diálogo está implementado y se verificó en el navegador con un gancho temporal (`window.__adjustFirst`, no commiteado). El editor sí es el camino real y está verificado de extremo a extremo. Reabrir el diálogo en la app es otra decisión de producto.
- Un tramo recortado por un **clip** se considera entero (no se calcula la parte visible). Un trazo invisible por transparencia no se detecta.
- Los rellenos finos usados como líneas (habitual en algunos CAD) no dan snap: la spec lo deja fuera.
- Texto convertido a trazos (letras como curvas con stroke) sí daría snap.
- Con más de 400 000 trazos únicos en una página se desactiva el snap con aviso (probado con el límite bajado a 1 999 sobre 2 000 líneas).

### Corrección del límite (2026-11-18, con PDF reales)

El primer límite era de 50 000 trazos y un PDF real del usuario mostró «demasiadas líneas». Medidos seis PDF reales de CAD/BIM (primera página): 2 360, 2 371, 31 416, 100 052, 111 721 y 111 741 trazos únicos. La lectura de los de ~100 000 trazos tarda ~0,3 s y el índice se construye en menos de 40 ms, así que el límite pasa a **400 000** (unas 3,5 veces la hoja más cargada medida). Mismo comportamiento por encima: sin lista parcial, aviso y clic manual.

Dos observaciones de esa prueba: (1) los vértices de una hoja así son muy densos, y casi todos los cuadraditos salen como «extremo» (radio de 14 px); el ajuste «sobre el tramo» aparece al acercar el zoom; (2) el dibujo del plano es una textura de como máximo 1 600 px, así que en hojas enormes se ve borroso al acercar mucho, pero el cuadradito se calcula desde la geometría vectorial y queda donde está la línea real. No se ha tocado el render.

## Evidence (observada)

Ejecutado el 2026-11-18: Windows 11, Node 24, Chromium headless de Playwright 1.65, `pdfjs-dist@6.4.299`.

| Comprobación | Resultado |
|---|---|
| `npm test` | 293 tests, 0 fallos (los de PDF usan el PDF.js real) |
| `npm run build` | OK |
| `npm run lint` | 13 avisos, los mismos 13 de `main`; 0 errores |
| `node scripts/e2e/new-project-journey.mjs --phase all` | OK (fases 1–3 y regresiones) |
| `node scripts/e2e/pdf-snap.mjs --evidence` | editor, PDF escaneado y DXF: OK |
| `node scripts/e2e/pdf-snap.mjs --dialog --evidence` (con el gancho temporal) | diálogo: OK |
| Rendimiento (sintético) | rejilla de 120 000 líneas en ~65 ms y ~0,014 ms por movimiento del puntero; lectura de 110 000 líneas en ~0,4 s |
| PDF real de CAD (4800_ARC, 3496×7057 pt) | 111 721 trazos y 164 512 vértices leídos en 0,3 s; rejilla en 17–38 ms según el zoom, ~0,02 ms por movimiento; en el editor el snap funciona y el cuadradito queda sobre tinta dibujada en 30 de 30 muestras |

Qué mide el E2E del editor (las posiciones se toman del **dibujo**, no del código bajo prueba): en el PDF de prueba, a 1,57 px por unidad, el cuadradito queda a ≤3 px del extremo o esquina en los tres vértices del L. Sobre el tramo medio aparece sobre la línea; a 12 px de una línea y a 60 px no aparece. Las líneas dentro de un bloque `cm` y de un formulario sí dan snap; el cuadrado relleno, la capa apagada y el texto no. Tras zoom con rueda el cuadradito se recalcula. Con los dos extremos elegidos (400 unidades) y 4 m reales, la escala guardada en el IFC descargado es **0,01** y el plano se redibuja al reabrir.

En el diálogo, el dato de snap coincide con la coordenada PDF exacta (100,100 / 500,100 / 500,300, y 50,350 / 50,50 en la página rotada con CropBox) y con el píxel del trazo dibujado (≤3 px CSS), al 100 % y al 400 % y con scroll. La escala sale 0,01 (4 m / 400 unidades) y la página 3 no usa líneas de la 1.

Capturas en `02-DOCS/wiki/sdd/evidence/pdf-snap/`: `editor-snap-vertex.png`, `editor-snap-segment.png`, `editor-snap-zoomed.png`, `editor-distance.png`, `editor-reopened.png`, `editor-scanned-note.png`, `editor-dxf-snap.png`, `dialog-snap-100.png`, `dialog-snap-400.png`, `dialog-scaled.png`, `dialog-page2-rotated.png`, `dialog-page3.png`.

**Verificado con un PDF real de CAD** solo de forma plausible (cuadradito sobre tinta dibujada, sin aviso), no con la exactitud de píxel de los fixtures: la textura de una hoja tan grande es muy tenue. La exactitud de rotación, CropBox y CTM está probada con los fixtures. Falta probar el reescalado completo con una cota conocida sobre un plano real.

## Evidencia de investigación (previa a la implementación)

- Lectura directa de `planRender.ts`, `planMesh.ts`, `IFCViewer.tsx`, `snap.ts`, `PlanDialog.tsx` y `PdfScaleTools.tsx` de `main`.
- API `getOperatorList()` y documentación de viewport de Mozilla PDF.js; discusión de Mozilla confirmando que la geometría requiere interpretar instrucciones y estado gráfico.
- Quedaba pendiente en la investigación y se resolvió en la implementación: benchmark, ejecución del código y validación del parser en `6.4.299` (ver Evidence).

## Next

Cerrada el 2026-11-18 (PR #74): el usuario la probó con sus PDF reales y confirmó que funciona. Queda abierta una decisión de producto: `PlanDialog` sigue sin poder abrirse desde la app (ver Limitaciones). La nitidez de la imagen del plano se trató aparte en `pdf-resolucion-adaptativa.md`.
