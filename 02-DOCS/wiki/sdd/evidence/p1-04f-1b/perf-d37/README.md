# D37 — investigación del pico de memoria (P1-04f-1b, PR #94)

**Este documento no fija ni acepta ningún presupuesto.** D37 sigue abierta. No se modificó ningún escritor IFC ni `composeIfc.ts`; no se cambió a la alternativa B. Todo lo de aquí es medición y propuesta para la auditoría.
Fecha: 2026-11-19 · rama `feat/p1-04f-1b-successive-saves`.

## 1. Equipo y método
- Equipo: Intel Core i7-14700 (28 hilos lógicos), Windows 11 Pro 10.0.26300, **31,8 GiB de RAM**, 13,5-15,7 GiB libres durante las mediciones. Node 24.18.0, Playwright 1.65, **Chromium 158.0.8127.18 (headless, Playwright)**.
- IFC sintéticos generados por `scripts/e2e/fixtures/make.mjs` (nunca un proyecto real). **«Pedido»** es el tamaño que se pide al generador; **«Abierto»** es el tamaño real del archivo (12,1 / 52,4 / 102,8 / 202,6 MiB para 10 / 50 / 100 / 200). Todas las proporciones usan el tamaño real.
- Cada medición corre en un proceso nuevo (Node) o un navegador nuevo (Chromium). Cinco guardados por ejecución, ediciones rotativas (unidades → catálogo → vistas → unidades → catálogo). 3 repeticiones (2 a 200 MiB en Chromium); se da la **mediana [mín..máx]**.
- **Node** (`scripts/perf/save-peak-profile.mjs`, `save-peak-sweep.mjs`): la misma cadena que `composeIfcBytes` (`writeProject → writeCatalog → writeUnits → writeViews`) ejecutada **etapa por etapa**, con las mismas funciones de producción. Un hilo trabajador lee el RSS de todo el proceso cada ~1 ms (el hilo principal está ocupado en código síncrono) → **pico de cada guardado y de cada etapa por separado**, no solo la mediana ni el `maxRSS` del proceso. Duración por etapa, recolecciones de basura (PerformanceObserver), memoria **retenida tras dos GC forzados**, y con `--count-replace` el número de `String.prototype.replace` sobre textos > 1 MiB (cada uno con coincidencia es una copia completa del texto).
- **Chromium** (`scripts/perf/save-peak-browser.mjs`, `save-peak-browser-sweep.mjs`): la aplicación **real** (build de producción servida con `vite preview`, árbol de `main` frente al de la rama), el IFC se abre por el `<input>` de la pantalla de inicio, se edita por la interfaz (unidades, catálogo, vistas) y se pulsa «Guardar IFC». El «disco» es un simulador en memoria con Blobs (el primer guardado pasa por el selector simulado y los siguientes escriben en el sitio). RSS del proceso **renderer** muestreado cada ~20 ms por un proceso externo del sistema operativo (`WorkingSet64`), GC forzado (`--js-flags=--expose-gc`) entre guardados, heap JS por CDP. 25 × tamaño debe ser < 40 % de la RAM libre o el tamaño se omite; vigilante que cierra el navegador si quedan < 2,5 GiB libres.
- Límites de seguridad: **400 MiB no se intentó** (pico estimado 7,2 GiB > 40 % de la RAM libre; 17x el tamaño es lo peor medido). Ver §6.
- «Base» = código de `main` (`5a7d137`): compone desde los bytes abiertos con los grupos cambiados desde el último guardado; **pierde datos** (es el defecto que corrige el PR). «Corregido» = la rama.
- **Pico extra** = RSS máximo del guardado − RSS al empezar ese guardado. **RSS al empezar** incluye memoria que el asignador no devolvió al sistema, por lo que el extra de un guardado puede subestimar cuando ya había páginas residentes libres: por eso se da también el **RSS absoluto máximo**.

## 2. Resultados en Chromium (la aplicación completa)
`browser/browser-*.json` (datos), `browser/sweep-output.txt`. MiB salvo indicación; ms = clic → escritura confirmada (incluye componer y escribir; no incluye lo posterior).

