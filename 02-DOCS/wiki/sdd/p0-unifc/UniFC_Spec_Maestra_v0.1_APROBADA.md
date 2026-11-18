# UniFC — Especificación maestra de arquitectura y producto

**Versión:** 0.1 — arquitectura aprobada el 18 de noviembre de 2026  
**Fecha:** 18 de noviembre de 2026  
**Proyecto:** UniFC (`bimnodes/unifc`)  
**Web existente:** `https://unifc.bimnodes.app` — Cloudflare Pages  
**Destinatario principal:** Claude Code, responsable de descomponer, implementar y verificar entregas  
**Estado:** **ARQUITECTURA APROBADA POR EL USUARIO EL 18/11/2026; IMPLEMENTACIÓN NO AUTORIZADA.** La aprobación establece el alcance y los principios arquitectónicos. No autoriza modificar GitHub, abrir PR, crear servicios, bindings, buckets, bases de datos ni desplegar. Cada plan técnico y ejecución de fase requiere autorización adicional.

---

## 0. Resumen ejecutivo

UniFC evolucionará desde el actual visor/editor web IFC hacia una plataforma **interna, Open BIM, local-first y colaborativa** para la gestión verificable de información de ingeniería **HLSKG** (*Heizung, Lüftung, Sanitär, Klima, Gas*). Su eje de organización será **KG 400 — Technische Anlagen** de DIN 276; las geometrías 3D se incorporarán progresivamente, **después** de establecer identidad, relaciones, documentación, revisiones y procedencia.

La aplicación debe conservar **el diseño visual actual** y las funcionalidades existentes de visualización IFC, planos PDF/DXF/DWG, escala/snap, estructura espacial, catálogo y recorrido de creación de proyectos.

**Decisiones no negociables:**

1. **Uso interno.** Solo empleados/usuarios internos autorizados interactúan con proyectos UniFC. Arquitectura, Statiker, Elektro y Laborplanung son **emisores externos** de referencias (PDF/DXF/DWG/IFC); no obtienen acceso al IFC maestro ni a UniFC.
2. **Dos modos sobre un solo modelo:** individual sin cuenta ni servidor obligatorio, y colaborativo con autenticación, Hub, permisos, concurrencia y sincronización en tiempo real. La conversión entre ambos es posible sin perder datos, con una distinción explícita entre copia individual y cierre global de la colaboración.
3. **Catálogo ≠ instalaciones.** Marcar una categoría KG define el alcance; no crea automáticamente instalaciones. Las instalaciones se crean por elección desde cero o mediante plantillas opcionales y versionadas.
4. **Jerarquía técnica completa:** instalación → subsistema → componente, representable desde el inicio aunque todavía no exista geometría. Los componentes admiten fichas especializadas por familia, tipos reutilizables e instancias diferenciadas.
5. **Grafo trazable:** toda entidad, relación, documento, revisión y operación relevante posee identidad persistente y procedencia. No perder historial al renombrar, mover, reclasificar o archivar.
6. **Control documental:** registrar entregas, documentos lógicos, revisiones y archivos por separado. Archivar automáticamente una **copia verificada de cada revisión formalmente incorporada**, aun antes de aprobarla; no considerar recibida/archivada una copia incompleta.
7. **Aprobación por riesgo:** ediciones ordinarias registradas directamente; cambios relevantes, adopción de referencias externas y publicaciones sujetos a revisiones y responsables técnicos. Las publicaciones IFC las autorizan coordinadores habilitados.
8. **Privacidad al entregar:** solo se envía un **archivo IFC independiente**, producido a partir de una versión aprobada y de una política de inclusión explícita. Nunca se envían automáticamente `.unifc`, estructura de proyecto, contactos internos, historial, permisos o documentos externos. Una copia descargada de IFC no puede ser técnicamente ineditable; sí se protege el maestro y se verifica la identidad de la versión oficial.
9. **Almacenamiento independiente del proveedor:** carpetas locales, K:/SMB de empresa y futuros conectores cloud. K: es el primer caso real, no una dependencia. Cloudflare Pages continúa sirviendo la aplicación; una infraestructura Hub puede apoyarse en servicios Cloudflare sujetos a evaluación.

**Estrategia de entrega:** primero un núcleo local realmente recuperable y útil; después capa colaborativa y adaptador K:. No ejecutar una implementación monolítica.

---

## 1. Alcance y prioridades

### 1.1 Incluido

- Proyecto, estructura espacial IFC y alcance KG 400; categorías HLSKG configurables.
- Entidades de instalación, subsistema, tipo de componente y componente/instancia; sin geometría obligatoria.
- Plantillas técnicas versionadas, parámetros con unidades, requisitos, relaciones tipadas y estados de validación.
- Documentos lógicos, entregas, revisiones, archivos, huellas criptográficas, almacenamiento histórico y seguimiento de carpetas.
- Eventos de auditoría, transacciones, snapshots, recuperación, revisión de impacto y aprobaciones.
- Exportación IFC4 controlada por versión y perfil de información permitida.
- Modos individual/colaborativo, gestión interna de permisos, API, sincronización, conflictos y agente SMB/K:.
- Migración de proyectos IFC ya existentes sin destruir entidades ni comportamiento conocido.
- UI compatible con el estilo actual y textos DE/ES/EN donde la aplicación ya los soporte.

### 1.2 Excluido inicialmente

- Modelado arquitectónico 3D a partir de PDF/DXF/DWG. **Preparar relaciones de procedencia** para una futura fase.
- Edición geométrica BIM de nivel CAD, cálculo hidráulico automático, dimensionamiento normativo o detección de colisiones robusta.
- Permitir acceso de empresas externas a UniFC, ni siquiera mediante portal de subida de documentos.
- Afirmaciones automáticas de conflictos por el mero cambio de un PDF o fichero.
- Implantar todos los conectores cloud en la primera versión.
- La clasificación operativa completa de KG 100–800; solo KG 400 ahora, con modelo extensible.
- Certificación automática ISO 19650, cumplimiento legal/normativo o validez técnica por la mera presencia de campos.

### 1.3 Principios de diseño

- **Information-first, geometry-last**; toda información puede existir sin representación 3D.
- **Identidad antes que nombres/rutas**; las claves técnicas no dependen de las etiquetas visibles.
- **Una fuente de verdad por modo**, no dos usuarios escribiendo a la vez el mismo IFC.
- **Integridad sobre conveniencia**: nunca declarar guardado, archivado, sincronizado o aprobado algo aún no confirmado de forma durable.
- **No sobrescritura silenciosa** de revisiones, permisos, identidades ni entregas.
- **Compatibilidad progresiva** con la app y los proyectos existentes.
- **Proveedor intercambiable** detrás de puertos/adaptadores y contratos versionados.
- **Interfaz familiar**: conservar componentes, estilos, disposición, interacciones y terminología actuales; añadir funcionalidad en lugar de rediseñar.

---

## 2. Línea base confirmada del repositorio

Estado inspeccionado en la rama `main`, 18/11/2026. Reinspeccionar al iniciar cualquier implementación, ya que el repositorio puede cambiar.

