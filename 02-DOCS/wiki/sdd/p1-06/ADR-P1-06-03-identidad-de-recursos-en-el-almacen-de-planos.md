# ADR-P1-06-03 — Identidad de los recursos en el almacén de planos del navegador

Estado: **propuesta** (pendiente de decisión del propietario D-C1/D-C2 y de la revisión del arquitecto). No autoriza implementación. Relacionada con: plan P1-06c v0.1 §2.1 y §3.1; ADR-P1-06-02; hallazgo del arquitecto en la revisión de P1-06b′ ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079055887)).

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
