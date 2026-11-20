# O1 — escritores IFC: quitar el conjunto anterior en una sola pasada (P1-04f-1b, PR #94)

**Este documento no aprueba ningún presupuesto y no fusiona nada.** D37 sigue abierta. Autorización de partida: O1 solo, acotada a `ifcProjectPset.ts` e `ifcSetup.ts`. No se tocó `composeIfc.ts`, otros escritores, el algoritmo de GlobalId ni el rebase. **No se pasó a O2, O3 ni B.**
Fecha: 2026-11-20. Rama `feat/p1-04f-1b-successive-saves`. Antes: `8e081e7`. Commits de O1: caracterización `3d2eebf`, implementación `effaa8c`, evidencias (este).

## 1. Qué cambia (diff funcional: solo `ifcProjectPset.ts` e `ifcSetup.ts`)
Antes, quitar un conjunto anterior era una cadena de `text.replace(...)`, cada una una copia completa del texto (18 en el guardado 4). Ahora `removeOld()` (unidades y vistas) y `writeSetupText()` (panel) buscan sobre el texto **original**, anotan los rangos a quitar (`Cuts`, en `ifcSetup.ts`) y construyen el resultado **una vez**.
- Las expresiones regulares, el orden de los pasos, el orden de escritura de lo nuevo y la lógica de `#id` no cambian: tras quitar, el código es el mismo y corre sobre el texto resultante.
- **La cadena antigua se conserva sin tocar** (`removeOldStepwise`, `removeSetupStepwise`, `removeRelationStepwise`) como respaldo: si un caso es de los que la equivalencia no se puede asegurar, `Cuts` lanza `Irregular` y responde la cadena antigua. Por eso no se cambia ninguna regla de eliminación ni de conservación de entidades.
- Cuándo cae al respaldo (`Cuts`): un resultado de búsqueda que toca un rango ya cortado (propiedad o unidad compartida entre dos conjuntos con el mismo nombre, sentencias duplicadas, entidad ya quitada); carácter anterior al rango que no es espacio ni `;`; número impar de comillas en un rango; un `\s*` que habría seguido a través de rangos contiguos. En el corpus ocurre solo con: segundo conjunto que comparte propiedades, sentencias duplicadas idénticas, `;` dentro de una cadena, cadena sin cerrar y archivo en una sola línea. **En esos casos no hay ahorro de memoria** (sí bytes idénticos).
- «Unidad referenciada desde varios sitios» (p. ej. la asignación de unidades del proyecto apunta a la misma entidad): la semántica anterior **borra** esa entidad compartida; O1 hace lo mismo (caracterizado, no corregido). Es un posible defecto de la semántica previa que **no se ha tocado**: se señala para la auditoría, no se arregla en una optimización de memoria.

## 2. Equivalencia byte a byte (commit 1, `3d2eebf`, antes del cambio)
- `ifcWritersLegacyFixture.ts`: copia congelada de 8e081e7 de `removeOld`/`replacePset`/`writeSetupText`/`removeRelation`/`findPset`.
- `o1Writers.test.ts` + `o1Golden.json`: 241 documentos × secuencias (primer guardado, cinco guardados rotando, reescritura idéntica, eliminación completa de vistas y panel, panel repetido) con GlobalId inyectado determinista. Cubre IFC4 y IFC2x3, LF, CRLF, espaciado/tabuladores/minúsculas, una sola línea, líneas en blanco; conjuntos duplicados (números nuevos, sentencias idénticas, propiedades compartidas con otro conjunto del mismo y de distinto nombre), unidades compartidas, relaciones (varios relacionados, espaciado, duplicadas, ausentes, otras relaciones intactas), ausencia de propiedades/conjuntos/unidades/lista, referencias a la nada, `;` en cadenas, sentencias pegadas, truncado, cadena sin cerrar, y errores (sin IfcProject, sin ENDSEC, vacío, dueño raro). Cada paso se compara contra los hashes dorados (**generados con el código anterior**) y contra la copia congelada (texto final y mensaje de error).
- Fuzz con semilla fija (400 archivos en `npm test`, hash fijado) y **130 000 archivos corrompidos adicionales** (6×15 000 con semillas 11-16 y 5×8 000 con semillas 1-5, fuera de `npm test`: `O1_FUZZ_N=8000 O1_FUZZ_SEED=1 node --test --test-name-pattern=azar src/projectSetup/o1Writers.test.ts`): **0 diferencias**. El fuzz encontró un fallo real en mi primera versión (una `\s*` que seguía a través de rangos contiguos al borrar la relación): corregido antes del commit de implementación, con la comprobación de rangos contiguos.
- Sin referencias huérfanas nuevas, GlobalId de lo ajeno al conjunto sin cambio, un conjunto de cada nombre tras varios guardados (prueba incluida).
- `o1Copies.test.ts`: cuenta las llamadas `String.prototype.replace` sobre textos > 1 MiB: unidades/vistas/panel sobre un IFC ya guardado **0** (la copia congelada, ≥ 10 y ≥ 2); un archivo irregular usa el respaldo y da los mismos bytes.
- **Límite de la demostración:** equivalencia argumentada y verificada por corpus y fuzz, no demostrada formalmente para toda entrada posible (queda el caso teórico de una sentencia de conjunto partida por un rango cortado, que el fuzz no produjo).

