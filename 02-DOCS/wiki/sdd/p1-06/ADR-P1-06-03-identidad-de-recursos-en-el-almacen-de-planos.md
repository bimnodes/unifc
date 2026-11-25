# ADR-P1-06-03 — Identidad de los recursos en el almacén de planos del navegador

Estado histórico (2026-11-22): **propuesta** (pendiente de decisión del propietario D-C1/D-C2 y de la revisión del arquitecto). No autoriza implementación. Relacionada con: plan P1-06c v0.1 §2.1 y §3.1; ADR-P1-06-02; hallazgo del arquitecto en la revisión de P1-06b′ ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079055887)).

> **Estado vigente de D-C1 (2026-11-25).** El propietario autorizó D-C1 y su implementación se fusionó y aceptó en el PR #127 dentro de su alcance. La **adenda 3** recoge la solución implementada y prevalece para D-C1 sobre la propuesta y las adendas anteriores cuando difieren. Las secciones siguientes conservan la evolución de la decisión. El respaldo protege los registros antiguos de planos recuperables, con el alcance de la adenda 3. Los datos sobrescritos antes de D-C1 quedan fuera de toda garantía de recuperación. [Autorización del propietario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7097093020) · [Dictamen post-fusión del #127](https://github.com/bimnodes/unifc/issues/100#issuecomment-7099913176)

## Contexto [H]
- `planStore.ts` (producción): `keyOf(projectId, name) = ${projectId}|${name}`; `rememberPlan` hace `put` con esa clave y `recallPlan(projectId, name)` la lee. Tienen un registro `{ key, name, copy, type, handle? }` en IndexedDB `unifc-plans`, almacén `files` (versión 1).
- Producción casa los planos por **nombre** en todo el flujo: `IFCViewer.tsx:208, 260, 271, 273` y el viaje de proyecto nuevo (`journeyState.ts:422, 429, 433`).
- Reproducido (`evidence/p1-06c-plan/planstore-name-collision.mts`, sobre `main`): dos `Grundriss.pdf` de plantas distintas con bytes distintos → el segundo pisa al primero y se devuelve **el segundo para las dos plantas**.
- El IFC sí distingue las referencias: cada referencia de plano tiene su número STEP y, desde P1-02, una `Identification` estable con forma de GlobalId (vacía en archivos anteriores). Los paquetes de P1-06b′ identifican cada recurso por `referenceId` e `identification` y guardan sus bytes por SHA-256.

## Alternativas
| | Qué es | Efecto en producción | Compatibilidad | Riesgo |
|---|---|---|---|---|
| **R0** | No tocar el almacén; la restauración desde un paquete **detecta y bloquea** colisiones y sobrescrituras | ninguno | total | el defecto del editor sigue |
| **R1** | Clave por **referencia estable**: `${projectId}|ref|${identification}`; lectura que prueba primero la nueva y cae a la antigua; escritura en la nueva (y, mientras convivan versiones, también en la antigua con «gana el último» como hoy); el editor pasa `planRef.identification` | **sí** (`planStore.ts`, `IFCViewer.tsx`, viaje) | aditiva: los registros antiguos se siguen leyendo; los nuevos los ignora un build antiguo; sin migración destructiva | los planos de archivos antiguos no tienen `Identification` (siguen con la clave antigua y el defecto) |
| **R2** | Clave por **planta + nombre** (`${projectId}|${levelName}|${name}`) | sí | los nombres de planta cambian (renombrar planta) y entonces se pierde el vínculo | frágil |
| **R3** | Migración que reescribe todas las claves | sí | **destructiva si falla** | exige copia previa y es innecesaria con R1 |

