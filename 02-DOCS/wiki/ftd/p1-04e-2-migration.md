---
title: "P1-04e-2 — Migración del manifiesto formato 1 → 2"
status: shipped
created: 2026-11-19
author: bimnodes
branch: feat/p1-04e-2-migration
---

# P1-04e-2 — Migración del manifiesto formato 1 → 2

## Intent
Segunda de las tres entregas de P1-04e (plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04e_Plan_Vinculo_Migracion_v0.1.md` v0.2, §8, §9 y D11-D18): `planMigration()` puro, `migrate()` con confirmación, dos respaldos verificados antes de tocar `unifc.json`, una sola escritura con verificación final completa, y la recuperación conservadora de un manifiesto vacío.

## Scope
Un módulo nuevo, `src/projectFolder/binding/migration.ts`, sobre la infraestructura aislada; **la aplicación no lo usa**: sin controlador, reconexión, permisos con gesto, testigos de operación ni arnés manual (P1-04e-3), sin interfaz (P1-04f), sin conexión con el guardado IFC. Cloudflare y el diseño no cambian; el contrato del adaptador sigue en v2 y el código de P1-03 no se toca. El módulo **no está en la compilación de producción** (comprobado en `dist/`).
- `scanManifestBackups(storage)` — localiza y verifica **todas** las copias aplicables (solo lectura).
- `planMigration(entrada, {newInstanceId?})` — puro.
- `migrate(adapter, plan, {confirmed, locks?, lockKey?, newAttemptId?, signal?})`.
- `migration.test.ts` — 41 pruebas; `versionConformance.ts` — casos nuevos V17 y V18.

## Disposición

| Archivo | Qué es | Escritura |
|---|---|---|
| `unifc.json` | el manifiesto | `writeAtomic`, **una vez**, después de verificar las dos copias |
| `unifc.json.v1` | copia legible de los bytes originales | `createIfAbsent`; si existe y difiere, **se detiene** |
| `recovery/manifest/<migrationId>/plan.<intento>.json` | diario del plan | archivo nuevo por intento; **pareja del respaldo con la misma identidad** |
| `recovery/manifest/<migrationId>/manifest-v1.<intento>.bak` | respaldo inmutable de los bytes originales | **un archivo nuevo por intento**; **la misma identidad aleatoria de 128 bits que su diario** (y que el resultado) |
| `recovery/manifest/<migrationId>/result.<intento>.json` | cómo terminó (no cambia el resultado) | archivo nuevo, del mismo intento |

**Una identidad por intento:** el diario y el respaldo de un intento se nombran con **una sola** identidad aleatoria de 128 bits (no una por archivo). Si un nombre de la pareja ya existe, se toma **otra identidad para la pareja entera**, sin tocar el archivo que había (el diario ya escrito con la identidad abandonada se conserva, huérfano).

No elimina, mueve ni renombra nada (el adaptador no puede); no modifica ningún respaldo existente; no depende de la exclusividad de `createIfAbsent`: cada intento escribe su propio archivo y **cada archivo se relee y se compara**.

## `planMigration` (puro)
Recibe `{projectId, manifest (bytes exactos o null), report (recover en modo 'chain'), backups (scanManifestBackups)}`; no recibe ningún almacenamiento. Solo genera un plan si **todo** esto se cumple; si no, `{ok: false, refusals}` con los motivos:
- **Proyecto válido** (`invalid-project`): el GlobalId debe ser válido.
- **Diagnóstico `chain`, completo, con la cadena verificada, sin `repairBlockers` ni ambigüedad** y hecho para ese proyecto (`not-chain-verified`, `incomplete`, `fork`, `foreign-projects`, `future-format`, `ambiguous`, `project-mismatch`).
- **Identidad de los commits existentes:** todos del mismo proyecto (`foreign-commit`) y **ninguno con `instanceId`** (`commits-already-identified`): una carpeta que sigue en formato 1 no puede tener ya una identidad, y otra distinta sería una segunda.
- **El manifiesto es formato 1** (`already-format-2`, `manifest-absent`, `future-format`, `invalid-manifest`, `foreign-manifest`) **o está vacío con un único original verificado en los respaldos** (`no-backup`, `ambiguous-backups`).
- **Fecha de creación válida** (`created-at`): se conserva la del original; no se inventa.
- **Sin copia de otro original ya en su sitio** (`backup-conflict`): se detecta al planificar, antes de escribir.

El plan lleva: `projectId`, `basedOn` (el fingerprint), `current` (estado y digest de lo que hay), `source` (digest y tamaño del **original** que deben contener los respaldos), `createdAt`, **`instanceId` generado al planificar** (128 bits aleatorios; así la confirmación lo cubre), `expected` (digest del manifiesto formato 2, que es canónico y se deduce de `createdAt`, `instanceId` y `projectId`) y una **vista previa estructurada** (antes, después, qué se escribe, qué respaldos, qué no se toca). `migrationId` = SHA-256 del plan canónico sin ese campo. El `instanceId` es inyectable para pruebas deterministas.

## `migrate`: protocolo
1. **Antes de leer o escribir nada:** el plan debe estar íntegro (su `migrationId` es el digest del resto y los bytes del manifiesto que describe son los que su digest dice; editarlo da `invalid-plan`) y `confirmed` debe ser **exactamente** el `migrationId` (si no, `not-confirmed`). Cero llamadas al adaptador en ambos casos (comprobado con un espía).
2. **Bajo el cerrojo `<lockKey>:manifest`:** se relee el manifiesto, se vuelven a buscar los respaldos y se vuelve a ejecutar `recover`, y se clasifica:
   - **`already-applied`:** el manifiesto tiene **exactamente** los bytes planificados, **ambas copias verifican** (la legible y una de este `migrationId` bajo `recovery/`, con el original exacto) y el diagnóstico es completo y sin bloqueos. Se devuelve **sin escribir nada, aunque el fingerprint haya cambiado** por algo inocuo (un blob huérfano). Si algo no se puede leer: `unknown`; si una copia falta o difiere, o hay un bloqueo nuevo: `conflict`.
   - **listo:** el plan que `planMigration` derivaría **ahora** (con el mismo `instanceId`) es exactamente este.
   - **`stale-plan`:** cualquier otro caso (otro contenido, vaciado, ya en formato 2 de otra instancia, una versión o un huérfano nuevos, una bifurcación...). **Sin escribir nada y sin crear `recovery/`.** `backup-conflict` y `ambiguous-backups` cuando es lo que lo causa.
3. **Respaldos, antes de tocar el manifiesto:** si `unifc.json.v1` ya existe y difiere ⇒ `backup-conflict`, **sin escribir nada** (se mira antes). Luego el diario y el respaldo inmutable (archivos nuevos, releídos y comparados) y, si falta, la copia legible (releída: si alguien la creó antes con otra cosa, `backup-conflict`). Si cualquiera no verifica ⇒ `backup-failed` y **el manifiesto no se toca**.
4. **Última comprobación:** justo antes de escribir se relee el manifiesto: si ya no es el original del plan ⇒ `stale-plan`.
5. **Una sola escritura:** `writeAtomic` de `unifc.json` con los bytes canónicos del formato 2.
6. **Verificación final:** se relee el manifiesto (bytes exactos), la copia legible, el respaldo y el diagnóstico (`recover` completo, sin bloqueos). **Solo entonces `migrated`.** Si no se puede comprobar ⇒ `unknown` (una escritura pudo comenzar y su resultado no se conoce: nunca un éxito supuesto). Si el manifiesto lee otra cosa ⇒ `conflict`; si sigue siendo el original ⇒ `not-migrated`; si quedó vacío ⇒ `not-migrated` (replanificar, con las dos copias ya hechas).
7. El resultado se registra, sin que afecte al estado, en `result.<intento>.json`.

**Un `unifc.json.v1` vacío** (lo que deja un corte al crearlo: el adaptador documenta que un archivo nuevo existe vacío hasta cerrarse) **no es un conflicto**: no tiene nada que perder y se rellena con `writeAtomic` (la única escritura sobre un archivo existente que no es el manifiesto, y solo cuando mide 0 bytes). Uno **con contenido** que difiere sigue siendo `backup-conflict` y nunca se rellena encima.

## Manifiesto vacío: localizar y verificar todas las copias
`scanManifestBackups` examina `unifc.json.v1` y **cada** `recovery/manifest/*/manifest-v1.<intento>.bak`. Una copia de `recovery/` es **compatible** si es un manifiesto formato 1 de UniFC válido y **el diario de SU propio intento** (`plan.<intento>.json`, no el de otro) la respalda: tiene que existir, ser JSON canónico con exactamente `{format, kind, migrationId, plan}`, tener el `migrationId` del directorio, contener un **plan íntegro** (la misma comprobación `planIsIntact` que usa `migrate`: estructura exacta, `migrationId` = SHA-256 del plan sin ese campo, y los bytes del manifiesto que describe son los de su digest y tamaño) y **declarar el digest y el tamaño de esa misma copia**. **Ningún diario de otro intento valida una copia sin su pareja**, aunque el directorio tenga diarios íntegros; un diario sin la copia de su intento (un corte entre escribir uno y otro) no valida ni bloquea nada, solo se anota. **Es `unique` solo si todas las copias son compatibles y byte a byte idénticas.** Incompatibles (no son formato 1, formato 2, basura, demasiado grandes, sin diario, con un diario que registra otro original o que no es coherente), contradictorias (dos originales válidos distintos) o no verificables (no se pueden leer o listar) dan **`ambiguous`**: se informan con su digest, origen y motivo, **no se escoge ninguna y no se borra ninguna**. Los archivos **vacíos** en `recovery/` (lo que deja un corte) se ignoran y se anotan. Con un manifiesto vacío y sin ninguna copia: `no-backup`. La restauración sigue el mismo protocolo (plan nuevo con `instanceId` nuevo, confirmación, copias, una escritura, verificación), y un plan antiguo no se aplica si después aparece una copia contradictoria (`ambiguous-backups`).

## Segunda auditoría del PR #89 (SHA `deccc3e`): tres correcciones
1. **Diario y respaldo asociados al mismo intento:** antes cada archivo sacaba su propio identificador y el escáner aceptaba el diario de **cualquier** intento del mismo `migrationId`. Ahora la pareja comparte identidad (y el resultado también), una colisión de nombre cambia la identidad de la pareja sin tocar lo existente, y el escáner valida cada copia con **su** diario. Regresiones: la pareja y el resultado comparten identidad; colisión del nombre del diario y del respaldo (vacío) sin sobrescribir; una copia sin su diario es incompatible aunque el directorio tenga un diario íntegro de otro intento; un diario de **otro plan** bajo el nombre de este intento no la valida; varios intentos del mismo plan (reintentos tras cortes) dan una fuente única con cada copia respaldada por su diario; una interrupción entre crear el diario y crear el respaldo deja un diario huérfano y un archivo vacío que no bloquean y el reintento termina.
2. **Diario íntegro:** antes solo se comprobaban el JSON canónico y los identificadores declarados. Ahora el plan del diario debe ser **íntegro** con la misma comprobación que `migrate` (estructura exacta de `planIsIntact`, id derivado de sus propios bytes, manifiesto descrito coherente con su digest y tamaño) y su `source` (digest **y tamaño**) debe ser el de la copia de esa pareja. Regresiones E21: manifiesto vacío, un único `.bak` válido y un diario con el digest correcto pero un plan **parcial**, sin el resto, de otro `migrationId`, **editado** (otro `instanceId` con el mismo id), sin vista previa o con un campo de más, y diarios íntegros que declaran otro digest, otro tamaño u otro original que el de su copia: **nunca una fuente `unique` ni una restauración**. Las pruebas que fabricaban diarios parciales se sustituyeron por parejas íntegras (`plantAttempt`) o se convirtieron en casos de rechazo.
3. **Respaldos previos no confiables antes de migrar:** con un manifiesto v1 válido, `planMigration` solo rechazaba copias compatibles con otro digest e ignoraba las incompatibles o ilegibles, y `verifyApplied` podía dar `applied` con el escáner global en `ambiguous`. Ahora **hay una política única**: si existen respaldos previos **no vacíos** que son incompatibles, contradictorios o no verificables, **no se migra** (`ambiguous-backups` al planificar, y un plan anterior tampoco se aplica), **antes de tocar el manifiesto**, porque si se perdiera después no se podría restaurar y eso ya se sabe; y `verifyApplied` (ya aplicada y verificación final) exige además que el veredicto global sea `unique`, de modo que un conjunto de respaldos no fiable **no produce un `migrated` ni un `already-applied` engañosos** (`ambiguous-backups`). Nada se elige, modifica ni borra. Lo que sigue sin bloquear: los archivos **vacíos** que deja un corte, los diarios huérfanos y los archivos ajenos en `recovery/` (se anotan). **Condición de bloqueo documentada:** un respaldo no vacío que quede corrupto, o cuyo diario no verifique, **bloquea la migración y la restauración hasta que una persona lo revise**; UniFC no lo borra ni lo repara. Regresiones: A válido con un B no vacío sin diario (planificar, un plan anterior, y después el manifiesto vaciado: no se migra ni se restaura); un respaldo ilegible, que no es un manifiesto o es formato 2, una copia legible que no lo es; tras migrar, un respaldo incompatible posterior impide `already-applied`; y tras **cualquier** corte el estado de respaldos que dejan los propios cortes nunca es ambiguo y siempre se puede reintentar (más de 50 fronteras).
- Se vuelven a ejecutar todas las pruebas de cortes, reintentos y carreras E16. Los dos migradores independientes siguen sin recibir ninguna garantía de exclusión (ver Límites).

## Estados
`migrated` · `already-applied` · `not-confirmed` · `invalid-plan` · `stale-plan` · `backup-conflict` · `backup-failed` · `ambiguous-backups` · `not-migrated` · `conflict` · `unknown` · `aborted`. Todos estructurados, sin excepciones.

## Límites (se documentan expresamente)
- **No hay exclusión entre navegadores o equipos.** `bestLocks()` serializa un perfil de navegador; entre navegadores distintos dos migradores pueden pasar todas las comprobaciones, escribir ambos, y **cada uno puede verificar con éxito algo que la escritura posterior del otro contradice** (cada uno genera su propio `instanceId`; el último en escribir gana). No se promete detectarlo: en las pruebas, con ambos pasadas todas las comprobaciones, el primero termina y verifica y la escritura del segundo lo contradice (**los dos dicen `migrated`**, el manifiesto final es el del segundo); en otra carrera, si el segundo escribe antes de que el primero verifique, este lee bytes que no son los suyos y da `conflict`. Lo que sí se garantiza: ninguna copia de seguridad se pierde (cada intento tiene su archivo) y ningún estado intermedio se presenta como éxito sin haberse verificado.
- **`migrated` es confirmación lógica L1**, no durabilidad física.
- **Una copia de la carpeta conserva el `instanceId`** del manifiesto: el manifiesto no distingue copia de original (ver P1-04e-1).
- **La migración exige un proyecto con GlobalId** y un manifiesto con una fecha de creación válida; sin ellos no se migra.
- **El modo `chain` antes de migrar tiene coste** (lecturas de hasta 50 MiB por blob distinto).
- **`recovery/` crece sin limpieza**; cada reintento tras un corte añade archivos.

## Pruebas reales
- `npm test`: 773 pruebas, 770 correctas, 3 `todo` (OBJETIVO P1-05, ya existentes), 0 fallos. `migration.test.ts`: 41.
- **E14:** el plan es puro y determinista (sin almacenamiento, entrada congelada, mismo plan con el mismo `instanceId`, `instanceId` aleatorio distinto sin inyectar), todos los rechazos del plan, confirmación (ausente, vacía, de otro plan, en mayúsculas, plan editado en siete campos, plan nulo: cero llamadas al adaptador), original modificado entre planificar y ejecutar (seis cambios: otro contenido, un espacio más, vaciado, ya formato 2, una versión nueva, un huérfano) y modificado justo antes de sustituirlo, copia legible que ya existe y difiere (se detiene sin escribir) o es idéntica (no se reescribe) o está vacía (se rellena), **respaldos que fallan** (el diario y la copia inmutable y la legible: sin escribir, releídos distintos, vacíos), repetición (`already-applied` sin escribir, también con el fingerprint cambiado).
- **E15:** corte en **cada frontera** de la migración (con y sin versiones, más de 50 fronteras) y de la restauración de un manifiesto vacío (más de 60): en todas el manifiesto es el original o el planificado, **nunca un manifiesto 2 sin sus dos copias verificadas**, ninguna copia existente cambia, y reintentar el plan (o planificar de nuevo) termina verificado; **permisos revocados** a partir de cada frontera de `list`, `size`, `read`, `createIfAbsent` y `writeAtomic` (más de 60 ejecuciones); pérdida de energía tras `migrated` (1 a 5 publicaciones perdidas); fallos inyectados: ninguna ejecución incompleta se anuncia como migrada.
- **E16:** con cerrojo común, dos planes distintos se serializan (gana el primero, el otro `stale-plan`) y el mismo plan da `migrated` y `already-applied`; **sin cerrojo**, las dos carreras deterministas descritas arriba.
- **E21:** manifiesto vacío con copias compatibles e idénticas (se localizan todas y se planifica con confirmación), con **diez** disposiciones incompatibles, contradictorias o no verificables (`ambiguous-backups`, sin escoger, escribir ni borrar), sin copias (`no-backup`), con archivos vacíos de un corte (ignorados) y con una copia contradictoria que aparece después de planificar.
- **Garantía de no destruir** (espía sobre el adaptador, migración normal y restauración): `createIfAbsent` solo bajo `recovery/manifest/<migrationId>/` y en `unifc.json.v1`, `writeAtomic` solo `unifc.json`, nada existente cambia ni desaparece y `recovery/` solo crece.
- Conformidad (V01-V18 y K01-K05, casos nuevos V17 y V18: migración con las dos copias y `already-applied`; restauración con copias que coinciden y con una contradictoria): **53/53** en el simulador, el adaptador FSA sobre manejadores simulados, OPFS en Chromium y OPFS en Firefox. WebKit no disponible (OPFS falla bajo Playwright/Windows).
- `tsc -b` y `build` correctos; lint con 0 errores y los 13 avisos que ya existían; E2E del recorrido y de carpeta correctos; el código nuevo no está en `dist/`.

## Riesgos y lo que no se ha comprobado
1. **Sin exclusión entre navegadores o equipos** y sin compare-and-swap (ver arriba).
2. **La migración no tiene deshacer:** el original queda en tres sitios (`unifc.json.v1` y los respaldos de `recovery/`), pero volver al formato 1 es manual.
3. **Si no cabe o no verifica un respaldo, no se migra**; la carpeta queda como estaba.
4. **Un manifiesto formato 1 sin fecha de creación válida no se migra** (no se inventa una).
5. **Sin durabilidad física (L2).** Un fallo del sistema operativo puede perder lo último; las pruebas lo simulan (el manifiesto 2 nunca aparece sin sus copias).
6. **No está conectada a nada:** el controlador que lea el manifiesto del disco, pida la confirmación y gestione los permisos es P1-04e-3.
7. **No comprobado:** carpetas reales elegidas por una persona, unidades de red, sincronizadores, macOS, Safari, WebKit y fallos reales del sistema operativo (la sesión manual M1-M12 es de P1-04e-3).

## Non-Goals
Controlador, reconexión, permisos con gesto, testigos de operación, arnés manual, interfaz, conexión con el guardado IFC, creación de carpetas nuevas en formato 2, limpieza de `recovery/`, deshacer, Cloudflare, proyectos reales.

## Tasks
- [x] `scanManifestBackups`: localizar y verificar todas las copias; `ambiguous-backups`
- [x] `planMigration` puro con vista previa, `instanceId` al planificar y `migrationId` verificable
- [x] `migrate`: confirmación, cerrojo, relectura, dos respaldos verificados, una escritura, verificación final
- [x] `already-applied`, `stale-plan`, `backup-conflict`, `backup-failed`, `ambiguous-backups`, `not-migrated`, `conflict`, `unknown`
- [x] Pruebas E14, E15, E16 y E21 (cortes en cada frontera, permisos, pérdida de energía, dos migradores)
- [x] Conformidad V17 y V18 en simulado, FSA y navegadores
- [x] `tsc -b`, lint, `npm test`, build, E2E del recorrido y de carpeta; el código nuevo fuera de `dist/`
- [x] Auditorías independientes del PR #89 (dos): una identidad por intento, diario íntegro por copia y política ante respaldos no confiables
- [x] Revisión y merge por la persona responsable (PR #89, merge `292ab5f`)

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04e-2-migration/`: `tsc`, `lint`, `test`, `build`, `e2e-journey`, `e2e-project-folder`, `e2e-storage-conformance` (todos `exit=0`) y `conformance.json`/`.md`. Reproducir: `npm test`; con `npm run dev` en marcha, `node scripts/e2e/storage-conformance.mjs --url … --out …`.

## Next step
P1-04e-3 (controlador de conexión, testigos, permisos, reapertura y arnés para la sesión manual): ver `p1-04e-3-controller.md`.