| Abierto | Variante | RSS renderer en reposo | Pico extra por guardado 1 / 2 / 3 / 4 / 5 | **RSS absoluto máximo** | ms 1.º / resto | Retenido tras GC al final (RSS / heap JS) |
|---|---|---|---|---|---|---|
| 10,1 | base | 260 | 68 / 41 / 70 / 30 / 31 | 379 | 153 / 136 | 77 / +1 |
| 10,1 | **corregido** | 259 | 88 / 115 / 85 / 100 / 51 | 479 | 333 / 385 | 143 / +2 |
| 50,4 | base | 497 | 229 / 229 / 241 / 211 / 123 | 788 | 523 / 493 | 77 / +1 |
| 50,4 | **corregido** | 497 | 314 / 404 / 353 / **773** / 402 | 1466 | 1473 / 1781 | 271 / +2 |
| 100,8 | base | 765 | 494 / 514 / 515 / 349 / 302 | 1326 | 973 / 957 | 143 / +1 |
| 100,8 | **corregido** | 765 | 597 / 806 / 807 / **1781** / 1209 | 2793 | 3017 / 3633 | 440 / +1 |
| 200,6 | base | 1233 | 1030 / 1013 / 1012 / 813 / 611 | 2286 | 1884 / 1743 | 246 / +1 |
| 200,6 | **corregido** | 1235 | 1156 / 1615 / 1405 / **3398** / 2201 | **5073** | 6122 / 7263 | 828 / +1 |

Lectura:
1. **El guardado 1 es parecido en las dos variantes** (hace el mismo trabajo); la diferencia aparece **del 2.º en adelante** y es máxima en el **guardado 4** (reescribir las unidades sobre un IFC que ya tiene su conjunto de unidades): 3,4 GiB de pico extra a 200 MiB (**16,9 × el tamaño real**) frente a 0,8 GiB en la base.
2. **El tiempo en el navegador es peor que en Node**: a 200 MiB el guardado tarda 6-7,8 s frente a 1,5-1,9 s en la base (≈ 3,5-4x); a 50 MiB 1,5-1,8 s frente a 0,5 s. En Node el sobrecoste medido es +16-21 %. **Esta diferencia no está explicada** (V8 del navegador, límites de montículo, GC con menos memoria disponible, la copia a Blob del simulador, el hilo de la interfaz); queda como pregunta abierta, ver §6.
3. **Retenida tras GC**: el heap JS vuelve a la línea base (+1-2 MiB). El RSS retenido crece (143-828 MiB) porque el asignador conserva páginas; no es memoria viva. La memoria **viva** del origen rebasado se mide en Node (§3): 1 buffer.
4. Ningún error de consola en ninguna ejecución.

## 3. Resultados en Node (análisis del pico)
`node/profile-*.json`, `node/sweep-output.txt`. `node-v1-discarded/` conserva la primera pasada, **descartada** porque el perfilador contaba el origen anterior como retenido (dos buffers) al seguir referenciado dentro del bucle; no se usa en ninguna cifra.

Pico extra por guardado (MiB sobre el RSS al empezar ese guardado), **cadena de producción corregida**:

| Abierto | Guardado 1 | 2 (catálogo) | 3 (vistas) | 4 (unidades) | 5 (catálogo) | RSS absoluto máx. | ms 1.º / resto | Base: pico extra máx. / ms |
|---|---|---|---|---|---|---|---|---|
| 12,1 | 44 | 113 | 111 | 138 | 91 | 333 | 136 / 147 | 89 / 131 |
| 52,4 | 191 | 328 | 367 | **629** | 367 | 943 | 523 / 603 | 328 / 561 |
| 102,8 | 392 | 617 | 616 | **1300** | 756 | 1714 | 1004 / 1192 | 617 / 1006 |
| 202,6 | 685 | 1387 | 1580 | **3039** | 1403 | 3652 | 1977 / 2326 | 1216 / 1985 |

**Memoria retenida y liberada** (viva = heap + arrayBuffers tras dos GC, sobre la línea base): corregido **1,0 × el tamaño** (48 / 99 / 199 MiB para 52 / 103 / 203 MiB), igual tras 1 y tras 5 guardados (**no se acumula**); base ≈ 0. Lo transitorio **se libera** tras GC; el RSS del proceso no baja (asignador).

**Coste por etapa del guardado más caro** (guardado 4, mediana, MiB extra / ms): 52 MiB: `writeProject` 314 / 352 → `writeUnits` 629 / 616 · 103 MiB: 514 / 684 → 1300 / 1153 · 203 MiB: 1418 / 1238 → 3039 / 2376. Es decir, **cada escritor que reescribe suma lo suyo sobre lo que el anterior dejó sin recolectar**.

**Primitivas** (sobre 52 MiB; `node/profile-*.json`, campo `primitives`): decodificar (`TextDecoder` windows-1252) **+1,0x** y 21-27 ms; codificar (`charCodeAt`) **+1,0x** y 64-68 ms; escanear el mayor `#id` 0x y 79-86 ms; un `replace` que quita una sentencia: copia completa del texto, 32-35 ms.