## Decisión propuesta
1. **Para P1-06c: R0** (alcance experimental, sin cambios de producción): plan de restauración puro con tres resultados por recurso — `write`, `unchanged`, `blocked` (`name-collision` cuando dos recursos del paquete comparten nombre con distinto contenido: no se escribe ninguno de ese nombre; `store-has-different-file` cuando el almacén ya tiene otro archivo con esa clave: nunca se sobrescribe). La aplicación escribe solo los `write` con «poner si no existe» y comprobación de huella; lo bloqueado queda pendiente y visible con el paquete intacto. Acceso mínimo a la misma base desde un módulo experimental nuevo, con **prueba de conformidad** contra `planStore` real. Los registros llevan campos añadidos `unifcProvenance` que `recallPlan` ignora.
2. **Para la corrección del defecto: R1, como entrega de producción separada anterior a P1-07** (D-C1), con ADR de implementación, copia previa y autorización del propietario. R3 se descarta; R2 se descarta por frágil.

## Consecuencias
- Nada se pierde en silencio: lo que no se puede restaurar sin pisar algo queda en el paquete y en la lista de pendientes.
- Hasta R1, un proyecto con dos planos del mismo nombre sigue mostrando uno solo en el editor de producción (defecto preexistente, ahora documentado y reproducible).
- La restauración con R0 no mejora los proyectos con colisión: solo evita empeorarlos.

## Pruebas exigidas (arquitecto)
Dos planos `Grundriss.pdf` de plantas distintas con bytes distintos; recarga; importación repetida; revinculación; conformidad con `planStore`; nada perdido en silencio.


---

## Adenda 2026-11-22 — revisión del arquitecto: la propuesta R1 NO se acepta tal como está escrita

Origen: dictamen del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079548454)). Esta adenda es **documental**: no implementa nada, no autoriza D-C1 y no cambia producción. **Sustituye** a la «Decisión propuesta» 2 y a la fila R1 de la tabla de alternativas en lo que contradicen lo siguiente. La decisión 1 (R0 para P1-06c) se mantiene y está implementada.

### A1. Prohibida la doble escritura a la clave antigua («gana el último»)
La fila R1 decía: *«escritura en la nueva (y, mientras convivan versiones, también en la antigua con "gana el último" como hoy)»*. **Se retira.** Escribir la clave por nombre `${projectId}|${name}` perpetúa exactamente el defecto: dos planos `Grundriss.pdf` de plantas distintas siguen pisándose en esa clave, y un build antiguo o una lectura de respaldo devolvería el archivo de **otra planta**.

Regla vinculante para cualquier implementación futura:
1. **La clave antigua es de solo lectura** para el código nuevo. Nunca se escribe, ni se actualiza, ni se borra desde una operación que ya conoce la identidad nueva.
2. La **lectura de respaldo** de la clave antigua es una compatibilidad **condicionada**: solo cuando el resultado es **inequívoco** (§A3) y, además, verificado por huella o confirmado expresamente por la persona. Una compatibilidad de lectura no es una escritura doble.
3. Consecuencia aceptada: un build **anterior** no verá los planos guardados solo con la clave nueva (los pedirá de nuevo). Es un fallo seguro (pide revincular); no se compensa escribiendo la clave antigua.
4. Prueba exigida: tras guardar dos planos del mismo nombre con la identidad nueva, **el contenido de la clave antigua es byte a byte el que tenía antes** (o sigue ausente).

### A2. Identidad lógica ≠ espacio de nombres de la copia
Una clave `projectId|ref|identification` identifica **el plano dentro de la obra**, pero no **la copia de trabajo**. Dos carpetas o copias de la misma obra pueden tener el **mismo `projectId` y la misma `Identification` IFC** y, sin embargo, archivos vinculados distintos (A y B partieron del mismo HEAD y cada una enlazó su PDF; o una carpeta se copió y se editó). Con la clave propuesta, A y B se contaminarían en el mismo navegador.