| Área | Ruta existente | Evidencia/implicación |
|---|---|---|
| Creación del proyecto | `src/newProject/NewProjectJourney.tsx`, `journeyState.ts`, `JourneySteps.tsx` | Recorrido con niveles, referencia IFC, equipo, HOAI, catálogo; ampliar sin reconstruirlo. |
| IFC nuevo | `src/newProject/generateProjectIfc.ts` | IFC4, `IfcProject/Site/Building/Storey`, documentos y actores; sin elementos constructivos modelados. |
| Catálogo HLSK | `src/newProject/catalog/hlsk.ts` | Árbol de prestaciones KG 400. IDs por posición (`410.0.3`) y subgrupos repetidos con un mismo código; deben migrarse a identificadores estables. El gas requiere completar/verificar la clasificación explícita. |
| Persistencia de catálogo IFC | `src/newProject/catalog/catalogIfc.ts` | Grupos `IfcGroup` asociados mediante `IfcRelAssignsToGroup`. |
| Edición de catálogo IFC | `src/projectSetup/ifcCatalogWrite.ts` | Elimina grupos marcados y relaciones y los recrea con nuevos `GlobalId`. Riesgo crítico para identidad y vínculos; sustituir mediante actualización preservadora. |
| Planos y referencias | `src/projectSetup/ifcPlans.ts` | Posición de plano en descripción de `IfcDocumentReference`; asociación a planta con `IfcRelAssociatesDocument`. Referencias pueden depender de nombre de archivo. |
| Archivo de planos en navegador | `src/newProject/underlay/planStore.ts` | IndexedDB y handles/copia local por proyecto (`IfcProject.GlobalId`); no sustituye historial portable multiordenador. |
| Acceso a archivos | `src/fileAccess.ts` | `showOpenFilePicker/showSaveFilePicker` y fallback; falta selección y exploración recursiva de directorios. |
| Vistas existentes | `src/projectSetup/StructureView.tsx`, `DocumentsView.tsx`, `DocumentationView.tsx`, `ExportView.tsx` | Reutilizar diseño; `ExportView` contiene acción provisional (registro en consola), no exportación oficial. |
| Hosting | `functions/api/resolve-maps-link.ts`, `vite.config.ts` | Ya existe función de Cloudflare Pages para resolver enlaces de mapas. |
| Stack | `package.json` | React 19, TypeScript 7, Vite 8, web-ifc, Three.js, pdfjs, dxf-parser, libredwg-web. |
| Guías del proyecto | `AGENTS.md`, `CLAUDE.md`, `02-DOCS/wiki/ftd/` | Seguir el proceso del repositorio: especificación aprobada, fases controladas, evidencia, pruebas y ramas/PR conforme al flujo vigente. |

**No asumir** que Cloudflare dispone ya de base de datos o de servicios persistentes: el usuario confirmó que la sección Bindings de Pages está vacía. **No crear recursos hasta la fase aprobada correspondiente.**

---

## 3. Modelo conceptual: entidades y reglas

### 3.1 Catálogo y alcance

- `CatalogDefinition`: conjunto versionado de clasificaciones y prestaciones HLSKG (fuente, edición, `catalogVersion`).
- `CatalogNode`: `catalogNodeId` **estable**, `parentCatalogNodeId`, `din276Code`, `label`, `kind = classification|service`, `sortOrder`, `active`. Códigos DIN repetidos **no** son claves únicas: solo identifican clasificación; varias prestaciones propias pueden pertenecer a una misma KG.
- `ProjectScopeSelection`: selección de un `catalogNodeId` en un proyecto, con autor, estado e historial. **No implica instanciar sistemas.**
- `classificationAssignment`: relación de una instalación/subsistema/componente con clasificación principal y adicionales. La **responsabilidad** no se infiere de KG.
- Validar y documentar la edición de DIN 276 utilizada (referencia propuesta: 2018-12); contrastar los textos/códigos licenciados y el catálogo interno. Completar la categoría gas sin renumerar indebidamente prestaciones existentes.

### 3.2 Instalaciones, subsistemas, componentes

- `Installation`: sistema real (p. ej., `TW-K-01 — Trinkwasser kalt`), con `id` inmutable, código visible editable, denominación, descripción, tipo de sistema, estado, clasificación, responsable, ubicaciones, revisiones y plantilla de origen.
- `Subsystem`: partición técnica de una instalación (p. ej., `TW-K-01.1 — Hausanschluss`), con `id`, padre, atributos y relaciones propios. Jerarquías internas adicionales **solo** con reglas explícitas; núcleo inicial garantiza instalación → subsistema → componente.
- `ComponentType`: especificación reutilizable (válvula DN/PN/material, bomba caudal/altura, tubería DN/material/aislamiento, etc.), con versión y propiedades definidas.
- `Component`: elemento planificado o instancia individual, ligado a exactamente un subsistema jerárquico **cuando sea aplicable**; puede comenzar como necesidad conceptual. Si se conocen 15 válvulas del mismo tipo pero no sus posiciones, admitir `plannedQuantity=15` como previsión sin inventar 15 instancias físicas.
- `GeometryBinding`: asociación opcional y versionada entre una entidad interna y un `GlobalId` de IFC y/o una representación geométrica. No asignar `GlobalId` IFC a una abstracción sin decidir su mapeo semántico.
- `TemplateDefinition` / `TemplateVersion`: estructura opcional propuesta para crear sistemas, subsistemas, componentes y parámetros. **Previsualizar** qué nodos se van a crear; no crear datos ficticios automáticamente. La instalación guarda el `templateVersionId` utilizado. Cambios futuros de plantilla se proponen como migración revisable.

**Invariantes:**

1. Un `entityId` no cambia por renombrar, reubicar, reclasificar, modificar parámetros o cambiar de subsistema.
2. No permitir ciclos, dos padres jerárquicos incompatibles ni referencias a entidades inexistentes.
3. Una instalación no se crea por marcar KG; desmarcar KG no elimina instalaciones: crea aviso de alcance incoherente.
4. Las relaciones transversales (servicios, dependencias, documentos, espacios) no se reducen a la jerarquía de navegación.
5. Las entidades archivadas siguen consultables para auditoría y recuperación.

### 3.3 Parámetros y requisitos

Cada `ParameterDefinition` describe: clave estable, etiqueta, descripción, tipo (`number|string|enum|boolean|date|reference`), unidad canónica, unidad mostrada, rango/valores permitidos, ámbito de familia, reglas de completitud y exportabilidad. Un valor `ParameterValue` incluye:

- `ownerEntityId`, `parameterDefinitionId`, valor normalizado y unidad, precisión y ámbito.
- `maturity = pending|estimated|calculated|verified`.
- `approvalStatus` independiente de `maturity`.
- `sourceRelations` (documento/revisión, cálculo, requisito o decisión), autor, fecha y versión de entidad.
- Diferencia explícita entre **sin dato**, **cero** y **no aplica**.

No asignar valores hidráulicos, presiones, temperaturas o DN por defecto sin confirmación del proyecto. Mantener conversiones de unidades deterministas y guardar qué unidad se utilizó en cada dato de entrada; tipos y unidades heredables de la familia, pero valores solo cuando la semántica lo permita.

Los `Requirement` tienen identificador propio, origen, criterio verificable, unidades, estado de cumplimiento, evidencias y relación con los parámetros y elementos que lo satisfacen.

### 3.4 Ubicación y responsabilidad

La estructura espacial (`IfcProject → IfcSite → IfcBuilding → IfcBuildingStorey → IfcSpace` cuando exista) permanece **separada** de DIN 276 y del árbol técnico. Una instalación puede servir varios edificios/plantas/espacios. Una instancia física tiene una ubicación principal cuando corresponda y puede atender zonas adicionales mediante relaciones de servicio.

Responsabilidades internas: `ProjectMembership`, `Assignment`, `RoleGrant`, `ApprovalAuthority` y `Delegation` con vigencia. Herencia proyecto → instalación → subsistema → componente con override explícito. **La herencia de responsable no concede por sí sola permisos administrativos.** Personas de empresas externas son metadatos del emisor documental, nunca usuarios autenticados del proyecto.

### 3.5 Esquema mínimo del grafo

`Entity`:

```json
{
  "id": "uuid-v7-or-uuid-v4",
  "projectId": "uuid",
  "kind": "installation|subsystem|component|componentType|requirement|space|document|decision|issue|...",
  "code": "TW-K-01",
  "title": "Trinkwasser kalt",
  "status": "draft",
  "version": 1,
  "createdAt": "ISO-8601-UTC",
  "updatedAt": "ISO-8601-UTC",
  "archivedAt": null
}
```

`Relation`:

```json
{
  "id": "uuid",
  "projectId": "uuid",
  "type": "part_of|classified_as|located_in|serves|depends_on|based_on|justifies|documented_by|coordinates_with|derived_from",
  "sourceId": "entity-or-revision-id",
  "targetId": "entity-or-revision-id",
  "targetVersionPin": "specific-version-when-required",
  "status": "active|superseded|archived",
  "validFromEventId": "uuid",
  "validToEventId": null,
  "provenance": {"reason": "...", "actorId": "uuid", "evidenceIds": []}
}
```

