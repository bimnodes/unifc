# E4 — lecturas del visor desde una sola decodificación (prueba funcional aislada, PR apilado sobre #94)

Rama `feat/p1-04f-1b-e4-shared-decode`, desde `ecaf587` (HEAD auditado del PR #94, que **no se toca**). **Experimento: no se fusiona ni se declara aprobado; D37 sigue abierta.** Solo E4: no se implementó E0, E1, E2, E3, O3 ni la alternativa B, no se modificaron escritores, `composeIfc.ts` ni la coordinación de guardados, y no se corrigió el defecto de unidades compartidas. Fecha: 2026-11-20.
**MEDIDO** = hay datos brutos en esta carpeta o pruebas que lo comprueban; **HIPÓTESIS** = razonamiento sin medición suficiente.

## 0. Veredicto
| Criterio | Resultado |
|---|---|
| Equivalencia de valores, respaldos, errores y bytes | **Cumple** (MEDIDO, §2 y §3) |
| Decodificaciones por cambio de bytes | **Cumple**: el visor hacía 8 → 1 (y 3 → 1 al abrir); en Chromium 14-16 → 7-9 por guardado (MEDIDO) |
| Sin aumento persistente de memoria ni regresión de integridad | **Cumple, y mejora**: RSS retenida tras GC −35 % (50 MiB) y −42 % (100 MiB) (MEDIDO) |
| Trabajo posterior al `close()` en el hilo principal | Baja un **33 %** (MEDIDO) |
| **Objetivo experimental: pico conjunto −15 % (mediana) y −10 % (máximo) en el caso normal a 50 y 100 MiB** | **NO se alcanza**: a 50 MiB −10,1 % / −9,9 %; a 100 MiB **+10,2 % / +10,9 %** (MEDIDO, §4) |
Por la regla del encargo, **me detengo**: no se implementa E1 ni se amplía E4 para perseguir la cifra.

## 1. Cambio funcional (`git diff ecaf587 -- src`; solo código del visor y sus lectores)
- `src/projectSetup/viewerReads.ts` (nuevo): `readViewerReads(bytes, hugeFile)` decodifica **una vez** (`decodeForReading`) y calcula con las funciones `...FromText` el id del proyecto, las referencias de planos, las vistas, los niveles, el resumen de estructura (unidad y elevaciones), el catálogo y las unidades. `readFreshSrcInputs` hace lo mismo para la línea base de apertura (`freshSrc`), y `readStructureSummary` para un modelo vinculado (sus propios bytes, una decodificación para unidad y niveles).
- `src/IFCViewer.tsx`: siete `useMemo` de lectura pasan a uno (`reads`, mismas dependencias `[ifcBytes, hugeFile]`) más `linkedLevels` (solo con modelo vinculado, dependencia `[linkedStructure]`); `structureLevels = linkedLevels ?? reads.structureLevels` conserva la identidad y el procesamiento independientes del modelo vinculado. `freshSrc` usa `readFreshSrcInputs`. `addLevel` y las lecturas de los paneles hijos **no se tocan**.
- `ifcPlans.ts` e `ifcCatalog.ts`: se añaden `readProjectIdFromText` y `readCatalogSelectionFromText` (las funciones públicas de bytes delegan en ellas, mismo resultado).
- **Sin caché ni estado con el texto.** Un hallazgo del propio desarrollo (MEDIDO): un valor derivado que sale de un texto grande (captura de expresión regular, `slice`) es en V8 **una vista que apunta a todo el texto**, de modo que **retiene el archivo decodificado entero mientras viva el valor**. Con la decodificación compartida y sin más, E4 habría retenido 1 copia (24,1 MiB para un archivo de 24 MiB; solo con el `projectId`). Los valores derivados son pequeños y se copian con `structuredClone` (`detach`), que reescribe las cadenas: tras la llamada **no queda ninguna referencia al texto** (0,1 MiB retenidos).
- **Hallazgo sobre `ecaf587` (MEDIDO, `viewerReads.test.ts`):** el código anterior, por esa misma causa, **retenía ≈ 3 copias decodificadas** del IFC mientras vivían sus valores derivados (72 MiB retenidos con un archivo de 24 MiB; 96 MiB sin el truco de la expresión regular). Eso explica que su «RSS retenida tras GC» fuera de 4,7-5,5 × el tamaño y no solo holgura del asignador, y que mi «memoria viva ≈ 1,0 ×» de informes anteriores (heap + buffers) **no veía** esas cadenas externas.

## 2. Caracterización y equivalencia (pruebas; `npm test`: 925 pruebas, **922 pasan, 0 fallan, 3 `todo` históricos**; ningún `todo`, `skip` ni advertencia de lint nuevos)
Primero, sobre `ecaf587` y antes de tocar la integración (commit `209f834`): `viewerReadsLegacyFixture.ts` (copia congelada de lo que el visor leía, con sus errores), `viewerReadsGolden.json` (hashes dorados) y las pruebas de caracterización; **los dorados no se han modificado** en el commit de E4 (solo se movió la función `countDecodes` al fixture). Luego `viewerReads.test.ts` (commit `ff9cc23`):
- **Corpus de 176 archivos:** el proyecto «rico» (unidades, vistas con cadenas STEP especiales `;`, `''`, `\X2\`, catálogo, planos), las 33 combinaciones de F01, IFC2X3, CRLF, una línea, espaciado, tabuladores, minúsculas, vistas y unidades ilegibles, conjuntos duplicados, sin proyecto, vacío, sin ENDSEC, truncados al 15-95 %, 120 corrompidos con semilla y bytes 0x80-0xFF: **valores idénticos a la copia congelada y a los hashes dorados** (o la misma primera excepción).
- Archivo grande (`hugeFile`: sin id ni planos) y bytes condensados como los entrega el camino de archivos grandes; **modelo vinculado** (su estructura de sus bytes; la del archivo principal de los suyos); lo que cuelga de la apertura (`freshSrc`).
- **Respaldos individuales:** con lectores de texto inyectados que fallan, `views` y `units` caen a su valor por omisión (copia de `EMPTY_VIEW_CONFIG` / `DEFAULT_UNITS`) **sin que falle el resto**; `projectId`, `planRefs`, `structure`, `lengthUnit` y `catalog` siguen lanzando su error; con `hugeFile` no se piden el id ni los planos. Si la decodificación falla (bytes `null`), responde cada lector de bytes como antes: mismas excepciones, mismo orden.
- **Decodificaciones reales** (espía de `TextDecoder.prototype.decode`, solo en la prueba): E4 = **1** (con y sin `hugeFile`, en `freshSrc` y en el modelo vinculado); el código anterior = 8 / 6 / 3.
- **Retención:** los valores derivados retienen 0,1 MiB tras el GC; controles: una cadena derivada sin desligar retiene el texto (>20 MiB), `ecaf587` retenía varias copias (>40 MiB) y una clausura con el texto se detecta.
- **Controles negativos de las comprobaciones:** lectura de los bytes equivocados, reutilización obsoleta (memo que no nota el cambio), pérdida del respaldo individual (la lectura completa fallaría) y una integración que se traga un fallo que debe llegar al visor: la comparación **los detecta** (cada uno hace fallar la comprobación).
- **Límite:** la integración en React (identidades de los `useMemo`, estados editables y sus líneas base) **no tiene pruebas unitarias** (no existen para el visor); se razona (mismas dependencias; `hugeFile` no cambia dentro de una sesión: `IFCViewer key={session}`; `fileViews`/`fileCatalog`/`fileUnits` solo alimentan estados iniciales) y se prueba con las regresiones E2E de §3.

## 3. Regresiones (`regression/`; todas `exit=0`, salvo los controles negativos que deben fallar)
`tsc -b` · `npm run build` · `check:dist` limpio · `npm test` (§2) · lint: **17 advertencias, idénticas a las de la base `ecaf587`** (comparación sin números de línea; ninguna nueva) · **S01–S40: 32/32** E2E (resto en `npm test`, incluidas S33b y su control negativo en `saveCoordinator.test.ts`) · **S11/S22/S29 con planos: ok** · **S13/F02: el primer guardado sigue siendo `97ccf56779f7367fa050830c14fbd1daf6f47339ab14144878c55ba1f0b62442`**, 0 problemas; **S32** conservación tras guardados sucesivos ok · recorridos en/de/es · carpeta · almacenamiento · `pdf-snap` · arnés. Controles contra el código de `main` (`5a7d137`): `successive-saves` falla y `compare-successive-f02` da **4 problemas**, como en el PR #94. GlobalId, entidades, referencias y ediciones posteriores al snapshot: las cubren esas mismas regresiones (S14/S15/S20/S21/S26/S32) y, en la medición, **el SHA-256 de lo escrito es idéntico** (§4).

## 4. Medición en Chromium (ciclo completo; `browser/`, `e4-report.md`)
Instrumentación de `perf-o1e` (sin alterar sus evidencias) ampliada con `--seed` (el generador de GlobalId de la página es el mismo en las dos versiones, así que los bytes se pueden comparar), SHA-256 del archivo escrito tras cada guardado y recuento de `TextDecoder.decode` de más de 1 MiB. `ecaf587` (en los JSON `base`) frente a E4 (`fixed`), **ambos con O1**; escenarios `plain`, `semicolon`, `existing-shared`; 50 y 100 MiB; **5 repeticiones por combinación, salvo `plain` a 100 MiB (4: una ejecución falló, ver abajo)**; **`semicolon` y `existing-shared` a 100 MiB no se ejecutaron** (la RAM libre bajó a 5,1 GiB y la regla de seguridad —25 × tamaño ≤ 40 %— los omitió; no se tocó). 200 MiB no se intentó. Mediana (máximo; rango) en `e4-report.md`.

**Bytes y valores:** SHA-256 de lo escrito **idéntico entre versiones en todos los guardados G1…G5** de todas las combinaciones medidas (un único SHA por guardado en las 38 ejecuciones). Los valores leídos son idénticos (pruebas, §2). **Validez:** 0 recargas, 0 cierres ni cambios de renderer, 0 errores de consola, guardados adoptados e interfaz utilizable en el 100 % de los guardados medidos.

| Métrica (mediana) | Escenario | Abierto | ecaf587 | E4 |
|---|---|---|---|---|
| **Pico conjunto** (extra sobre el RSS inicial, peor guardado de cada ejecución) | plain | 50,4 | 505 (máx 505) | 454 (máx 455): **−10,1 % / −9,9 %** |
| | plain | 100,8 (n = 4) | 861 (máx 870) | 949 (máx 965): **+10,2 % / +10,9 %** |
| | semicolon | 50,4 | 910 (máx 967) | 897 (máx 915): −1,4 % / −5,4 % |
| | existing-shared | 50,4 | 714 (máx 714) | 879 (máx 926): **+23,1 % / +29,7 %** |
| **RSS absoluta conjunta** (peor guardado) | plain | 50,4 / 100,8 | 984 / 1545 | 886 / 1488 (−10,0 % / −3,7 %) |
| | semicolon / existing-shared | 50,4 | 1355 / 1037 | 1286 / 1148 (−5,1 % / **+10,7 %**) |
| **RSS retenida tras GC** (extra sobre la línea base) | todos | 50,4 | 277 | **179 (−35 %)** |
| | todos | 100,8 | 480 | **277 (−42 %)** |
| Heap JS retenido (extra) | todos | 50 / 100 | +2 | +2 |
| ms clic → `close()` (guardados) | plain | 50,4 / 100,8 | 481 / 917 | 507 / 970 |
| **ms ocupados en el hilo principal tras `close()`** | plain | 50,4 / 100,8 | 1205 / 2409 | **808 / 1618 (−33 %)** |
| Tarea larga máxima tras `close()` (mediana de las máximas) | plain | 50,4 / 100,8 | 1403 / 2856 | 1014 / 2056 |
| Decodificaciones > 1 MiB de clic al fin de la ventana (por guardado) | todos | — | 14 (rango 14–16) | **7 (rango 7–9)** |

**Lectura (MEDIDO):**
1. **El objetivo de pico no se alcanza.** Mejora un 10 % a 50 MiB (justo bajo el −15 % de la mediana y el −10 % del máximo) y **empeora** a 100 MiB y en `existing-shared`.
2. **Por qué el «pico extra» engaña aquí:** el pico se mide como crecimiento sobre el RSS al empezar el guardado. Con E4 ese RSS inicial es **mucho más bajo** (−100 a −200 MiB, p. ej. `plain` 100 MiB G2: 474 frente a 675) porque ya no hay textos retenidos; el mismo trabajo tiene que crecer desde más abajo. La métrica **absoluta** (lo que el sistema ve) es igual o menor en `plain` (−10 % a 50 MiB, −3,7 % a 100) y `semicolon` (−5 %), salvo `existing-shared` (+10,7 %: el guardado 1, que usa el respaldo, sube de 1037 a 1148; **no** hay causa identificada: el guardado 1 hace lo mismo en las dos versiones, es la parte de composición; HIPÓTESIS: la planificación de los GC de V8 cambia con menos memoria retenida). No se puede presentar como «el pico baja»: en el criterio fijado **no baja**.
3. **Ganancias reales de E4:** menos memoria retenida (−35/−42 %), menos trabajo bloqueando la interfaz tras cada guardado (−33 %: ≈ 0,4 s a 50 MiB y 0,8 s a 100 MiB) y la mitad de decodificaciones. **Quedan 7 decodificaciones por guardado:** 2-3 de la composición (no es E4) y **4 de los paneles hijos** (`PropertiesDock`: `readObjects`, `readProjectFiles`, `readStructure`; más la del propio visor), fuera del alcance de E4; HIPÓTESIS: ahí está el resto del tiempo posterior y de la RSS retenida (179 / 277 MiB), sin demostrar.
4. **Comparación con el pico por fases de `perf-o1e`:** el pico posterior ya era el máximo; E4 lo baja un 10 % en el caso normal a 50 MiB pero la demanda fija de ≈ 5 × que medimos con el GC forzado **no desaparece**: quedan los lectores de los paneles y la basura de la composición. Esto es compatible con la HIPÓTESIS de `perf-o1e` §5 solo en parte: **E4 por sí sola no reduce el pico conjunto como se esperaba (cota teórica −23 %, medido −10 %)**.

**Ejecución fallida (no se excluye):** `plain` 100,8 MiB `ecaf587`, repetición 5 (`browser-100-base-4`): el proceso de medición terminó con error (`Command failed`), **sin causa recuperable** (el barrido solo conservó los primeros 300 caracteres del mensaje, sin el error), y la repetición de `fixed` no se intentó (el barrido se detiene en el primer fallo de un tamaño). Un reintento con la RAM de ese momento (5,6 GiB libres) fue omitido por la regla de seguridad (`failed-run/`). Posibles causas, **sin verificar**: el vigilante de RAM libre (< 2,5 GiB) o un cierre del navegador. Por eso `plain` a 100 MiB tiene 4 repeticiones por versión y se interpreta con más cautela (E4: máximo 965, rango 908–965 frente a 840–870: no se solapan).

## 5. Qué sigue siendo hipótesis
- Que el resto de la RSS retenida (179 / 277 MiB) y del tiempo posterior (≈ 0,8 / 1,6 s) sean los lectores de los paneles hijos (no se desactivaron ni se midieron aparte).
- La causa del aumento del guardado 1 de `existing-shared` (+90 a +110 MiB) y del mayor «pico extra» a 100 MiB.
- Todo lo que ocurra a 100 MiB en `semicolon` y `existing-shared` y a 200 MiB (no medidos).
- Que una versión de E4 que también cubra los paneles hijos, o combinada con E1/E2–E3, alcance el −15 %.

## 6. Límites
Un equipo con 5,1-9,6 GiB libres durante la medición; Chromium headless con disco simulado y `.wasm` copiado a mano al `dist` servido con `vite preview` (no es prueba del despliegue); ventana posterior fija de 3 s; la integración React sin pruebas unitarias; `structuredClone` copia los valores derivados (pequeños) en cada cambio de bytes.

## 7. Reproducir
```
node --test src/projectSetup/viewerReads.characterization.test.ts src/projectSetup/viewerReads.test.ts
node scripts/perf/save-peak-browser-sweep.mjs --base <url ecaf587> --fixed <url E4> --out <carpeta>/<escenario> --sizes 50,100 --reps 5 --scenario <plain|semicolon|existing-shared> --post-ms 3000 --seed 7
node scripts/perf/e4-report.mjs <carpeta con <escenario>/browser-*.json>
```
