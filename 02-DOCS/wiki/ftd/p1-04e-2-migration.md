---
title: "P1-04e-2 — Migración del manifiesto formato 1 → 2"
status: in-review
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
- `migration.test.ts` — 29 pruebas; `versionConformance.ts` — casos nuevos V17 y V18.

## Disposición

| Archivo | Qué es | Escritura |
|---|---|---|
| `unifc.json` | el manifiesto | `writeAtomic`, **una vez**, después de verificar las dos copias |
| `unifc.json.v1` | copia legible de los bytes originales | `createIfAbsent`; si existe y difiere, **se detiene** |
| `recovery/manifest/<migrationId>/plan.<intento>.json` | diario del plan | archivo nuevo por intento |
| `recovery/manifest/<migrationId>/manifest-v1.<intento>.bak` | respaldo inmutable de los bytes originales | **un archivo nuevo por intento** (128 bits aleatorios en el nombre) |
| `recovery/manifest/<migrationId>/result.<intento>.json` | cómo terminó (no cambia el resultado) | archivo nuevo |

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
`scanManifestBackups` examina `unifc.json.v1` y **cada** `recovery/manifest/*/manifest-v1.*.bak` con sus diarios. Una copia es **compatible** si es un manifiesto formato 1 de UniFC válido y, en `recovery/`, el diario de su directorio (JSON canónico, de ese `migrationId`) registra el mismo digest. **Es `unique` solo si todas las copias son compatibles y byte a byte idénticas.** Incompatibles (no son formato 1, formato 2, basura, demasiado grandes, sin diario, con un diario que registra otro original o que no es coherente), contradictorias (dos originales válidos distintos) o no verificables (no se pueden leer o listar) dan **`ambiguous`**: se informan con su digest, origen y motivo, **no se escoge ninguna y no se borra ninguna**. Los archivos **vacíos** en `recovery/` (lo que deja un corte) se ignoran y se anotan. Con un manifiesto vacío y sin ninguna copia: `no-backup`. La restauración sigue el mismo protocolo (plan nuevo con `instanceId` nuevo, confirmación, copias, una escritura, verificación), y un plan antiguo no se aplica si después aparece una copia contradictoria (`ambiguous-backups`).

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
- `npm test`: 761 pruebas, 758 correctas, 3 `todo` (OBJETIVO P1-05, ya existentes), 0 fallos. `migration.test.ts`: 29.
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
- [ ] Revisión y merge por la persona responsable

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04e-2-migration/`: `tsc`, `lint`, `test`, `build`, `e2e-journey`, `e2e-project-folder`, `e2e-storage-conformance` (todos `exit=0`) y `conformance.json`/`.md`. Reproducir: `npm test`; con `npm run dev` en marcha, `node scripts/e2e/storage-conformance.mjs --url … --out …`.

## Next step
P1-04e-3 (controlador de conexión, testigos, permisos, reapertura y arnés para la sesión manual), solo tras revisar y fusionar este PR y con autorización expresa.
