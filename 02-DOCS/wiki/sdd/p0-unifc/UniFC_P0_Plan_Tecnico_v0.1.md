# UniFC — Plan técnico P0: diseño detallado y pruebas de viabilidad

**Versión:** 0.1 — propuesta para revisión  
**Fecha:** 18 de noviembre de 2026  
**Estado:** PLAN DE P0, PENDIENTE DE AUTORIZACIÓN DE EJECUCIÓN  
**Base aprobada:** `UniFC_Spec_Maestra_v0.1_APROBADA.md`  
**Repositorio:** `bimnodes/unifc`, rama `main` (revalidar HEAD en el momento de ejecutar)  
**Web:** `unifc.bimnodes.app` (Cloudflare Pages)  
**Ámbito:** ingeniería HLSKG interna; KG 400; IFC4; proyectos individuales y colaboración entre personal interno.

> **Límite de autoridad:** aprobar la arquitectura no autoriza cambios de código, ramas/PR, recursos Cloudflare, migraciones sobre proyectos reales ni modificaciones de producción. Este documento es el plan de trabajo que se propone aprobar por separado. Los ensayos que escriban código o recursos requieren aprobación y entorno aislado.

## 1. Objetivo y criterios de salida

P0 debe reducir **antes de P1** los riesgos que podrían causar pérdida de identidad IFC, corrupción documental, falsos estados de guardado, fugas de información en exportaciones o conflictos de colaboración.

P0 termina cuando existan y se revisen:

1. Un contrato de dominio versionado con entidades, IDs, relaciones, operaciones, estados, errores e invariantes.
2. ADR (registros de decisión arquitectónica) para persistencia local segura, proyección IFC, migración de legado y protocolo transaccional del Hub.
3. Inventario reproducible de compatibilidad con proyectos actuales; fixtures de prueba representativos, preferiblemente sintéticos/anónimos.
4. Evidencia de pruebas de viabilidad para carpetas, recuperación tras interrupciones, IFC round-trip y concurrencia; resultados explícitos, incluso fallos.
5. Decisión fundamentada entre opciones de backend (Cloudflare D1 + Durable Objects, SQLite por Durable Object, PostgreSQL u otra), con costes/límites/seguridad y portabilidad.
6. Plan concreto de P1 con secuencia de PR, controles de regresión, migración/rollback y autorización explícita del usuario.

**No se considera completado P0** por redactar un documento si faltan las pruebas que motivaron la fase. La elaboración del presente plan no demuestra esas pruebas.

## 2. Línea base verificada y zonas de riesgo

| Área | Fuente existente | Conclusión / riesgo |
|---|---|---|
| Generación IFC | `src/newProject/generateProjectIfc.ts` | IFC4 espacial, documentos, actores y catálogo; sin geometría nueva; preservar identificadores |
| Catálogo HLSKG | `src/newProject/catalog/hlsk.ts` | ID por posición (`410.0.3`), varios servicios comparten KG 411/412; clasificación DIN ≠ identidad de prestación |
| Writer de catálogo | `src/projectSetup/ifcCatalogWrite.ts` | Elimina/recrea grupos y relaciones; regenera IFC GlobalIds |
| Writer de catálogo inicial | `src/newProject/catalog/catalogIfc.ts` | `IfcGroup` marcado `unifc:hlsk`; relaciones `IfcRelAssignsToGroup` |
| Planos | `src/projectSetup/ifcPlans.ts` | Página, escala y desplazamiento en descripción de `IfcDocumentReference`; usa número STEP en algunas operaciones, que no es identidad persistente |
| Planos locales | `src/newProject/underlay/planStore.ts` | Copias y accesos por IndexedDB, asociados al `IfcProject.GlobalId` |
| Selección de archivos | `src/fileAccess.ts` | File System Access API para archivos; no existe selector recursivo de carpetas |
| Exportador | `src/projectSetup/ExportView.tsx` | Interfaz provisional, no implementación de exportación IFC oficial |
| Infraestructura Cloudflare | `functions/api/resolve-maps-link.ts` | Pages Function existente; sin bindings D1/R2/Durable Objects visibles según captura del usuario |
| Pruebas heredadas | `src/**/*.test.ts`, `scripts/e2e/` | Ejecutar línea base antes de cualquier cambio |

Releer `AGENTS.md`, `CLAUDE.md`, `.rsc.json`, los FTD/SDD relevantes y el HEAD de `main` al comenzar la fase. Mantener flujo de trabajo y rama/PR del proyecto: **no crear rama o PR sin autorización**.

