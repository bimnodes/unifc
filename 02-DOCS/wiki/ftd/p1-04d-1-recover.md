---
title: "P1-04d-1 — recover(): recuperación de solo lectura"
status: shipped
created: 2026-11-19
author: bimnodes
branch: feat/p1-04d-1-recover
---

# P1-04d-1 — `recover()`: recuperación de solo lectura

## Intent
Primera mitad de P1-04d (plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04d_Plan_Recuperacion_v0.1.md`, decisiones D7-D10 aprobadas): un diagnóstico de una carpeta de proyecto que **no puede escribir** y que verifica la cadena completa de commits hasta el origen, distinguiendo ausencia, corrupción, permisos denegados y resultados desconocidos, sin elegir nunca una rama ambigua.

## Scope
Todo en `src/projectFolder/storage/`; **la aplicación no lo usa** (sin botones, sin conexión con el guardado IFC, sin `repair`, sin `planRepair`, sin migración, sin limpieza). Cloudflare y el diseño no cambian. El contrato del adaptador sigue en v2 y los formatos de commit y de hueco, en v1.
- `readOnly.ts` — `ReadOnlyStorage = Pick<StorageAdapter, 'capabilities'|'read'|'size'|'exists'|'list'>` y `readOnly(adapter)`: un objeto **nuevo, congelado y simple** (no un proxy ni el adaptador original) con exactamente esos cinco miembros. `writeAtomic` y `createIfAbsent` no existen en él, ni en tipos ni en ejecución.
- `recover.ts` — `recover(storage: ReadOnlyStorage, {projectId?, mode?, maxBlobBytes?, signal?, onProgress?})` → `{ok:true, report}` o `{ok:false, code: aborted | invalid-input | unsupported-contract}`. Usa lectores propios, sin ninguna ruta de escritura: de `blobStore.ts` importa solo constantes y funciones de nombres (no `createBlobStore`), y de `commitFormat.ts`, funciones puras de formato; no usa `commitStore` ni `versionStore`.
- `recover.test.ts` — 42 pruebas (D01-D12, D27, un corte en cada frontera de un guardado y los ajustes de la revisión).
- `versionConformance.ts` — casos nuevos V09-V13 sobre los tres destinos y los navegadores.

## Qué verifica
- **Huecos de HEAD:** los mismos estados que `readHead` (`none`, `official` con `pending`, y `unknown` con el mismo motivo: `unreadable`, `future-format`, `damaged-slot`, `no-valid-head`, `slots-disagree`, `mixed-projects`, `other-project`, `newest-unverifiable` con su problema, `foreign-commit`, `fork`, `unrelated-newer-commit`). **Dos implementaciones de la misma lectura:** una prueba comprueba que coinciden en todos los escenarios, incluido un corte en cada frontera de un guardado.
- **Cada commit:** canónico, SHA-256 = id del nombre, generación = la del nombre. **Cada blob** al que apunta: tamaño físico, lectura acotada (`maxBlobBytes`, 50 MiB por defecto; una referencia mayor es `blob-too-large` sin tocar el disco), longitud y SHA-256. **Cada blob distinto se lee una sola vez.**
- **La cadena:** el padre existe, verifica, es del mismo proyecto y está exactamente una generación por debajo, hasta la generación 1. Una versión es `intact` si ella y todos sus ancestros verifican; si no, `broken` con `brokenAt`: la **causa más antigua** de su ascendencia (`blob-missing`, `blob-corrupt`, `blob-too-large`, `parent-missing`, `parent-corrupt`, `generation-gap`, `foreign-project`, `unreadable`).
- **Bifurcaciones en cualquier punto de la historia** (`same-generation`, `same-parent`; también dos génesis). `readHead` solo ve las de generación igual o superior a la oficial; `recover` ve las del pasado.
- **Pendientes** (hijos válidos del oficial que nunca se publicaron: un guardado cortado; no es bifurcación) y **primer guardado sin publicar**.
- **Huérfanos**, solo informados: blobs que ningún commit válido referencia (por nombre, sin leerlos), commits válidos fuera de la historia del oficial que no son pendientes, intentos vacíos, corruptos o sobredimensionados, y entradas ajenas.

## Qué devuelve
Informe versionado (`format: 1`), **determinista** (sin reloj ni aleatoriedad) y **JSON canónico**: `mode`, `projectId`, `complete`, `chainVerified`, `head`, `slots`, `commits`, `blobs`, `versions`, `recoverable`, `forks`, `ambiguous`, `candidate`, `orphans`, `unexpected`, `findings` y `fingerprint`.
- **`complete: false`** si algo no se pudo leer (`denied`, `io`): lo no leído es `unreadable`, **nunca corrupción**; en ese caso no hay candidata.
- **Sin selección automática:** `recoverable` lista las versiones verificadas hasta el origen. `candidate` existe solo si el diagnóstico es completo, no hay bifurcación ni varios proyectos y hay **una sola** punta recuperable; lleva `isOfficial` y `newerUnverifiable` (cuántas versiones más nuevas no verifican). Es un dato, no una decisión.
- **`fingerprint`:** SHA-256 de todo lo observado (huecos con su digest, commits, blobs, listados). No incluye `recovery/` (nunca se lee), así que lo que escriba una futura reparación no lo cambia; cambia con cualquier dato observado y con el modo.
- **Modos:** `chain` (por defecto) y `head` (solo el commit oficial y su blob; no verifica la cadena, no ofrece candidata, `chainVerified: false`; el blob de los commits pendientes no se verifica en este modo). Progreso por fases (`slots`, `commits`, `blobs`, `orphans`, `done`) y cancelación con `AbortSignal` antes de cada llamada al adaptador: se corta limpio (`aborted`) sin haber escrito nada.

## Ajustes de la revisión del PR #85
1. **Modo `head` y recuperabilidad:** `recoverable` contiene **exclusivamente** versiones con la cadena verificada hasta el origen (`chain: 'intact'`), en cualquier modo; en `head` está siempre vacío. Lo visto del HEAD oficial (commit y blob, sin antecesores) va aparte, en `headObservation: {generation, commitId, ref, blobVerified: true, chainVerified: false}`, que es `null` en modo `chain`. Prueba: HEAD y blob válidos con un antecesor corrupto ⇒ `head` no certifica nada y `chain` ve la rotura.
2. **Datos de otros proyectos:** con `recover({projectId})` se sigue analizando el proyecto pedido, pero los proyectos ajenos con commits o huecos válidos quedan en `foreignProjects` y el hallazgo `foreign-data`, `ambiguous` pasa a `true` y **no hay candidata**. Nuevo campo `repairBlockers` (`incomplete`, `fork`, `foreign-projects`, `future-format`, `ambiguous`): la lista de motivos por los que no puede planificarse ninguna reparación ejecutable; vacía solo en una carpeta limpia y completa. Prueba: HEAD del proyecto A con commits válidos del proyecto B (también con un commit de B en la generación de HEAD, donde HEAD informa `foreign-commit` igual que `readHead`).
3. **Lecturas parcialmente fallidas:** `resolveCommit` y `examineBlob` examinan **todos** los intentos en cualquier orden. Si un intento no se pudo leer (`denied`, `io`) y otro verifica, se **conserva el dato válido** (`status: 'valid'`/`'ok'`), el intento ilegible queda como `unreadable` (nunca corrupto), el commit o el blob lleva `partial: true`, el informe tiene `complete: false` y los hallazgos `commit-partially-unreadable` o `blob-partially-unreadable` más `incomplete`, y no hay candidata. Un intento ilegible junto a uno corrupto y ninguno válido da `unreadable`, no `corrupt`. Pruebas con varios intentos por commit y por blob, el ilegible antes y después del válido, con `read` y `size` fallando.

## Garantía de solo lectura (invariante I4)
1. **Tipos:** `ReadOnlyStorage` no tiene `writeAtomic` ni `createIfAbsent` (`@ts-expect-error` en la prueba).
2. **Ejecución:** `Object.keys(readOnly(a))` son exactamente cinco, el objeto está congelado y es un objeto simple.
3. **Simulador:** en la batería de escenarios dañados, en cada corte de un guardado y en los casos de conformidad, el digest de la carpeta es idéntico antes y después y la traza no tiene ninguna frontera de escritura (`mkdir`, `open`, `write`, `close`, `ack`).
4. **Espía:** detrás de `readOnly`, un adaptador cuyas escrituras lanzan nunca es llamado, ni con la carpeta dañada.

## Pruebas reales
- `npm test`: 639 pruebas, 636 correctas, 3 `todo` (las de OBJETIVO P1-05 ya existentes), 0 fallos.
- `recover.test.ts`: D01 (1, 2 y 10 versiones; carpeta vacía), D02, D03 (hueco × vacío/bit/truncado/sobredimensionado/ajeno; commit × cuatro daños y ausente; blob × ausente y cuatro daños; blob demasiado grande; formato futuro, otro proyecto, `mixed-projects`, entradas ajenas), D04 (blob y commit rotos en la generación 3 de 5), D05 (padre ausente, hueco de generación, padre de otro proyecto), D06 (bifurcación en la punta, en el pasado, de tres ramas y dos génesis), D07 (sin huecos, primer guardado cortado, `slots-disagree`, huecos vacíos), D08 (pendiente), D09 (huérfanos), D10 (permiso denegado en `list`, `size` y `read` desde el principio y a partir de la lectura n; solo los blobs ilegibles; E/S al listar), D11 (100 versiones con 10 contenidos: 10 lecturas de blob; 1000 versiones con blobs repetidos, en unos 0,3 s en el simulador; cadena de 1000 rota a la mitad; cancelación y progreso; modo `head`), D12 (determinismo y fingerprint), D27 (contrato).
- Conformidad (V01-V13 con los casos nuevos V09-V13): **43/43** en el simulador, en el adaptador FSA sobre manejadores simulados, en OPFS en Chromium 158 y en OPFS en Firefox 159; solapamiento de cerrojos entre pestañas `false`.
- `tsc -b` y `build` correctos; lint con 0 errores y los 13 avisos que ya existían; E2E del recorrido y de carpeta correctos.

## Limitaciones y lo que no se ha comprobado
1. **WebKit** sigue sin disponible (OPFS falla bajo Playwright/Windows). **Carpetas reales elegidas por una persona, unidades de red, macOS/Safari y fallos reales del sistema operativo no se han probado** (solo simulados).
2. **Los tiempos de 1000 versiones son del simulador**: no incluyen el coste real de leer hasta 50 MiB por blob distinto (0,1-0,3 s por blob en las mediciones de P1-04b; una cadena de N contenidos distintos cuesta N veces eso). En OPFS solo se midió la corrección, no el tiempo de cadenas largas.
3. **Dos implementaciones de la lectura de HEAD** (`readHead` y `recover`): la coincidencia está probada en los escenarios, no impuesta por el código. Si una cambia, la prueba de acuerdo debe fallar.
4. **`recover` es una instantánea, no una garantía:** otro proceso puede escribir mientras se lee (`list` no es una instantánea, y no hay exclusión entre navegadores o equipos). El `fingerprint` describe lo observado en ese momento.
5. **Se examinan todos los intentos** de cada commit y de cada blob (en cualquier orden), no solo hasta el primero válido: es más lectura (un blob con varios intentos del tamaño exacto se lee varias veces), a cambio de no ocultar un intento ilegible. Los blobs huérfanos se listan por nombre y **no se verifican**.
6. **En modo `head` no se verifican los blobs de los pendientes** ni los de la historia, y **no se certifica nada como recuperable**: la versión oficial se informa aparte, en `headObservation`, con `chainVerified: false`.
7. `candidate` puede ser **anterior a una versión oficial que no verifica** (`newerUnverifiable > 0`); quien lo use debe mostrarlo.
8. **Sin durabilidad (L2)** ni limpieza: los huérfanos se acumulan.

## Non-Goals
`repair`, `planRepair`, escritura de cualquier tipo, resolución de bifurcaciones, migración del manifiesto, limpieza, interfaz, conexión con el guardado IFC actual, Cloudflare.

## Tasks
- [x] `ReadOnlyStorage` y `readOnly()` con pruebas de la separación (D27)
- [x] `recover()`: huecos, commits, blobs, cadena completa, bifurcaciones, pendientes, huérfanos
- [x] Informe determinista y versionado con `fingerprint`; `complete:false`; progreso y cancelación
- [x] Pruebas D01-D12 y de conformidad (V09-V13) en simulado, FSA y OPFS
- [x] `tsc -b`, lint, `npm test`, build, E2E del recorrido y de carpeta
- [x] Revisión del PR #85: `recoverable` solo con cadena verificada, datos ajenos y `repairBlockers`, lecturas parcialmente fallidas
- [x] Revisión y merge por la persona responsable (PR #85, merge `9348e5d`)

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04d-1-recover/`: `tsc`, `lint`, `test`, `build`, `e2e-journey`, `e2e-project-folder`, `e2e-storage-conformance` (todos `exit=0`) y `conformance.json`/`.md`. Reproducir: `npm test`; con `npm run dev` en marcha, `node scripts/e2e/storage-conformance.mjs --url … --out …`.

## Next step
P1-04d-2 (`planRepair` y `repair`, R1-R3): ver `p1-04d-2-repair.md`.