## 3. Número de sustituciones completas del texto (copias), por guardado 1/2/3/4/5
`replace-count/` (`--count-replace`, una ejecución por tamaño). Guardados: unidades, catálogo, vistas, unidades, catálogo.

| Abierto (MiB) | Antes (8e081e7) | O1 | MiB escritos por `replace` en el guardado 4 (antes → O1) |
|---|---|---|---|
| 12,1 | 0/2/2/**18**/4 | 0/0/0/**0**/2 | 218 → 0 |
| 52,4 | 0/2/2/**18**/4 | 0/0/0/**0**/2 | 943 → 0 |
| 102,8 | 0/2/2/**18**/4 | 0/0/0/**0**/2 | 1850 → 0 |

Total 26 → 2. Las 2 que quedan (guardado 5) vienen de `writeCatalog` (`ifcCatalogWrite.ts`), **fuera del alcance autorizado**.

## 4. Mediciones (mismo equipo y método que D37; carpeta nueva, `perf-d37/` intacta)
Equipo: i7-14700, Windows 11, 31,8 GiB de RAM, **6,2-7,1 GiB libres** (otros programas del usuario abiertos; en D37 había 13,5-15,7), Node 24.18, Chromium 158 (Playwright, headless). Las dos versiones se midieron en el mismo equipo, alternando tamaños. «Antes» = `8e081e7` en un `git worktree` (fuera del repositorio) con los mismos scripts; «O1» = `effaa8c`. Tamaños abiertos reales: 12,1 / 52,4 / 102,8 MiB (10/50/100 pedidos).

### Node (3 repeticiones; pico extra por guardado en MiB, mediana; `node-before-report.md`, `node-o1-report.md`, JSON en `node-before/` y `node-o1/`)
| Abierto | Versión | G1 | G2 (cat.) | G3 (vistas) | **G4 (unid.)** | G5 (cat.) | **Peor guardado** | RSS abs. máx. | ms 1.º / resto | Vivo tras GC |
|---|---|---|---|---|---|---|---|---|---|---|
| 12,1 | antes | 45 | 113 | 111 | 128 | 97 | 128 (G4) | 323 | 136 / 150 | 8 |
| 12,1 | O1 | 45 | 105 | 73 | 94 | 102 | 105 (G2) | 296 | 135 / 136 | 8 |
| 52,4 | antes | 195 | 432 | 367 | **629** | 367 | 629 (G4) | 943 | 533 / 597 | 48 |
| 52,4 | O1 | 195 | 328 | 262 | **314** | 367 | 367 (G5) | 697 | 531 / 557 | 48 |
| 102,8 | antes | 392 | 617 | 617 | **1255** | 742 | 1255 (G4) | 1669 | 1031 / 1161 | 103 |
| 102,8 | O1 | 393 | 617 | 617 | **719** | 822 | 822 (G5) | 1237 | 1039 / 1072 | 99 |

