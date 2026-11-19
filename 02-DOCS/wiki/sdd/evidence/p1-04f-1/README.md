# P1-04f-1 — Evidencias de la composición compartida del IFC

Rama `feat/p1-04f-1-compose-ifc`, desde `main` @ `3f2d1a58c63b35056f663879af85cda500c1fbcf`. Plan: `UniFC_P1-04f_Plan_Interfaz_v0.1.md` (v0.3 aprobado, §9). Fecha: 2026-11-19.

**Qué se demuestra:** extraer la cadena de composición de bytes de `saveIfc()` a `src/projectSetup/composeIfc.ts` **no cambió ni un byte** del IFC guardado ni lo que la pantalla muestra, en ninguno de los modos de guardado probados.

## Archivos

| Archivo | Qué contiene |
|---|---|
| `tsc.txt`, `lint.txt`, `test.txt`, `build.txt`, `check-dist.txt` | Batería completa (`npx tsc -b`, `npm run lint`, `npm test`, `npm run build`, `npm run check:dist`), todas con `exit=0`. `build.txt` es un **registro derivado**: la ruta del repositorio en el equipo aparece como `{REPO}` y se quitaron los códigos ANSI |
| `f02/` | **F02**: ejecuciones del escenario de guardado byte a byte (ver abajo) |
| `e2e-journey-{en,de,es}.txt` | **F14**: E2E existentes del recorrido, fases 1-3 (`--phase all`), en los tres idiomas: 23 comprobaciones `ok` cada uno. Incluyen guardar en el sitio, «regression small/huge/after-journey» y `editor-plan` |
| `e2e-project-folder.txt` | **F14**: tarjeta de carpeta de P1-03 (Chromium en los tres idiomas, sin selector, Firefox y WebKit reales) |
| `e2e-storage-conformance.txt`, `e2e-harness-smoke.txt`, `regression-p1-04e/` | Regresión del almacenamiento y del arnés de P1-04e (no se tocan; se ejecutan para comprobar que siguen igual; salida en esta carpeta, no en la de P1-04e) |

## F01 — caracterización y equivalencia (`src/projectSetup/composeIfc.test.ts`, `composeIfcFixture.ts`)
1. **Commit `a1e9480` (antes del refactor):** copia congelada de la cadena de `saveIfc()` (`legacyCompose`) y **33 hashes dorados** (SHA-256 + longitud) calculados con el código base: 16 combinaciones de (catálogo, planos, unidades, vistas) × 2 juegos de valores (ninguno / todos, con acentos) + el catálogo vaciado. Pasaron sobre el código sin refactorizar.
2. **Refactor:** `composeIfcBytes` reproduce los 33 hashes dorados **y** coincide byte a byte (`Buffer.compare`) con la copia congelada en los 33 casos. Además: grupos no cambiados no se escriben; un grupo vacío es un cambio; la función es pura (no modifica la entrada); mismos errores que los escritores (`No IfcProject found in the IFC file`); con semilla el resultado es idéntico al de la cadena original y sin semilla difiere (el no determinismo de D21 sigue igual).
3. **F14 a nivel de fuentes:** `IFCViewer.tsx` ya no importa ni llama a `writeProject/writeCatalog/writePlanPlacements/writeUnits/writeViews`, llama a `composeIfcBytes` una sola vez y el guardia de `hugeFile` sigue en el llamador antes de componer; el orden de la cadena en `composeIfc.ts` es el original y el módulo no lee reloj ni azar.

`npm test`: **855 pruebas, 852 pasan, 0 fallan, 3 `todo`** (las 842 anteriores + 13 nuevas; los 3 `todo` ya existían).

## F02 — comparación byte a byte, base frente a refactor (`f02/`)
**Método** (`scripts/e2e/save-bytes.mjs` + `compare-save-bytes.mjs`): el mismo escenario con la app real en Chromium, con `crypto.getRandomValues` (semilla fija) y la fecha **fijados solo dentro del navegador de la prueba** (init script; no se cambia ninguna línea de la app ni el algoritmo de GlobalId). Escenario: proyecto nuevo (nombre con acentos, dirección, plantas, catálogo) → edición de un campo, un nivel nuevo, el catálogo, las unidades y los valores por defecto de las vistas → **descarga** (sin selector) · **guardar** (diálogo) · **escritura fallida** · **sobrescribir** · **guardar como** con otro nombre. Se registra, además, lo que la pantalla muestra en 10 momentos (aviso de salir, alertas, mensajes de estado, botón «Guardar como»).

