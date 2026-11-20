# D37 — ciclo completo de guardado en Chromium: composición, escritura, adopción y lectores (P1-04f-1b, PR #94)

**Solo scripts de medición y documentación.** Ningún cambio en `src/`, escritores, `composeIfc.ts`, lectores ni coordinación de guardados (`git diff 20fb067 -- src` vacío). No se implementa E0–E4 ni nada funcional; no se aprueba ningún presupuesto; D37 sigue abierta y PR #94 sin autorización de fusión. HEAD de partida `20fb067`. Fecha: 2026-11-20.
**MEDIDO** = hay datos brutos en esta carpeta; **HIPÓTESIS** = razonamiento sin medición suficiente.

## 0. Resumen
1. **El pico máximo del ciclo ocurre DESPUÉS de que el archivo se confirma** (`close()`), no durante la composición, en 20–25 de cada 25 guardados con casi todas las combinaciones (MEDIDO, §3). Con un IFC normal de 100 MiB y la versión actual el pico conjunto es 853 MiB (8,5 ×) frente a 661 MiB (6,6 ×) de la fase de escritura.
2. **El benchmark anterior ya lo capturaba, y no lo sabíamos.** Playwright no puede sondear la página mientras el hilo principal está ocupado, así que su «confirmación» llegaba cuando el trabajo posterior ya había terminado: la ventana de `perf-o1c` y `perf-o1d` (clic → sondeo + 200 ms) equivale al **conjunto** (idéntica en todas las celdas, §3). Las cifras de Chromium de esos informes eran ya el pico del ciclo completo. **Corrijo aquí una afirmación mía** de `perf-o1d/README.md` §2.2 («fuera de la ventana que miden los benchmarks de guardado»): es cierta para los perfiles de Node (que solo componen), **falsa para Chromium**.
3. **El «Chromium 3-4 × más lento que Node» queda explicado en términos de fases (MEDIDO):** clic → `close()` tarda 0,92 s a 100 MiB (Node, solo composición: ≈ 1,0 s), y **el trabajo posterior ocupa el hilo principal otros ≈ 2,4 s (70 % del total)** antes de que la interfaz quede libre y los bytes adoptados. Qué hay exactamente dentro de esos 2,4 s (lectores, React, paneles) **no está aislado** (HIPÓTESIS).
4. **Con un GC forzado en el instante de `close()`, el pico posterior cae a ≈ 5,0 × el tamaño y deja de depender del grupo guardado** (MEDIDO, §4): hay una demanda fija de ≈ 5 × el tamaño tras cada guardado, de la misma magnitud que la de los seis lectores medida en Node (5,5–6 ×). Es la **HIPÓTESIS** más fuerte, no demostrada en el navegador sin tocar `src/`.
5. **Recomendación (§5): primera etapa funcional = E4** (lectura con una sola decodificación, sin caché persistente). No E1 sola.

## 1. Instrumentación (solo el arnés; `git diff 20fb067 -- scripts`)
`scripts/perf/save-peak-browser.mjs` (opción `--post-ms N`, por defecto 0: el comportamiento anterior no cambia), `save-peak-browser-sweep.mjs` (`--post-ms`, `--gc-at-commit`), nuevo `scripts/perf/cycle-report.mjs`.
- **Marca dentro de la página:** el disco simulado anota `Date.now()` cuando se ejecuta `close()` (`window.__logT`), y esa es la confirmación física. **Una primera pasada tomaba la marca cuando Playwright noticiaba el `close()`: era un error de medida** (mezclaba el trabajo posterior en la fase de escritura). Se conserva como dato bruto aparte: `browser-poll-window-first-pass/` y `cycle-report-poll-window-first-pass.md` (50 MiB). No se usa en ninguna conclusión.
- **Fases del mismo guardado (nunca sumadas de ejecuciones distintas):** escritura = clic → `close()`; posterior = `close()` → +3000 ms, **sin GC**; conjunto = ambas. Muestreo del RSS del renderer cada ≈ 20 ms por un proceso del sistema (fuera del navegador).
- **Sondas pasivas en la página:** tareas largas del hilo principal (`PerformanceObserver`, ≥ 50 ms) y número de escuchas de `beforeunload` (la app registra una mientras hay trabajo sin guardar y la quita cuando adopta los bytes y no queda nada pendiente: da el instante de adopción). Una tarea larga que ya corría cuando se ejecutó `close()` cuenta por su parte posterior.
- **Ventana fija:** los 3 s son una **ventana temporal fija**, no el final del render de React (que no se puede identificar desde fuera sin tocar `src/`). La «estabilización observable» es el fin de la última tarea larga y la adopción, no una medida exacta del render.
- Experimento de atribución `--gc-at-commit` (§4): fuerza un GC en la página en el instante de `close()`. **Nunca** se usa para las cifras principales.