Se propone estudiar (y se exige decidir antes de implementar) una clave compuesta por **instancia/carpeta + referencia IFC**:
- **Instancia:** `instanceId` del manifiesto `unifc.json` de la carpeta vinculada (ya existe y distingue copias que el usuario ha duplicado fuera de la aplicación) o un equivalente demostrablemente estable. Para un proyecto **sin carpeta vinculada** (el editor actual) hay que definir qué hace de instancia; no se puede suponer.
- **Referencia:** `Identification` IFC de la referencia de plano.
- **Revisiones:** estudiar cuándo las versiones de una misma copia necesitan huellas distintas para un mismo plano (el plano cambia entre versiones): ¿una entrada por huella con un puntero «actual», o la clave por (instancia, ref) con el SHA-256 como comprobación y no como clave? Esta pregunta se contesta con los hallazgos de P1-06d (C-04), no antes.
- Una copia nueva de la carpeta (mismo `instanceId` duplicado) es un caso a resolver: o se detecta y se pide confirmación, o se asigna una instancia nueva; se documenta cuál, con su coste.

Prueba exigida (nueva): **dos copias A/B divergentes del mismo proyecto en el mismo navegador**, además de las dos plantas `Grundriss.pdf` con bytes distintos. Cada copia ve su archivo; ninguna sobrescribe ni lee el de la otra.

### A3. Identificación ausente, duplicada o ilegítima (IFC legado)
- Un plano sin `Identification` (archivos anteriores a P1-02), con una duplicada dentro del mismo proyecto, o con un valor que no tiene la forma esperada, **no se asocia por intuición**.
- El respaldo a la clave antigua solo se usa cuando es **inequívoco** (un único candidato por nombre, sin colisión en el almacén ni en el IFC) y **verificado o confirmado**: por huella si el IFC o el paquete la declara, o por confirmación expresa. En cualquier ambigüedad: **pedir revinculación**, nunca elegir.
- Hay que revisar **todos** los consumidores del caché antes de decidir: el editor (`IFCViewer.tsx`), el viaje de proyecto nuevo (`journeyState.ts`), los modelos enlazados (`recallLinked`/`askLinked`) y el código de P1-06c (`planStoreAccess`, `browserResources`, `restorePlan`, `relink`). El inventario completo de consumidores es un entregable de la ADR de implementación.

### A4. Sin pérdidas, sin migración destructiva
Se **conservan los registros antiguos** de IndexedDB (`unifc-plans`); **no** hay migración destructiva ni borrado silencioso, ni siquiera tras comprobar que el nuevo funciona. R3 sigue descartada. Un cambio de esquema de la base (versión de `unifc-plans`) solo si es aditivo, y con la regla de que un build anterior sigue abriendo la base.

### A5. Condiciones para aceptar una implementación (D-C1)
D-C1 sigue siendo **decisión del propietario para una entrega de producción separada, anterior a P1-07, y NO está autorizada** (ni por la autorización de P1-06c ni por esta adenda). Antes de proponer código se requiere:
1. **ADR técnica corregida** (este documento, versión de implementación) con la clave final, el inventario de consumidores y las respuestas de §A2.
2. **Respaldo verificable** del almacén de planos del usuario antes de tocar nada y **plan de rollback** probado.
3. Pruebas de **coexistencia** de builds (anterior y nuevo sobre la misma base), **multi-pestaña**, **reinicios** y **fallo de permiso o de cuota**.
4. Los hallazgos de P1-06d (en particular C-04) incorporados.

### Estado tras la adenda
| Tema | Estado |
|---|---|
| R0 (bloquear, no sobrescribir) | implementada en P1-06c |
| R1 tal como estaba escrita | **retirada** |
| R1 corregida (clave por instancia + referencia; clave antigua solo lectura; sin migración destructiva) | **pendiente de ADR técnica**, no autorizada |
| R2, R3 | descartadas |


---

## Adenda 2 2026-11-23 — D-C1 sin pérdida de datos: versión de diseño para la autorización del propietario