**Qué produce el pico** (`node/replace-count-50.json`, 52 MiB, `--count-replace`):

| Guardado | Grupos | Pico extra | `replace` sobre el texto entero con copia | MiB escritos por `replace` |
|---|---|---|---|---|
| 1 | unidades | 195 | 0 | 0 |
| 2 | catálogo | 433 | 2 | 105 |
| 3 | vistas | 367 | 2 | 105 |
| **4** | **unidades** | **577** | **18** | **943** |
| 5 | catálogo | 419 | 4 | 210 |

La causa es la **forma de los escritores**, no el rebase en sí:
1. **Cada escritor decodifica y vuelve a codificar el fichero completo** (`decodeBytes` → texto de 1 byte/carácter ≈ 1x; `encodeText` → `Uint8Array` 1x). Con cuatro grupos son hasta cuatro pares.
2. Sobre un IFC **ya guardado**, `replacePset`/`removeOld` (`ifcProjectPset.ts`) y `writeSetupText` (`ifcSetup.ts`) **quitan el conjunto anterior con un `text.replace(...)` por propiedad y por entidad de unidad**: en el guardado 4 hacen **18 copias completas** del texto (≈ 18 × 52 MiB = 943 MiB de cadenas nuevas). En el primer guardado no hay nada que quitar y no hay copias; por eso el guardado 1 es igual a la base.
3. V8 libera esas cadenas **en una recolección mayor**, no al soltarlas: el pico depende de cuántas copias se acumulan antes de esa recolección (2-4 recolecciones mayores por guardado en la serie), no del número de copias vivas a la vez.
4. Una concatenación (`slice + insertar + slice`) crea una cadena en árbol que se aplana (otra copia) al ejecutar una expresión regular o al codificar.

**Experimento, no implementación** (`--chain text-once`: las mismas ediciones con las variantes `*Text` de los escritores sobre **una** decodificación y **una** codificación; omite `writeNative` y deja el catálogo con su escritor de bytes): en el guardado 4: 682 vs 629 MiB a 52 MiB (+8 %, peor), 925 vs 1300 a 103 MiB (−29 %), 1823 vs 3039 a 203 MiB (−40 %); y **más lento** en los guardados 2-5 (a 203 MiB 2561 vs 2326 ms). **Quitar los pares decodificar/codificar repetidos no mejora de forma uniforme**: la palanca principal es el número de `replace` completos (guardado 4).

## 4. Comparación con el presupuesto relativo provisional del plan §4.3 (no es criterio de aceptación)
- Retenida (≤ base + 1,1x): **cumple** en Node (1,0x).
- Pico (≤ base + 1,5x el tamaño): **no cumple** en Node a ningún tamaño en el guardado 4 (15,0x a 203 MiB: 3039 MiB, 1,8 GiB más que la base) **ni en Chromium** (hasta 16,9x).
- Tiempo (≤ base + 15 %): Node **no cumple por poco**: +16-21 % en los guardados posteriores al primero (mediana de los guardados 2-5 corregido frente a base); **Chromium no cumple** (3-4x a 50-200 MiB).

## 5. Alternativas para reducir las copias transitorias (solo propuesta; **nada de esto está implementado**)
Requisitos que cualquiera debe cumplir: sin pérdida de datos, primer guardado idéntico byte a byte, GlobalId no tocados conservados, archivos grandes que UniFC admite hoy, sin cambios a P1-05 ni al almacenamiento versionado.