## 2. Diseño de la medición
Comparación `8e081e7` («antes») y HEAD (O1 corregida) con `plain`, `semicolon` y `existing-shared` (`scripts/perf/o1-scenarios.mjs`), **50 y 100 MiB, 5 repeticiones** cada combinación (60 ejecuciones, 300 guardados; se completaron todas), RAM libre 6,0-7,9 GiB, **límites de seguridad sin tocar** (25 × tamaño ≤ 40 % de la RAM libre: el 100 MiB cupió en esta pasada; en una intentona anterior con 6,0 GiB libres se había omitido, y se reintentó cuando hubo RAM). **200 MiB no se intentó** (5000 MiB estimados). Chromium 158 headless, disco simulado, `.wasm` copiado a mano a `dist` servido con `vite preview` (no es prueba del despliegue de producción). Tablas completas: `cycle-report.md` (mediana, máximo y rango); datos brutos: `browser/<escenario>/browser-<tamaño>-<base|fixed>-<rep>.json`.

## 3. Resultados del ciclo completo
Pico adicional por ejecución (el peor guardado de cada una; MiB sobre el RSS al empezar el guardado), mediana (máximo):

| Escenario | Abierto | Versión | «Definición anterior» (clic → sondeo + 200 ms) | Fase de escritura | Fase posterior (3 s) | **Conjunto** | Guardados con pico posterior > escritura | RSS absoluto conjunto |
|---|---|---|---|---|---|---|---|---|
| plain | 50,4 | antes | 786 (808) | 624 (670) | 786 (808) | **786 (808)** | 25 de 25 | 1271 (1292) |
| plain | 50,4 | HEAD | 504 (505) | 354 (415) | 504 (505) | **504 (505)** | 25 de 25 | 981 (986) |
| plain | 100,8 | antes | 1512 (1713) | 1293 (1400) | 1512 (1713) | **1512 (1713)** | 25 de 25 | 2196 (2398) |
| plain | 100,8 | HEAD | 853 (902) | 661 (713) | 853 (902) | **853 (902)** | 25 de 25 | 1539 (1585) |
| semicolon | 50,4 | antes | 861 (862) | 660 (673) | 861 (862) | **861 (862)** | 24 de 25 | 1339 (1347) |
| semicolon | 50,4 | HEAD | 890 (937) | 890 (937) | 839 (840) | **890 (937)** | 20 de 25 | 1338 (1384) |
| semicolon | 100,8 | antes | 1911 (1915) | 1542 (1629) | 1911 (1915) | **1911 (1915)** | 25 de 25 | 2594 (2597) |
| semicolon | 100,8 | HEAD | 1712 (1715) | 1314 (1428) | 1712 (1715) | **1712 (1715)** | 25 de 25 | 2398 (2400) |
| existing-shared | 50,4 | antes | 756 (757) | 713 (714) | 756 (757) | **756 (757)** | 20 de 25 | 1231 (1238) |
| existing-shared | 50,4 | HEAD | 714 (719) | 714 (719) | 500 (505) | **714 (719)** | 20 de 25 | 1032 (1035) |
| existing-shared | 100,8 | antes | 1779 (1814) | 1562 (1675) | 1779 (1814) | **1779 (1814)** | 24 de 25 | 2205 (2499) |
| existing-shared | 100,8 | HEAD | 1769 (1780) | 1562 (1577) | 1769 (1780) | **1769 (1780)** | 24 de 25 | 2192 (2206) |

**Validez (MEDIDO, 300 guardados):** 0 recargas, 0 cierres ni cambios de renderer, 0 errores de consola, **adoptados 25 de 25 en las 12 combinaciones** (la app retiró su aviso de salida), interfaz utilizable (botón habilitado, sin aviso de error) 25 de 25, latencia de fotograma tras la ventana ≤ 13 ms. Retenida tras GC idéntica a las medidas anteriores (RSS extra 276-279 MiB a 50 MiB y 477-484 a 100; heap JS +2 MiB). No se excluyó ninguna ejecución. La primera pasada defectuosa se conserva (§1).

