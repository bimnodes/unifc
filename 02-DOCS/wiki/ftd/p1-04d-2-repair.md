---
title: "P1-04d-2 — planRepair() y repair(): reparaciones R1-R3 controladas"
status: shipped
created: 2026-11-19
author: bimnodes
branch: feat/p1-04d-2-repair
---

# P1-04d-2 — `planRepair()` y `repair()`

## Intent
Segunda mitad de P1-04d (plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04d_Plan_Recuperacion_v0.1.md`): tres reparaciones de un hueco de HEAD, planificadas sin escribir nada y ejecutadas solo con vista previa, confirmación igual al `planId`, respaldo verificado y una verificación final completa.

## Scope
Todo en `src/projectFolder/storage/`, sobre la infraestructura aislada (simulador, adaptador FSA sobre manejadores simulados y OPFS de pruebas); **la aplicación no lo usa**: no se conecta a carpetas reales, a la interfaz ni al guardado IFC. Cloudflare y el diseño no cambian; el contrato del adaptador sigue en v2 y los formatos de commit y de hueco, en v1. Sin resolución de bifurcaciones, sin commit v2, sin migraciones, sin limpieza.
- `repair.ts` — `planRepair(report, {commitId})` y `repair(adapter, plan, {confirmed, locks?, lockKey?, signal?})`.
- `recover.ts` (cambio aditivo): un hueco de HEAD de más de 4 KiB y hasta 64 KiB se lee una vez para calcular su digest (`SLOT_DIGEST_MAX_BYTES`), de modo que un plan sabe exactamente qué reemplaza y respalda; sigue siendo `oversized`.
- `repair.test.ts` — 29 pruebas; `versionConformance.ts` — casos nuevos V14-V16.

## Las tres reparaciones (y nada más)
| Id | Situación | Acción | Sobrescribe |
|---|---|---|---|
| R1 | Un hueco dañado o sobredimensionado, o los dos huecos vacíos o ausentes con varias versiones | Reescribir **ese** hueco apuntando a la única versión recuperable | Sí (salvo ausente), tras respaldo |
| R2 | Un commit escrito y nunca publicado (guardado cortado) | Publicarlo en el hueco inactivo | **Sí puede**: el inactivo suele guardar el HEAD anterior válido; tras respaldo |
| R3 | Primer guardado sin publicar: un commit de generación 1 y ningún hueco válido | Escribir el primer hueco | Solo si existe (vacío) |

Cualquier otra situación se rechaza con su motivo: nada que reparar, reversión a una versión anterior (`unsupported-situation`), HEAD en otro estado (`unsupported-head-state`), dos huecos dañados, una escritura que no publicaría (`would-not-publish`: el otro hueco apunta a una generación mayor o a otro commit de la misma), hueco demasiado grande para respaldarlo (`backup-too-large`, más de 64 KiB), varias pendientes.

## `planRepair`: puro
Recibe solo el informe de `recover`; no recibe ningún almacenamiento. **Solo genera un plan ejecutable** con un diagnóstico `chain`, completo, con la cadena verificada, sin `repairBlockers`, sin ambigüedad y con una única candidata que la persona selecciona. Una observación de modo `head` **nunca** lo habilita (`not-chain-verified`). Sin opción de forzarlo. El plan lleva: `projectId`, `basedOn` (el fingerprint), `action`, `target`, `precondition` (HEAD y los dos huecos tal como están), `expected` (hueco, generación, commit y el digest de los bytes que se escribirán, que son deterministas), `backup` (`bytes`, `empty` o `absent`) y una **vista previa estructurada** (antes, después, qué se escribe y qué se respalda, qué no se toca). `planId` = SHA-256 del plan canónico sin ese campo.

## `repair`: protocolo
1. **Antes de leer o escribir nada:** el plan debe estar íntegro (su `planId` es el digest del resto; editarlo da `invalid-plan`) y `confirmed` debe ser **exactamente** el `planId` (si no, `not-confirmed`). Cero llamadas al adaptador en ambos casos (comprobado con un espía).
2. Bajo `lockKey:head` (misma clave que el almacén de versiones, así se serializa con los guardados de **un** perfil de navegador): se vuelve a ejecutar `recover` en modo `chain` y se clasifica:
   - **`already-applied`:** HEAD, commit, blob y cadena de la versión planificada verifican, **el hueco del plan (`plan.target`, no cualquiera) tiene exactamente los bytes planificados** y el diagnóstico **no tiene ningún `repairBlockers`**. Se devuelve **sin escribir nada, aunque el fingerprint haya cambiado** por algo inocuo (un blob huérfano, otro `recovery/`). Si apareció un commit de otro proyecto, una bifurcación histórica o cualquier otro bloqueo, no es `already-applied` aunque la versión siga íntegra: es `stale-plan`.
   - **`unknown`:** el diagnóstico no es completo (algo no se pudo leer): ni preparado ni obsoleto, nada se escribe.
   - **listo:** el plan que `planRepair` derivaría **ahora** es exactamente este (mismo `planId`: mismo fingerprint, proyecto, HEAD y huecos).
   - **`stale-plan`:** cualquier otro caso. Bloquea sin escribir; hay que volver a diagnosticar y planificar.
3. **Respaldo antes de tocar el hueco:** diario `recovery/<planId>/plan.<intento>.json` y, si el hueco tiene bytes, su copia `recovery/<planId>/HEAD.x.json.<intento>.bak`; archivos nuevos, releídos y comparados. Se recomprueba el hueco (tamaño y digest) contra el plan: si cambió desde la comprobación, `stale-plan`. Si el respaldo no verifica, `backup-failed` y **el hueco no se toca**. Un hueco ausente o vacío no tiene bytes que copiar: el diario lo registra.
4. **Una sola escritura:** `writeAtomic` del hueco del plan.
5. **Verificación final:** se vuelve a ejecutar `recover` y solo es `repaired` bajo la misma condición que `already-applied`: HEAD es oficial en la versión planificada, su commit, su blob y **toda su cadena** verifican (diagnóstico completo), **el hueco del plan** tiene los bytes planificados y **no hay `repairBlockers`**. Si un actor introduce un commit ajeno o una bifurcación después de publicar HEAD y antes de esta verificación, no es `repaired` (es `conflict`). Si no se puede verificar: `unknown`. Si es verificable y distinto del anterior y del planificado: `conflict`. Si el hueco quedó como estaba: `not-repaired`; si la escritura de un hueco nuevo se cortó y dejó un archivo vacío (lo que documenta el adaptador): `not-repaired` y a planificar de nuevo.
6. El resultado se registra, sin que afecte al estado, en `recovery/<planId>/result.<intento>.json`.

**Nunca elimina, mueve ni renombra** (el adaptador no puede); no toca blobs ni commits; solo escribe archivos nuevos bajo `recovery/<planId>/` y el hueco del plan; `recovery/` solo crece. **Idempotente:** repetir el mismo plan tras un corte funciona (el fingerprint no incluye `recovery/`).

## Límites (se documentan expresamente)
- **Web Locks y el fingerprint no garantizan exclusión entre navegadores o equipos independientes.** `bestLocks()` serializa pestañas de un perfil. Entre la comprobación y la escritura otro proceso puede cambiar la carpeta (el adaptador no tiene compare-and-swap); el fingerprint detecta, no evita. No se promete que un escritor detecte el cambio a tiempo: en la carrera determinista de las pruebas ambos comprueban antes de que ninguno escriba, ambos escriben y cada uno informa solo lo que relee.
- **Un tercero que cambia el hueco después del respaldo es sobrescrito sin detectarlo** y sus bytes no se conservan (prueba que lo fija como límite).
- **`repaired` es confirmación lógica L1** en el momento de la segunda lectura, no durabilidad física (L2), y una escritura posterior de otro puede contradecirla.
- **Un conflicto que no se puede verificar es `unknown`, nunca éxito.**

## Pruebas reales
- `npm test`: 674 pruebas, 671 correctas, 3 `todo` (OBJETIVO P1-05, ya existentes), 0 fallos. `repair.test.ts`: 29.
- `planRepair`: pureza (informe congelado, mismo plan, sin almacenamiento), rechazos (incompleto, bifurcación, formato futuro, proyecto ajeno, modo `head`, selección distinta, informe falso, nada que reparar, reversión, HEAD no oficial, dos huecos dañados, `would-not-publish`, hueco demasiado grande).
- Las tres reparaciones sobre **nueve estados** del hueco de destino (válido anterior, dañado, sobredimensionado, vacío, ausente; R1 sin ningún hueco, con los dos vacíos; R2 con destino válido, vacío y ausente; R3 ausente y vacío): respaldo igual a los bytes originales, un solo reemplazo, nada más cambia, verificación completa; tras R2 se puede volver a guardar (generación siguiente).
- Confirmación (ausente, vacía, de otro plan, en mayúsculas, plan editado, plan nulo: cero llamadas al adaptador); idempotencia (`already-applied` sin escribir, también con el fingerprint cambiado; `stale-plan` si HEAD avanzó); `stale-plan` ante cinco cambios distintos sin escribir ni crear `recovery/`; `unknown` antes y después de escribir; escritura con error ya publicada (`recoveredAfterError`); escritura fallida (`not-repaired`, repetible).
- **Respaldos fallidos** (copia sin escribir, copia que se relee distinta, diario sin escribir, hueco ilegible): `backup-failed`, el hueco intacto y ninguna llamada a `writeAtomic`; con el problema resuelto, el mismo plan funciona. Orden comprobado: diario, copia, hueco, resultado.
- **Permisos revocados** a partir de cada frontera de `list`, `size`, `read`, `createIfAbsent` y `writeAtomic` en R1, R2 y R3 (más de 200 ejecuciones): sin excepciones, nada fuera del hueco y `recovery/` cambia, el hueco es el original o el planificado, y `repaired` solo si todo verifica.
- **Corte en cada frontera** de la reparación (R1, R2 con destino válido, R2 con destino vacío, R3; más de 30 fronteras cada una): nunca un estado a medias; reintentar el mismo plan, o planificar de nuevo si el corte cambió lo asumido, termina verificado.
- **Pérdida de energía** tras `repaired` (1 a 4 publicaciones perdidas en R1, R2 y R3): HEAD lee el estado anterior o el nuevo, nunca uno a medias, y se puede repetir.
- **Dos escritores:** con cerrojo compartido, uno repara y el otro encuentra `already-applied`; sin cerrojo y con ambos ya comprobados antes de la primera escritura, el estado final es el planificado y ninguno afirma más de lo que releyó; un tercero que deja un estado distinto verificable da `conflict`.
- **La confirmación final verifica todo:** si tras escribir se corrompe el blob de la versión, el de un antecesor o el commit, no es `repaired`.
- **Garantía de no destruir** (espía sobre el adaptador en los nueve estados): `createIfAbsent` solo bajo `recovery/<planId>/`, `writeAtomic` solo el hueco del plan, ningún otro archivo cambia, `recovery/` solo crece.
- Conformidad (V01-V16, casos nuevos V14-V16: R1 con respaldo y `already-applied`, R2 con el HEAD anterior conservado byte a byte, rechazo con bifurcación o con observación de modo `head`): **46/46** en el simulador, el adaptador FSA sobre manejadores simulados, OPFS en Chromium 158 y OPFS en Firefox 159. WebKit no disponible (OPFS falla bajo Playwright/Windows).
- `tsc -b`, `build`, lint (0 errores, los 13 avisos que ya existían), E2E del recorrido y de carpeta: correctos.

## Ajustes de la revisión del PR #86
1. **El hueco exacto:** `satisfies()` ya no acepta que *cualquier* hueco tenga el HEAD esperado; comprueba `plan.target`. Prueba: HEAD.a tiene la versión válida (con exactamente los bytes que el plan escribiría), HEAD.b está dañado y el plan es un R1 hacia HEAD.b; antes de ejecutar, un actor externo vacía o elimina HEAD.b, HEAD.a sigue válido ⇒ el plan **no** es `already-applied`, es `stale-plan`, y no se escribe nada (ni `recovery/`).
2. **Bloqueos nuevos:** `already-applied` y la confirmación final de `repaired` exigen además que el diagnóstico no tenga `repairBlockers`. Pruebas: tras completar un R1 aparece un commit válido de otro proyecto por debajo de la generación oficial (HEAD no lo ve) ⇒ repetir el plan es `stale-plan`, no `already-applied`; lo mismo con una bifurcación histórica (segundo génesis); y si el actor lo introduce **después de publicar HEAD y antes de la verificación final** (en R1, R2 y R3) ⇒ `conflict`, nunca `repaired`. El comportamiento idempotente para cambios inocuos se conserva (un blob huérfano, antes o durante la reparación, sigue dando `already-applied` o `repaired`).
3. **Sin cambios en las garantías de concurrencia:** sigue sin haber exclusión entre navegadores o equipos.

## Riesgos y lo que no se ha comprobado
1. **Sin exclusión entre navegadores o equipos** (ver arriba) y sin compare-and-swap: una reparación puede pisar a otro escritor, o ser pisada, sin saberlo.
2. **R2 reemplaza el HEAD anterior válido**: queda respaldado, pero la vuelta atrás es manual (copiar el respaldo); `repair` no tiene operación de deshacer.
3. **Si el respaldo no cabe (más de 64 KiB) o no verifica, no se repara**; el proyecto queda como estaba.
4. **Las bifurcaciones siguen sin resolverse** (decisión D7); un proyecto bifurcado queda sin reparación.
5. **`recovery/` crece sin limpieza**; cada reintento tras un corte añade archivos.
6. **El plan se basa en un informe que quien llama pasa a `planRepair`**: un informe falsificado produciría un plan que `repair` rechazaría (vuelve a ejecutar `recover` y deriva el plan), pero `planRepair` por sí solo no puede probar la autenticidad del informe.
7. **No comprobado:** carpetas reales elegidas por una persona, unidades de red, macOS/Safari, WebKit y fallos reales del sistema operativo (solo simulados). No hay medición de tiempos de reparación en OPFS.
8. **Sin durabilidad física (L2).**

## Non-Goals
Resolver bifurcaciones, commit v2, migración del manifiesto, limpieza, deshacer, interfaz, conexión con el guardado IFC o con carpetas reales, Cloudflare.

## Tasks
- [x] `planRepair` puro con vista previa estructurada y rechazos
- [x] `repair` R1-R3: confirmación, reverificación bajo cerrojo, respaldo verificado, una escritura, verificación final completa
- [x] `already-applied`, `stale-plan`, `unknown`, `conflict`, `not-repaired`, `backup-failed`
- [x] Pruebas de cortes, permisos, respaldos, idempotencia, dos escritores y pérdida de energía
- [x] Conformidad V14-V16 en simulado, FSA y OPFS
- [x] `tsc -b`, lint, `npm test`, build, E2E del recorrido y de carpeta
- [x] Revisión del PR #86: hueco exacto del plan y bloqueos nuevos (`repairBlockers`) en `already-applied` y `repaired`
- [x] Revisión y merge por la persona responsable (PR #86, merge `b292ba2`)

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04d-2-repair/`: `tsc`, `lint`, `test`, `build`, `e2e-journey`, `e2e-project-folder`, `e2e-storage-conformance` (todos `exit=0`) y `conformance.json`/`.md`. Reproducir: `npm test`; con `npm run dev` en marcha, `node scripts/e2e/storage-conformance.mjs --url … --out …`.

## Next step
P1-04e: plan en `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04e_Plan_Vinculo_Migracion_v0.1.md`; solo con autorización expresa.