Las claves son ilustrativas; Claude Code deberá especificar tipos TypeScript, migraciones y restricciones formales antes de persistirlas. Identificadores con UUID/ULID de longitud fija; códigos legibles y números STEP **no** son claves de identidad.

### 3.6 Tipos controlados de relación

| Tipo | Ejemplo | Restricción |
|---|---|---|
| `part_of` | Componente → subsistema | Único padre jerárquico; grafo acíclico |
| `classified_as` | TW-K-01 → KG 412 | Catálogo/versionado; principal opcional según fase |
| `located_in` | Válvula → Technikraum EG | Ubicación espacial válida |
| `serves` | TW-K-01 → Gebäude A | Puede existir en múltiples ámbitos |
| `depends_on` | Bomba → alimentación | Evitar ciclos cuando semánticamente sean ilegales; tipo dirigido |
| `based_on` | TW-K-01 → A-101 Rev. 02 | **Revisión exacta**, no enlace a nombre actual |
| `justifies` | Cálculo Rev. 02 → caudal | Evidencia específica del parámetro/requisito |
| `documented_by` | Subsistema → esquema hidráulico | Representación/documentación diferenciada |
| `coordinates_with` | Tubería → estructura externa | Coordinación, **no** permiso de edición del origen |
| `derived_from` | Geometría arquitectónica creada → DWG Rev. 03 | Registra método, transformación, autor y fuente exacta |

Las relaciones tienen identidad, estado, periodo de validez, autor y cambios. Eliminar una entidad requiere comprobar y preservar relaciones históricas. Toda referencia externa apunta a un *documento y revisión* o, si es IFC, a un documento/revisión y una identidad de elemento estable/mapeada, nunca solo al nombre del archivo.

---

## 4. Gestión documental y revisiones externas

### 4.1 Objetos documentales distintos

- `ExternalOrganization`: Arquitectura, Statiker, Elektro, Laborplanung; datos de contacto y especialidad sin credenciales UniFC.
- `Delivery` (*entrega*): conjunto recibido en una fecha; emisor, canal, carpeta o fuente, actor interno que registra, identificador de recepción, documentos incluidos.
- `Document`: identidad lógica persistente (`documentId`, código emisor, título, disciplina, tipo, proyecto, edificio/plantas cuando se conozcan).
- `DocumentRevision`: `revisionId`, etiqueta declarada por el emisor, secuencia interna, fecha de emisión declarada, observada y aceptada, estado y relaciones documentales.
- `FileAsset`: archivo concreto (PDF/DXF/DWG/IFC/otros), bytes identificados por SHA-256 y tamaño; puede representar una revisión documental o una variante de formato. Archivos idénticos pueden compartir blob sin fusionar registros lógicos.
- `FileOccurrence`: aparición observada en una ruta/proveedor, nombre, fechas del sistema de archivos, `firstSeenAt` en UniFC, `lastSeenAt`, estado, vínculo al asset, token del adaptador cuando exista.
- `RevisionAcceptance` y `ImpactReview`: no confundir validar que un documento está íntegro con aprobar su uso técnico en HLSKG.

**Regla:** dos `A-101_Rev03.pdf` con contenido diferente no se fusionan automáticamente; un mismo SHA-256 en dos rutas no implica necesariamente identidad documental. Una revisión puede tener PDF y DWG si la equivalencia de emisión está confirmada.

### 4.2 Estados separados

**Ingesta técnica:** `discovered → copying → verified → registered` / `failed`, sin pérdidas silenciosas.

**Identificación:** `unmatched → proposed_match → identified` / `needs_clarification`.

**Revisión documental:** `received → pending_review → accepted_reference|rejected|deferred|superseded`.

**Impacto técnico por sistema:** `unknown → potentially_affected → under_review → no_impact|adaptation_required|resolved`.

Un archivo puede estar verificado y registrado, pero su revisión documental aún no aceptada; una revisión puede estar aceptada sin que todos los impactos en instalaciones estén cerrados. Las referencias aprobadas antiguas continúan disponibles y explícitamente ligadas a las entidades que dependen de ellas.

### 4.3 Detección de cambios

Comparar inventario anterior y actual por identidad del proveedor cuando esté disponible + hash de contenido + metadatos/ruta:

| Evento | Resultado esperado |
|---|---|
| Archivo nuevo | Registrar ocurrencia; archivar bytes; proponer documento/revisión o pedir identificación |
| Contenido distinto en la misma ruta | Nueva ocurrencia/revisión candidata; **no** sobrescribir histórico |
| Rename/move sin cambiar contenido | Actualizar ocurrencia; mantener documento lógico si hay evidencia suficiente |
| Carpeta creada/borrada/movida | Registrar evento y reconciliar descendientes de forma recursiva |
| Archivo ausente | Marcar ocurrencia como no disponible; conservar blob y vínculos históricos |
| Duplicado por bytes | Compartir blob, mantener identidad documental separada |
| Revisión declarada repetida con otro contenido | Bloquear autoasociación y solicitar revisión |
| Cambio durante copia | Esperar estabilidad, reintentar, verificar hash final y tamaño |

El escaneo al reabrir descubre estados observables, **no todas las modificaciones intermedias** que ocurrieron mientras el sistema estaba apagado. Alertar de esa limitación; un agente permanente o las APIs de proveedor pueden ofrecer mayor cobertura, nunca prometer el imposible.

### 4.4 Archivado automático verificable

Al incorporar formalmente una revisión:

1. Leer/copiar con *streaming* cuando sea necesario, bajo límites configurados, a ubicación privada temporal.
2. Calcular SHA-256 y tamaño, cerrar correctamente y volver a verificar los bytes persistidos.
3. Confirmar `FileAsset` y `DocumentRevision` de manera recuperable; promover a `verified/registered` solo tras verificación.
4. Registrar evento de archivo incorporado y conservar las rutas de origen como metadatos, nunca como única referencia.
5. Si falla, mostrar estado `failed/pending retry`; no marcar como archivado y no adoptar automáticamente esa revisión.

**Almacenamiento por contenido:** `.unifc/objects/sha256/aa/<hash>`; datos lógicos indexados por su ID de revisión. Cifrado y controles de acceso adecuados al almacenamiento escogido. No borrar automáticamente blobs usados por revisiones, aprobaciones, decisiones o entregas; la eliminación física exige política de retención aprobada, análisis de referencias y copia de seguridad. Almacenar **todos los archivos de revisiones formalmente incorporadas**, no cualquier archivo temporal encontrado por un escaneo.

### 4.5 Comparadores

Módulo de comparación con resultado `confidence/evidence/unsupported` y límites explícitos:

- PDF: conteo y tamaños de páginas, análisis visual/diferencias de render e información extraíble. Nunca afirmar desplazamiento estructural sin evidencia geométrica verificada.
- DXF: capas, entidades, atributos, transformaciones y geometría soportada.
- DWG: capacidades verificadas de la librería disponible; no prometer soporte universal ni cambios semánticos inequívocos.
- IFC: `GlobalId`, clases, propiedades, sistemas, ubicación y geometría disponible; cuando el origen regenere IDs, comparar heurísticamente y exigir confirmación antes de asumir equivalencias.

Primera entrega: **comparación de hash, identidad, metadatos y vínculos**. Comparadores semánticos especializados en fases posteriores.

### 4.6 Procedencia de geometría arquitectónica futura

`GeometryDerivation` guardará `sourceRevisionIds`, `sourceElementRefs` (si las hay), método (manual, DXF import, conversión, etc.), sistema de coordenadas, transformaciones y escala, autor, fecha, calidad y versión del objeto resultante. Cualquier revisión posterior de la fuente genera **alerta de validación**, no modifica geometría derivada sin intervención.

---

## 5. Historial, transacciones, snapshots y recuperación

