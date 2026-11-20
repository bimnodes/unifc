# O1 corregida — equivalencia restablecida, regresión y mediciones (P1-04f-1b, PR #94)

**No aprueba D37 ni fusiona nada.** Base auditada `e48d0ec`. Autorización: solo la guarda en `Cuts.add()`. No se implementó O2, O3 ni B; no se tocó `composeIfc.ts`, otros escritores, la coordinación de guardados, evidencias históricas ni `ifcopenshell.txt`. Fecha: 2026-11-20.

## 1. Corrección (diff funcional exacto)
Único cambio funcional, `src/projectSetup/ifcSetup.ts`, `Cuts.add()` (commit `56a0174`):
```diff
-    if (start > 0 && !/[;\s]/.test(this.source[start - 1])) throw new Irregular()
+    // The text before the range, white space aside, must end a statement (';') or be the start of the file: a range that begins in the middle of a statement would join
+    // its two halves once cut (`#104 ` + `=IFCSIUNIT(...)` is a new statement), and a search of the old chain on the shortened text would find what the original does not have
+    let before = start
+    while (before > 0 && /\s/.test(this.source[before - 1])) before--
+    if (before > 0 && this.source[before - 1] !== ';') throw new Irregular()
```
(más el comentario de cabecera de la clase). Un intervalo que empieza a media sentencia manda el caso a la cadena antigua (`Irregular`). No se cambió ninguna regla de eliminación ni de conservación; el resto de `ifcSetup.ts` e `ifcProjectPset.ts` es idéntico a `e48d0ec`. Se examinó además: `;` dentro de cadenas STEP (la guarda de comillas pares y la nueva se combinan; ver §2), espacios y saltos (se saltan al mirar hacia atrás), y fronteras entre intervalos contiguos (regla de `\s*` encadenado, ya existente, y la nueva por el comienzo de cada intervalo).

## 2. Pruebas (`npm test`: 912 pruebas, **909 pasan, 0 fallan, 3 `todo` = los históricos preexistentes**; ninguno nuevo)
- Las 3 pruebas que estaban en `todo` son **activas** (sin `todo`, `skip` ni exclusiones): los dos mínimos y los 12 000 intercalados. El generador de intercalados ahora también corta en cualquier posición (no solo en espacios) y mete `;` y espacios en las cadenas.
- Permutaciones (≈ 50 000 documentos × 3 escritores) y casos a mano: sin diferencias. **Nuevas:** `;` dentro de cadenas (valor, nombre, GlobalId del conjunto y de la relación, otra entidad; 2 × 720 permutaciones × 3 separadores) y fronteras entre rangos contiguos (bloques de 2 a 6 sentencias, 5 separadores incluido `\r\n`, con cuerpo ajeno): sin diferencias.
- Corpus de 241 documentos + hashes dorados (`o1Golden.json`): **intactos** (`git diff` vacío del archivo; pasan sin regenerar). Equivalencia byte a byte y de errores frente a la copia congelada de 8e081e7 en toda la batería.
- Controles de ruta (prueba nueva): los dos mínimos **usan el respaldo**; un IFC normal (y con CRLF, una sola línea o líneas en blanco) **usa la ruta rápida** (0 sustituciones) en los tres escritores. `o1Copies.test.ts` sigue verde.
- **Controles negativos** (`negative-control/`): con el `ifcSetup.ts` de `e48d0ec` (sin la guarda) las pruebas nuevas **fallan: 4** (los 12 000 intercalados, los dos mínimos y el control de ruta); con la guarda, **9/9 pasan**. Las permutaciones, los casos a mano, las de `;` y las de rangos contiguos pasan en ambas versiones: documentan fronteras, no detectaban el defecto.

## 3. Trazabilidad del fuzz (`fuzz-trace-original-130k.json`, `interleave-trace.json`; script `scripts/o1-fuzz-trace.mjs`)
- **Las 130 000 ejecuciones del fuzz original** (semillas 1-5 × 8 000 y 11-16 × 15 000) se **volvieron a ejecutar con el código corregido**: 11 tandas, todas `exitCode 0`, y los **hashes de resultado de cada tanda son idénticos a los del código sin la guarda** (`perf-o1b/fuzz-trace.json`, publicado en el commit anterior): la guarda no cambia ninguna salida de esos archivos. Lo que se conservaba antes de `perf-o1b` era solo salida de terminal; no se reconstruyó nada.
- **Intercalados** (el generador que encontró el fallo): 8 semillas × 20 000 por familia × 3 familias = **480 000 documentos, todos con `exitCode 0`**, mismos bytes y errores que la copia congelada.

## 4. Integridad IFC
Repetidos con la guarda: entidades, relaciones, referencias huérfanas y GlobalId ajenos al conjunto (`o1Writers.test.ts`, 5 documentos bien formados × 7 guardados), sin cambios ni pérdidas. **Unidades compartidas:** `o1Boundary.test.ts` («O1 integridad», en verde) prueba que borrar la unidad compartida con el proyecto es comportamiento **preexistente** (`git diff origin/main 8e081e7` de los dos archivos: vacío; viene del PR #69) y que O1 produce los mismos bytes, las mismas entidades borradas y las mismas referencias huérfanas. **Sigue siendo un defecto independiente y no se ha corregido.** La guarda solo añade casos que van a la cadena antigua (idéntica a la anterior): **no puede añadir pérdidas** y no las añade en ningún caso evaluado (corpus, 130 000 + 480 000 archivos, permutaciones).

## 5. Regresiones (`regression/`; todas `exit=0` salvo los controles negativos, que deben fallar)
`npx tsc -b` · `npm run build` · `npm run check:dist` (14 marcadores) · `npm test` (§2) · **S01–S40:** `successive-saves.mjs` 32/32 E2E (resto en `npm test`, p. ej. S33b y su control negativo en `saveCoordinator.test.ts`) · **S11/S22/S29 con planos:** ok · **S13/F02:** primer guardado `97ccf56779f7367fa050830c14fbd1daf6f47339ab14144878c55ba1f0b62442` idéntico a la referencia histórica; **S32:** los guardados posteriores conservan todo, 0 problemas · recorridos en/de/es · carpeta P1-03 · conformidad del almacenamiento · `pdf-snap` · arnés. **Controles negativos contra el código de `main` (5a7d137, que pierde datos):** `successive-saves` **3/32** (exit 1) y `compare-successive-f02` **4 problemas** (exit 1), como en la entrega original. Lint: las 13 advertencias de `main` + las 3 de los scripts de medición de D37, **las mismas que en el informe anterior**; ninguna en `src/`.

## 6. Mediciones (no se subió ningún límite; sin cambio del equipo salvo la RAM libre: 8,2–10,6 GiB, más que antes)
Escenarios (mismo IFC generado, mismo tamaño; `scripts/perf/o1-scenarios.mjs`): **plain** (IFC normal escrito por UniFC), **existing-regular** (conjunto de unidades anterior, regular), **existing-shared** (un segundo conjunto que comparte propiedades: O1 usa el respaldo en el primer guardado de unidades), **semicolon** (conjunto de vistas anterior cuyo nivel contiene un `;`: el patrón antiguo de propiedades se detiene en ese `;`, O1 usa el respaldo). «Antes» = `8e081e7` en un `git worktree` mío (retirado); «O1 corregida» = `56a0174`. Node: 5 repeticiones a 50 MiB, 3 a 100 y 200 MiB. Chromium: 3 repeticiones, escenarios plain y existing-shared. **Se publican mediana y máximo individual** (tablas completas: `node-report.md`, `browser-report.md`; datos JSON por ejecución en `node/` y `browser/`).

**Límites de seguridad:** la regla de Node (pico estimado 18 × tamaño ≤ 40 % de la RAM libre) y la del navegador (25 × tamaño ≤ 40 %) **no se tocaron**. Con 9,6–10,6 GiB libres, **200 MiB en Node cabía** dentro de la regla y se midió; **200 MiB en Chromium no** (5 GiB estimados > 40 % de 10,4 GiB): omitido por el límite, sin forzar. 400 MiB no se intentó. Chromium: `.wasm` copiado a mano al `dist` servido con `vite preview` (no es prueba del despliegue de producción) y disco simulado.

### 6.1 Node — pico adicional por guardado (MiB), mediana (máximo individual)
| Escenario | Abierto | Versión | G4 | **Peor guardado** | RSS abs. máx. | Vivo tras GC | RSS retenida tras GC |
|---|---|---|---|---|---|---|---|
| plain | 52,4 | antes | 629 (682) | 629 (682) | 936 (988) | 48 | 153 |
| plain | 52,4 | O1 | **314** (315) | **367** (384) | 674 (690) | 48 | 154 |
| plain | 102,8 | antes | 1287 (1334) | 1287 (1334) | 1695 (1741) | 99 | 194 |
| plain | 102,8 | O1 | **719** (719) | **822** (822) | 1230 (1230) | 99 | 193 |
| plain | 202,6 | antes | 2633 (2634) | 2633 (2634) | 3240 (3240) | 199 | 277 |
| plain | 202,6 | O1 | **1418** (1418) | **1418** (1418) | 2025 (2025) | 199 | 277 |
| existing-shared (respaldo en G1) | 52,4 | antes | 629 | 629 | 936 | 48 | 144 |
| existing-shared | 52,4 | O1 | **314** | 615 (620) en G1 | 935 | 48 | 148 |
| existing-shared | 102,8 | antes | 1317 | 1317 | 1724 | 103 | 167 |
| existing-shared | 102,8 | O1 | **719** | 989 (1091) en G1 | 1537 (1640) | 99 | 164 |
| existing-shared | 202,6 | antes | 2836 | 2836 | 3443 | 204 | 267 |
| existing-shared | 202,6 | O1 | **1418** | 2025 (2027) en G1 | 2973 (2975) | 204 | 267 |
| semicolon (respaldo en G1) | 52,4 / 102,8 / 202,6 | O1 | 314 / 720 / 1418 | 611 (664) / 1195 / 2292 en G1 | 872 / 1743 / 3240 | 48 / 103 / 203 | 148 / 167 / 267 |
| semicolon | 52,4 / 102,8 / 202,6 | antes | 629 / 1294 / 2577 | 659 / 1294 / 2577 | 936 / 1743 / 3240 | 48 / 99 / 203 | 147 / 164 / 267 |
(existing-regular: peor guardado 367 / 822 / 1620 con O1 frente a 681 / 1324 / 2634 antes.)

**Guardado 4 y peor guardado.** Con un IFC normal, O1 corregida baja el guardado 4 un 44-50 % y el peor guardado un 36-46 %; con respaldo, **el guardado que lo usa cuesta lo mismo que antes** (615 frente a 563-629 a 50 MiB; 989-1195 frente a 1091-1294 a 100; 2025-2292 frente a 2026-2577 a 200: variación entre ejecuciones, sin empeoramiento sistemático) y los demás guardados mejoran igual que en el caso normal.

### 6.2 Chromium — pico adicional del renderer (MiB), mediana (máximo)
| Escenario | Abierto | Versión | G4 | **Peor guardado** | RSS renderer abs. máx. | Retenida tras GC (RSS / heap JS) |
|---|---|---|---|---|---|---|
| plain | 50,4 | antes | 807 (807) | 807 (807) | 1288 (1289) | 287 / 2 |
| plain | 50,4 | O1 | 403 (411) | 501 (505) | 985 (989) | 293 / 2 |
| plain | 100,8 | antes | 1714 (1714) | 1714 (1714) | 2397 (2399) | 477 / 2 |
| plain | 100,8 | O1 | 886 (1008) | **886 (1008)** | 1569 (1692) | 479 / 2 |
| existing-shared (respaldo en G1) | 50,4 | antes | 756 (757) | 756 (757) | 1231 (1238) | 284 / 2 |
| existing-shared | 50,4 | O1 | 404 (413) | 714 (715) en G1 | 1030 (1035) | 283 / 2 |
| existing-shared | 100,8 | antes | 1812 (1814) | 1814 (1827) | 2494 (2497) | 477 / 2 |
| existing-shared | 100,8 | O1 | 904 (987) | **1770 (1778)** en G1 | 2198 (2208) | 479 / 2 |
Duración por guardado (clic → escritura): sin cambio relevante (100 MiB plain: 3464 ms antes, 3415 ms O1; máximos 3838 / 3633).

### 6.3 Frecuencia del respaldo y coste de usarlo
- **Frecuencia.** En el corpus de pruebas (deliberadamente hostil: 2 328 pasos de escritura) el respaldo atiende **66 pasos (2,8 %)**; antes de la guarda eran 40 (1,7 %): los 26 de más son todos del caso «archivo truncado antes de ENDSEC» (`fallback-frequency-*.json`). Documentos bien formados, formatos CRLF/espaciado/tabuladores/líneas en blanco: **0**. En las mediciones: plain 0 de 5 guardados, existing-regular 0 de 5, **semicolon y existing-shared 1 de 5** (el primero que reescribe el conjunto irregular; después queda limpio). Con archivos escritos por UniFC solo se llega al respaldo si un nombre de nivel de vistas contiene `;` (texto del usuario): `writeSetupText` es consciente de las cadenas y un `;` en un valor del panel **no** lo activa. Recuento de copias del texto por guardado (50 MiB, `node-copies.txt`): plain 0/0/0/0/2 (antes 0/2/2/18/4); semicolon 19/0/0/0/2 (antes 19/2/2/18/4); existing-shared 12/0/0/0/2 (antes 12/2/2/18/4); existing-regular 0/0/0/0/2 (antes 10/2/2/18/4).
- **Coste de usar el respaldo.** En memoria: **ninguno medible** (el pico de ese guardado es el de antes, salvo ruido). En **tiempo: +14 a +17 %** en ese guardado (50 / 100 / 200 MiB: 1116 / 2162 / 4408 ms frente a 970 / 1886 / 3783 ms en existing-shared; `node-ms-g1-g4.txt`): O1 intenta primero la pasada única (recorre el texto con las expresiones) y, al lanzar `Irregular`, repite el trabajo con la cadena antigua. Es el único empeoramiento frente a 8e081e7.

## 7. Análisis de viabilidad de D37 (no se declara aprobada; separado por magnitud y por ruta)
Magnitudes **distintas** (no se mezclan): **(a) memoria viva retenida** (heap + buffers tras GC): ≈ 0,92-1,0 × el tamaño, igual en todos los escenarios y versiones, sin acumularse; **(b) RSS retenida** tras GC: la que el asignador no devuelve (Node: 153 / 193 / 277 MiB a 52 / 103 / 203 MiB; Chromium: 287-293 / 477-479 MiB a 50 / 100 MiB), **no es memoria viva** y no baja con O1; **(c) pico adicional por guardado** y **(d) RSS absoluta máxima** (lo que el sistema ve).
**Ruta optimizada (IFC bien formado, el caso real de UniFC):** pico adicional del peor guardado en Node 7,0-8,0 × el tamaño (367 / 822 / 1418 MiB), RSS absoluta 12,9 / 12,0 / 10,0 × el tamaño (674 / 1230 / 2025 MiB); Chromium 9,9 × a 50 MiB (máx 505) y 8,8 × a 100 MiB (máx 1008 = 10,0 ×), RSS del renderer 1569-1692 MiB a 100 MiB.
**Ruta irregular (respaldo):** el guardado que lo usa vuelve a las cifras anteriores a O1: Node 11,7 / 11,6 / 11,3 × (611-659 / 1195 / 2292 MiB; hasta 2025-2292 a 200 MiB) y RSS absoluta hasta 17,8 × a 50 MiB y 16 × a 200 MiB (3240 MiB); **Chromium 14,2 × a 50 MiB (715) y 17,6 × a 100 MiB (1778), RSS del renderer 2198-2497 MiB a 100 MiB.** Solo ocurre en ese guardado, no en los siguientes.
**Variabilidad:** en Node la dispersión entre repeticiones es pequeña (máx/mediana ≤ 1,10 en los picos; las duraciones varían más); en Chromium es mayor (G4 de 886 a máx 1008, +14 %; RSS 1569 a 1692) con solo 3 repeticiones, y la RAM libre del equipo cambió de 6 a 10 GiB entre sesiones; **una mediana no es una garantía de memoria**: un presupuesto debe apoyarse en el máximo y en el margen de RAM del equipo de destino, no en la mediana.
**Tamaños no medidos:** **Chromium a 200 MiB** (omitido por el límite) y 400 MiB en ambos; Node a 200 MiB sí medido (ruta optimizada 2025 MiB de RSS, irregular 3240). Extrapolar con múltiplos (≈ 8-10 × el pico, ≈ 10-13 × el RSS) da 1,6-2,0 GiB de pico y 2,0-2,6 GiB de RSS en el renderer a 200 MiB para la ruta optimizada, y 3,5 GiB de pico con el respaldo: **estimación, no medida**.
**Opciones (ninguna implementada, sin recomendar un presupuesto cerrado):**
1. *Aceptar con múltiplos y máximos.* Presupuesto de pico extra del peor guardado ≤ 10 × el tamaño para IFC regulares hasta 100 MiB (medido ≤ 10,0 × en Chromium, ≤ 8,0 × en Node) y reconocer ≤ 18 × para el guardado que usa el respaldo; sin compromiso por encima de 100 MiB en el navegador hasta medir 200 MiB.
2. *Aceptar y avisar por tamaño* (O5 de D37): aviso o tope a partir de un tamaño; decide la persona responsable.
3. *Nuevas optimizaciones* (cada una necesita su propia autorización): O2 (los pares decodificar/codificar, que ahora dominan en la ruta regular), reducir las 2 copias de `writeCatalog`, o hacer que el respaldo reaprovechara el trabajo ya hecho por la pasada única (quitaría el +15 % de tiempo; no cambia el pico).
4. *Medir 200 MiB en Chromium* en un equipo con más RAM libre antes de fijar nada para ese tamaño.

## 8. Riesgos y límites
- Equivalencia verificada por corpus, permutaciones, fuzz (130 000) e intercalados (480 000), y argumentada; **no demostrada formalmente**. La guarda cubre la clase hallada (intervalo que empieza a media sentencia); el generador intercalado, que la encontró, ya no halla más.
- La ruta irregular no mejora la memoria y cuesta ≈ +15 % de tiempo en el guardado afectado.
- Chromium: 3 repeticiones, disco simulado, `.wasm` copiado a mano, headless; el sobrecoste de tiempo del navegador sigue sin explicarse (D37 §6).
- El defecto de unidades compartidas (preexistente) sigue abierto y aparte.
- Un `git worktree remove --force` previo (mío) dejó la carpeta de enlace en el scratchpad; se retiró el enlace sin tocar `node_modules` (intacto).

## 9. Reproducir
```
node --test src/projectSetup/o1Writers.test.ts src/projectSetup/o1Copies.test.ts src/projectSetup/o1Boundary.test.ts
node scripts/o1-fuzz-trace.mjs --out <archivo.json>                       # 130 000 + 480 000 (--batches "" para solo intercalados)
node scripts/perf/save-peak-sweep.mjs --out <carpeta> --sizes 50 --reps 5 --configs fixed --scenario existing-shared   # desde la raíz del árbol a medir
node scripts/perf/save-peak-browser-sweep.mjs --base <url antes> --fixed <url O1> --out <carpeta> --sizes 50,100,200 --scenario plain
node scripts/perf/o1-compare-report.mjs <perf-o1c/node> · node scripts/perf/o1-browser-report.mjs <perf-o1c/browser>
```
