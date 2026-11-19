# P1-04f-1b — Evidencias de la implementación: guardados IFC sucesivos sin pérdida

Rama `feat/p1-04f-1b-successive-saves`, desde `main` @ `5a7d13789a0afd0983bdd4780df2bb2eac2e6755`. Plan: `UniFC_P1-04f-1b_Plan_Guardados_Sucesivos_v0.1.md` (contenido v0.5, PR #93). Fecha: 2026-11-19.
**No fusionar sin la auditoría independiente. Este documento no aprueba el presupuesto D37.** `diagnostico.md` (de la fase documental) no se ha modificado.

## 1. Qué se implementó (alternativa A)
Tras un guardado confirmado, **lo escrito pasa a ser el origen del editor** (`Src`: bytes, línea base de origen y bytes del último archivo escrito); el guardado siguiente compone sobre un origen que ya contiene lo anterior. Con las protecciones del plan: snapshot en la pulsación, un guardado en vuelo por sesión, dos líneas base (origen y disco), adopción condicionada, comparaciones con el snapshot en lugar de limpiezas booleanas, `setup` sin restauración de valores antiguos, fases física y posterior separadas, y el coordinador por destino (barrera, generación `g`, estados `idle/writing/incierto`, bases por sesión, bloqueo sin sobrescribir en silencio, puerta de sesión). `composeIfcBytes()` y el algoritmo de GlobalId no cambian.

| Archivo | Cambio |
|---|---|
| `src/saveCoordinator.ts` (nuevo) | Coordinador a nivel de módulo (D44, D47, D49) |
| `src/projectSetup/saveSession.ts` (nuevo, puro) | Líneas base, qué grupos componer, adopción, tabla de resultados (§4.2) |
| `src/IFCViewer.tsx` | `saveIfc` en fases; `Src`; derivados; avisos; `edition` |
| `src/App.tsx` | Puerta de sesión; número de sesión al instante; registro de la base al leer |
| `src/fileAccess.ts` | `writeToHandle` por etapas, `WriteStageError`, `abort()` ante fallo de `write()`, `isSameEntry` opcional |
| `src/locales/{de,en,es}.json` | 14 textos nuevos |
| Pruebas nuevas | `saveSession.test.ts`, `saveCoordinator.test.ts`, `saveIntegration.test.ts`; `scripts/e2e/successive-saves.mjs`, `compare-successive-f02.mjs`; `scripts/perf/successive-saves-{bench,child,ids}.mjs` |
| `scripts/e2e/save-bytes.mjs` | Solo una opción nueva `--realistic-handles` (el comportamiento por defecto y los manifiestos de f-1 no cambian) |

Commits: (1) pruebas en rojo contra `main` · (2) corrección · (3) y (4) dos ajustes hallados al ejecutar los E2E · (5) regresión, mediciones, evidencias y FTD.

## 2. S01 en rojo antes de la corrección, en verde después
- **Rojo** (commit 1, `main` @ `5a7d137` sin cambios en `src/`): `red/successive-saves-red.txt` y `red/successive-saves.json`. **0/11 pasan**; S01: `save 2: length unit is mm, the editor has cm`. Las 11: S01, S02 (6 parejas), S03, S05, S08, S10.
- **Control con el código base completo** (árbol de `main` en un servidor aparte): el escenario de f-1 reproduce exactamente los hashes de `B-2` y `B-3` de f-1 (`5a8acaad…`, `7cba4d5f…`) y el oráculo de S32 lo **suspende** (`f02-successive/control-base-code-must-fail.txt`: 4 problemas).
- **Verde** (código final): `green/successive-saves-green.txt` y `green/successive-saves.json`: **32/32**.

## 3. Resultado de la matriz S01-S40 y S33b
Niveles: U unitaria (Node), E E2E real (Playwright sobre la aplicación), M medición. «Ejecutada»: realmente ejecutada y en verde en esta rama.

| ID | Nivel y dónde | Estado |
|---|---|---|
| S01 | E (`S01`) rojo→verde; U (`saveSession.test.ts`) | Ejecutada |
| S02 | U: las 12 parejas ordenadas (incluye planos); E: 6 parejas de {unidades, catálogo, vistas} | Ejecutada (planos solo U) |
| S03 | U: 24 permutaciones + cadena de 5; E: cadena de 5 guardados | Ejecutada |
| S04 | U: 15×15 combinaciones (incluye planos) | Ejecutada solo U (E2E de 225 combinaciones no se hizo: la unidad las cubre) |
| S05 | U + E | Ejecutada |
| S06 | E: guardar como con cambio de nombre, reabierto, siguiente guardado | Ejecutada |
| S07 | E: IFC abierto desde archivo, primer guardado, sobrescribir; oráculo sobre el contenido del archivo | Ejecutada |
| S08 | E: descargas sucesivas con un nivel añadido entre ellas | Ejecutada |
| S09 | E: reabrir y ver unidades y catálogo guardados | Ejecutada |
| S10 | U + E | Ejecutada |
| S11 | E (estructura: S08, S30); planos: U | Planos en interfaz **no** ejecutada (ver §9) |
| S12 | E: aviso de salida en 6 momentos | Ejecutada |
| S13 | E: primer guardado idéntico a f-1 (`97ccf567…`) | Ejecutada |
| S14 | U: GlobalId de `IfcProject`, de todos los elementos del modelo, de grupos y conjuntos no tocados | Ejecutada (solo U) |
| S15 | U: idempotencia, sin crecimiento de entidades; curvas de `#id` hasta 500 guardados | Ejecutada |
| S16 | M: 1-200 MiB, base frente a corrección (Node) | Ejecutada en Node; **no** en navegador (ver §9) |
| S17 | E existente `regression huge` + prueba de fuentes (el guardia sigue antes de componer) | Ejecutada |
| S18 | E existentes: recorrido en/de/es (23 comprobaciones cada una), carpeta P1-03, almacenamiento P1-04e, arnés, `pdf-snap`; F01 y F02 de f-1 | Ejecutada |
| S19 | U provisional | Ejecutada (la `VersionSource` real queda obligatoria en f-3) |
| S20 | E: edición de cada tipo durante una escritura retrasada | Ejecutada |
| S21 | U + E (nivel añadido durante la escritura, S20/S26) | Ejecutada |
| S22 | U (colocación de planos durante la escritura) | E2E **no** ejecutada (ver §9) |
| S23 | U + E | Ejecutada |
| S24 | U + E (clic durante el vuelo y con el selector abierto) | Ejecutada |
| S25 | U + E (puerta: «quedarse», esperar, «salir de todos modos»; la escritura no se cancela) | Ejecutada |
| S26 | E | Ejecutada |
| S27 | U: tabla completa de §4.2 | Ejecutada |
| S28 | E: unidades, catálogo, lienzo 3D y aviso de carga | Ejecutada |
| S29 | planos tras el rebase | **No ejecutada** (ver §9) |
| S30 | E: estructura | Ejecutada |
| S31 | E: el lienzo 3D es el mismo y no aparece aviso de carga | Ejecutada |
| S32 | E: `compare-successive-f02.mjs` (oráculo, tabla de diferencias, controles) | Ejecutada |
| S33 | U: A publicó / no publicó / desconocido (dos variantes) / no termina × B leyó antes, durante o después; E: A en vuelo, B espera, queda bloqueada, copia descargada, reapertura y guardado conservan A y B | Ejecutada |
| **S33b** | U: mismos tamaño y fecha; **control negativo** (sin testigo de generación, B sobrescribe: la prueba lo detecta) | Ejecutada solo U (en la interfaz una sesión no puede tener una base sin un manejador) |
| S34 | U + E (`createWritable` y `write()` rechazados; `abort()` llamado) | Ejecutada |
| S35 | U + E (las dos variantes de `close()` rechazado) | Ejecutada |
| S36 | U + E (fallo de la lectura del archivo guardado tras escribir) | Ejecutada |
| S37 | U: barrera por destino y aviso de salida (`window` simulado) | Ejecutada solo U |
| S38 | U + E (aceptar, cancelar y **rechazar** tarde; sesión vigente) | Ejecutada |
| S39 | U (identidad: nombre, `isSameEntry`, objetos distintos del mismo archivo) | Ejecutada solo U |
| S40 | U + E (S33: proyecto nuevo contra un archivo que otra sesión acaba de guardar) | Ejecutada |

## 4. Primer guardado byte a byte y conservación posterior (S13, S32)
`f02-successive/`: el escenario de f-1 sobre el código corregido (con `--realistic-handles`).
- **Primer guardado** (`A-download.ifc`, `B-1-first-save.ifc`): SHA-256 `97ccf56779f7367fa050830c14fbd1daf6f47339ab14144878c55ba1f0b62442`, **idéntico** a la referencia de f-1 (cuyos manifiestos se leen y **no se modifican**).
- **Guardados posteriores**: `B-2` y `B-3` ya **no** se comparan con los hashes de f-1; el oráculo comprueba que contienen todo (unidades, 122 grupos / 99 líneas de catálogo, vistas, número de proyecto, nivel). **Diferencias intencionadas** frente a f-1: `B-2` conserva el catálogo (f-1: 83 `IFCGROUP`) y las vistas (f-1: ninguna); `B-3` conserva además las unidades; y los `#id` de lo escrito tras el primer guardado se renumeran. Dos ejecuciones corregidas idénticas entre sí (`compare-corrected-run1-vs-run2.txt`). Los `.ifc` no se guardan en el repositorio (incluyen datos de proyectista por defecto): solo las sumas.
- **Controles negativos:** un byte alterado se detecta por hash; el mismo oráculo suspende el código base.

## 5. Concurrencia, destinos y resultados desconocidos
`src/saveCoordinator.test.ts` (16 pruebas, simulador con cada etapa retrasable, rompible o colgable) y los E2E S25/S33/S35/S38. Garantías comprobadas: una escritura antigua no sobrescribe una más reciente; una base leída antes o durante una escritura no vale aunque coincidan tamaño y fecha (S33b); un resultado desconocido **no** se revalida por metadatos (B queda bloqueada en las dos variantes publicó/no publicó, hasta una lectura fresca); si A no termina, el destino sigue bloqueado y B puede cancelar la espera sin escribir; destinos distintos demostrados (`isSameEntry`) no se retienen; sin `isSameEntry` se trata como el mismo; «Guardar como» sobre un destino conocido sin base válida se bloquea sin confirmación que oculte la pérdida; un selector tardío (acepta, cancela o falla) no escribe, no descarga ni toca la sesión nueva.

## 6. Mediciones (S15, S16; D37)
`perf/bench.json`, `perf/bench-output.txt`, `perf/ids-curve.json`, `perf/ids-output.txt`. IFC sintéticos generados (nunca un proyecto real); 3 repeticiones por tamaño y variante, 5 guardados, en procesos separados; equipo: Windows 11, Node 24.18, 32 GiB de RAM (13 GiB libres al medir). «Base» simula el código anterior (componer desde los bytes abiertos con los grupos cambiados desde el último guardado); «corr.» es la corrección. Cifras en MiB; «abierto» es el tamaño real del archivo generado.

| Pedido | Abierto | Pico 1.er guardado base / corr. | Pico en 5 guardados, extra sobre la línea base (base / corr.) | Retenida tras 1 guardado (base / corr.) | Retenida tras 5 (base / corr.) | ms por guardado (base / corr.) |
|---|---|---|---|---|---|---|
| 1 | 3,9 | 46 / 46 | 93 / 127 (23,8x / 32,5x) | 1 / 4 (1,13x) | 1 / 5 (1,17x) | 41 / 49 (+20 %) |
| 10 | 12,1 | 69 / 81 | 134 / 357 (11,1x / 29,5x) | 1 / 13 (1,05x) | -4 / 8 (0,70x) | 123 / 145 (+18 %) |
| 50 | 52,4 | 414 / 300 | 467 / 939 (8,9x / 17,9x) | -4 / 53 (1,01x) | -4 / 49 (0,93x) | 519 / 598 (+15 %) |
| 100 | 102,8 | 703 / 703 | 909 / 1525 (8,8x / 14,8x) | -4 / 99 (0,96x) | -4 / 99 (0,96x) | 1020 / 1154 (+13 %) |
| 200 | 202,6 | 1289 / 1289 | 1492 / 3518 (7,4x / 17,4x) | -4 / 199 (0,98x) | -4 / 199 (0,98x) | 1946 / 2227 (+14 %) |

Lectura frente al **presupuesto relativo provisional** del plan §4.3 (no es un criterio de aceptación):
- **Retenida tras guardar** (≤ base + 1,1x el tamaño): **cumple** de 10 a 200 MiB (0,70x-0,98x); a 1 MiB, 1,17x (la sobrecarga fija pesa más que el archivo). Es **un solo buffer** (el origen rebasado), sin acumulación: tras 5 guardados es lo mismo que tras 1.
- **Pico** (≤ base + 1,5x el tamaño): **NO cumple en ningún tamaño**. El primer guardado es idéntico al base (mismo trabajo); el exceso aparece en los guardados siguientes, que recomponen sobre bytes que **ya contienen** los conjuntos y grupos que los escritores reescriben (más pasadas de sustitución de texto, más copias intermedias): a 200 MiB el pico extra sube de 1,5 a 3,5 GiB (+2,0 GiB, 10x el tamaño sobre la base) y el guardado que lo provoca tarda casi el doble.
- **Tiempo** (≤ base + 15 %): +13 % a +20 %; lo supera a 1-50 MiB por poco.
- **`#id` y entidades** (curvas hasta 500 guardados): entidades acotadas (63-68 en catálogo, 92-108 en unidades+vistas, 83 en panel y planos) y sin huérfanas; el `#id` máximo **no crece** con panel o planos (83) y crece **de forma lineal** con unidades/vistas (≈14,8 por guardado: 7455 tras 500) y catálogo (≈13,3: 6745 tras 500); extrapolado a 10 000 guardados ≈ 148 000, muy por debajo de 2³¹.

**Mi decisión, según la autorización: no cambio a la alternativa B.** El resultado del pico se documenta para revisión. **No se ha aprobado ningún presupuesto absoluto.** Propuesta, **solo para aprobación independiente**: (a) retenida ≤ 1,2x el tamaño del archivo (cumple con 1,17x como peor caso); (b) tiempo ≤ base + 20 % (cumple); (c) para el **pico**, un tope de **1 GiB extra por guardado hasta 50 MiB** (el límite de 50 MiB del almacén versionado, D2; medido: 939 MiB), dejando a decisión de la persona responsable qué se hace por encima (100 MiB: 1,5 GiB; 200 MiB: 3,5 GiB): aceptarlo tal cual, reducir copias en los escritores en un trabajo aparte, o la alternativa B con su limitación de GlobalId. Se midió en Node (composición y retención); **no** el pico del navegador completo.

## 7. Batería (`regression/`)
`npx tsc -b` sin errores · `npm run lint`: **13 advertencias, las mismas que en `main`** (ninguna nueva) · `npm test`: **889 pruebas, 886 pasan, 0 fallan, 3 `todo` preexistentes** (855 + 34 nuevas) · `npm run build` correcto (registro derivado: ruta redactada) · `npm run check:dist` limpio (14 marcadores) · E2E existentes: recorrido `--phase all` en en/de/es (23 `ok` cada uno), carpeta de P1-03 (Chromium en tres idiomas, sin selector, Firefox y WebKit), conformidad del almacenamiento y arnés de P1-04e (salida en esta carpeta; **las evidencias de P1-04e no se tocan**; WebKit sin OPFS en este equipo, como antes), `pdf-snap` (guardado de colocación de planos por la herramienta de escala): todos `exit=0`.

## 8. Decisiones D45 y D46
- **D45 (relectura):** **no se añade** relectura de los archivos tras `close()`. Ninguna prueba la ha exigido; ningún mensaje dice «verificado» (una prueba lo comprueba).
- **D46:** fases física y posterior separadas; mensajes nuevos en DE/EN/ES (14 claves). **`abort()` ante un fallo de `write()`: implementado.** Verificado con el simulador: se llama una vez cuando `write()` falla, **nunca** tras empezar `close()`, y su ausencia no rompe nada (`abort?.()`). **No** se ha probado con el selector real de Chrome, y **no se promete** que abortar proteja frente a una publicación ya hecha.

## 9. Incidencias, limitaciones y desviaciones (sin ocultar nada)
1. **Presupuesto de pico incumplido** (§6): documentado, sin cambiar a B.
2. **Interpretación del plan en un punto:** el plan dice que tras un fallo de `write()` las bases anteriores «también la de la propia sesión» quedan invalidadas, y a la vez exige que S10/S34 permitan un reintento íntegro. Se resolvió así: si `write()` falló (nunca llegó `close()`), la **propia** sesión puede reintentar **solo si la medida lo confirma** (el archivo sigue con el tamaño y la fecha de su base); las demás sesiones siguen invalidadas por `g`. **Nunca** tras un resultado desconocido. Pido confirmación del auditor.
3. **Un existente falló con la primera versión:** el E2E `saveInPlace` de `phase1.mjs` usa un manejador simulado cuya `lastModified` cambia en cada `getFile()` (no conforme con la API). Sin tocar esa prueba, el coordinador ahora solo cree que la fecha difiere si **una segunda lectura** lo confirma; un manejador con fecha inestable queda protegido solo por el testigo de generación (límite declarado).
4. **El inicio abre archivos sin manejador** (`HomeScreen` usa siempre el `<input>`): una sesión obtiene una **base** por «Guardar como»+reapertura o por el manejador que acaba de escribir. Consecuencia aceptada del plan (D49): un proyecto nuevo no puede reemplazar desde el selector un archivo que **otra sesión de la pestaña** acaba de guardar (bloqueado, con otro archivo, reabrir o descarga).
5. **No ejecutadas o parciales, con el motivo:** **S29 y el E2E de S11/S22 con planos**: la colocación de planos solo se edita hoy con la herramienta de escala del PDF (el diálogo de ajuste está aparcado); un E2E de guardados sucesivos con un plano de fondo exige reproducir ese flujo (`pdf-snap`); quedan cubiertos por las pruebas unitarias (S02-S04, S22) y por `pdf-snap` en regresión, **pero el riesgo de que el recálculo de `planRefs`/`allPlans` tras el rebase redibuje un plano o reinicie la medida queda sin demostrar en la interfaz**. **S33b y S39 en E2E** (necesitan dos manejadores reales), **S37 aviso de salida en E2E**, **S14 en E2E**, **S16 en el navegador** (solo Node). El simulador de manejadores es propio: **no** se ha probado con el selector real de Chrome/Edge ni con carpetas sincronizadas.
6. **`edition`:** se introduce como contador del editor y se registra en la operación (`saveCoordinator.begin(edition)`), pero **ningún comportamiento de f-1b depende de él** (las protecciones usan valores e identidades); su uso real llega con la `VersionSource` de f-3.
7. **Límites declarados (plan §4.4):** fecha y tamaño no detectan una modificación externa que los conserve y no hay comparar-y-escribir atómico; la generación solo ve las escrituras de esta pestaña; el cierre o la recarga no se pueden impedir; el selector puede crear un archivo vacío que no se borra.
8. **`save-bytes.mjs`:** única modificación de un script de f-1, con la opción `--realistic-handles` (fecha estable e `isSameEntry`); sin ella se comporta como en f-1.
9. Se usaron un servidor de Vite en el puerto 5173 y, para los controles con el código base, un árbol temporal de `main` en el 5199 (retirado al terminar).

## 10. Reproducir
`npm run dev`, luego `node scripts/e2e/successive-saves.mjs --out <carpeta>` (`--case S01,S33…`); sobre el código base: el mismo comando contra un árbol de `main` (`--url`). F02 sucesivo: `node scripts/e2e/save-bytes.mjs --realistic-handles --out <a>` y `node scripts/e2e/compare-successive-f02.mjs <a>`. Mediciones: `node scripts/perf/successive-saves-bench.mjs --out <carpeta>` y `node scripts/perf/successive-saves-ids.mjs --out <carpeta>`. Unitarias: `node --test src/saveCoordinator.test.ts src/projectSetup/saveSession.test.ts src/saveIntegration.test.ts`.