### 5.1 Eventos de dominio

Toda operación relevante produce un `DomainEvent` estable y auditable:

```json
{
  "eventId": "uuid",
  "transactionId": "uuid",
  "projectId": "uuid",
  "actorId": "uuid-or-local-actor",
  "timestampUtc": "ISO-8601-UTC",
  "type": "parameter.changed",
  "target": {"entityId": "uuid", "propertyKey": "nominalDiameter"},
  "expectedVersion": 12,
  "resultVersion": 13,
  "before": {"value": 25, "unit": "mm"},
  "after": {"value": 32, "unit": "mm"},
  "reason": "Revisión hidráulica",
  "evidenceRevisionIds": ["uuid"],
  "schemaVersion": 1,
  "commandId": "idempotency-uuid"
}
```

Este JSON es contrato de referencia, no implementación literal. Los valores grandes se referencian mediante blobs; **no duplicar ficheros ni datos personales sensibles completos en cada evento**. El reloj local puede no ser confiable; en Hub registrar tiempo servidor y, si conviene, conservar tiempo declarado por cliente. Los actores locales tienen identidad estable a nivel de proyecto pero no garantizan autenticación corporativa.

### 5.2 Consistencia

- Una acción lógica con varias mutaciones es **una transacción**. Ejemplo: mover componente actualiza padre, validación, relaciones e historial como una unidad.
- `commandId` único para idempotencia: reintentar tras corte de red no ejecuta dos veces el cambio.
- Ningún evento confirmado queda sin una representación del estado coherente; si hay proyecciones asincrónicas, reconocer explícitamente su desfase y reconstruirlas.
- Las entidades mantienen `version`; las operaciones llevan `expectedVersion`. Rechazar operaciones conflictivas con respuesta que incluya estado actualizado y ruta de resolución.
- Reversión = evento compensatorio, no reescritura/borrado del pasado.
- Snapshot versionado + eventos posteriores permite reconstrucción y comparación de estados. Pruebas obligatorias de replay determinista.

### 5.3 Protocolo de guardado local

La API de archivos del navegador no promete por sí misma renombrados atómicos y *fsync* equivalentes a los de una base de datos. **No afirmar atomicidad de sistema de archivos inexistente.** Diseñar protocolo recuperable:

1. Crear `transactionId` y escribir blobs/segmentos temporales; calcular/verificar sus hashes.
2. Persistir registro de intención, segmento de eventos completo y snapshot opcional, con números de secuencia y checksums.
3. Confirmar un marcador de commit/versiones solo cuando se hayan verificado todas las partes.
4. Actualizar índice/manifiesto derivado; `history.jsonl` será **vista consolidada/exportable**, no el único punto de verdad para operaciones concurrentes.
5. En apertura, escanear transacciones incompletas y verificar checksums: recuperar estado confirmado anterior, reintentar o poner en cuarentena con mensaje claro.

En un navegador sin permisos persistentes, el proyecto **no** puede presentarse como guardado en carpeta automáticamente. Proponer exportación/importación o mecanismo local alternativo con límites explícitos. IndexedDB puede ser caché/cola; no es el único archivo de recuperación.

### 5.4 Integridad y auditoría

Cadena de hashes/eventos encadenados y snapshots verificables pueden señalar alteraciones accidentales. No prometer protección contra un administrador que controla el almacenamiento local: garantías antimanipulación fuertes exigen firmas, anclaje externo o infraestructura protegida. Distinguir integridad, recuperación y autenticidad.

### 5.5 Backups

El archivo histórico de documentos **no equivale** a copia de seguridad. Diseñar backup de `.unifc`, `Proyecto.ifc`, manifiestos y blobs con restauración probada; en modo colaborativo también BD, archivos R2/SMB y claves/configuraciones requeridas, con inventario y política de retención. Copia independiente de la ubicación productiva.

---

## 6. Revisión de impacto y aprobaciones

### 6.1 Niveles de evidencia

1. `content_changed` — diferencias verificadas en bytes o entidad.
2. `dependency_found` — relación dirigida a la revisión anterior.
3. `potential_impact` — regla o persona indica posible afección.
4. `confirmed_conflict` — evidencia técnica/regla validada o juicio responsable.

No saltar automáticamente del 1 o 2 al 4. Guardar reglas utilizadas, versión de regla, confianza, razón y referencias.

### 6.2 Criticidad

- **Ordinario:** edición autorizada, inmediata y registrada.
- **Técnicamente relevante:** cambia valor aprobado, requisito crítico, clasificación/ubicación con dependencia, composición de sistema, fuente externa aprobada, etc. Registro inmediato como propuesta de estado en evolución; la aprobación previa sigue anclada a su versión.
- **Publicación oficial:** requiere validación formal y autorización de coordinador para un snapshot específico.

Reglas configurables por familia de componente y proyecto, con sensibilidad a estado aprobado, relaciones e impacto. Un responsable autorizado puede escalar manualmente. No bloquear toda la colaboración por revisiones no resueltas; sí impedir publicación de un alcance con bloqueos sin resolver o exigir excepción explícita aprobada.

### 6.3 Responsabilidades

- `Designer`: modifica solo entidades autorizadas.
- `TechnicalApprover`: puede aprobar cambios de instalaciones/subsistemas/componentes de los que es responsable, según concesión válida.
- `PublicationCoordinator`: autoriza exportación oficial, sin sustituir la validación técnica necesaria.
- `ProjectOwner/Admin`: configura roles, sustituciones, políticas y cierres administrativos.
- `Viewer` interno: solo consulta.

**El rol y ámbito son explícitos y se verifican en backend**. Herencia de responsable admite sustituciones con vigencia y registro. Para proyectos individuales, autoaprobación marcada explícitamente (actor, motivo) cuando no haya segundo usuario; en colaborativos recomendar revisor distinto para operaciones críticas y entrega oficial.

### 6.4 Máquina de estados de revisión

`draft → submitted → in_review → approved|rejected|changes_requested`; las aprobaciones incluyen `approvedSnapshotVersion`, `approverId`, `scope`, evidencia y fecha. Un cambio posterior no borra la aprobación anterior, pero calcula su **vigencia** para el nuevo snapshot. Publicar una versión distinta exige nueva comprobación.

---

## 7. Exportación IFC oficial y protección de información interna

### 7.1 Concepto

`Proyecto.ifc` maestro e información de gestión son privados. `ReleaseCandidate` fija snapshot, alcance HLSKG, dependencias documentales, checklist y perfiles de exportación. Una vez aprobado, genera un **único archivo `.ifc` independiente** (p. ej., `Proyecto_HLSKG_Rev03.ifc`). El IFC exportado **no** es una copia literal de `Proyecto.ifc`.

### 7.2 Política de inclusión positiva (*allowlist*)

Solo incluir:

- Entidades espaciales, técnicas y geometría **que existan y estén autorizadas** para el alcance.
- Clasificaciones técnicas y propiedades específicamente aprobadas para intercambio.
- Identificadores IFC requeridos para coordinación, referencias técnicas aptas y relaciones estandarizadas necesarias.

**Excluir por defecto:** `.unifc`, historial/eventos/snapshots, roles, permisos, usuarios/contactos internos, comentarios de revisión, decisiones internas, rutas reales K:/Windows/Dropbox, hashes privados, nombres de servidores, documentos externos no autorizados, propiedades internas `unifc:*` y metadatos personales/`IfcOwnerHistory` no permitidos. Revisar también encabezados STEP, nombres de organización y demás metadatos embebidos: no basta eliminar `Pset_*`.

### 7.3 Flujo de publicación

1. Seleccionar snapshot y alcance exactos.
2. Revisar conflictos bloqueantes, aprobaciones técnicas y procedencia de referencias.
3. Previsualizar entidades y propiedades que serán exportadas.
4. Autorizar un `ReleaseCandidate` inmutable; evitar aprobación de un snapshot que cambie durante el proceso.
5. Exportar a archivo independiente, validar esquema IFC, relaciones e integridad.
6. Inspeccionar automáticamente contra lista de datos prohibidos y reglas de privacidad; si falla, no publicar.
7. Registrar `Release` interno con versión, autor, aprobador, fecha, hash SHA-256, inventario y destinatario cuando se documente; guardar copia histórica recuperable.
8. Permitir descargar/enviar únicamente el IFC aprobado; la operación de entrega también queda registrada si el sistema la conoce.