### Chromium (aplicación completa; 3 repeticiones; `browser-report.md`, `browser/`; en los JSON `base` = antes de O1, `fixed` = O1)
| Abierto | Versión | G1 | G2 | G3 | **G4** | G5 | **Peor guardado** | RSS renderer abs. máx. | ms 1.º / resto | Retenido tras GC (RSS / heap) |
|---|---|---|---|---|---|---|---|---|---|---|
| 10,1 | antes | 60 | 113 | 75 | 82 | 61 | 113 | 424 | 351 / 399 | 149 / 2 |
| 10,1 | O1 | 65 | 99 | 70 | 94 | 77 | 99 | 412 | 344 / 380 | 153 / 2 |
| 50,4 | antes | 287 | 454 | 355 | **784** | 428 | 784 (G4) | 1258 | 1486 / 1798 | 289 / 2 |
| 50,4 | O1 | 262 | 372 | 436 | **413** | 353 | 436 (G3) | 890 | 1480 / 1705 | 287 / 2 |
| 100,8 | antes | 761 | 716 | 813 | **1512** | 1208 | 1512 (G4) | 2197 | 3058 / 3528 | 477 / 2 |
| 100,8 | O1 | 760 | 710 | 707 | **832** | 807 | 832 (G4) | 1517 | 3033 / 3470 | 479 / 2 |

### Lectura
1. **El pico del guardado 4 baja un 43-50 %** (Node 50 MiB: 629 → 314; 100 MiB: 1255 → 719; Chromium 100 MiB: 1512 → 832) y el RSS absoluto máximo baja un 26-31 %. **El pico del peor guardado** baja un 35-45 % (Node 100: 1255 → 822; Chromium 100: 1512 → 832).
2. **Hay una mejora, no una solución.** El resto de guardados no cambia, o muy poco: ahora los peores son el catálogo (G2/G5, `writeCatalog`, no autorizado) y los pares decodificar/codificar de cada escritor (O2, no autorizado). En Node a 100 MiB el peor guardado sigue en 8,0 × el tamaño real (antes 12,2 ×); en Chromium 8,2 × (antes 15,0 ×). No se alcanzan los ≈ 3-4 × que estimaba el informe de D37 para O1: esa estimación no se cumplió.
3. **Tiempo: sin diferencia relevante** en Node (resto de guardados −8 %, 1161 → 1072 ms a 100 MiB) y **ninguna mejora en Chromium** (≈ 3,0-3,5 s a 100 MiB igual que antes): el sobrecoste de tiempo del navegador **sigue sin explicar** (D37 §6).
4. **Memoria viva retenida:** igual (un buffer: 1,0 × el tamaño; 99 vs 103 MiB a 100 MiB); no se acumula tras 5 guardados.
5. Ningún error de consola en ninguna ejecución del navegador.

### Ejecuciones omitidas por límite de seguridad
- **200 MiB, Node y Chromium: no ejecutado en ninguna de las dos versiones.** Con 6,2-7,1 GiB libres, el pico estimado (18 × en Node = 3,6 GiB; 25 × en el navegador = 5 GiB) supera la fracción permitida (40 % en Node; 50 % en el navegador, subida desde el 40 % de D37 para poder medir 100 MiB, cuyo pico medido antes de O1 era 2,2 GiB). El «antes» a 200 MiB habría ocupado ≈ 3,7 GiB (Node) o 5,1 GiB (Chromium) en un equipo con otros programas del usuario abiertos. **Las cifras de 200 MiB de D37 (`perf-d37/`) son de otra sesión con más RAM libre y no son comparables con estas.** Quedan sin medir O1 a 200 MiB y 400 MiB.
- Chromium: el `.wasm` de web-ifc se copió a mano a `dist/node_modules/web-ifc-viewer/node_modules/web-ifc/` de cada build servido con `vite preview` (como en D37). **No es prueba de que el despliegue de producción sirva esa ruta.** Se usa el simulador de disco en memoria, no el selector real.
- Se alteraron dos scripts de medición (solo opciones nuevas; el comportamiento por defecto no cambia): `save-peak-sweep.mjs` (`--configs`) y `save-peak-browser-sweep.mjs` (`--free-ram-fraction`).

