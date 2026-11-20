# P1-04f-1b — Documento de decisión para cerrar D37 (PR #94)

Base: `ecaf587` (rama del PR #94). Solo reúne evidencias ya existentes: no hay mediciones ni pruebas nuevas, no cambia código y **no declara D37 aprobada**: formula una propuesta para que la decida la persona responsable. El PR #95 (E4) queda como borrador experimental detenido, fuera de esta decisión. Fecha: 2026-11-20.

## 1. Estado de la funcionalidad y pruebas superadas
**Defecto corregido:** el segundo guardado de una sesión perdía catálogo, unidades, vistas o planos ya guardados. Tras un guardado confirmado, lo escrito pasa a ser el origen del editor (rebase), con coordinador de guardados por destino (`README.md` §1).
| Qué | Resultado (evidencia) |
|---|---|
| Defecto reproducido y corregido | S01 rojo contra `main` (0/11) → verde; el oráculo S32 suspende el código de `main` (`README.md` §2, `perf-o1c/regression/`) |
| Matriz S01-S40 | E2E `successive-saves.mjs` **32/32**, el resto unitaria; S33b y su control negativo en `saveCoordinator.test.ts`; controles contra `main`: 3/32 y 4 problemas, como debe |
| Planos S11, S22, S29 | E2E con PDF real: ok |
| Primer guardado (S13/F02) | SHA-256 `97ccf567…` **idéntico a la referencia histórica de f-1**; S32 conserva todo en guardados sucesivos |
| O1 (menos copias en los escritores) | Mismos bytes que la cadena antigua en 241 documentos con hashes dorados, 130 000 archivos corrompidos, 480 000 intercalados y permutaciones; una diferencia hallada en malformados fue corregida y vigilada (`perf-o1b`, `perf-o1c`) |
| Suite y calidad | `npm test`: 912 pruebas, 909 pasan, 0 fallan, 3 `todo` históricos; `tsc`, `build`, `check:dist` limpios; lint: las 13 advertencias de `main` + las de scripts de medición, ninguna en `src/` |
| Otros E2E | recorridos en/de/es, carpeta P1-03, almacenamiento P1-04e, `pdf-snap`, arnés: ok |
| Integridad | sin pérdida de datos, GlobalId ajenos conservados, sin entidades huérfanas nuevas; `#id` crece de forma lineal y acotada (`README.md` §6) |
**No se ha encontrado ninguna pérdida de datos** en ninguna prueba. **Estado del PR:** `MERGEABLE`, 0 commits detrás de `main`, comprobación de Cloudflare Pages en verde.

## 2. Consumo máximo observado con O1
Medido en un equipo de 31,8 GiB (5-10 GiB libres), Node 24 y Chromium 158 **headless con disco simulado**, IFC sintéticos. Pico = memoria adicional del peor guardado sobre el RSS al empezar (mediana; máximo individual donde se indica).
| Ruta | Tamaño | Pico adicional | RSS absoluta del pico | Fuente |
|---|---|---|---|---|
| **Normal**, Node (solo composición) | 52 / 103 / 203 MiB | 367 / 822 / 1418 MiB (7,0 / 8,0 / 7,0 ×) | 674 / 1230 / 2025 MiB | `perf-o1c` |
| **Normal**, Chromium (ciclo completo) | 50 / 100 MiB | 504 / 853 MiB (10,0 / 8,5 ×; máx 902 = 8,9 ×) | 981 / 1539 MiB | `perf-o1e` |
| **Respaldo** (archivo irregular), Node | 52 / 103 / 203 MiB | 611 / 1195 / 2292 MiB (≈ 11-12 ×) | hasta 3240 MiB a 203 MiB | `perf-o1c` |
| **Respaldo**, Chromium | 50 / 100 MiB | 714-890 (máx 937) / 1712-1769 MiB (**14-18 ×**, máx 17,7-18,6 ×) | 2192-2398 MiB a 100 MiB | `perf-o1c`, `perf-o1e` |
**Cuándo se usa el respaldo:** con archivos escritos por UniFC solo si un nombre de nivel de vistas contiene `;` (texto del usuario) o hay un conjunto duplicado que comparte propiedades; en el corpus hostil de pruebas 2,8 % de los pasos, 0 con archivos bien formados.
**Duración (Chromium, normal):** clic → escritura confirmada 0,5 s (50 MiB) / 0,9 s (100 MiB); **después, la interfaz queda bloqueada otros 1,2 s / 2,4 s** (máximo 1,5 / 2,9 s) mientras se relee todo lo adoptado (`perf-o1e`).
**Memoria retenida tras guardar:** heap JS +2 MiB y memoria viva (heap + buffers) ≈ 1 × sin acumulación en 5 guardados (Node); **RSS retenida tras GC 277 / 478 MiB (5,5 / 4,7 ×)**, parte de ella textos decodificados retenidos por los lectores (`perf-e4`: −35 % / −42 % al compartir la decodificación, que no se adopta).
**Frente a `main` (importante):** `main` guarda sin releer (los bytes del editor no cambian), por lo que cuesta menos: en la medición de D37 a 100 MiB, `main` tardaba ≈ 1 s y retenía 143 MiB de RSS; con el PR #94 el ciclo tarda ≈ 3,4 s y retiene ≈ 440-480 MiB (`perf-d37` §2, `perf-o1e`). **Parte de este coste es inherente a la corrección** (adoptar lo escrito obliga a releerlo) y es el precio de no perder datos.
**No medido:** Chromium a 200 MiB, 400 MiB, Firefox y WebKit, equipos con poca RAM, el selector de archivos real, escritura real a disco.

## 3. Riesgos reales y limitaciones documentables
**Riesgos que podrían impedir la entrega (a decidir, no resueltos por las mediciones):**
1. **Agotamiento de memoria en equipos modestos o con archivos mayores de 100 MiB.** El pico es ≈ 8-10 × el archivo (hasta ≈ 18 × con el respaldo) sobre una base que ya ocupa memoria. Si el navegador mata la pestaña, no se puede capturar y el trabajo sin guardar se pierde. Un error de JavaScript sí se captura: `saveIfc` lo registra y avisa del fallo (`IFCViewer.tsx`, `catch` final). No hay medición en equipos pequeños: **no se puede garantizar un tamaño máximo**.
2. **El ciclo de guardado es 3-4 × más lento que en `main` a 100 MiB** y bloquea la interfaz ≈ 2,4 s. No hay pérdida de datos, pero es una regresión de experiencia frente a `main` para archivos grandes.
3. **Evidencia de la ruta real incompleta:** todos los E2E usan un simulador de manejadores de archivo, no el selector real de Chrome/Edge (guardar «en el sitio» sobre un archivo real).
**Limitaciones que pueden documentarse sin bloquear:** fecha y tamaño no detectan una modificación externa que los conserve y no hay comparar-y-escribir atómico (`README.md` §9); la generación de escrituras solo ve esta pestaña; un archivo > 256 MiB (`WHOLE_FILE_LIMIT`) se abre de forma limitada y **no se guarda** (guardia previa, S17); medidas solo en Chromium y con archivos sintéticos; el pico y la duración crecen con el tamaño y con el uso del respaldo; **el defecto preexistente de eliminación de unidades compartidas** (viene de `main`, PR #69) sigue abierto y aparte.

## 4. Propuesta para aprobar D37 en una primera entrega (a decidir por la persona responsable)
El presupuesto relativo provisional del plan §4.3 (retenida ≤ base + 1,1 ×; pico ≤ base + 1,5 ×; tiempo ≤ base + 15 %) **no se cumple**, salvo en memoria viva medida como heap + buffers (≈ 1 ×; esa medida **no incluye** los textos externos que retienen los lectores, ver §2), y no es un criterio cerrado. Propuesta proporcionada:
1. **Cerrar D37 para la primera entrega como un presupuesto de referencia medido, no como garantía**: aceptar el consumo de la §2 como el comportamiento conocido de O1, con la redacción explícita de que **no es un tope garantizado** y que se midió hasta 100 MiB en Chromium (200 MiB solo en Node).
2. **Dispensar (waiver) por escrito los tres criterios relativos provisionales**, con sus cifras reales, y fijar como criterio de aceptación solo lo que ya se cumple: **sin pérdida de datos, memoria viva (heap + buffers) ≈ 1 × sin acumulación en guardados sucesivos, equivalencia byte a byte y primer guardado idéntico**; la RSS retenida (≈ 5 ×, medida tras el último guardado) se documenta como limitación conocida, no como criterio.
3. **Documentar** (en la FTD y en las notas de producto) las limitaciones de la §3 y el comportamiento por tamaño.
4. **No fijar un tope absoluto de pico**: no hay mediciones en equipos pequeños que lo sustenten.
5. Las optimizaciones adicionales (E4, E1, E2-E3) quedan **fuera de esta entrega**, como seguimiento posible; el PR #95 permanece como borrador.
**Decisión de producto que requiere autorización expresa** (no la puedo tomar yo):
- **P1. ¿Se acepta la regresión frente a `main` (≈ 3,4 s por guardado a 100 MiB, interfaz bloqueada ≈ 2,4 s, picos de 8-10 ×) como coste de la corrección?** Sí/No.
- **P2. ¿Cómo se informa el tamaño recomendado?** (A) solo documentación («probado hasta 100 MiB; sin garantía por encima»), sin cambios en la aplicación —**opción propuesta**—; (B) aviso suave en la aplicación a partir de un tamaño que fije producto, en un PR aparte con textos DE/EN/ES; (C) límite duro (no recomendado: nada lo sustenta, y cambia el alcance de edición).
- **P3. ¿Se programa un seguimiento de rendimiento?** Si sí, qué etapa y con qué criterio de éxito (E4 no cumplió el objetivo de pico; E1/E2-E3 siguen sin probarse).
**Sobre los 50 MiB:** el límite de 50 MiB es el límite **provisional por blob del almacén versionado** (P1-04b/c, decisión D2) y afecta a las versiones de P1-04f-3 (`too-large`); **no es el límite de edición ni de guardado de este PR** y esta propuesta no lo toma como tal. Cómo se combinan ambos límites es una decisión de P1-04f-3.

## 5. Comprobaciones mínimas que faltan antes de fusionar el PR #94
(No se repite nada ya acreditado: la matriz, F01/F02, los E2E, la equivalencia de O1 y las mediciones están hechas.)
1. **Decisión escrita de D37** (§4: P1, P2 y, si procede, P3) y su registro en la FTD.
2. **Confirmación del auditor** sobre los dos puntos que el PR dejó pendientes: la interpretación del reintento tras un fallo de `write()` (`README.md` §9.2) y la aceptación como limitaciones de lo no ejecutado en E2E (S33b, S39, S37 y S14 solo unitarias).
3. **Una comprobación manual con el selector real de Chrome/Edge** (abrir un IFC, editar, «Guardar», editar otro grupo, guardar de nuevo y reabrir el archivo): el único camino cuya evidencia es solo simulada. Diez minutos, no una prueba de estrés; si no se hace, debe quedar aceptada como limitación por escrito.
4. **Actualizar la FTD** (`02-DOCS/wiki/ftd/p1-04f-1b-successive-saves.md`): las cifras de rendimiento del apartado «Resultados» son las anteriores a O1 (sustituir por las de la §2), añadir O1, el hallazgo de la relectura y el PR #95, y marcar las tareas hechas. Solo documentación.
5. **Antes del merge, la comprobación habitual:** que la rama siga sin commits detrás de `main` (hoy 0) y la comprobación de Cloudflare Pages en verde; repetir solo las pruebas afectadas si `main` cambia.
6. **Higiene del repositorio (regla de cierre del FTD):** el árbol local tiene una modificación de `ifcopenshell.txt` ajena a este trabajo, que no se ha tocado ni se incluye en ningún commit; hay que decidir qué hacer con ella antes de cerrar la FTD.