Origen: dictamen del arquitecto sobre P1-06d ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7085645011)) y hallazgo `C00`/TD-P1-06d-04. Esta adenda es **solo documental**: no implementa nada, no autoriza D-C1, no toca `src/` ni el esquema de `unifc-plans`. **Complementa** la adenda del 2026-11-22 (A1–A5), que sigue vigente; donde ambas concretan lo mismo, prevalece lo más restrictivo. Lo marcado **[DECIDIR]** queda para la ADR técnica de implementación y la autorización del propietario.

### B0. Qué se ha comprobado y qué no
- **Reproducido (C00, Chromium y Edge; `evidence/p1-06d/results-*.json`):** en el recorrido de proyecto nuevo, al adjuntar a la planta 2 un archivo con el mismo nombre y otros bytes que el de la planta 1, la planta 1 pierde su plano. C00 muestra el recorrido; **no** muestra el contenido de `unifc-plans` (en ese paso está vacío).
- **Por lectura de código (no E2E):** `planStore.keyOf = ${projectId}|${name}`; el editor y el viaje casan por nombre. El defecto **no es solo del almacén**: afecta al estado del viaje, al visor y al almacén. La corrección debe cubrir **todas** las rutas, no solo IndexedDB.
- **Documentado en `bindingPolicy.ts`:** copiar una carpeta conserva su `unifc.json`, así que **original y copia comparten `instanceId`**; solo el *handle* que registra este navegador las distingue.
- **No comprobado:** qué ocurre con `Identification` ausente o repetida en IFC reales anteriores a P1-02, cuántos usuarios están en ese caso y el comportamiento exacto entre pestañas.

### B1. Identidad en dos capas (propuesta)
| Capa | Qué identifica | Fuente | Ausente / dudosa |
|---|---|---|---|
| **Referencia** (`refId`) | el plano **dentro de la obra** | `Identification` IFC (forma GlobalId) de la referencia de plano | sin `Identification`, repetida o con forma inválida → **no se asocia por intuición** (A3): pide revinculación |
| **Instancia** (`scopeId`) | la **copia de trabajo** | con carpeta vinculada: el registro de vinculación del navegador (su *handle*), **no** solo el `instanceId` del manifiesto, que una copia duplicada comparte | **sin** carpeta vinculada **[DECIDIR]**: candidato, un identificador local generado una vez por proyecto abierto y guardado aparte; nunca derivado del nombre del archivo. No se puede suponer |

Clave candidata, solo para registros **nuevos**: `${projectId}|${scopeId}|ref|${refId}`. El SHA-256 del contenido va en el registro como **comprobación**, no en la clave **[DECIDIR: una entrada por huella con puntero «actual», o clave por (instancia, ref) con huella de verificación; contestar con C-04 y el caso de un plano que cambia entre versiones]**.

**Copias divergentes con el mismo `instanceId`.** Dos carpetas A y B con igual `projectId` e `instanceId` y archivos vinculados distintos **no pueden compartir `scopeId`**. El `scopeId` sale del registro del *handle* de este navegador; una carpeta duplicada ya se detecta como `duplicate-instance` en `bindingPolicy`, y **o** se pide confirmación **o** recibe un `scopeId` nuevo **[DECIDIR cuál, con su coste]**. Mientras no se resuelva, ninguna de las dos lee los registros de la otra.