## 5. Regresión (`regression/`; todos `exit=0`)
- `npx tsc -b` sin errores. `npm test`: **902 pruebas, 899 pasan, 0 fallan, 3 `todo` preexistentes** (889 + 13 nuevas de O1). F01 de P1-04f-1 (`composeIfc.test.ts`, hashes dorados de las 33 combinaciones) pasa sin cambios; sus evidencias históricas no se tocaron.
- `npm run build` correcto; `npm run check:dist` limpio (14 marcadores).
- **S01–S40 y S33b:** `successive-saves.mjs` **32/32** E2E (el resto de la matriz son pruebas unitarias en `npm test`, p. ej. `saveSession.test.ts`, `saveCoordinator.test.ts`, S33b con su control negativo). **S11, S22, S29 con plano PDF:** `successive-saves-plans.mjs` ok.
- **S13 / F02:** `save-bytes.mjs --realistic-handles` + `compare-successive-f02.mjs`: primer guardado SHA-256 `97ccf56779f7367fa050830c14fbd1daf6f47339ab14144878c55ba1f0b62442`, **idéntico a la referencia histórica de f-1**; los guardados posteriores conservan todos los datos (S32). Sin problemas.
- **GlobalId y crecimiento de `#id`:** prueba unitaria de O1 y E2E anteriores; `#id` sigue calculándose sobre el texto ya recortado (misma lógica).
- E2E existentes: recorrido `--phase all` en en/de/es, carpeta P1-03, conformidad del almacenamiento, `pdf-snap`, arnés (salida en `regression/harness`; las evidencias de P1-04e no se tocaron).
- **Lint:** 16 advertencias frente a las 13 de `main`. Las 13 de `main` son las mismas (comparadas sin número de línea). Las 3 de más son de los **scripts de medición de D37** (`scripts/perf/save-peak-profile.mjs`: `heapKept` sin uso y un escape inútil; `save-peak-sweep.mjs`: un escape inútil), existentes en `8e081e7` y **no** introducidas por O1; ninguna en `src/`.
- No se modificó ninguna prueba existente.

## 6. Riesgos y diferencias
1. Mejora parcial (§4.2): el pico sigue en ≈ 8 × el tamaño a 100 MiB.
2. Equivalencia verificada por corpus y fuzz, no probada formalmente (§2).
3. Sin ahorro en los casos irregulares (§1): raros en archivos escritos por UniFC.
4. Semántica previa que borra unidades referenciadas desde fuera del conjunto: preservada y señalada (§1).
5. 200 MiB sin medir (§4); Chromium con simulador de disco y `.wasm` copiado a mano.
6. Equipo con menos RAM libre que en D37; las comparaciones antes/O1 son entre sí (misma sesión).

## 7. Propuesta revisada para D37 (no aprobada; decide la persona responsable)
Con O1, hasta 100 MiB: peor guardado ≤ 8,3 × el tamaño real (mediana; máximo de una repetición en Chromium 1102 MiB a 100 MiB). Propuesta: (a) retenida ≤ 1,1 × el tamaño (medido 0,96-1,0 ×); (b) tiempo ≤ base + 20 % en Node (sin sobrecoste relevante frente a antes de O1; el del navegador queda sin explicar); (c) pico extra por guardado **≤ 1 GiB hasta 50 MiB** (medido ≤ 436 MiB) y **≤ 1,25 GiB hasta 100 MiB** (medido ≤ 1102 MiB), **sin presupuesto por encima de 100 MiB** hasta medir 200 MiB en un equipo con más RAM libre. Alternativas, sin elegir: O2 (los pares decodificar/codificar, que ahora dominan) o aceptar el pico actual con aviso por tamaño.

## 8. Reproducir
```
node --test src/projectSetup/o1Writers.test.ts src/projectSetup/o1Copies.test.ts
node scripts/perf/save-peak-sweep.mjs --out <carpeta> --sizes 50 --reps 3 --configs fixed          # desde la raíz del árbol a medir
node --expose-gc scripts/perf/save-peak-profile.mjs --mb 50 --saves 5 --count-replace --out <archivo>
node scripts/perf/save-peak-browser-sweep.mjs --base <url antes> --fixed <url O1> --out <carpeta> --sizes 10,50,100 --free-ram-fraction 0.5
node scripts/perf/save-peak-report.mjs <carpeta>
```
