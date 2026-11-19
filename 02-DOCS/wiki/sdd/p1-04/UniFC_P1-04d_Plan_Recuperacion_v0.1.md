# UniFC P1-04d — Plan técnico de recuperación (v0.1, para aprobación)

Estado: **propuesta**. No hay código. Parte de `main` en `e8c2db1` (P1-04c entregada). Complementa §4.5 y las pruebas T7-T9, T13, T18, T19 y T22 del plan P1-04 v0.1.

## 1. Alcance y no-alcance
- **Sí:** `recover()` (diagnóstico de solo lectura, cadena completa hasta el origen) y `repair()` (operación aparte, con vista previa, respaldo verificado y confirmación).
- **No:** conectar nada al guardado habitual ni a la interfaz (P1-04f), vínculo persistente ni migración del manifiesto (P1-04e), limpieza de huérfanos, borrado de cualquier tipo, Cloudflare, proyectos reales.
- **Sin cambios en el contrato del adaptador (sigue en v2) ni en el formato de commit v1 / hueco v1.** Solo se añade lógica sobre lo existente (`readHead`, `commitStore`, `blobStore`).

## 2. `recover(adapter, {projectId?, mode, signal?, onProgress?})` — solo lectura

**Garantía estructural, no solo de convención:** `recover` recibe el adaptador envuelto en `readOnly(adapter)`, que **no expone** `writeAtomic`, `createIfAbsent` ni `mkdir`. Una prueba comprueba que el digest de la carpeta es idéntico antes y después en cada escenario, y que ninguna frontera de escritura aparece en la traza (invariante I4).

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
| R1 | Hueco de HEAD vacío, dañado o sobredimensionado | Reescribir **ese** hueco apuntando a una versión recuperable elegida por la persona | Sí, solo ese hueco, tras respaldo |
| R2 | `pending` (guardado cortado tras el paso 4) | Publicar ese commit en el hueco inactivo (termina el guardado) | No (hueco inactivo) |
| R3 | Primer guardado sin hueco válido y un único commit de generación 1 verificado | Escribir el primer hueco | No |
| — | Bifurcación | **Ninguna reparación en esta entrega** (ver D7) | — |
| — | Huérfanos, intentos vacíos, cadena rota | **Ninguna**: se informan, nada se mueve ni se borra | — |

### 3.2 Protocolo
1. `planRepair(report, selection)` es **puro** (no escribe): devuelve `plan = {format, planId, projectId, basedOn: fingerprint, actions[], preview}`. `planId` = SHA-256 del plan canónico. La vista previa es estructurada: estado actual → estado resultante, qué archivo cambia, qué se respalda.
2. `repair(plan, {confirmed: planId})`: la confirmación es explícita y **debe coincidir con el `planId`** (no basta un booleano).
3. Bajo `bestLocks()` (`<clave>:head`, con los límites ya documentados entre navegadores y equipos): volver a ejecutar `recover` y **comparar el fingerprint**. Si difiere ⇒ `stale-plan`, **sin escribir nada**.
4. **Respaldo verificado antes de tocar nada:** diario `recovery/<planId>/plan.<intento>.json` y copia de los bytes del hueco a sustituir `recovery/<planId>/HEAD.<x>.<intento>.bak` (archivos nuevos, `createIfAbsent`, releídos y comparados). Si el respaldo no verifica ⇒ se aborta sin sobrescribir.
5. Ejecutar la acción (R1: `writeAtomic` del hueco; R2/R3: hueco inactivo).
6. **Releer con `recover`**: solo se informa éxito si `readHead` da `official` con la versión esperada **y** la cadena verifica. Si no se puede comprobar ⇒ `unknown` (como en `save`). Se escribe `recovery/<planId>/result.<intento>.json`.
- **Nunca borra, mueve ni renombra** (el adaptador no puede); nunca toca blobs ni commits; el directorio `recovery/` solo se amplía.
- **Idempotente:** repetir el mismo plan tras un corte funciona (el fingerprint excluye `recovery/`); un plan ya aplicado devuelve `already-applied`.
- El IFC en memoria y el guardado actual no intervienen.