## 3. Contrato del dominio propuesto (para diseñar y validar)

### 3.1 Entidades y límites

| Entidad | ID estable | Datos y vínculos mínimos |
|---|---|---|
| `Project` | `projectId` (UUID) | `ifcProjectGlobalId`, modo de trabajo, versión y estado |
| `CatalogNode` | `catalogNodeId` | `legacyPathId`, código DIN, versión de catálogo, padre, tipo |
| `ScopeSelection` | `selectionId` | proyecto, nodo catálogo, fecha, autor |
| `Installation` | `entityId` | código visible, descripción, KG, plantilla origen |
| `Subsystem` | `entityId` | instalación padre, estado, clasificación |
| `ComponentType` | `typeId` + versión | definición de familia y parámetros |
| `Component` | `entityId` | subsistema, tipo opcional, instancia o necesidad planificada |
| `ParameterValue` | `parameterId` | valor tipado, unidad, estado, evidencia, revisión |
| `Relation` | `relationId` | origen, destino, tipo, estado, evidencia, versión |
| `Document` | `documentId` | identidad lógica, emisor externo, disciplina |
| `DocumentRevision` | `documentRevisionId` | etiqueta externa, revisión interna, estado, fuentes |
| `FileOccurrence` | `fileOccurrenceId` | proveedor, ruta observada, SHA-256, estado, fechas |
| `Blob` | SHA-256 como identidad de contenido | bytes verificados, tamaño, disponibilidad |
| `ChangeEvent` | `eventId` | actor, operación, before/after, versión, motivo, correlación |
| `Approval` | `approvalId` | objeto/revisión exacta, responsable, decisión |
| `Release` | `releaseId` | snapshot, coordinador, allowlist, archivo y hash |

**Separaciones obligatorias:** catálogo ≠ instalación; empresa emisora ≠ usuario; documento lógico ≠ archivo; revisión documental ≠ estado técnico aprobado; IFC maestro ≠ exportación autorizada.

### 3.2 Contrato de comandos y eventos

Cada comando propuesto debe contener:

- `commandId` idempotente, `projectId`, `actorId` o identidad local distinguible.
- `expectedProjectVersion` y, si aplica, `expectedEntityVersion`.
- tipo + payload validado por esquema, relaciones referenciadas y motivo cuando sea exigible.
- respuesta inequívoca: `accepted` (con secuencia y versión), `conflict` (con datos verificables), `rejected` (validación/permisos) o `pending` (solo cliente desconectado, nunca confirmado por Hub).

Los eventos consolidados son append-only desde las operaciones oficiales; revertir crea un evento nuevo. Snapshot + eventos debe permitir reconstruir exactamente el estado observado, con checksum y número de esquema.

**No confirmar cambios al usuario únicamente porque `IndexedDB`, el navegador o una conexión WebSocket dicen que terminaron, si el almacenamiento oficial todavía no lo ha confirmado.**

### 3.3 Invariantes mínimas

- `entityId`, `relationId`, `documentId`, `documentRevisionId` y `commandId` no dependen de nombre ni ruta.
- Jerarquía instalación → subsistema → componente sin ciclos y sin doble padre jerárquico indebido.
- Las relaciones transversales son tipadas y referencian entidades válidas, con política explícita ante archivado/movimiento.
- Cada propiedad diferencia `null`/pendiente, `0` y «no aplica», con unidades y estado técnico independiente de aprobación.
- Una revisión aceptada permanece referenciada por su `documentRevisionId` aunque aparezca otra.
- No archivar un documento sin bytes completos, hash verificado y metadata consistente.
- El modo colaborativo tiene una autoridad única por operación/proyecto; la copia local es una rama/copia independiente, no otro editor directo del maestro.

## 4. ADR-01: persistencia local portable y recuperación

**Pregunta:** ¿Cómo evitar un proyecto IFC válido con un historial `.unifc` inconsistente, o viceversa, si se cierra el navegador a mitad de guardado?

**Alternativas a evaluar:**
- manifiesto + journal + blobs inmutables + snapshots con protocolo staged/commit/recover;
- IndexedDB como índice/caché y carpetas externas como almacenamiento principal;
- agente o empaquetado adicional para plataformas que no garanticen escrituras suficientemente seguras.

**Prueba requerida:** guardado interrumpido después de cada paso crítico (copia de bytes, hash, journal, snapshot, IFC, manifest); reapertura con recuperación y sin afirmar «guardado» falsamente.