**Duración (MEDIDO, mediana de los guardados; plain):**
| Abierto | Versión | clic → `close()` | `close()` → fin del trabajo posterior en el hilo principal | Parte posterior del total |
|---|---|---|---|---|
| 50,4 | antes / HEAD | 513 / 475 ms | 1112 / 1196 ms | 68 % / 70 % |
| 100,8 | antes / HEAD | 988 / 920 ms | 2408 / 2396 ms | 70 % / 71 % |
Es una **única tarea larga** (hasta 2843 ms en el máximo a 100 MiB) que empieza antes de `close()` y termina justo cuando se adoptan los bytes (`close()` → adoptado ≈ igual): **durante ≈ 2,4 s a 100 MiB (1,2 s a 50 MiB) la interfaz no responde tras cada guardado** y Playwright tarda lo mismo en enterarse (`close()` → lo nota ≈ 2,4 s). El tiempo posterior **no cambia con O1** (es independiente de la versión).

**Comparación con `perf-o1c` y `perf-o1d`:** la columna «definición anterior» reproduce su definición de ventana y **coincide con el pico conjunto en todas las celdas**: el benchmark anterior ya capturaba **completo** el trabajo posterior (mismo orden de cifras: HEAD plain 100 MiB, 886 (1008) en `perf-o1c` frente a 853 (902) ahora; antes 1714 frente a 1512 (1713); semicolon 100 MiB HEAD 1713 frente a 1712; diferencias dentro del ruido y de 3 frente a 5 repeticiones). Lo nuevo es la **separación en fases**, que antes no existía.

**Por guardado (HEAD, plain, 100,8 MiB; escritura / posterior):** G1 582 / 762 · G2 (catálogo) 553 / 708 · G3 499 / 705 · G4 649 / 853 · G5 (catálogo) 593 / 807. **El pico posterior es máximo en todos, incluido G1 (sin catálogo, 762), y los guardados de catálogo no son peores que los demás en el navegador** (Node, que no incluye lectores, los marca como el peor, 822: ese perfil no ve esta fase). Antes de O1: G4 1293 / 1512.
**Ruta irregular (`semicolon`, `existing-shared`):** el guardado que usa el respaldo sigue siendo el mayor (1314-1562 MiB en la fase de escritura a 100 MiB) y la fase posterior se apila encima (1712-1769, 17,0-17,6 ×); sin cambio frente a `8e081e7`.

## 4. Atribución (experimento `--gc-at-commit`, `attribution-gc-at-commit/` y `attribution-report.md`; plain, 3 repeticiones por combinación)
Pico posterior por guardado, mediana, **con un GC forzado en el instante de `close()`** frente al **sin GC** (la medición principal):

| Abierto | Versión | Con GC en `close()` (G1…G5) | Sin GC (G1…G5, §3) |
|---|---|---|---|
| 50,4 | HEAD | 260 / 270 / 284 / 252 / 253 | 260 / 371 / 435 / 454 / 504 |
| 100,8 | HEAD | **559 / 506 / 504 / 504 / 506** | 762 / 708 / 705 / 853 / 807 |
| 100,8 | antes | 559 / 505 / 504 / 946 / 784 | 762 / 706 / 808 / 1512 / 809 |

Lectura: (a) con la basura de la composición ya recogida, el pico posterior de HEAD es **≈ 5,0 × el tamaño y el mismo para los cinco guardados** (G1…G5), es decir, **independiente de qué se guardó**: una demanda fija de adopción + lectores de la misma magnitud que los seis lectores medidos en Node (5,5–6 ×, `perf-o1d/readers-peak-*.json`); (b) sin el GC el pico posterior sube hasta 705-853 MiB, **+200 a +350 MiB**: la basura de la composición **sigue allí** cuando los lectores asignan encima; (c) en `8e081e7` el G4 posterior sigue en 946 incluso con el GC: ahí el RSS que el asignador no devuelve tras el pico de 1381 MiB de la composición se queda alto (no son asignaciones nuevas). **Cautela:** el RSS no baja tras un GC (el asignador retiene páginas), así que el valor «con GC» es un techo del trabajo posterior, no una medida pura; el experimento cambia los tiempos y no se usa para las cifras principales.