**Advertencia contractual:** un IFC descargado sigue siendo editable por el receptor en su propia copia. UniFC evita que se cambie el maestro, conserva hash/versiones y permite verificar si la copia coincide. Una futura opción de visualización web sin descarga es **otro producto** y no da acceso al entorno interno.

### 7.4 Caso sin geometría

Si el snapshot contiene solo información y ninguna geometría, no anunciarlo como modelo 3D completo; la UI debe indicar el contenido efectivo y la política de entrega deberá determinar si ese IFC es aceptable. El usuario decide según el destino; no generar componentes físicos ficticios.

---

## 8. Persistencia portable del proyecto

### 8.1 Estructura física propuesta

```text
<ubicacion-elegida>/
└── unifc/
    ├── Proyecto.ifc
    ├── ArchivosExternos/
    │   ├── Arquitectura/
    │   ├── Statiker/
    │   ├── Elektro/
    │   ├── Laborplanung/
    │   └── [otras-disciplinas-configurables]/
    ├── Exportaciones/                 # solo salidas explícitamente publicadas
    └── .unifc/                        # privado; nunca en la entrega externa
        ├── manifest.json              # índice del estado confirmado, esquema y capacidades
        ├── transactions/               # commits/verificación/recuperación
        ├── events/                     # segmentos inmutables, numerados y verificables
        ├── snapshots/                  # estados reconstruibles
        ├── revisions/                  # revisiones IFC y artefactos de recuperación
        ├── objects/sha256/             # blobs documentales verificados
        ├── indexes/                    # índices derivados reconstruibles
        └── history.jsonl               # historial consolidado/exportable
```

Los nombres de carpetas visibles pueden configurarse/migrarse, pero las claves documentales internas no dependen de ellos. Mantener el hábito del usuario de guardar el proyecto donde quiera y de conservar el nombre `Proyecto.ifc` en la primera versión, salvo convención ulterior explícita.

### 8.2 Contratos de almacenamiento

```text
ProjectRepository   getState / transact / snapshots / exportPortable / importPortable
BlobStore           putVerified / getByHash / verify / markReferenced
FolderSource        authorize / enumerateRecursive / observeChanges / read / capabilities
SyncTransport       submitCommands / subscribeEvents / reconcile / connectivity
IfcAdapter          import / project / validate / exportAllowedSnapshot
```

Estos contratos deben tener versión y pruebas reutilizables para diferentes backends; el dominio no debe importar API de Cloudflare, IndexedDB o SMB directamente.

### 8.3 Almacenamiento por modo

- **Individual:** carpeta autorizada y `.unifc` portátil; sin cuenta obligatoria. Indicar con claridad los límites de cada navegador. Proyecto sin red sigue disponible si los recursos web están en caché/PWA o ya cargados; garantizar apertura offline desde una URL **exige implementar y probar una estrategia PWA**, no confundirla con ausencia de servidor para los datos.
- **Colaborativo:** Hub es autoridad de estado/operaciones/roles. La carpeta y `Proyecto.ifc` son materializaciones/versiones coherentes, no destino simultáneo de múltiples escritores. Los archivos externos pueden seguir en SMB u otros proveedores, con histórico privado recuperable.
- **Copia independiente:** conserva procedencia (`sourceProjectId`, `sourceVersion`), genera identidad propia de colaboración y no altera el proyecto origen. Revisar política de `IfcProject.GlobalId` para distinguir una bifurcación de la misma obra de un proyecto verdaderamente nuevo: conservar referencias IFC según caso y añadir `branchId` interno inequívoco.

---

## 9. UniFC Hub en Cloudflare: arquitectura candidata

### 9.1 Situación confirmada

- Sitio `unifc.bimnodes.app`, alias `unifc.pages.dev`, desplegado en **Cloudflare Pages** desde GitHub.
- Existe `functions/api/resolve-maps-link.ts` como primera Pages Function.
- No hay bindings D1, R2, KV o Durable Objects configurados en la pantalla examinada por el usuario.
- No se ha inspeccionado ni modificado el contenido privado de la cuenta Cloudflare; **no asumir recursos activos**.

### 9.2 Propuesta para un prototipo (sujeta a prueba de arquitectura)

```text
Navegadores / móviles
        |
   Cloudflare Pages (React/Vite actual)
        |
API privada mediante Pages Functions / Worker de aplicación
        |
      Dominio + autorización + validación de comandos
        |
  +-----------+-------------------+------------------+
  | D1/BD SQL | Durable Objects   | R2/Blob adapter  |
  | metadatos | sesiones/push     | archivos privados|
  | y eventos | y coordinación    | versionados      |
  +-----------+-------------------+------------------+
        |
 Storage Agent corporativo (conexión saliente autenticada)
        |
 SMB (ruta UNC del recurso conocido como K:)
```

**Nota de implementación:** Pages puede usar bindings con servicios Cloudflare; si se utiliza Durable Objects, sus clases y migraciones deben desplegarse con un Worker correspondiente y conectarse mediante binding; no suponer que basta crear una carpeta en Pages. Conservar posibilidad de sustituir BD y transporte por una instalación propia (p. ej., PostgreSQL y WebSockets en un servidor corporativo).

### 9.3 Decisión de consistencia que Claude Code debe demostrar

Un Hub necesita una **autoridad única por transacción/proyecto**. El prototipo deberá demostrar con tests multiusuario que:

1. Dos operaciones con igual `expectedVersion` sobre el mismo campo no se aceptan ambas sin resolver la incompatibilidad.
2. La inserción de un comando, sus eventos, la nueva versión y el registro de idempotencia se confirma consistentemente.
3. Si el push WebSocket falla, un cliente que se reconecta puede reconstruir exactamente lo confirmado desde la BD/eventos mediante `lastSeenVersion`.
4. Si una subida a R2 se completa pero la transacción de metadatos falla, el blob temporal se reconcilia o limpia sin publicar una revisión incompleta.

Un Durable Object puede serializar mensajes por proyecto y difundir eventos, pero **no sustituye por sí solo** la necesidad de un protocolo consistente entre estado, BD y blobs. Evaluar D1 frente a SQLite respaldado por Durable Objects y una alternativa PostgreSQL bajo criterios de atomicidad, límites, coste, acceso y exportabilidad. No confirmar D1 para datos BIM críticos sin una prueba de carga y consistencia.

### 9.4 Identidad y seguridad

- Proyectos individuales: sin registro ni autenticación obligatoria.
- Proyectos colaborativos: autenticación interna; proveedor OIDC corporativo o mecanismo equivalente a seleccionar según infraestructura de empresa; sesiones seguras, MFA cuando sea posible.
- RBAC + control por alcance (proyecto/instalación/subsistema/operación); autorización en cada comando y consulta; aislamiento fuerte entre proyectos.
- Roles externos de Arquitectura/Statiker/Elektro/Laborplanung **no existen** como usuarios de acceso.
- API por HTTPS; WebSockets autenticados; claves, tokens y credenciales nunca en JavaScript cliente ni GitHub. R2 privado, URLs temporales cuando proceda; subida/descarga autorizadas.
- Planificar políticas de retención, copias de seguridad, restauración, derecho de acceso y privacidad. Revisar residencia efectiva de datos/contratos antes de usar recursos cloud para documentos empresariales; R2 tiene opciones de jurisdicción, pero no asumir que toda la arquitectura del Hub es EU-only por usar una opción en el bucket.

### 9.5 Tiempo real y desconexión