### B2. Compatibilidad con datos anteriores (la clave vieja solo se lee)
1. Los registros `${projectId}|${name}` **se conservan intactos**: ni se actualizan, ni se borran, ni se reescriben, tampoco «después de comprobar que lo nuevo funciona» (A1, A4).
2. **Lectura:** primero la clave nueva; si falta, respaldo condicionado a la clave antigua solo si es **inequívoco** (un único candidato por nombre, sin colisión en el almacén ni en el IFC) **y** verificado por huella (si el IFC o el paquete la declara) o confirmado expresamente por la persona. Ante cualquier ambigüedad: pedir revinculación, **nunca elegir**.
3. Un respaldo confirmado **no se escribe a la clave antigua**; si se conserva la decisión, se escribe un registro **nuevo** (clave nueva) con el contenido leído.
4. Un build **anterior** no verá lo guardado solo con la clave nueva y lo pedirá de nuevo: fallo seguro aceptado (A1.3).
5. En proyectos cuyos planos del mismo nombre ya se pisaron **antes** de D-C1, los bytes perdidos **no se recuperan** desde el almacén: D-C1 solo evita que vuelva a ocurrir y debe **decirlo** (revincular). C00 es un bloqueo de integridad de datos antes de producción.

### B3. Sin doble escritura destructiva
- Prohibido escribir la clave antigua desde cualquier operación que conozca la identidad nueva (A1.1). Prueba: el contenido de la clave antigua es **byte a byte** el mismo antes y después, o sigue ausente.
- La escritura nueva usa «poner si no existe» y comprobación de huella; si ya existe con otra huella no se pisa: conflicto visible, mismo contrato que R0 en P1-06c.
- **Sin migración** de claves (R3 descartada). Un cambio de esquema de `unifc-plans` solo puede ser **aditivo**, con un build anterior capaz de abrir la base. **[DECIDIR]** si basta añadir registros con otra clave en el mismo almacén `files` (preferible: no sube la versión de IndexedDB) o un almacén nuevo; si hiciera falta subir la versión, se prueba antes la apertura por el build anterior.

### B4. Respaldo, verificación y rollback (antes de tocar nada)
1. **Respaldo previo verificable** de `unifc-plans`: exportación completa a un archivo que la persona guarda, con inventario (nº de registros, tamaños, SHA-256 de cada contenido) y releído para verificarlo. Sin respaldo verificado **no hay escritura nueva** (solo lectura).
2. Como los registros antiguos no se tocan, el **rollback es dejar de usar los nuevos**: el build anterior sigue sobre los antiguos. Se prueba, no se supone. Los registros nuevos huérfanos son inofensivos y se conservan; no hay limpieza automática.
3. Verificación posterior: comparar el inventario del respaldo con el almacén; cualquier diferencia en un registro antiguo es fallo de la prueba.
4. **Cuota y permisos:** un fallo de cuota o escritura no deja el plano sin guardar en silencio: se informa y el archivo sigue en memoria de la sesión.

### B5. Consumidores a inventariar (entregable de la ADR de implementación)
Editor (`IFCViewer.tsx`), viaje de proyecto nuevo (`journeyState.ts`), estado del visor, modelos enlazados (`recallLinked`/`askLinked`), código experimental de P1-06c (`planStoreAccess`, `browserResources`, `restorePlan`, `relink`), duplicación de proyecto y exportación. Los números de línea de esta ADR vienen de documentos anteriores: **verificarlos contra `main` antes de usarlos**.

### B6. Pruebas exigidas para aceptar
1. **Dos `Grundriss.pdf` de plantas distintas** con bytes distintos: cada planta conserva su plano en el viaje, el visor y tras recargar (reproduce y cierra C00).
2. **Copias A/B divergentes** del mismo proyecto (mismo `projectId` e `instanceId`) en el mismo navegador: cada una lee su archivo; ninguna escribe ni lee el de la otra.
3. **Compatibilidad:** registros antiguos → se leen (respaldo inequívoco confirmado); con ambigüedad → pide revinculación; registros antiguos intactos byte a byte.
4. **Coexistencia de builds** (anterior y nuevo sobre la misma base), **multi-pestaña**, **reinicio**, **fallo de permiso y de cuota**.
5. **Respaldo:** se crea, se verifica y se restaura en un navegador limpio; sin respaldo no se escribe.
6. **Regresión:** `planStore` real contra la prueba de conformidad de P1-06c (R0) sigue pasando.