## 4. Decisiones que necesito de ti
- **D7 — Bifurcaciones.** Resolver una bifurcación sin borrar exige un commit nuevo que descienda de la rama elegida con generación mayor que todas las demás; hoy el formato v1 obliga a `generación = padre + 1`, así que no cabe. Opciones: **(a)** en P1-04d solo diagnóstico y conservación de ambas ramas, y la resolución se decide con la persona en una entrega posterior con formato de commit v2 (campo opcional `resolves`) — *recomendada*; **(b)** introducir ya el formato v2 en esta entrega.
- **D8 — Dónde viven respaldos y diarios.** Propuesta: `recovery/` en la raíz de `unifc/`, solo ampliable. Alternativa: dentro del propio directorio de cada commit afectado.
- **D9 — Verificación completa por defecto.** Propuesta: `chain` por defecto en `recover`, con `AbortSignal` y progreso; la interfaz futura podrá pedir `head`.
- **D10 — Dos PR.** Propuesta: **P1-04d-1 `recover`** (solo lectura, sin ningún escritor) y **P1-04d-2 `repair`** (R1-R3), cada uno desde `main`, con su FTD y evidencias; así el primero se puede revisar sin ninguna escritura.

## 5. Matriz de pruebas
Todas sobre el simulador determinista (`SimFs`), FSA con manejadores simulados y OPFS en Chromium y Firefox; WebKit sigue N/A.

| Id | Escenario | Entrega | Resultado esperado |
|---|---|---|---|
| D01 | Carpeta limpia (1, 2 y 10 versiones) | d-1 | `recoverable` = todas; sin hallazgos de error; digest idéntico antes y después |
| D02 | `recover` en cualquier escenario | d-1 | Cero fronteras de escritura; el adaptador no expone escritura |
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
| D13 | `planRepair` es puro; confirmación incorrecta o ausente | d-2 | Cero escrituras; `not-confirmed` |
| D14 | Plan obsoleto (algo cambió entre el informe y `repair`) | d-2 | `stale-plan`, cero escrituras |
| D15 | Corte en **cada frontera** de `repair` (R1, R2, R3) | d-2 | Siempre: o nada oficial cambió o quedó la versión elegida; nunca un estado a medias; reintentar con el mismo plan termina |
| D16 | Respaldo que no verifica (E/S, relectura distinta) | d-2 | Se aborta **antes** de sobrescribir; el hueco original intacto |
| D17 | Resultado desconocido tras escribir el hueco | d-2 | `unknown` hasta releer; nunca éxito sin la relectura verificada |
| D18 | Permisos revocados en cada paso de `repair` | d-2 | `denied` sin excepción; diario con lo hecho |
| D19 | Dos reparaciones concurrentes (con y sin cerrojo común) | d-2 | Con cerrojo, una sola; sin él, la segunda detecta el fingerprint cambiado |
| D20 | Garantía de no destruir: espía sobre el adaptador | d-2 | Los únicos `writeAtomic` son el hueco del plan; ningún archivo existente cambia salvo ese hueco; `recovery/` solo crece |
| D21 | Pérdida de energía simulada tras `repair` | d-2 | La lectura da el estado anterior o el nuevo, ambos verificados (L1, no L2) |
| D22 | Bifurcación + `repair` | d-2 | Ninguna acción disponible (D7-a); el plan lo explica |
| D23 | Conformidad de navegadores (casos nuevos `R01-R0n`) | d-1, d-2 | Mismos resultados en simulado, FSA y OPFS; `recover` también con un manejador de solo lectura |

## 6. Riesgos residuales previstos
1. **Sin durabilidad (L2) ni exclusión entre navegadores o equipos:** `repair` bajo `bestLocks()` lo hereda; el fingerprint detecta, no evita.
2. **Coste de la cadena completa** (lecturas de hasta 50 MiB por blob distinto): mitigado con dedupe, cancelación y modo `head`.
3. **Sin limpieza:** los huérfanos y `recovery/` crecen para siempre.
4. **Bifurcaciones sin resolver** hasta D7.
5. **Reparar con un hueco dañado de procedencia desconocida:** el respaldo conserva los bytes originales, pero no se puede saber quién los dañó.
6. **No comprobado:** carpetas reales elegidas por una persona, unidades de red, macOS y Safari, fallos reales del sistema operativo.

## 7. Entrega
Un PR por parte (D10), cada uno desde `main`, con FTD en `02-DOCS/wiki/ftd`, evidencias en `02-DOCS/wiki/sdd/evidence/p1-04d-*/` y sin merge automático. Orden: d-1 → revisión → d-2.