- El cliente presenta estado `local`, `pending`, `accepted`, `conflict`, `rejected`, `offline` en contextos adecuados.
- Cambios de otros usuarios llegan por suscripción y se aplican por secuencia, reconsultando huecos perdidos.
- Operaciones pendientes offline se guardan durablemente en el dispositivo y se validan al volver la conexión; **no cuentan como confirmadas** antes de que el Hub las acepte.
- Nunca autorizar una publicación oficial estando desconectado del proyecto colaborativo.

---

## 10. Adaptador corporativo para K:/SMB

### 10.1 Topología

El agente se ejecuta en un equipo/servidor autorizado con acceso a la ruta **UNC real** (`\\servidor\recurso\...`), en lugar de depender de la letra de unidad K:, que puede no existir para servicios Windows. Realiza **conexiones salientes autenticadas** al Hub; no abrir SMB directamente a Internet.

### 10.2 Comportamiento

- Scope estricto de raíces y carpetas autorizadas; excluir `.unifc`, exportaciones y temporales para evitar bucles.
- Observación de cambios + escaneo/reconciliación periódico; registrar `scanId`, continuidad, cursores, fallos, pausas y último éxito.
- Esperar estabilidad de archivo (tamaño/mtime y lectura verificable), reintentos y rehash; evitar ingesta de archivos parcialmente copiados.
- Identificar cambios en carpetas y descendientes, renombres y movimientos sin prometer certeza cuando falten datos del filesystem.
- Cola local durable de eventos no enviados; idempotencia, backpressure y límites de transferencia; reinicio seguro.
- Modo recepción de archivos de terceros **por mecanismos ya existentes** (correo/carpeta/transferencia), sin autenticar externos en UniFC.
- Agente con credenciales mínimas y monitorización; preferir lectura para raíces externas, escritura solo donde sea expresamente necesaria.

### 10.3 Alternativas

Futuros adaptadores de OneDrive, Dropbox y Google Drive utilizarán APIs oficiales, cambios y cuotas específicas, con las mismas garantías de identidad de `FileOccurrence`. Copiar una carpeta con un sincronizador no constituye por sí solo un protocolo de colaboración BIM.

---

## 11. Interoperabilidad IFC4 y conservación de identidades

### 11.1 Proyección IFC

| UniFC | IFC4 propuesta | Regla |
|---|---|---|
| Espacios/plantas/edificios | `IfcProject`, `IfcSite`, `IfcBuilding`, `IfcBuildingStorey`, `IfcSpace` cuando exista | Preservar estructura y `GlobalId` en actualizaciones |
| DIN 276 / KG | `IfcClassification`, `IfcClassificationReference`, `IfcRelAssociatesClassification` | Distinto de jerarquía de sistemas y navegación |
| Instalación | `IfcDistributionSystem` cuando semánticamente encaje | No crear geometría obligatoria |
| Subsistema técnico | `IfcDistributionSystem` / agregación IFC permitida | Validar `IfcRelAggregates` contra IFC4 específico |
| Componentes físicos | `IfcValve`, `IfcPipeSegment`, `IfcPump`, etc. según clase real | Evitar tipos IFC falsos para necesidades abstractas |
| Agrupar componentes al sistema | `IfcRelAssignsToGroup` | Mantener asignación válida y sin duplicidades incoherentes |
| Servicio a estructura espacial | `IfcRelServicesBuildings` donde corresponda | No equivale a estar físicamente contenido |
| Contención espacial de elementos | `IfcRelContainedInSpatialStructure` | Distinguir ubicación de área servida |
| Tipo reusable | `IfcTypeObject` correspondiente y `IfcRelDefinesByType` | No duplicar especificaciones a ciegas |
| Documentación compartible | `IfcDocumentInformation`, `IfcDocumentReference`, `IfcRelAssociatesDocument` | Seleccionar solo referencias permitidas al exportar |

**No utilizar `IfcDistributionCircuit` como sinónimo universal de subsistema.** Su semántica es más específica. La navegación KG existente en `IfcGroup` se migrará con puente de compatibilidad sin perder información.

### 11.2 Correspondencia de identidades

Tabla `IfcIdentityMapping(projectId, entityId, modelId, ifcGlobalId, ifcClass, mappingVersion, status)`; estable para el mismo objeto/versión semántica. Nunca usar el número STEP `#123` como identidad persistente: solo sirve dentro del archivo concreto. No regenerar `GlobalId` si el elemento permanece. Los IFC de arquitectura/otras empresas son referencias externas, de solo lectura desde UniFC, con IDs pertenecientes al emisor.

### 11.3 Reglas de round-trip

- Abrir → editar → guardar → reabrir preserva `IfcProject.GlobalId` y de entidades no eliminadas, plantas, posiciones de planos, catálogo y referencias existentes.
- Los IFC viejos sin `.unifc` se abren; el nuevo índice se crea mediante migración consentida y reversible.
- El writer no debe borrar asociaciones IFC ajenas por regex genérica ni alterar partes desconocidas del archivo.
- Para refactor, preferir parser/modelo estructurado con pruebas; manipulación textual STEP actual se encapsula como adaptador legado, nunca fuente de verdad colaborativa.
- Validación por librería IFC y pruebas de interoperabilidad con al menos otra herramienta IFC, cuando se alcance exportación oficial.

---

## 12. Migración desde la aplicación existente

**Restricción:** no destruir archivos antiguos ni cambiar los flujos que el usuario ya ha probado.

### M-01 — Inventario y backup

- Identificar versión IFC4, `IfcProject.GlobalId`, grupos HLSK, referencias, documentos, geometría y propiedades.
- Crear backup recuperable del IFC original y registrar huella, versión y fecha de migración.
- Diagnosticar archivos faltantes o planes relink necesarios; no aceptar silenciosamente pérdida de planos.

### M-02 — Estabilizar catálogo

- Introducir catálogo versionado con `catalogNodeId` estable y `legacyPathId` para correspondencia con IDs basados en posición.
- Resolver duplicaciones de códigos de subgrupos **por identidad de prestación**, no mediante renumeración a ciegas.
- Incluir gas explícitamente tras revisión de la clasificación.
- Sustituir `ifcCatalogWrite.ts` de recreación completa por sincronización incremental que preserve IDs y relaciones. Evitar regex que borren accidentalmente asociaciones ajenas.

### M-03 — Documentos existentes

- Importar las referencias `IfcDocumentReference` y asociaciones de planta a registro documental.
- Vincular `planStore` por `IfcProject.GlobalId` y document IDs nuevos; cuando el archivo no esté disponible, ofrecer relink conservando escala, página y offset.
- Distinguir referencias sin contenido histórico recuperable de revisiones nuevas verificadas; no inventar documentos que el archivo IFC no contiene.

### M-04 — Modelo técnico

- No transformar las hojas seleccionadas del catálogo en instalaciones automáticas. Crear el modelo de datos vacío y permitir plantillas bajo acción explícita.
- Establecer mapeos IFC solo para instalaciones/componentes concretos existentes o creados.

### M-05 — Formato portable

- Generar `.unifc` junto al IFC y snapshots/referencias, sin tocar el flujo externo de edición hasta verificar round-trip y recuperación.
- Cada migración es versionada, idempotente y verificable; test sobre fixtures reales/anónimos; si falla, conservar proyecto original, mostrar diagnóstico y permitir cancelar.

---

## 13. Interfaz y experiencia de uso

**No rediseñar UniFC.** Conservar tipografía, colores, componentes React, comportamiento de paneles, árbol espacial, visor, planos y recorrido actual. Añadir secciones en los puntos naturales:

- `Struktur`: vista espacial y KG ya existentes; nueva pestaña/área **Anlagensysteme** con jerarquía de instalación, subsistemas y componentes. No mezclar un único árbol de ubicación, coste y sistema.
- Ficha de instalación/subsistema/componente: identidad, parámetros de familia, ubicaciones, relaciones, referencias, decisiones y revisiones; creación progresiva con pocos campos obligatorios.
- `Dokumente`/`Dokumentation`: registro de documentos, entregas, versiones verificadas, archivos físicos y enlaces a sistemas.
- `Prüfungen & Freigaben`: cola de revisión de impactos, responsables, evidencia, resoluciones y decisiones.
- `Export`: perfiles de publicación, inventario visible, aprobaciones y descarga de IFC independiente.
- Indicadores claros: **sin guardar**, **guardando**, **guardado y verificado**, **sincronización pendiente**, **en conflicto**, **aprobado**. No confundir persistencia local con aceptación por Hub.
- Notificaciones de cambios de archivos con opciones revisar, posponer, descartar justificadamente y abrir dependencias; agrupar avisos para evitar ruido.
- Accesibilidad por teclado, lectura de pantalla y respuesta adaptable; móviles con prioridad de consulta y operaciones soportadas por Hub, no prometer edición 3D plena en teléfono.