## 5. Decisión técnica (sin implementar nada)
**Principal contribuyente al pico completo en el navegador, con IFC normales y la versión actual (MEDIDO + HIPÓTESIS marcada):**
| Candidato | Evidencia | Peso en el pico completo |
|---|---|---|
| Lectores / trabajo posterior | pico máximo tras `close()` en 20-25 de 25; demanda fija ≈ 5,0 × con GC en `close()`; 70 % de la duración | **el mayor**: fija el máximo conjunto (853 de 100,8 MiB); la identificación **con los lectores** como causa es la HIPÓTESIS más fuerte, no aislada |
| Conversiones bytes/texto y basura de composición | fase de escritura 5,0-6,6 ×; sin GC suma +200-350 MiB al pico posterior | **segundo**: lo que añade sobre la demanda fija |
| Escritura del catálogo | en el navegador G2/G5 (catálogo) no superan a G1/G3 en ninguna fase | **el menor** en el navegador; en Node (solo composición) es el peor guardado |
| Ruta secuencial de respaldo | 17,0-17,6 × en el guardado afectado (1712-1769 MiB a 100 MiB) | **el mayor en términos absolutos, pero solo en archivos irregulares** (frecuencia: 0 con archivos normales, 2,8 % del corpus hostil) |

**Recomendación: E4 como primera etapa funcional** (lectura con **una sola decodificación por cambio de bytes**, p. ej. decodificar una vez y calcular `projectId`, `planRefs`, vistas, estructura, catálogo y unidades de ese texto, **sin caché persistente**), y después **E1 seguida de E2–E3** (E1 queda dentro de esa secuencia, no sola). Por qué:
1. Es la única etapa que **baja el suelo de ≈ 5 ×** que dejan sin tocar E1, E2 y E3 (con la basura de composición recogida el pico posterior sigue en 5,0 ×).
2. Apunta a la parte **posterior**, que es el 70 % de la duración y donde está el máximo en casi todos los guardados.
3. E1 sola tiene **poco apoyo en el navegador**: sus guardados no son los peores; solo en Node (que no ve esta fase).
4. Riesgo de E4: **una caché persistente del texto subiría la memoria viva retenida de ≈ 1,0 × a ≈ 2,0 ×** (contradice «retenida ≈ 1,1 ×»): hay que decodificar una vez y soltar el texto, no cachearlo.
**Qué se sustenta en mediciones:** el máximo es posterior (§3); existe una demanda posterior fija ≈ 5 × independiente del grupo (§4); la duración se reparte 30/70 (§3); la corrección del benchmark anterior (§3).
**Cotas que se derivan de las mediciones (no son promesas):** como el pico conjunto no puede quedar por debajo de la fase de escritura, **E4 sola reduciría a lo sumo** 853 → 661 MiB a 100 MiB (−23 %; −30 % a 50 MiB: 504 → 354) en la ruta normal; **E2-E3 + E1 solas** reducirían a lo sumo hasta el suelo de ≈ 504 MiB (−41 % a 100 MiB); **ambas** podrían bajar de ese suelo (hasta ≈ 3-4 × en la fase de escritura): **HIPÓTESIS**, hay que medirlo con un prototipo. **Sigue siendo hipótesis:** que la demanda fija sean exactamente los lectores (se ha medido su tamaño en Node, no se han desactivado en el navegador), qué parte de los 2,4 s corresponde a los lectores y qué a React/paneles, y todo lo que ocurra a 200 MiB.
**Criterios para abandonar E4:** el pico conjunto mediano no baja ≥ 15 % y el máximo individual ≥ 10 % a 50 y 100 MiB en la ruta normal; la memoria viva retenida pasa de 1,2 ×; los valores leídos (unidades, vistas, catálogo, planos, estructura) difieren byte a byte de los actuales en las pruebas de lectura (F01/S01–S40/S33b/F02/planos como regresión); el tiempo posterior no baja.

## 6. Límites
Un único equipo con 6,0-7,9 GiB libres, Chromium headless con disco simulado y `.wasm` copiado a mano (no prueba del despliegue); ventana posterior **fija** de 3 s (no el final del render); sin 200 MiB; 5 repeticiones por combinación; el experimento con GC forzado es solo de atribución; no se midió Firefox ni WebKit; no se ha desactivado ningún lector en el navegador. D37 sigue abierta.

## 7. Reproducir
```
node scripts/perf/save-peak-browser-sweep.mjs --base <url antes> --fixed <url HEAD> --out <carpeta>/<escenario> --sizes 50,100 --reps 5 --scenario <plain|semicolon|existing-shared> --post-ms 3000
node scripts/perf/save-peak-browser-sweep.mjs ... --post-ms 3000 --gc-at-commit        # solo atribución
node scripts/perf/cycle-report.mjs <carpeta con <escenario>/browser-*.json>
```
