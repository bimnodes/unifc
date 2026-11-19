---
title: "P1-04e-1 — Identidad, manifiesto formato 2 y registro de vínculos"
status: shipped
created: 2026-11-19
author: bimnodes
branch: feat/p1-04e-1-identity
---

# P1-04e-1 — Identidad, manifiesto formato 2 y registro de vínculos

## Intent
Primera de las tres entregas de P1-04e (plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04e_Plan_Vinculo_Migracion_v0.1.md`, v0.2; D11-D18 aprobadas): las identidades `clientId` e `instanceId`, el formato y la clasificación del manifiesto 2, el registro de vínculos (`BindingStore`) en memoria y en IndexedDB con degradación segura, la política de qué se hace al encontrar una carpeta (sin vincular nada en silencio), la identidad en los commits nuevos y los nombres reservados.

## Scope
Todo es módulos nuevos más cuatro cambios aditivos; **la aplicación no lo usa**: sin interfaz, sin conexión con el guardado IFC, sin arnés manual, sin migración del manifiesto (P1-04e-2), sin controlador de conexión (P1-04e-3). Cloudflare, el diseño y el flujo de P1-03 no cambian. El código nuevo **no está en la compilación de producción** (comprobado en `dist/`).
- `binding/identity.ts` — `newIdentity()` (128 bits aleatorios, 32 hexadecimales), `isIdentity()`.
- `binding/manifest.ts` — `encodeManifestV2`, `classifyManifest(bytes | null)` y `checkManifest(clase, {projectId, instanceId})`. Solo lee y clasifica; no escribe nada.
- `binding/bindingStore.ts` — `BindingStore` (`getClientId`, `put`, `get`, `listByProject`, `remove`) con tres implementaciones: `createMemoryBindingStore`, `createIndexedDbBindingStore` (`unifc-folder-bindings`, versión 1) y `createResilientBindingStore` (IndexedDB si funciona; memoria si no, y lo dice con `status()`).
- `binding/bindingPolicy.ts` — `decideBinding` y `adoptBinding`: la política, sin acceso a ninguna carpeta.
- `binding/ifcRelation.ts` — `relateIfc(bytes, informe)`: relación del IFC abierto con la carpeta por hash (evidencia, no decisión).
- `binding/fakeIndexedDb.ts` — IndexedDB mínimo en memoria para las pruebas (Node no tiene); con transacciones de escritura serializadas, como la real.
- `binding/bindingConformance.ts` — 5 casos (K01-K05) sobre los tres destinos.
- Cambios aditivos en código existente: `versionStore.ts` (opción `identity`), `recover.ts` (atribución `instanceId`/`clientId` en commits y versiones), `folderAccess.ts` (nombres reservados), `commitFormat.ts` (se exporta `validProjectId`) y `folderFakeFs.ts` (`isSameEntry` del simulador de pruebas).

## Identidades
- `projectId`: GlobalId del proyecto (no se crea aquí). `instanceId`: identifica **una carpeta**, 128 bits aleatorios, está en el manifiesto y en los commits. `clientId`: identifica **un navegador** como escritor, 128 bits aleatorios, se guarda una vez en IndexedDB y va en los commits.
- **Copiar una carpeta que ya tiene manifiesto 2 conserva su `instanceId`**: el manifiesto de la copia es byte a byte el del original, así que **solo con ese identificador no se puede distinguir una copia del original**. Lo único que las distingue es el handle que este navegador registró (`isSameEntry`), y solo dentro de este navegador.
- **`instanceId` y `clientId` viajan con la carpeta** (manifiesto y commits) cuando se copia, sincroniza o comparte: son aleatorios, sin relación con la persona o el equipo, **pseudónimos y no secretos**. El registro de IndexedDB, el handle y el nombre de la carpeta no salen del navegador.

## Manifiesto formato 2
`{"app":"UniFC","createdAt":"<ISO>","format":2,"instanceId":"<32 hex>","projectId":"<GlobalId>"}` en JSON canónico, estricto: exactamente esos campos y exactamente esos bytes. Clasificación (`ManifestKind`): `absent`, `empty` (vacío o solo espacios: lo que deja un corte), `v1` (legible, migrable más adelante; se toleran campos extra como hacía P1-03), `v2`, `future-format` (UniFC con un formato mayor que 2), `invalid` (UniFC con un formato imposible, o formato 2 que no es exactamente la forma estricta y canónica) y `foreign` (no es JSON, no es un objeto, otro `app` o mayor de 4 KiB). `checkManifest` devuelve, en el orden del plan, **el primer fallo**: `unmanaged` · `manifest-empty` · `needs-migration` · `foreign` · `read-only` (futuro o inválido) · `foreign-project` · `foreign-instance`; un manifiesto que difiere en proyecto e instancia es `foreign-project`.
- **El código de P1-03 frente a un manifiesto 2** lo ve como `foreign-manifest` y **no escribe ni cambia nada** (prueba E02).

## Registro de vínculos
`{projectId, instanceId, handle, folderName, boundAt, active, lastSeen}`, clave `projectId:instanceId`. Varios por proyecto, **uno activo**: guardar un registro activo desactiva los demás del proyecto en la misma operación (en IndexedDB, en la misma transacción). `lastSeen` (`{generation, commitId, clientId}`) empieza en `null` y nunca se adelanta a un resultado. Todo registro se valida al guardar y al leer: uno dañado no se devuelve ni rompe la lista.
- **Degradación segura:** sin IndexedDB, con la apertura fallida o bloqueada, el almacén resiliente pasa a memoria, **lo dice** (`status()`: `degraded`, `durable: false`, motivo `no-indexeddb` o `unavailable`) y nada lanza excepciones; el `clientId` se genera en memoria. Un fallo de una operación suelta devuelve `failed` y **no** degrada ni se oculta. Lo que se pierde así es la memoria de un vínculo, nunca contenido de una carpeta.
- **Dos pestañas arrancando a la vez comparten un único `clientId`** (se lee y escribe en una sola transacción de escritura).
- **`close()`** (opcional en la interfaz; en IndexedDB cierra la conexión y no falla nunca, ni sin haberse abierto ni dos veces): lo que hace una prueba antes de borrar su base de datos.
- **Real:** los 5 casos de conformidad corren sobre **IndexedDB real con handles reales de OPFS** en Chromium y Firefox: lo que vuelve es un clon estructurado del handle y `isSameEntry` lo reconoce como la misma carpeta. **Las bases de datos temporales de la prueba se limpian de verdad:** se cierran todas las conexiones, `deleteDatabase` solo se da por buena con el evento `success` (`blocked` o un tiempo agotado es un fallo y la prueba falla) y se comprueba que el nombre ya no existe reabriéndolo (una base eliminada se crea nueva, con `upgradeneeded`; esa base de comprobación también se borra).

## Política ante una carpeta (nada se vincula en silencio)
`decideBinding({projectId, manifest, registered, selected})`:
- `blocked` con el estado de `checkManifest` (formato 1, vacío, ausente, ajeno, futuro, inválido, otro proyecto): **no se puede adoptar**.
- `already-bound`: esta misma carpeta (`isSameEntry`) es **el vínculo activo** de ese proyecto: no hay nada que confirmar ni que escribir.
- **`reactivates`:** esta misma carpeta está registrada pero **no es la activa** (otra lo es, o ninguna): activarla cambia la carpeta que usa el proyecto (D12) y **exige confirmación**; al ser la misma carpeta física se conservan su `lastSeen` y su `boundAt`.
- `unknown-instance`: manifiesto de este proyecto con una instancia que este navegador no tiene y sin vínculo activo.
- `replaces-active`: otra instancia es el vínculo activo; adoptar la **sustituye** (la anterior se conserva inactiva, **no se fusiona**).
- **`duplicate-instance`:** el navegador tiene un vínculo para ese proyecto e **instancia** y la carpeta elegida **no es la misma entrada** (o no se puede comparar: sin `isSameEntry`, o falla): otra copia física con la misma identidad. **Solo lectura hasta una adopción explícita.**
- `adoptBinding(store, decision, {confirmed, now?})` exige `confirmed: true` salvo en `already-bound`; escribe **solo en el registro**: no escribe nada en ninguna carpeta y **no crea ni cambia ningún identificador** (el registro lleva los del manifiesto). **`lastSeen` se conserva solo si es la misma carpeta física (`reactivates`)**; al adoptar una copia (`duplicate-instance`), una instancia nueva o una sustitución empieza en `null` (nada se sabe de una carpeta que este navegador no ha visto).
- **La decisión está ligada a lo evaluado, en una instantánea privada:** `decideBinding` toma **su propia copia** de todo lo que evalúa (la clasificación del manifiesto y los registros; los objetos del llamador ni se guardan, ni se congelan, ni se modifican; el handle de la carpeta se conserva por referencia: es la carpeta), la guarda en una tabla privada y entrega una **vista congelada en todos sus niveles** (salvo los handles, que son carpetas del llamador). `adoptBinding` **no lee lo que diga el objeto que recibe: usa solo la instantánea privada**, así que cambiar después los objetos que se pasaron (el manifiesto, la identidad, el proyecto, los registros) no cambia lo que se adopta. Solo la emite `decideBinding`; `adoptBinding` **no tiene opción para nombrar otra carpeta** (registra siempre la de la decisión; una `selected` que se pase igualmente no se lee). Una decisión copiada, editada o inventada a mano se rechaza (`stale-decision`).
- **Vigencia:** antes de escribir, `adoptBinding` vuelve a evaluar la instantánea contra los vínculos **tal como están ahora** y compara **todo lo que se mostró a la persona**: qué carpeta, qué instancia, qué registros, si están activos, cuándo se vincularon y **qué se vio por última vez en ellos (generación, commit y escritor)**. Si algo difiere (otro vínculo pasó a ser el activo, se borró, cambió, o su `lastSeen` avanzó o cambió de commit) se **rechaza** con `stale-decision`: nunca una sustitución silenciosa, y nunca se aplica con información más antigua (`lastSeen` no retrocede). En `already-bound` se devuelve el registro leído en la revalidación, no la copia de la decisión. No cubre que el manifiesto del disco haya cambiado (este módulo no lee carpetas: lo relee el controlador de P1-04e-3 bajo su cerrojo) ni otra pestaña que cambie el registro entre la comprobación y la escritura (lo cubre ese mismo cerrojo).

## Identidad en los commits
`createVersionStore(..., {identity: {instanceId, clientId}})`: cada commit nuevo lleva las dos (cada una `null` o 32 hexadecimales; si no, se rechaza al crear el almacén). El **formato de commit v1 no cambia**: los commits anteriores, sin identidad, siguen siendo válidos y una cadena mezclada verifica. `recover` atribuye: `CommitDiagnosis` y `VersionDiagnosis` llevan `instanceId` y `clientId`. Con identidad, **un commit pendiente de otro navegador no se confunde con el propio**: el mismo contenido guardado desde otro `clientId` es otro commit y se rechaza con `pending-commit`; el navegador que lo escribió puede terminarlo.

## Relación del IFC con la carpeta
`relateIfc(bytes, informe)` es **conservadora**: solo dice «es HEAD» o «es parte del historial oficial» cuando el diagnóstico es completo, la cadena está verificada, HEAD es oficial y la versión es **ese commit exacto** (o uno de sus antecesores) con su propia cadena íntegra. Categorías:
- `is-head`: el commit **oficial** exacto (no «la generación más alta»: un commit pendiente posterior ya no puede clasificarse así).
- `older-version`: un antecesor del commit oficial (con la generación y la de HEAD).
- **`unpublished-commit`** (categoría nueva): un commit escrito y **no oficial**. `reason: 'pending'`: el hijo del oficial que dejó un guardado cortado (HEAD no apunta a él). `reason: 'no-official-head'`: HEAD no es oficial (el primer guardado interrumpido, o cualquier estado sin versión publicada). **Sea cual sea su generación, no es HEAD ni historial oficial.**
- **`outside-official-history`** (categoría nueva): un commit válido con cadena íntegra que no es el oficial, ni un antecesor, ni pendiente (otra rama, un huérfano).
- `in-folder-unverified`: el hash es el de un commit, pero el diagnóstico es incompleto, la cadena no está verificada (modo `head`) o la cadena de esa versión está rota: no es evidencia suficiente para decir nada más.
- `not-in-folder` y `too-large` (sin calcular el hash).
Función pura sobre un informe de `recover`: **no toca ninguna carpeta y no se llama en segundo plano**.

## Nombres reservados
El guardado genérico (`saveInProjectFolder`) rechaza con `protected`, sin distinguir mayúsculas y con cualquier política (ni siquiera pregunta por la confirmación): `unifc.json`, `unifc.json.v1`, `HEAD.a.json`, `HEAD.b.json`, `blobs`, `commits`, `recovery`, `lost+found`. Un archivo existente con esos nombres no se toca; nombres parecidos (`HEAD.ifc`, `unifc.json.bak`) siguen siendo normales.

## Auditoría del PR #88 (SHA `1ccffe0`): tres fallos corregidos
1. **Activación de una instancia registrada pero inactiva:** con A registrada e inactiva y B activa, elegir A ya no devolvía nada que exigiera confirmación. Ahora es `reactivates` y **sin confirmar B sigue activa y el registro queda intacto** (comparado registro a registro); al confirmar, A conserva su `lastSeen` y su `boundAt` por ser la misma carpeta física, y B queda inactiva sin tocarla. Reactivar cuando ninguna está activa también pide confirmación. Una **copia** de A (otra carpeta física) es `duplicate-instance`: sin confirmar nada cambia, y al adoptarla **no** se conserva `lastSeen`.
2. **Relación IFC-HEAD:** la expresión `generación >= HEAD` clasificaba un commit pendiente posterior como `is-head`. Ahora `is-head` exige el commit oficial exacto con diagnóstico completo y cadena verificada; los pendientes, los no publicados y los diagnósticos incompletos tienen sus propias categorías (arriba). Pruebas con HEAD en la generación 2 y un commit pendiente de la 3, el primer guardado interrumpido sin HEAD oficial, el diagnóstico incompleto y el modo `head`, y un segundo génesis.
3. **Decisión ligada al handle:** `adoptBinding` ya no recibe la carpeta: usa la de la decisión (congelada, emitida solo por `decideBinding`) y revalida su vigencia contra el registro actual antes de escribir; una obsoleta, copiada o inventada se rechaza. Pruebas con carpetas distintas, decisiones forjadas y obsoletas en los seis tipos de decisión; no se escribe nada en ninguna carpeta.
- **Mejora:** limpieza real de las bases IndexedDB temporales del arnés E2E (arriba).

## Segunda auditoría del PR #88 (SHA `0c8eb0c`): dos fallos corregidos
1. **Mutabilidad anidada:** `Object.freeze` era superficial y la decisión conservaba las referencias del llamador: cambiar `manifest.instanceId` a otra identidad válida Y antes de adoptar registraba la carpeta A como instancia Y. Ahora la decisión usa una instantánea privada (copias propias; la vista entregada, congelada en profundidad; nada del llamador se congela ni se toca) y `adoptBinding` solo la usa a ella. Pruebas: mutar tras decidir la identidad, el proyecto y la clasificación del manifiesto, y los registros pasados (activo, `lastSeen`, identidad) no cambia lo adoptado; la vista no se puede mutar en ningún nivel (8 intentos); ni el manifiesto, ni los registros del llamador, ni las carpetas quedan congelados.
2. **Regresión de `lastSeen`:** la firma no incluía `lastSeen` y la reactivación copiaba el de la decisión, que podía estar obsoleto (A con generación 4 en la decisión, 5 ya en el almacén ⇒ volvía a 4). Ahora la firma incorpora generación, commit y escritor de todos los registros mostrados y la decisión obsoleta se rechaza (`stale-decision`) sin escribir nada. Pruebas: generación 5; la misma generación con otro commit; con otro escritor; el escritor deja de constar; vuelve a nada; de nada a algo; cambia el `lastSeen` del vínculo activo B; el del original frente a una copia; y `already-bound` devuelve el registro vigente y es obsoleta si cambió. Sin cambios, la reactivación conserva exactamente el `lastSeen` vigente.
- Mantiene todas las garantías de la primera auditoría: confirmación de cambios de carpeta activa, protección ante copias, ninguna escritura en carpetas y clasificación conservadora de commits pendientes. La revalidación del manifiesto físico y el cerrojo entre pestañas siguen siendo responsabilidad documentada de P1-04e-3.

## Pruebas reales
- `npm test`: 728 pruebas, 725 correctas, 3 `todo` (OBJETIVO P1-05, ya existentes), 0 fallos. `binding.test.ts`: 54.
- **E01** (manifiesto: ida y vuelta, 13 variantes inválidas, formatos 0/1.5/«1»/3/99, vacío, ajeno, `checkManifest` y su orden), **E02** (P1-03 frente a un manifiesto 2), **E03** (identidad; `clientId` en memoria, persistente en IndexedDB simulado, regenerado si se borra, compartido por dos pestañas simultáneas; degradación con IndexedDB ausente, con la apertura fallida y bloqueada; un fallo de una operación no degrada; un registro dañado se ignora), **E04** (los 5 casos de conformidad sobre memoria e IndexedDB simulado), **E05** (carpeta desconocida, instancia activa distinta, misma carpeta, **dos carpetas físicas con el mismo `projectId` e `instanceId`**: `duplicate-instance`, adopción explícita, manifiestos y registro intactos salvo el handle; carpetas no comparables; vínculos de otro proyecto; estados bloqueados no adoptables), **E13** (los cuatro resultados, el mismo contenido guardado dos veces, sin cadena verificada, sin tocar carpetas), **E17** (16 nombres y variantes de mayúsculas, con las dos políticas, sin crear nada ni preguntar; nombres parecidos permitidos), **E18** (cadena mezclada con y sin identidad verifica y se atribuye; identidad inválida rechazada; pendiente de otro navegador).
- Conformidad (V01-V16 y K01-K05): **51/51** en el simulador, el adaptador FSA sobre manejadores simulados, OPFS en Chromium 158 y OPFS en Firefox 159 (en los navegadores, con **IndexedDB real y handles reales de OPFS**). WebKit no disponible (OPFS falla bajo Playwright/Windows).
- `tsc -b` y `build` correctos; lint con 0 errores y los 13 avisos que ya existían; E2E del recorrido y de carpeta correctos; el código nuevo no está en `dist/`.

## Riesgos y lo que no se ha comprobado
1. **Una copia de una carpeta formato 2 es indistinguible del original por su manifiesto**; solo el handle registrado, y solo en este navegador, las distingue. Un navegador sin vínculo registrado para la pareja ve `unknown-instance`, no una copia.
2. **Sin `isSameEntry`** (navegadores que no lo tienen) toda carpeta con identidad repetida se trata como copia: seguro, pero sin poder reconocer «la misma carpeta».
3. **`clientId` e `instanceId` viajan con la carpeta** y los ve quien la reciba (pseudónimos, no secretos).
4. **IndexedDB puede borrarse** (el usuario, el navegador, la cuota): se pierde la memoria del vínculo y se regenera el `clientId`; no se pierde contenido.
5. **La política no está conectada**: nada impide hoy, fuera de estos módulos, usar una carpeta sin consultarla; eso lo cierra P1-04e-3.
6. **El IndexedDB simulado no es el real**: la coincidencia está comprobada en Chromium y Firefox con el real, no en WebKit ni Safari.
7. **No comprobado:** carpetas reales elegidas por una persona (la sesión manual M1-M12 es de P1-04e-3), unidades de red, macOS, Safari, WebKit, Edge.

## Non-Goals
Migración del manifiesto (P1-04e-2), controlador de conexión, testigos de operación, permisos y reapertura, cerrojos por instancia, `advanced-by-other`, arnés manual, interfaz, conexión con el guardado IFC, Cloudflare, proyectos reales.

## Tasks
- [x] Identidades `clientId` e `instanceId`
- [x] Formato y clasificación del manifiesto 2; compatibilidad con el formato 1
- [x] `BindingStore` en memoria e IndexedDB con degradación segura
- [x] Política de vínculo (`duplicate-instance`, adopción explícita)
- [x] Identidad aditiva en commits nuevos; commits anteriores sin identidad siguen válidos
- [x] Relación IFC-carpeta por hash (E13)
- [x] Nombres reservados (E17)
- [x] Pruebas E01-E05, E13, E17, E18 y conformidad K01-K05 en simulado, FSA y navegadores
- [x] `tsc -b`, lint, `npm test`, build, E2E del recorrido y de carpeta
- [x] Auditorías independientes del PR #88 (tres): activación de instancias inactivas, relación IFC-HEAD conservadora, decisión ligada al handle, instantánea privada inmutable y `lastSeen` que no retrocede
- [x] Revisión y merge por la persona responsable (PR #88, merge `73bfadb`)

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04e-1-identity/`: `tsc`, `lint`, `test`, `build`, `e2e-journey`, `e2e-project-folder`, `e2e-storage-conformance` (todos `exit=0`) y `conformance.json`/`.md`. Reproducir: `npm test`; con `npm run dev` en marcha, `node scripts/e2e/storage-conformance.mjs --url … --out …`.

## Next step
P1-04e-2 (migración del manifiesto 1→2): ver `p1-04e-2-migration.md`.