### B7. Estado y autorizaciones
| Tema | Estado |
|---|---|
| Identidad referencia + instancia | propuesta de diseño (B1); **[DECIDIR]** instancia sin carpeta, huella vs. puntero, tratamiento de copia duplicada |
| Clave antigua solo lectura, sin doble escritura, sin migración | **vinculante** (A1, A4, B2, B3) |
| Respaldo y rollback | exigidos (B4) |
| Implementación de D-C1 | **NO autorizada**: requiere ADR técnica final y autorización específica del propietario, entrega separada **antes de activar P1-07** |


---

## Adenda 3 2026-11-23 — D-C1 implementada: decisiones finales

Origen: autorización del propietario ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7097093020)) con el dictamen del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7096848006)). Sustituye a las **[DECIDIR]** de la adenda 2. Ficha de la entrega y evidencias: `ftd/d-c1-identidad-de-planos.md` y `evidence/d-c1/`.

| Decisión abierta | Resolución implementada |
|---|---|
| Identidad sin carpeta vinculada | `projectId\|plan\|Identification\|sha256`, **sin `scopeId`**: el IFC declara la huella de los bytes que espera cada referencia (`sha256=<64 hex>` tras la colocación en la descripción de `IFCDOCUMENTREFERENCE`), así que copias distintas no se pisan ni necesitan espacio de nombres. La `Identification` se acuña al adjuntar el plano en el viaje y no se regenera. |
| Un plano que cambia entre versiones | Cada revisión es otro registro inmutable; cada IFC (cada versión) apunta a la suya por huella. No hay puntero «actual» mutable. Cambiar el archivo de una referencia es una acción explícita que conserva la `Identification`, guarda los bytes primero y solo después edita el IFC (que se escribe en el siguiente guardado). |
| Copias A/B con el mismo `projectId` e `instanceId` | Misma `Identification`, otra huella ⇒ dos registros; cada IFC encuentra los suyos. Solo son equivalentes las copias byte-idénticas. Sin huella válida nada se asocia por nombre ni por `Identification` sola: se ofrece y la persona confirma. |
| Respaldo previo | Externo, multivolumen (ZIP «STORED» del perfil actual, partes ≤32 MiB, volumen ≤120 MiB, manifiesto canónico en cada volumen), releído desde el almacenamiento externo (carpeta con handle) o reseleccionado tras la descarga; restauración probada en un navegador limpio. Cobertura: **solo los registros antiguos de planos**; los modelos vinculados quedan fuera y se dice. Un registro antiguo sin bytes legibles bloquea la puerta hasta que la persona aporta su original (el almacén no se toca). |
| Puerta | Nota auxiliar en `localStorage` (no es el respaldo ni un cerrojo): digest profundo (clave, nombre, tipo, asa, tamaño y huella) al crear/verificar, al iniciar la sesión y al reactivar la página; comprobación barata de claves antes de operar. Se revoca si cambia el conjunto protegido. **Ventana de carrera documentada**: un build sin D-C1 puede escribir claves antiguas en cualquier momento; el siguiente control lo detecta, pero no se promete atomicidad entre respaldo, nota, IndexedDB e IFC. |
| Presupuesto | 64 MiB por plano para la **persistencia** en escritorio (no para visualizar ni el límite del ZIP). Por encima, o sin cuota/permiso: modo sesión, con el motivo, sin afirmar persistencia. Medido (ver ficha); provisional. |
| «Guardado» | Solo con bytes verificados + la huella que la referencia declara + un IFC conocido en disco (el abierto, o una escritura que el navegador confirmó; una descarga no cuenta). |

### Lo que NO cambia
`unifc-plans` sigue en versión 1; las claves antiguas y las de modelos vinculados no se escriben, cambian ni borran desde el código nuevo (la única escritura de claves antiguas es una **restauración** explícita de un respaldo, siempre con `add`); los datos ya pisados antes de D-C1 no se pueden reconstruir.
