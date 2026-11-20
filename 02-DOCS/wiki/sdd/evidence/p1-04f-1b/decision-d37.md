# P1-04f-1b — Documento de decisión para cerrar D37 (PR #94)

Base: `ecaf587` (rama del PR #94); decisiones de la auditoría registradas sobre `fcef18f`. Solo reúne evidencias ya existentes: no hay mediciones ni pruebas nuevas y no cambia código. **Estado: D37 cerrada por excepción documentada para la primera entrega (§4); el presupuesto provisional NO se considera cumplido y las cifras no son garantías.** El PR #95 (E4) queda como borrador experimental detenido, fuera de la entrega. La fusión del PR #94 sigue sin autorizar. Fecha: 2026-11-20.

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

## 4. D37: cerrada por excepción documentada para la primera entrega
**Decisión de auditoría independiente sobre `fcef18f` (2026-11-20):** favorable al cierre de D37 **por excepción documentada**. **No se considera cumplido el presupuesto provisional** (el relativo del plan §4.3: retenida ≤ base + 1,1 ×, pico ≤ base + 1,5 ×, tiempo ≤ base + 15 %); **se acepta el rendimiento medido y el riesgo residual, sin convertir las medidas en garantías**. No se fija un tope absoluto de pico: no hay mediciones en equipos pequeños que lo sustenten.
**Criterio de aceptación efectivo de esta entrega:** sin pérdida de datos; memoria viva (heap + buffers) ≈ 1 × sin acumulación en guardados sucesivos; equivalencia byte a byte; primer guardado idéntico a f-1. La RSS retenida (≈ 5 ×, medida tras el último guardado) y los picos de la §2 son **limitaciones conocidas**, no criterios.
**Decisiones de producto adoptadas:**
- **P1 — aceptada:** el coste de rendimiento de la corrección (≈ 3,4 s por guardado a 100 MiB con la interfaz ocupada ≈ 2,4 s, picos de ≈ 8-10 × en la ruta normal y hasta ≈ 18 × con el respaldo), con las limitaciones de la §3 documentadas.
- **P2 — opción A:** informar en la documentación de las mediciones hasta 100 MiB en Chromium (200 MiB solo en Node), **sin aviso nuevo en la aplicación ni límite artificial**. No se presupone que los 50 MiB del almacén versionado (límite provisional por blob de P1-04b/c, D2) sean el límite general de edición: cómo se combinan ambos es una decisión de P1-04f-3.
- **P3:** E1-E4 (y O2) quedan como posibles trabajos futuros; **no se inicia ninguno ahora**. El PR #95 (E4) es un experimento en borrador, detenido por no alcanzar su objetivo de pico, y queda fuera de la entrega.
**Confirmaciones de la auditoría:** (1) aceptada la interpretación del reintento tras un `write()` fallido: doble comprobación de metadatos, protección de generaciones y `close()` incierto siempre bloqueante; (2) aceptadas las coberturas unitarias de S33b, S39, S37 y S14. Los E2E de planos S11/S22/S29 ya se ejecutaron (`ui-plans/`, y de nuevo en la regresión de `perf-o1c`).
**Texto a mantener en la documentación de producto (P2-A):** «Probado en Chrome (Chromium) con archivos IFC de hasta 100 MiB; el guardado necesita varias veces el tamaño del archivo en memoria durante el guardado y la interfaz puede quedar ocupada unos segundos con archivos grandes. No hay garantía de memoria por encima de 100 MiB ni en equipos con poca RAM.»

## 5. Estado de las comprobaciones previas al merge del PR #94
| # | Comprobación | Estado |
|---|---|---|
| 1 | Decisión escrita de D37 (P1, P2, P3) y su registro en la FTD | **Hecha** (§4 y FTD) |
| 2 | Confirmación del auditor: reintento tras `write()` fallido y coberturas unitarias S33b/S39/S37/S14 | **Hecha** (§4) |
| 3 | Comprobación funcional con el selector **nativo** de Chrome/Edge (abrir una copia de prueba, modificar, guardar en un archivo físico, modificar otro grupo, guardar sobre el mismo archivo, reabrir desde disco) | **No realizada.** El selector de archivos del sistema es un diálogo del sistema operativo que Playwright no puede operar; accionarlo con pulsaciones de teclado sobre un escritorio en uso, con otras aplicaciones abiertas, no es seguro, y sustituirlo por el simulador no es la comprobación pedida. Pendiente de una persona con acceso interactivo, o aceptación por escrito como limitación |
| 4 | FTD actualizada (decisiones, excepción de D37, cifras finales de O1, apartados históricos corregidos, PR #95 fuera de la entrega) | **Hecha** |
| 5 | Sin commits por detrás de `main` y checks del PR | **Comprobado** (ver el estado efectivo en la entrega): 0 detrás de `origin/main`, `MERGEABLE`, `CLEAN`, única comprobación (Cloudflare Pages) en verde |
| 6 | Modificación local de `ifcopenshell.txt`, ajena a este trabajo | Sin tocar y fuera de todo commit; hay que decidir qué hacer con ella antes de cerrar la FTD |
**Estado:** la fusión del PR #94 **no está autorizada todavía**; queda la autorización final tras la comprobación 3 o su aceptación por escrito.