| Comparación | Resultado |
|---|---|
| `base-run1` frente a `base-run2` (dos ejecuciones del código **sin** refactorizar) | idénticas: **el escenario es determinista** (`compare-base-vs-base.txt`) |
| `base-run1` frente a `refactored` | **idénticos byte a byte** los 4 archivos y los 10 estados de pantalla (`compare-base-vs-refactored.txt`, con los bytes de los archivos presentes en el momento de la comparación) |
| Control negativo 1 | un byte alterado en una copia de `refactored` → el comparador lo detecta (`DIFFERENT`, salida 1) |
| Control negativo 2 (mutación) | cambiar a propósito la unidad escrita por `composeIfcBytes` → **el escenario lo detecta** (diferencias de 7 bytes en 3 archivos); el archivo se restauró y se comprobó idéntico |

| Archivo | Bytes | SHA-256 |
|---|---|---|
| `A-download.ifc` | 23 319 | `97ccf56779f7367fa050830c14fbd1daf6f47339ab14144878c55ba1f0b62442` |
| `B-1-first-save.ifc` | 23 319 | `97ccf56779f7367fa050830c14fbd1daf6f47339ab14144878c55ba1f0b62442` |
| `B-2-overwrite.ifc` | 17 152 | `5a8acaad357847e065b203b02f0c1a5e6a5bef3144f498aa2c7deec6d5749ba1` |
| `B-3-save-as-renamed.ifc` | 15 937 | `7cba4d5f34c7cfad7b3b47fc0ce53b7891756533bde929d9769260ce75d72f33` |

(Las mismas sumas figuran en los `manifest.json` de `base-run1`, `base-run2` y `refactored`.)

**Los archivos `.ifc` no se guardan en el repositorio:** incluyen los datos de proyectista que la aplicación propone por defecto (nombre, correo y web de la organización, `journeyState.ts`), y la evidencia solo necesita las sumas. `compare-save-bytes.mjs` compara los bytes cuando están y, si no, el SHA-256 y el tamaño registrados (`compare-base-vs-refactored-manifests-only.txt`). **Se reproduce** con `npm run dev`, `node scripts/e2e/save-bytes.mjs --out <carpeta>` (en el código base y en el refactor) y `node scripts/e2e/compare-save-bytes.mjs <A> <B>`.

## Hallazgos y límites (sin ocultar nada)
1. **`writeCatalog` no usa el `newGuid` inyectado:** los GlobalId de los grupos del catálogo salen del generador global (`ifcGuid.ts` → `crypto.getRandomValues`). Para comparar bytes hay que fijar **ambas** fuentes (lo hacen `composeDeterministic` y el E2E). No se tocó el generador.
2. **El generador de proyectos escribe la hora actual en la cabecera del IFC:** las pruebas unitarias parten de un proyecto con la hora fijada (`frozenProject`); los escritores no leen el reloj.
3. **Comportamiento previo observado, NO modificado y fuera de este alcance:** en la misma sesión, el segundo guardado (sobrescribir) **no vuelve a escribir** el catálogo, las vistas ni las unidades ya guardados en el primero, porque `ifcBytes` del editor no se actualiza tras guardar y las líneas base se reinician. En el escenario: el archivo del primer guardado tiene 122 líneas `IFCGROUP` y 5 de vistas; el del sobrescribir 83 y 0; el de «guardar como» pierde también el conjunto de unidades. Está en el código base, es idéntico antes y después del refactor (F02 lo demuestra) y **conviene decidirlo aparte**; además afecta al diseño de P1-04f-3 (ver el FTD).
4. **`native === false` no se pudo provocar:** se probaron IFC sin sitio ni edificio, con argumentos cortos, valores con sustitutos Unicode y coordenadas inválidas; `writeProject` devolvió `native: true` en todos. La rama está dentro de `writeProject` (sin cambios); `composeIfcBytes` devuelve su indicador tal cual, y el llamador lo trata igual que antes (`setDownloadPartial(!native)`). **No hay prueba ejecutada de esa rama.**
5. **Planos (`planDirty`):** cubiertos por las 16 combinaciones unitarias (idénticas a la copia congelada) y por el E2E existente `editor-plan`; **no** por el escenario byte a byte, que necesitaría un plano de fondo.
6. **Archivos grandes:** el guardia `hugeFile` no se tocó (sigue antes de componer; lo comprueba una prueba de fuentes) y el E2E existente `regression huge` pasa; no se ejecutó un guardado de un archivo de más de 256 MiB.
7. WebKit no dispone de OPFS en este equipo (27.2): ya constaba en la evidencia de P1-04e; Chromium y Firefox pasan.
8. Se usó el servidor de desarrollo de Vite que ya estaba en el puerto 5173 (sirve el árbol de trabajo en caliente); la comprobación de que ejecutaba el código esperado es la propia diferencia entre `base-run*` (con `IFCViewer.tsx` del commit base) y `refactored`.