Todos los textos nuevos deberían integrarse en la solución actual de traducciones DE/EN/ES. Las maquetas son orientación de comportamiento, no licencia para sustituir la identidad visual existente.

---

## 14. Plan de implementación: incrementos aprobables

Cada fase requiere **FTD/ASDD o equivalente del repositorio, spec de fase, plan, tests, evidencia y aprobación**. No saltar de fase porque los pasos anteriores «parezcan» terminados.

| Fase | Resultado entregable | Dependencia / criterio de salida |
|---|---|---|
| **P0. Diseño técnico y prueba de riesgos** | Contratos de dominio, ADRs de persistencia local y Hub, inventario de migración, fixture IFC, pruebas de concepto de API de carpetas y export IFC | Riesgos resueltos, propuesta aprobada. **Sin cloud prod.** |
| **P1. Proyecto portable + migración** | Carpeta `unifc`, `.unifc`, manifest, operaciones locales recuperables, migración sin pérdida, archivo IFC conservado | Guardar, reabrir, cortar proceso y recuperar; no perder planes/catálogo |
| **P2. Núcleo HLSKG** | Catalog IDs estables, gas, alcance separado, instalación → subsistema → componente, familias, parámetros y plantillas | Round-trip; IDs persistentes; no instalaciones ficticias |
| **P3. Grafo y eventos** | Relaciones tipadas, requisitos, decisiones, historial por propiedad, replay/snapshots, vista de dependencias | Reordenar, revertir, versionar sin perder vínculos |
| **P4. Registro documental local** | Entregas, documentos/revisiones/archivos, SHA-256, archivo histórico, escaneo recursivo, relink, detección, revisión de impacto de nivel 1–3 | Archivo recuperable aun borrado en origen; cambios externos no sustituyen referencias |
| **P5. Aprobaciones y exportación** | Responsables, reglas de criticidad, `ReleaseCandidate`, export IFC de allowlist, validación de privacidad y hash | Exportación sin gestión/historial y sin alterar maestro |
| **P6. Hub colaborativo** | Auth/roles internos, BD/eventos transaccionales, permisos, sync, control optimista, conflictos, tiempo real, copia individual | Test de dos usuarios y desconexión; no pérdida, no doble commit |
| **P7. Integración K:/SMB** | Agente con reconcilación, copias verificadas, subida segura, gestión de reintentos | Pruebas reales de renombre/movimiento/carpeta y corte de red |
| **P8. Extensiones** | Comparadores IFC/DXF/PDF/DWG más profundos, proveedores adicionales, herramientas 3D derivadas, móviles ampliados, BCF | Priorización posterior y spec propia |

**Se permite reordenar fases P4/P5/P6** por pruebas de uso reales, pero no desarrollar P6 sin las garantías de P1/P3 ni el modelo de autoridad por proyecto. Para activar colaboración con archivos locales K: en el primer piloto corporativo se requerirá P7.

### Entregable mínimo útil previo a Hub

Crear un proyecto local, escoger catálogo KG, crear `TW-K-01` desde plantilla, añadir `TW-K-01.1` y componente planificado, registrar propiedades/requisitos, relacionarlo con una revisión PDF, archivarla, guardar/reabrir el proyecto y consultar historial. Eso ya debe ser producto funcional, no mockup.

---

## 15. Criterios de aceptación obligatorios

### A. Regresión y migración

- **AC-01** Un proyecto existente con IFC4, planos recolocados y catálogo HLSK se abre y vuelve a guardarse sin perder `IfcProject.GlobalId`, posición de planos, fuentes y niveles.
- **AC-02** Editar una selección KG ya persistida no regenera los `GlobalId` de nodos que continúan existiendo.
- **AC-03** Migración repetida dos veces sobre el mismo proyecto produce estado equivalente y no duplica entidades/relaciones.
- **AC-04** Una migración interrumpida deja recuperable el IFC original y permite reintentar.

### B. Jerarquía y parámetros

- **AC-05** Marcar KG 412 no crea instalaciones. Crear una desde plantilla añade solo los nodos confirmados por el usuario.
- **AC-06** `TW-K-01` → `TW-K-01.1` → válvula puede existir sin geometría; cambiar código visible no cambia identidad.
- **AC-07** Reasignar componente a otro subsistema conserva parámetros, relaciones, historial e ID y rechaza ciclos.
- **AC-08** Plantilla v1.1 no modifica automáticamente instalaciones creadas con v1.0.
- **AC-09** Un parámetro diferencia pendiente, cero y no aplica; guarda unidades/fuente y valida valores sin asignar cifras ficticias.

### C. Relaciones y trazabilidad

- **AC-10** `TW-K-01` depende de A-101 Rev. 02; al recibir Rev. 03 la referencia sigue apuntando a Rev. 02 y se abre revisión de impacto potencial.
- **AC-11** Editar DN 25 → 32 conserva antes/después, autor, motivo, evidencia y versión exacta.
- **AC-12** Revertir produce un nuevo evento. Reproducir eventos desde snapshot genera el mismo estado e índices.
- **AC-13** Interrupción del guardado no deja un proyecto falsamente marcado como confirmado ni historial huérfano sin mecanismo de recuperación.

### D. Documentos y carpetas

- **AC-14** Incorporar PDF/IFC/DWG/DXF como revisión conserva bytes verificables por SHA-256; si se borra la fuente, la copia se puede recuperar.
- **AC-15** Archivos de igual hash en rutas distintas no se interpretan automáticamente como el mismo documento lógico; mismo código/revisión con distinto hash pide revisión.
- **AC-16** Renombrar/mover carpeta con subcarpetas mantiene vínculos cuando existe evidencia; registra los cambios y marca incertidumbres.
- **AC-17** Fallar una copia parcial deja revisión `failed/pending`, no `archived`; reintento idempotente.
- **AC-18** Escaneo posterior a periodo offline informa de diferencia observable sin afirmar conocimiento de versiones intermedias.

### E. Aprobaciones y publicación

- **AC-19** Cambio ordinario autorizado queda registrado sin aprobación. Cambio relevante de información aprobada necesita responsable técnico.
- **AC-20** Aprobación de Rev. 10 no equivale a aprobación de Rev. 11; publicar esta última requiere validación propia.
- **AC-21** Solo coordinador autorizado puede aprobar publicación; usuario externo no tiene credenciales ni rutas de acceso.
- **AC-22** IFC publicado contiene únicamente entidades/propiedades permitidas y no contiene `.unifc`, contactos internos, historial, credenciales, rutas K: ni metadatos ocultos prohibidos. Archivo validado en lector IFC independiente.
- **AC-23** Una entrega oficial conserva hash y snapshot; su IFC no reemplaza el maestro y la copia externa modificada ya no coincide con el hash.

### F. Colaboración, K: y seguridad

- **AC-24** Dos usuarios que cambian campos incompatibles al mismo tiempo no pierden datos; resolución de conflicto explícita.
- **AC-25** Reintento de comando con igual `commandId` no produce operación duplicada.
- **AC-26** Cliente que pierde WebSocket y vuelve recupera todos los eventos faltantes en orden.
- **AC-27** Cambio sin conexión aparece como pendiente y no aprobado en Hub; reconciliación conserva conflictos.
- **AC-28** Un usuario sin permiso recibe denegación en backend aunque manipule la petición o el cliente React.
- **AC-29** El agente K: observa cambios y reconcilia tras una pausa; carpetas nuevas, eliminación, renombre y archivos parcialmente copiados quedan trazados correctamente.
- **AC-30** Copia individual desde Hub conserva revisión origen y no permite modificar el proyecto compartido; cierre global requiere autorización y resolución de operaciones pendientes.

