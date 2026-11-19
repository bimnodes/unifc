# UniFC P1-04d — Plan técnico de recuperación (v0.1, para aprobación)

Estado: **decisiones D7-D10 aprobadas** (revisión del PR #84); v0.2 con las correcciones de R2/respaldos, idempotencia, concurrencia y seguridad de los planes. Solo `recover` (P1-04d-1) está autorizado a implementarse. Parte de `main` en `e8c2db1` (P1-04c entregada). Complementa §4.5 y las pruebas T7-T9, T13, T18, T19 y T22 del plan P1-04 v0.1.

## 1. Alcance y no-alcance
- **Sí:** `recover()` (diagnóstico de solo lectura, cadena completa hasta el origen) y `repair()` (operación aparte, con vista previa, respaldo verificado y confirmación).
- **No:** conectar nada al guardado habitual ni a la interfaz (P1-04f), vínculo persistente ni migración del manifiesto (P1-04e), limpieza de huérfanos, borrado de cualquier tipo, Cloudflare, proyectos reales.
- **Sin cambios en el contrato del adaptador (sigue en v2) ni en el formato de commit v1 / hueco v1.** Solo se añade lógica sobre lo existente (`readHead`, `commitStore`, `blobStore`).

## 2. `recover(adapter, {projectId?, mode, signal?, onProgress?})` — solo lectura

**Contrato de lectura (compatible con el adaptador v2, sin cambiarlo):** `ReadOnlyStorage = Pick<StorageAdapter, 'capabilities' | 'read' | 'size' | 'exists' | 'list'>`. `readOnly(adapter)` construye un objeto **nuevo y congelado** con solo esos cinco miembros (no un proxy ni el adaptador original): `writeAtomic` y `createIfAbsent` **no existen** en él, ni en tipos ni en ejecución. `recover` solo acepta `ReadOnlyStorage`; para ello usa lectores propios (`blobReader`, `commitReader`) que comparten las reglas de verificación con los almacenes, pero no tienen ninguna ruta de escritura.
**Pruebas de la separación:** (1) tipos: pasar un `StorageAdapter` completo donde se espera el contrato mínimo compila (es más ancho), pero acceder a `writeAtomic` sobre `ReadOnlyStorage` no compila (`@ts-expect-error`); (2) ejecución: `Object.keys(readOnly(a))` es exactamente los cinco miembros, el objeto está congelado y no hereda nada; (3) simulador: el digest de la carpeta es idéntico antes y después en cada escenario, y ninguna frontera de escritura (`mkdir`, `open`, `write`, `close`, `ack`) aparece en la traza (invariante I4); (4) un adaptador espía cuyo `writeAtomic` y `createIfAbsent` lanzan, detrás de `readOnly`, nunca llega a ser llamado.

### 2.1 Qué analiza
1. **HEAD:** `readHead()` tal cual (hueco vacío, dañado, formato futuro, otro proyecto, `mixed-projects`, `slots-disagree`, `pending`).
2. **Cadena completa:** desde cada commit-punta hasta la generación 1, siguiendo `parent`. En cada eslabón: el commit existe y verifica (canónico, hash = id, generación del nombre); `projectId` igual al de la punta; **`generation` = la del padre + 1**; el blob existe y verifica (longitud y SHA-256). Un eslabón se clasifica `ok` · `commit-missing` · `commit-corrupt` · `blob-missing` · `blob-corrupt` · `blob-too-large` · `parent-missing` · `generation-gap` · `foreign-project` · `unreadable`.
3. **Inventario por nombres** (sin leer contenido): commits con directorio, blobs por hash, huecos, entradas inesperadas.
4. **Huérfanos:** blobs que ningún commit verificado referencia; commits válidos fuera de la cadena oficial y que no son `pending`; intentos vacíos, corruptos o sobredimensionados (los que `commitStore` y `blobStore` ya informan como `ignored`). Solo se informan.
5. **Resultado desconocido:** `pending` (un guardado cortado entre los pasos 4 y 5), primer guardado sin hueco válido, y los casos `unknown` de `readHead`, cada uno con lo que *se sabe* y lo que *no*.

### 2.2 Modos y coste
- `mode: 'head'`: solo HEAD, el commit oficial y su blob (lo que ya hace `readHead`).
- `mode: 'chain'` (por defecto): toda la cadena. **Cada blob distinto se verifica una vez** (se deduplica por hash: el mismo contenido en varias versiones se lee una sola vez), de uno en uno (memoria acotada a 50 MiB), con `AbortSignal` y `onProgress`. Coste estimado: 0,1-0,3 s por 50 MiB distintos (medidas de P1-04b); una cadena de N versiones distintas cuesta N veces eso. Se medirá con 100 y 1000 versiones sintéticas.
- Un fallo de lectura (`denied`, `io`) **nunca** se clasifica como corrupción: se informa como `unreadable` y el diagnóstico queda incompleto (`complete: false`).

### 2.3 Informe (formato versionado, JSON canónico, determinista)
`{format, projectId, complete, head, chain[], tips[], recoverable[], findings[], inventory, fingerprint}`
- `findings`: `{code, severity: info|warn|error, path?, detail}`.
- **`recoverable`:** versiones **verificadas** = commit + blob + toda la cadena hasta el origen en `ok`. Cada una con `generation`, `commitId`, `ref`, `fromHead: boolean`.
- **Sin selección automática de ramas.** Si hay **una sola punta verificada**, el informe la marca `candidate` (sigue exigiendo confirmación en `repair`). Si hay **más de una** (bifurcación, en la punta o en el pasado), `ambiguous: true`, se listan todas las ramas con su ancestro común y **no hay candidata**.
- **`fingerprint`:** SHA-256 de lo observado (bytes de los huecos, lista de commits, referencias de blobs y su estado), **sin** incluir `recovery/`. Sirve para detectar que algo cambió entre el informe y la reparación.
- Informar no es decidir: `recover` nunca devuelve «la versión a usar», solo lo recuperable y por qué.

## 3. `repair(plan, confirmation)` — operación independiente

### 3.1 Acciones permitidas (cerradas; cualquier otra se rechaza)
| Id | Situación | Acción | ¿Sobrescribe? |
|---|---|---|---|
| R1 | Hueco de HEAD vacío, dañado o sobredimensionado | Reescribir **ese** hueco apuntando a la única versión recuperable | **Sí** (salvo ausente), solo ese hueco, tras respaldo |
| R2 | `pending` (guardado cortado tras el paso 4) | Publicar ese commit en el hueco inactivo (termina el guardado) | **Sí puede**: el hueco inactivo suele contener el HEAD **anterior válido** (generación g−1); reemplazarlo lo pierde, así que **exige respaldo verificado** |
| R3 | Primer guardado sin hueco válido y un único commit de generación 1 verificado | Escribir el primer hueco | Solo si el hueco existe (vacío o dañado); si falta, es una creación |
| — | Bifurcación | **Ninguna reparación en esta entrega** (D7: solo se diagnostica) | — |
| — | Huérfanos, intentos vacíos, cadena rota | **Ninguna**: se informan, nada se mueve ni se borra | — |

**Respaldo antes de cualquier reemplazo (R1, R2, R3).** Antes de escribir un hueco que **ya existe**, los bytes originales se copian a `recovery/<planId>/<hueco>.<intento>.bak` (archivo nuevo), se **releen y se comparan** (longitud y SHA-256) y solo entonces se reemplaza. Si no verifica ⇒ se aborta sin tocar el hueco. Casos del hueco de destino:
- **Ausente:** no hay nada que respaldar; el diario lo registra (`before: absent`); la acción es una creación.
- **Vacío (lo que deja un corte):** no hay bytes que preservar; un archivo `.bak` de 0 bytes sería indistinguible de un corte, así que **el diario** (`recovery/<planId>/plan.<intento>.json`) registra `before: empty` con su tamaño y el SHA-256 del vacío; el reemplazo procede tras verificar que el diario está escrito y releído.
- **Válido anterior (R2):** respaldo íntegro de los bytes; el diario registra la generación y el commit que apuntaba.
- **Dañado u oversized (R1):** respaldo íntegro de lo que haya (hasta el límite de lectura de hueco; si es oversized se respalda lo que `read` acotado permita y el diario registra el tamaño físico real; si ni eso es posible ⇒ no se repara).

### 3.2 Protocolo
0. **Cuándo NO se genera un plan.** `planRepair(report, selection)` devuelve `{ok:false, refusal}` y **ningún plan ejecutable** si el informe tiene `complete:false`, **cualquier** bifurcación (en la punta o en el pasado), formato futuro, proyecto ajeno o `mixed-projects`, `ambiguous:true`, un eslabón `unreadable`, o cualquier ambigüedad sin resolver; también si la selección no es la única versión recuperable verificada hasta el origen. La negativa lista los motivos. No existe forma de forzarlo: no hay opción `force`.
1. `planRepair` (cuando procede) es **puro** (no escribe): devuelve `plan = {format, planId, projectId, basedOn: fingerprint, precondition, expected, actions[], preview}`. `planId` = SHA-256 del plan canónico.
   - `precondition`: el estado **del hueco de destino y del HEAD** que el plan da por supuesto (SHA-256 de los bytes del hueco o `absent`/`empty`, commit oficial o `none`).
   - `expected`: el estado resultante: hueco de destino, generación, commit y **SHA-256 de los bytes del hueco que se escribirán**.
   - La vista previa es estructurada: estado actual → estado resultante, qué archivo cambia y qué se respalda.
2. `repair(plan, {confirmed: planId})`: la confirmación es explícita y **debe coincidir con el `planId`** (no basta un booleano).
3. Bajo `bestLocks()` (`<clave>:head`): volver a ejecutar `recover` y **clasificar** el estado observado, en este orden:
   - **`already-applied`:** el estado observado **cumple `expected`** (el hueco de destino tiene exactamente los bytes esperados, HEAD es `official` en ese commit y generación y la cadena hasta el origen verifica). Se devuelve **sin escribir nada y aunque el fingerprint haya cambiado** (huérfanos nuevos, otro `recovery/`, etc.). No se compara el fingerprint para esto: lo decide el estado resultante verificado.
   - **`ready`:** no cumple `expected`, **el fingerprint es idéntico** al de `basedOn` y la `precondition` se cumple: se puede ejecutar.
   - **`stale-plan`:** cualquier otro caso (el fingerprint cambió y no se cumple `expected`, o la `precondition` ya no se cumple, o el estado es otro distinto del esperado). **Bloquea el plan**, sin escribir nada; hay que volver a ejecutar `recover` y planificar de nuevo.
   - Un estado **no verificable** (lecturas fallidas, `complete:false`) no es ninguno de los anteriores: devuelve `unknown` sin escribir.
4. **Respaldo verificado antes de tocar nada:** diario `recovery/<planId>/plan.<intento>.json` y, si el hueco de destino existe y tiene contenido, su copia (ver arriba). Archivos nuevos (`createIfAbsent`), releídos y comparados. Si no verifica ⇒ se aborta sin sobrescribir.
5. Ejecutar la acción (`writeAtomic` del hueco de destino, que en R2 es el inactivo).
6. **Releer con `recover`**: solo se informa éxito (`repaired`) si `readHead` da `official` con la versión esperada **y** la cadena verifica. Si no se puede comprobar ⇒ `unknown` (como en `save`). Se escribe `recovery/<planId>/result.<intento>.json`.
- **Nunca borra, mueve ni renombra** (el adaptador no puede); nunca toca blobs ni commits; el directorio `recovery/` solo se amplía.
- **Idempotente:** repetir el mismo plan tras un corte funciona: o el estado cumple `expected` (`already-applied`) o sigue en la `precondition` con el mismo fingerprint (`recovery/` no cuenta) y se reintenta.
- **«Reparado» es confirmación lógica L1 en el momento de la relectura**, no una garantía posterior: ver §3.3.
- El IFC en memoria y el guardado actual no intervienen.

### 3.3 Concurrencia: lo que se garantiza y lo que no
- `bestLocks()` serializa solo dentro del mismo perfil de navegador (pestañas). **El fingerprint y Web Locks no garantizan exclusión entre navegadores o equipos independientes**: entre la comprobación del paso 3 y la escritura del paso 5 otro proceso puede cambiar el estado, y `writeAtomic` no es compare-and-swap.
- **Carrera determinista a probar:** dos escritores (dos adaptadores sobre la misma carpeta simulada, sin cerrojo común) **ambos comprueban el estado (`ready`) antes de que ninguno escriba**, y después ambos escriben. El resultado esperado **no promete que uno detecte el cambio a tiempo**: el último en escribir gana; cada uno relee y **solo informa `repaired` si lo que lee cumple su `expected`**; si lo leído no cumple el suyo pero es un estado válido de otro plan ⇒ `conflict`; si la relectura no puede verificar ⇒ `unknown`. Una prueba fija que **nunca** se devuelve `repaired` con una relectura que no cumple `expected`, y que un conflicto no verificable es `unknown`. El riesgo de que un `repaired` sea desmentido por una escritura posterior de un tercero queda documentado (igual que en `save`).

## 4. Decisiones (aprobadas)
- **D7:** las bifurcaciones solo se **diagnostican**; no se resuelven ni se introduce commit v2 en P1-04d.
- **D8:** respaldos y diarios en `unifc/recovery/`, únicamente ampliables.
- **D9:** `recover()` en modo `chain` por defecto para diagnósticos explícitos; modo `head` disponible, con progreso y cancelación.
- **D10:** dos PR separados: P1-04d-1 (`recover`, sin ningún escritor) y P1-04d-2 (`repair`).

## 5. Matriz de pruebas
Todas sobre el simulador determinista (`SimFs`), FSA con manejadores simulados y OPFS en Chromium y Firefox; WebKit sigue N/A.

| Id | Escenario | Entrega | Resultado esperado |
|---|---|---|---|
| D01 | Carpeta limpia (1, 2 y 10 versiones) | d-1 | `recoverable` = todas; sin hallazgos de error; digest idéntico antes y después |
| D02 | `recover` en cualquier escenario | d-1 | Cero fronteras de escritura; digest idéntico antes y después; el tipo de entrada no expone escritura (ver D27) |
| D03 | Cada tipo de archivo × cada daño (vacío, bit cambiado, truncado, ausente, sobredimensionado, nombre ajeno, otro proyecto, formato futuro) | d-1 | Clasificación exacta, sin excepciones; nada se elige solo |
| D04 | Eslabón roto **en medio** de la cadena (commit o blob ausente o corrupto en la generación k) | d-1 | Las versiones ≥ k se informan como no recuperables y las < k como recuperables; la oficial no se da por válida |
| D05 | Padre ausente, generación no consecutiva, commit de otro proyecto en la cadena | d-1 | `parent-missing`, `generation-gap`, `foreign-project` |
| D06 | Bifurcación en la punta y en el pasado; de 2 y de 3 ramas | d-1 | `ambiguous`, todas las ramas listadas con su ancestro común, sin candidata |
| D07 | HEAD vacío, dañado, `slots-disagree`, `mixed-projects`, `future-format`, sin ningún hueco | d-1 | Hallazgo propio y la causa; `candidate` solo si hay una única punta verificada |
| D08 | `pending` y primer guardado cortado | d-1 | Informados como resultado desconocido, con lo que se sabe |
| D09 | Huérfanos: blob sin commit, commit fuera de la cadena, intentos vacíos | d-1 | Informados; ninguno se toca |
| D10 | Permisos: `denied` en `list`, `size` y `read` en cada fase; permiso perdido a mitad | d-1 | `unreadable` + `complete:false`; nunca se confunde con corrupción; sin excepciones |
| D11 | Cadena de 100 y 1000 versiones; blobs repetidos | d-1 | Dedupe (cada blob una lectura); `AbortSignal` corta limpio; tiempos medidos y documentados |
| D12 | Determinismo | d-1 | Mismo estado ⇒ mismo informe y mismo `fingerprint` |
| D13 | `planRepair` es puro; confirmación incorrecta, ausente o de otro plan | d-2 | Cero escrituras; `not-confirmed` |
| D14 | Estado distinto del esperado (fingerprint y `precondition` ya no se cumplen, y no cumple `expected`) | d-2 | `stale-plan`, cero escrituras; hay que volver a planificar |
| D15 | Corte en **cada frontera** de `repair` (R1, R2, R3) | d-2 | Siempre: o nada oficial cambió o quedó la versión elegida; nunca un estado a medias; reintentar con el mismo plan termina |
| D16 | Respaldo que no verifica (E/S, relectura distinta) | d-2 | Se aborta **antes** de sobrescribir; el hueco original intacto |
| D17 | Resultado desconocido tras escribir el hueco | d-2 | `unknown` hasta releer; nunca éxito sin la relectura verificada |
| D18 | Permisos revocados en cada paso de `repair` | d-2 | `denied` sin excepción; diario con lo hecho |
| D19 | **Carrera determinista:** dos escritores sin cerrojo común, **ambos** comprueban `ready` antes de que ninguno escriba y luego ambos escriben (pausa con `SimFs.hook`); y con cerrojo común | d-2 | Con cerrojo: serializados (el segundo ve `already-applied` o `stale-plan`). Sin cerrojo: **no se promete detección a tiempo**; el último en escribir gana; cada uno solo informa `repaired` si su relectura cumple su `expected`, `conflict` si lee otro estado válido y `unknown` si no puede verificar; nunca éxito con una relectura que no cumple |
| D20 | Garantía de no destruir: espía sobre el adaptador | d-2 | Los únicos `writeAtomic` son el hueco del plan; ningún archivo existente cambia salvo ese hueco; `recovery/` solo crece |
| D21 | Pérdida de energía simulada tras `repair` | d-2 | La lectura da el estado anterior o el nuevo, ambos verificados (L1, no L2) |
| D22 | Bifurcación, `complete:false`, formato futuro, proyecto ajeno, `mixed-projects`, `ambiguous` o `unreadable` + `planRepair` | d-2 | `{ok:false, refusal}` con los motivos; **ningún plan ejecutable**; sin opción de forzarlo |
| D23 | Conformidad de navegadores (casos nuevos `R01-R0n`) | d-1, d-2 | Mismos resultados en simulado, FSA y OPFS; `recover` también con un manejador de solo lectura |
| D24 | Idempotencia: aplicar el mismo plan dos veces, y tras un corte en cada frontera; huérfanos nuevos entre medias | d-2 | Segunda vez: `already-applied` sin escribir **aunque cambie el fingerprint**; tras un corte antes de escribir: `ready`; si el estado no cumple `expected` ni `precondition`: `stale-plan` |
| D25 | R2 sobre un hueco inactivo con el HEAD anterior válido | d-2 | Respaldo íntegro verificado **antes** de reemplazar; el diario registra generación y commit; si el respaldo no verifica, el hueco queda intacto |
| D26 | Hueco de destino **ausente**, **vacío**, dañado y oversized en R1/R2/R3 | d-2 | Ausente: creación y diario; vacío: diario con `before: empty`; dañado/oversized: respaldo de lo legible y tamaño físico en el diario; sin respaldo posible ⇒ no se repara |
| D27 | Contrato de solo lectura (`ReadOnlyStorage`) | d-1 | `Object.keys` = exactamente `capabilities, read, size, exists, list`; objeto congelado; `@ts-expect-error` al acceder a `writeAtomic`; un adaptador espía cuyas escrituras lanzan nunca es llamado detrás de `readOnly` |

## 6. Riesgos residuales previstos
1. **Sin durabilidad (L2) ni exclusión entre navegadores o equipos:** `repair` bajo `bestLocks()` lo hereda; el fingerprint y los cerrojos **no** evitan que otro proceso cambie el estado entre la comprobación y la escritura, y un `repaired` puede ser desmentido después.
2. **Coste de la cadena completa** (lecturas de hasta 50 MiB por blob distinto): mitigado con dedupe, cancelación y modo `head`.
3. **Sin limpieza:** los huérfanos y `recovery/` crecen para siempre.
4. **Las bifurcaciones solo se diagnostican** (D7): un proyecto bifurcado queda sin reparación automática hasta una entrega futura.
5. **Reparar con un hueco dañado de procedencia desconocida:** el respaldo conserva los bytes originales, pero no se puede saber quién los dañó.
6. **No comprobado:** carpetas reales elegidas por una persona, unidades de red, macOS y Safari, fallos reales del sistema operativo.

## 7. Entrega
Un PR por parte (D10), cada uno desde `main`, con FTD en `02-DOCS/wiki/ftd`, evidencias en `02-DOCS/wiki/sdd/evidence/p1-04d-*/` y sin merge automático. Orden: d-1 → revisión → d-2.
