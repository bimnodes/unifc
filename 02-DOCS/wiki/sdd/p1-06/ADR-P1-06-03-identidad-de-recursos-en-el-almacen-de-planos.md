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