**Resultado esperado del ADR:** orden de escritura, confirmación de integridad, idempotencia, reintentos, recuperación, esquema versionado y compatibilidad entre navegadores. No prometer transacción atómica entre múltiples archivos físicos si la API no la proporciona.

## 5. ADR-02: identidad, catálogo y migración IFC4

**Pregunta:** ¿Cómo estabilizar IDs y relaciones sin alterar archivos IFC legados válidos?

**Plan de estudio:**
1. Crear fixture IFC4 legado con planta, plano PDF asociado, ajustes de escala/página/offset, catálogos con códigos repetidos y actores.
2. Inventariar `IfcProject.GlobalId`, `IfcGroup.GlobalId`, asociaciones `IfcRelAssignsToGroup` y referencias a planos antes/después.
3. Definir `CatalogNode` estable + `legacyPathId` como puente; no modificar contenido normativo DIN por intuición.
4. Separar el writer de compatibilidad heredada de una nueva proyección IFC estructurada; evitar borrados por regex indiscriminados.
5. Validar IFC4 generado y round-trip, incluso sin geometría.
6. Especificar cambios de esquema local y rollback que preserve el IFC original.

**Criterios:** ninguna edición de catálogo debe regenerar GUID de nodos inalterados; migración repetida no duplica grupos; escala PDF/niveles sobreviven reapertura; importación de datos históricos no finge tener un blob que nunca se archivó.

## 6. ADR-03: modelado BIM e interoperabilidad

**Decisiones a verificar sobre IFC4:**
- `IfcClassificationReference`/`IfcRelAssociatesClassification` para clasificación KG.
- `IfcDistributionSystem` para instalación y, si semánticamente válido, subsistema; agregaciones conforme al esquema exacto.
- componentes IFC específicos solo cuando exista identidad material/técnica suficiente.
- `IfcRelAssignsToGroup` para componentes asignados a sistemas.
- `IfcRelServicesBuildings` para espacio servido; separar de contención espacial.
- `IfcDocumentReference` y `IfcRelAssociatesDocument` para referencias compartibles.

El tipo/concepto planificado y la cantidad estimada pueden existir solo en dominio interno hasta disponer de mapeo IFC válido. No usar número STEP como ID permanente ni usar `IfcDistributionCircuit` para todos los subsistemas.

**Prueba requerida:** exportar IFC sintético, abrirlo con lector independiente y verificar clases, tipos, relaciones, GUID y ausencia de propiedades internas. Un fichero que solo «parsea» no demuestra semántica correcta.

## 7. ADR-04: contrato de infraestructura UniFC Hub

**Pregunta:** ¿Qué componente es autoridad transaccional del proyecto y cómo persiste eventos, versiones e idempotencia?

**Opciones candidatas para estudio:**
1. API Pages Functions/Worker + D1 para metadatos/eventos + Durable Objects para sesiones y coordinación + R2 para blobs.
2. Worker/Durable Object con SQLite por proyecto y R2, revisando tamaño, retención, exportación y límites.
3. API de servidor propio + PostgreSQL + servicio de eventos + almacenamiento por adaptador.

**Obligatorio demostrar antes de elegir:** dos comandos concurrentes incompatibles; reintento idempotente; cola y replay WebSocket tras reconexión; corrección ante fallo entre commit de metadatos y subida de blob; autorización de backend; exportación/recuperación de datos; estimación de límites y costes para IFC/PDF/DWG representativos.

**Referencias técnicas (vigentes al redactar P0):**
- Cloudflare Pages bindings: https://developers.cloudflare.com/pages/functions/bindings/
- Durable Objects SQLite storage: https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- Durable Objects WebSockets: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- D1 limits: https://developers.cloudflare.com/d1/platform/limits/
- R2 data location: https://developers.cloudflare.com/r2/reference/data-location/

**No se escogerá proveedor SQL definitivo ni se crearán bindings en producción antes de probar las alternativas.** R2 EU no demuestra por sí solo residencia EU para toda la arquitectura; revisar tratamiento de metadatos, backups, logs y accesos.

## 8. ADR-05: ingestión documental y almacenamiento de bytes

**Pregunta:** ¿Cómo diferenciar documentos lógicos, archivos, revisiones, ubicaciones y duplicados?

Definir contratos para `StorageAdapter`, `FileScanner`, `BlobStore`, `DocumentRegistry` y `ImpactAnalyzer`. Separar:
- `observed` (archivo detectado),
- `identified` (documento lógico asociado o pendiente de confirmación),
- `archiving` (bytes en proceso),
- `archived` (bytes + hash confirmados),
- `reviewed` (entrega examinada),
- `adopted` (revisión utilizada como referencia técnica).