### G. UI y calidad

- **AC-31** Visor IFC, PDF snap/reescala, DWG/DXF, árbol espacial, selector de catálogo y guardado actual siguen funcionando.
- **AC-32** UI existente conserva estilo, navegabilidad y traducciones; estados de guardado/revisión/concurrencia son comprensibles.
- **AC-33** Ejecutar y aprobar `npx tsc -b`, `npm run lint`, `npm test`, `npm run build` y las pruebas E2E pertinentes de `scripts/e2e/` en navegadores soportados.

### Matriz de pruebas propuesta

- Windows + Edge/Chrome con carpeta local; Windows + recurso SMB K: o UNC.
- macOS + Chrome/Edge para capacidad equivalente, y Safari para fallback honesto.
- Navegador móvil/tableta con Hub para ver/editar acciones admitidas; no dependencia de rutas locales.
- Archivo IFC pequeño sin geometría, IFC mediano y grande, PDF multipágina, DXF/DWG soportados y archivos con nombres repetidos.
- Cortes intencionales durante copia, hash, commit, recepción WebSocket, sincronización y generación IFC.
- Fixture legado con catálogo 411/412 repetido, planos y personas; test de no divulgación de contactos en IFC publicado.

---

## 16. Riesgos y decisiones técnicas por validar antes de codificar cada módulo

| Riesgo / incertidumbre | Comprobación requerida | Política provisional |
|---|---|---|
| Browser FS API incompleta en algunos dispositivos | Spike con permisos, recursión, reconexión y guardado | Fallback explícito, no prometer carpeta persistente |
| Escrituras grandes/atómicas sin proceso nativo | Spike de journal + fallos + recuperación | Confirmación solo tras verificación durable |
| Costes, límites y transacciones de Cloudflare | PoC D1/DO/R2, métricas de proyecto real, precios, residencia | Proveedores detrás de interfaces; sin recursos productivos aún |
| IFC4 writer textual heredado | Fixtures y validadores IFC; prueba de IDs y relaciones | Encapsular parser/serializer; no regex destructivas |
| Clasificación DIN 276, texto/código/licencia | Confirmar edición fuente y correspondencia de catálogo | No «corregir» la norma por intuición; ids estables propios |
| Distinción componente-tipo-instancia | Validar casos HLSKG y cantidad estimada | Modelo separado de `ComponentType` e instancias |
| Mapeo documental PDF/DWG/IFC entregados juntos | Validación por emisor/metadatos/usuario | No agrupar por coincidencia de nombre solamente |
| Dependencias profundas en proyectos grandes | Benchmark de consultas/grafo, índices y paginación | No cargar universo completo en memoria React |
| Sincronía BD + R2 + K: | Tests de confirmación/cuarentena/compensación | Estado de ingesta por etapas, no transacción falsa entre proveedores |
| Posible información interna incrustada en IFC | Inventario negativo/positivo de entidades y metadatos | Exportador basado en allowlist + test de fuga |
| Datos de empresa alojados en cloud | Revisión de política interna, localización, acceso, GDPR | No migrar archivos sensibles sin autorización de negocio |
| Backup/auditoría/retención | Política operativa y restauración ensayada | Histórico + backup independiente |

**No se requiere respuesta del usuario ahora para cada riesgo**: son decisiones de ingeniería que deben resolverse con pruebas y propuestas documentadas; escalar solo las que cambien un requisito de negocio acordado.

---

## 17. Instrucciones operativas para Claude Code

1. **Leer antes de tocar** `AGENTS.md`, `CLAUDE.md`, `.rsc.json`, la documentación actual pertinente y los archivos listados en §2. Confirmar rama y estado del repositorio.
2. Esta spec no equivale a orden de ejecución. Tras aprobación del usuario, redactar **plan técnico de P0** con interfaces, ADR, diseño de migración, dependencias y criterio de salida. Pedir autorización antes de modificar código y respetar el flujo de rama/PR establecido para el repositorio.
3. Desarrollar una fase a la vez. Usar PR pequeños, pruebas y evidencia verificable; no mezclar refactor de visor, UI general y backend en un mismo lote.
4. Antes de cada cambio, identificar efecto sobre `IfcProject.GlobalId`, IDs del catálogo, referencias de planos, historial y exportación. Proponer migración antes de romper contratos.
5. **No crear servicios Cloudflare automáticamente** ni solicitar credenciales en código. Preparar primero configuración declarativa reproducible y un entorno de prueba aprobado.
6. No introducir usuarios externos. No rediseñar la UI. No implementar cálculos/3D fuera de alcance. No almacenar únicamente en IndexedDB la versión oficial portable.
7. Acompañar cada fase de: resumen de cambios, diffs relevantes, tests ejecutados, capturas si afecta UI, cómo recuperar/retroceder, pendientes y riesgos abiertos.
8. Si la librería IFC no soporta un mapeo estándar de manera fiable, **no fabricar semántica IFC incorrecta**. Guardar entidad en dominio interno, documentar limitación y proponer método compatible.
9. Mantener la aplicación desplegada funcional; las migraciones y nuevas APIs se habilitan tras pruebas y, si procede, *feature flags* con rollback.
10. Actualizar esta spec únicamente mediante revisión explícita: `v0.x` para correcciones y ADR para decisiones que cambien la arquitectura.

---

## 18. Fuentes normativas y técnicas (consulta, no implican certificación)

- buildingSMART, IFC4 `IfcDistributionSystem`: <https://standards.buildingsmart.org/IFC/RELEASE/IFC4/FINAL/HTML/schema/ifcsharedbldgserviceelements/lexical/ifcdistributionsystem.htm>
- buildingSMART, IFC4 asignaciones a grupos: <https://standards.buildingsmart.org/IFC/RELEASE/IFC4/ADD2/HTML/schema/templates/group-assignment.htm>
- buildingSMART, IFC4 `IfcRelAssociatesDocument`: <https://standards.buildingsmart.org/IFC/RELEASE/IFC4/FINAL/HTML/schema/ifckernel/lexical/ifcrelassociatesdocument.htm>
- MDN, selección de directorios en navegador: <https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker>
- Cloudflare Pages, Functions bindings: <https://developers.cloudflare.com/pages/functions/bindings/>
- Cloudflare Durable Objects, WebSockets: <https://developers.cloudflare.com/durable-objects/best-practices/websockets/>
- Cloudflare D1, límites actuales: <https://developers.cloudflare.com/d1/platform/limits/>
- Cloudflare R2, residencia de datos: <https://developers.cloudflare.com/r2/reference/data-location/>
- Documentación y código actuales en `bimnodes/unifc`, particularmente `02-DOCS/wiki/ftd/`, `src/newProject/`, `src/projectSetup/` y `functions/api/`.

**Referencia metodológica:** principios de gestión de información de ISO 19650 para identidad de contenedores, revisión, estado y autorización. Su cumplimiento formal requiere un análisis independiente; esta especificación no declara certificación ISO.

---

## 19. Resumen de aprobación y primer paso

**La arquitectura de esta versión v0.1 fue aprobada por el usuario el 18/11/2026.** Permanecen como propuestas técnicas sujetas a P0: contratos exactos, proveedor SQL definitivo, protocolo detallado de commit local, arquitectura de Workers/D1/Durable Objects, reglas completas de mapeo IFC y política de retención/residencia.

**Primer entregable a autorizar:** **P0 — Diseño técnico y pruebas de riesgos**, sin cambios de infraestructura productiva. Debe entregar una ADR de persistencia, un contrato de entidades/eventos, una estrategia de migración del catálogo/planos y un plan de pruebas. Solo tras su revisión comenzar P1.

**Prohibición de interpretación:** «Spec creada» **no significa** «implementación aprobada» ni «despliegue Cloudflare autorizado».