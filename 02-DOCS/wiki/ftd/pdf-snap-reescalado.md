---
author: ChatGPT
branch: docs/spec-snap-pdf-vectorial
status: proposed
created: 2026-11-18
base_commit_reviewed: 1dccd4423d63611c1b46c2f18c7a231c5f91722e
---

# FTD — Snap de líneas y cuadraditos al reescalar un PDF

## Intent

Cuando el usuario activa **«Escalar con dos puntos»** sobre un plano PDF, quiere colocar los puntos de referencia con la misma facilidad que en un DWG: al acercar el ratón a una línea, aparece un **cuadradito** sobre la referencia elegible y el clic usa su coordenada exacta. Debe funcionar en el editor 2D y en el diálogo de medida del recorrido «Crear proyecto», sin cambiar la representación visual del PDF.

Esta es **una especificación para Claude Code**. No se ha implementado la funcionalidad ni se ha ejecutado el proyecto al escribirla.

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
- Límite de complejidad y memoria, p. ej. **50 000 segmentos** por página (ajustable mediante medición real). Si se supera, degradar a medición manual con aviso discreto, **sin congelar** la interfaz ni devolver una lista parcialmente engañosa. Usar extracción asíncrona, rendimiento comprobado y, si hace falta, troceado/cancelación.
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

- [ ] PDF vectorial de prueba, con línea horizontal y vertical: al acercarse a **sus extremos y esquina**, cuadradito a ≤14 px; el clic utiliza la coordenada exacta y el cálculo de escala es correcto.
- [ ] Sobre el **centro de un segmento**, sin vértice próximo, aparece el cuadradito sobre la línea a ≤8 px; al alejarse desaparece; fuera de ambos radios el clic sigue siendo libre.
- [ ] En el editor, se pueden elegir dos puntos del mismo PDF, introducir una distancia, aplicar, guardar, cerrar y reabrir el IFC; la escala y la posición siguen siendo correctas en todas las vistas.
- [ ] En `PlanDialog`, funciona en PDF al 100 % y al 400 % de zoom, con scroll; al pulsar se usa el punto dibujado por el cuadradito.
- [ ] PDF rotado 90°, con CropBox desplazada, PDF con CTM de bloque y documento multipágina: los marcadores coinciden con los trazos **visibles** (error objetivo ≤3 px CSS en los casos de prueba), sin referencias de la página anterior.
- [ ] PDF escaneado: ningún cuadradito incorrecto, sin errores; los dos clics manuales y el escalado actual siguen funcionando. PDF mixto: solo trazos vectoriales elegibles.
- [ ] No hay snaps procedentes exclusivamente de texto, imágenes, clips o caminos rellenados sin trazo; los casos de contenido/capa invisible deben verificarse o declararse como limitación.
- [ ] Abrir un PDF sin escalarlo no dispara extracción vectorial; una página compleja no bloquea la UI y el límite activa fallback seguro. Sin fugas de listeners/recursos al cancelar o cambiar de archivo.
- [ ] Los DXF/DWG conservan cuadraditos, escala y render vectorial existentes; la imagen de PDF no desaparece ni cambia su aspecto.
- [ ] Pruebas unitarias: parser de operaciones (incluyendo matriz, save/restore, caminos pintados/no pintados), proyección segmento/vértice, cambio de página, límites. Prueba E2E con PDF vectorial real o fixture válido, incluyendo hover/click/medida.
- [ ] `npm test`, `npm run build`, `npm run lint` y E2E de proyecto pasan sin errores nuevos; registrar evidencia y capturas en esta FTD.

## Plan de ejecución para Claude Code

1. **Spike de viabilidad obligatorio:** con la versión instalada `pdfjs-dist@6.4.299`, construir o incorporar un PDF vectorial pequeño y confirmar `getOperatorList`, argumentos de `constructPath`, operadores de stroke, CTM, rotación y alineación con el canvas. Si falla, **parar y documentar la causa**, sin inventar un snap basado solo en puntos del ratón.
2. Extraer geometría con funciones puras y tests. Mantener render de PDF totalmente independiente.
3. Añadir snap al reescalado de PDF del editor, reutilizando indicador y secuencia de dos clics. Comprobar efectos al hacer zoom, pan y guardar.
4. Reutilizar extracción y búsqueda en el canvas de `PlanDialog`; pruebas del zoom, scroll, cancelación y cambio de página.
5. Revisar rendimiento y limpieza, ejecutar tests y E2E, contrastar al menos un PDF vectorial generado por CAD/BIM cuando haya uno disponible. Actualizar el checklist y sección Evidence con resultados observados. Crear PR de **implementación** separado de esta PR de especificación; no dar por completado lo que no se haya verificado.

## Evidencia de investigación (no de implementación)

- Lectura directa de `planRender.ts`, `planMesh.ts`, `IFCViewer.tsx`, `snap.ts`, `PlanDialog.tsx` y `PdfScaleTools.tsx` de `main`.
- API `getOperatorList()` y documentación de viewport de Mozilla PDF.js; discusión de Mozilla confirmando que la geometría requiere interpretar instrucciones y estado gráfico.
- **No realizado:** benchmark, ejecución del código, prueba manual con PDF CAD/BIM o validación del parser en `6.4.299`. Estas son condiciones explícitas de la implementación.

## Next

Validar esta FTD. Después, pedir a Claude Code que implemente exactamente este alcance en una rama de trabajo siguiendo el workflow de PR del repositorio; no incluir extracción por píxeles de PDFs escaneados en la primera entrega.