Las revisiones pueden ser rechazadas técnicamente sin borrar su copia histórica. Un hash idéntico no implica documento lógico idéntico; mismo código de revisión con bytes distintos requiere investigación.

**Prueba:** archivo parcialmente copiado; cambio de ruta/nombre/carpeta; misma revisión con hash diferente; pérdida de documento original tras archivado; nueva revisión sin invalidación automática de la aprobada.

## 9. ADR-06: publicación aprobada sin datos internos

Diseñar `ReleaseCandidate(snapshotVersion, allowlistVersion, selectedEntities, selectedProperties)` y doble puerta:
1. revisión técnica interna por responsables;
2. autorización del coordinador para la versión exacta del IFC publicable.

**Exportar por allowlist**, no copiar `Proyecto.ifc` y eliminar unas cuantas propiedades. Excluir gestión, historial, personas/contactos internos, rutas, archivos `.unifc` y referencias no autorizadas.

**Prueba negativa:** buscar explícitamente nombres, emails, rutas K:, IDs/eventos internos, Psets privados y documentos externos en el IFC publicado. La identidad oficial se vincula a snapshot + hash, pero el receptor puede editar su copia.

## 10. Orden de ejecución propuesto (requiere autorización separada)

| Subfase | Entregable | ¿Es ejecución? |
|---|---|---|
| **P0-A** Inventario de repositorio y casos heredados | informe de superficies de cambio y fixture propuesto | lectura y diseño |
| **P0-B** Contratos de dominio y diagramas | esquemas TS/JSON conceptuales, invariantes, comandos | diseño |
| **P0-C** ADRs de persistencia, IFC, hub, documentos y seguridad | decisiones condicionadas por evidencias | diseño |
| **P0-D** Pruebas de concepto aisladas | resultados sobre guardado, IFC, concurrencia y APIs de carpetas | **requiere autorización de código de prueba / entorno** |
| **P0-E** Informe de viabilidad y plan granular de P1 | riesgos resueltos o bloqueados, test matrix, PRs propuestos | diseño/revisión |

Los archivos de demostración deben usar datos ficticios. No trabajar sobre IFC originales de producción sin copia autorizada. No desplegar cambios a `unifc.bimnodes.app`, ni crear D1/R2/DO en la cuenta de producción durante P0.

## 11. Matriz mínima de pruebas que P0 debe producir

| Caso | Observación necesaria |
|---|---|
| IFC legado editado/reabierto | mismos IDs espaciales/estables, catálogo sin GUID nuevos para nodos persistentes |
| Repetir migración | sin duplicados ni pérdida de vínculos |
| Cortar durante commit local | estado recuperable y diagnóstico correcto |
| Guardar/reabrir PDF recolocado | página/escala/posición sin pérdidas |
| Probar permisos de carpeta | soporte real y fallback honesto por navegador |
| Ingestar PDF con hash | recuperable aunque desaparezca original |
| Dos editores misma propiedad | solo resultado coherente o conflicto explícito |
| Reintento mismo `commandId` | exactamente una aceptación |
| Reconexión con eventos omitidos | replay ordenado sin huecos |
| Subida blob / metadatos interrumpida | revisión no aparece indebidamente archivada |
| Publicar IFC de prueba | política allowlist y barrido negativo de datos internos |
| Rendimiento básico | fixtures pequeños/medianos/grandes y presupuesto documentado |

**Línea de regresión:** `npx tsc -b`, `npm run lint`, `npm test`, `npm run build` y E2E pertinentes; registrar número de tests y versiones de herramientas efectivamente observadas, no usar como evidencia conteos antiguos.

## 12. Gate para avanzar a P1

Revisión conjunta de:
- ADR-01 a ADR-06 con decisiones y alternativas rechazadas;
- contratos de eventos y almacenamiento versionados;
- pruebas reproducibles, resultados, limitaciones y riesgos no resueltos;
- migración de legado con estrategia de restauración;
- arquitectura Hub y privacidad lista para evaluación, sin escogerla por comodidad;
- plan P1 por PR, con rollback, pruebas de regresión y prohibición de afectar producción prematuramente.

**Solo la aprobación explícita de ese entregable autoriza planificar la implementación de P1.**

## 13. Estado actual

- Arquitectura de producto: **aprobada**.
- Plan técnico P0: **redactado para revisión**.
- Contratos definitivos y ADRs: **pendientes de contraste y pruebas**.
- Código / GitHub / Cloudflare: **sin modificaciones por este documento**.