| # | Opción | Qué cambia | Reducción esperada | Coste / riesgo | ¿Fuera del alcance autorizado? |
|---|---|---|---|---|---|
| O1 | **Quitar un conjunto con una sola pasada**: localizar por un único recorrido (o con las posiciones ya conocidas por `findEntity`) todos los rangos a eliminar y construir el texto de salida **una vez** (lista de cortes, como ya hace `applyEdits` en `ifcNativeWrite.ts`) | `ifcProjectPset.ts` (`removeOld`), `ifcSetup.ts` (`writeSetupText`) | De 18 copias a 1-2 en el guardado 4: **estimación, no medida**: pico del orden de 3-4 × el tamaño (hoy 12-17x) | Medio: lógica de borrado con entidades compartidas (unidades referenciadas desde varias propiedades) y un conjunto de pruebas de equivalencia byte a byte entre el borrado actual y el nuevo; las pruebas de escritores ya existen | **Sí** (escritores) |
| O2 | O1 + **una sola decodificación/codificación** por guardado (usar las variantes `*Text`; `composeIfc.ts` pasa el texto de un escritor al siguiente) | `composeIfc.ts` + `writeCatalog` y `writeProject` necesitan variante de texto | Quita 2-3 pares de 1x+1x; el experimento dio entre +8 % y −40 % de pico en el guardado 4 según el tamaño, así que **por sí sola no basta** | Medio-alto: el primer guardado debe seguir idéntico (hay hash de f-1: F02); `writeProject`/`applyNative` hoy se ejecutan sobre el mismo texto | **Sí** (`composeIfc.ts` y escritores) |
| O3 | **Trabajar sobre bytes por tramos** (buscar los rangos en los bytes con `indexOf` y copiar tramos con `set`) sin construir nunca una cadena del archivo entero | todos los escritores | El más bajo (≈ 2-3x: entrada + salida) y sin el límite de ~512 MB de una cadena JS | Alto: reescribir y re-verificar todos los escritores | **Sí**, y es un trabajo propio |
| O4 | **Alternativa B del plan** (componer siempre sobre los bytes abiertos y reaplicar todos los grupos) | `saveSession`/`IFCViewer` | Elimina el efecto «sobre un IFC ya guardado», pero **limita la conservación de GlobalId** (limitación ya documentada) | Contradice el requisito «GlobalId no tocados conservados» | No es mejora de copias; no recomendada |
| O5 | **Aceptar el pico actual** con un tope por tamaño y aviso (p. ej. a partir de N MiB, el guardado avisa o se limita) | solo interfaz/texto | Ninguna reducción | Bajo, pero fija un presupuesto: **decisión de la persona responsable** | No |

**Propuesta técnica (para decidir en la auditoría; no se aplica):** O1 sola como primer paso (la mayor parte del pico en el guardado 4 viene de las 18 copias), medir de nuevo con estos mismos scripts, y valorar O2 solo si hace falta. **O1 y O2 tocan módulos fuera de lo autorizado en D48; se detiene aquí esta ampliación a la espera de autorización.** La medición experimental de O2 es una estimación con otra cadena, no una implementación.

## 6. Qué queda sin demostrar
- **Tamaños por encima de 200 MiB**: 400 MiB no se midió por el límite de seguridad (7,2 GiB estimados sobre 13,5 GiB libres). El límite del montículo de V8 (aquí 12 GiB fijados en Node; el del navegador es otro) y la memoria de otras máquinas no se han probado.
- **Por qué Chromium es 3-4x más lento que Node** en el guardado corregido (cifras de §2): no se averiguó. No se midió Firefox ni WebKit. Headless con SwiftShader, no un navegador de escritorio real con GPU.
- El «disco» es un simulador en memoria con Blobs, no el selector real de Chrome/Edge ni una carpeta sincronizada; **no se midió la escritura real a disco** (la parte `write()/close()` del navegador).
- El RSS es el del sistema (incluye memoria retenida por el asignador); no se separó la memoria de WebAssembly (web-ifc) de la del heap JS en el renderer. Con 200 paredes (no 6000) para que el 3D no dominara.
- Cada ejecución en Node usa una semilla fija de ediciones; el peor caso real depende de qué grupos edita la persona (el guardado de unidades sobre unidades previas es el peor medido).

## 7. Archivos de evidencia y cómo reproducirlos
`perf-d37/node/` (JSON por ejecución, `sweep-index.json`, `sweep-output.txt`, `replace-count-50.json`), `perf-d37/node-v1-discarded/` (descartado, véase §3), `perf-d37/browser/` (JSON por ejecución y `sweep-output.txt`).
```
node scripts/perf/save-peak-sweep.mjs --out <carpeta>                         # Node (por guardado y por etapa)
node --expose-gc scripts/perf/save-peak-profile.mjs --mb 50 --saves 5 --count-replace --out <archivo>
node scripts/perf/save-peak-browser-sweep.mjs --base <url main> --fixed <url rama> --out <carpeta>   # Chromium (vite preview; copiar el .wasm de web-ifc a node_modules/... del dist)
node scripts/perf/save-peak-report.mjs <carpeta>                              # tablas
```
Las ejecuciones en Chromium sirvieron un build de producción de cada árbol; el `.wasm` de `web-ifc` se copió a la ruta `/node_modules/web-ifc-viewer/node_modules/web-ifc/` del `dist` (la aplicación lo pide ahí; sin él el 3D no carga en `vite preview`; **no se ha investigado** si el despliegue real sirve esa ruta).
