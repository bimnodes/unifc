# UniFC — P0: informe de ejecución técnica y decisiones provisionales

**Fecha de referencia:** 18/11/2026  
**Estado:** P0 **ejecutado parcialmente**, **no cerrado**. No se autoriza P1 por este informe.  
**Autorización:** el usuario aprobó ejecutar P0 con pruebas aisladas, datos sintéticos y sin afectar producción.  
**Arquitectura de referencia:** `UniFC_Spec_Maestra_v0.1_APROBADA.md`  
**Plan de fase:** `UniFC_P0_Plan_Tecnico_v0.1.md`  
**Código de pruebas:** carpeta `laboratorio/` incorporada en la rama `docs/p0-cierre-integracion`.

> Este informe distingue **lectura de código real**, **prueba reproducida de algoritmo**, **prototipos sintéticos** y **pruebas todavía no ejecutadas**. No atribuye al repositorio resultados obtenidos únicamente en un prototipo independiente.

## 1. Resumen ejecutivo

**Resultado:** se han reducido los riesgos de diseño y probado mecanismos independientes de recuperación, registro de documentos, control de versiones concurrentes y esquema de datos. El prototipo pasó **22/22 pruebas unitarias**. Una reproducción textual de `ifcCatalogWrite.ts` confirmó que la actualización de un catálogo sin cambios puede generar GUID nuevos y eliminar una relación externa.

**P0 no está terminado** porque aún no se ejecutaron: regresión sobre un checkout real del repositorio privado, lectura/escritura IFC4 con validador externo, prueba completa de las API del navegador en entornos permitidos, experimento Cloudflare aislado D1/Durable Objects/R2, ni ensayo real SMB/K: sobre una ruta corporativa de laboratorio. Ninguna prueba de estos puntos debe darse por superada sin evidencia nueva.

**Recomendación provisional:** mantener el dominio y sus eventos como núcleo independiente del proveedor, usar un protocolo de commit con blobs/snapshots inmutables y considerar **un Durable Object SQLite por proyecto** como candidato a autoridad única del Hub Cloudflare. La selección definitiva depende de las pruebas pendientes. Evitar la escritura simultánea de eventos oficiales en dos bases de datos distintas sin reconciliación.

## 2. Evidencia de lectura del proyecto

Repositorios inspeccionados mediante GitHub conectado; no se obtuvo un checkout local completo. Al comprobar `main`, HEAD fue:

- `e03e285b9c8e8508b30c04f0109480732984ab94` — merge del PR #76 (18/11/2026).
- Repositorio privado `bimnodes/unifc`.
- Proyecto web React 19 / TypeScript / Vite 8, con `web-ifc`, PDF.js, analizador DXF y soporte DWG según `package.json`.
- `functions/api/resolve-maps-link.ts`: función de Cloudflare Pages ya presente.
- `src/newProject/generateProjectIfc.ts`: IFC4 espacial con referencias documentales y catálogo; no genera nuevas geometrías.
- `src/newProject/catalog/hlsk.ts`: IDs jerárquicos dependientes del orden. Hay categorías con códigos repetidos (`411`, `412`); el catálogo visto no contiene grupo explícito `413`, que debe contrastarse contra la fuente DIN 276 y la biblioteca interna.
- `src/projectSetup/ifcCatalogWrite.ts`: elimina y reescribe grupos marcados `unifc:hlsk`, generando GUID nuevos.
- `src/projectSetup/ifcPlans.ts` y `src/newProject/underlay/planStore.ts`: metadatos de escala/página/desplazamiento en IFC; ficheros/handles en almacenamiento local del navegador.
- `src/fileAccess.ts`: selección de archivos; no implementa la selección y supervisión recursiva del árbol de carpetas propuesto.
- `src/projectSetup/ExportView.tsx`: interfaz exportadora provisional, sin exportador IFC oficial y filtrado por allowlist.

**Hallazgo crítico reproducido:** el ensayo `reproduce_catalog_writer.mjs`, reconstruido de la lógica del writer inspeccionado y provisto de `addCatalogGroups` sintético, muestra:

| Escenario | Observación |
|---|---|
| Catálogo `412` original | GUID `g000000000000000000000` |
| Guardar selección `412` sin cambios | GUID `g000000000000000000001` |
| Guardar de nuevo `412` | GUID `g000000000000000000002` |
| Relación externa del grupo a otro objeto en fixture | Desaparece tras reescritura |

**Alcance de la evidencia:** confirma el problema algorítmico en una **reproducción textual**, no demuestra que un fichero IFC concreto de producción tenga dicha relación ni sustituye al test de regresión del módulo real. Es una razón de peso para prohibir writers destructivos por regex durante la migración.

## 3. P0-B: contrato mínimo del dominio, probado

Se entregan `contracts_v0_1.schema.json` y un ejemplo sintético validado con `jsonschema`.

### 3.1 Entidades y claves

- Proyecto con `projectId` inmutable y `ifcProjectGlobalId` separado.
- Jerarquía técnica: `Installation → Subsystem → Component`, cada uno con `entityId`, código visible y versión. Los IDs nunca dependen del título, KG ni ruta.
- Clasificación KG (`primaryKgCode`), responsabilidad y plantilla de origen como asociaciones, no como el ID de la instalación.
- Parámetros con `value`, unidad, estado de información y **estado de aprobación separado**. El valor `0` es válido y distinto de «pendiente» (`null`).
- `Relation` con ID propio, tipo, origen, destino, evidencia y versión.
- Documento lógico con ID permanente; revisiones con ID individual, etiqueta de revisión externa y estado de archivado. Un archivo archivado requiere una huella SHA-256 real.
- Comando con ID idempotente, autor y versión esperada; evento aceptado con secuencia inmutable.

### 3.2 Invariantes que requieren validación semántica además de JSON Schema

1. Toda instancia de componente tiene exactamente un padre jerárquico del tipo esperado; no hay ciclos.
2. Una relación a una revisión documental apunta a una revisión existente, no a una etiqueta de nombre.
3. Ningún borrado/movimiento invalida relaciones silenciosamente: requiere transacción o archivado explícito.
4. La aprobación queda fijada a una versión/snapshot exactos; los cambios posteriores no «heredan» la aprobación.
5. Una revisión nueva no sustituye automáticamente la referencia adoptada por otra instalación.
6. `ifcGlobalId` permanece estable siempre que el objeto IFC conserva identidad; IDs STEP `#123` no son referencias permanentes.

**Estado del esquema:** *contrato experimental*, no versión para producción. Faltan estructuras detalladas de `Approval`, `Release`, `ComponentType`, `StorageAdapter`, controles RBAC y migraciones del esquema; estas deben quedar cerradas antes de implementar P1/P2/P5.

## 4. P0-D: pruebas ejecutadas

### 4.1 Resultados

Comando ejecutado en un laboratorio aislado (Python 3.13 / SQLite local / filesystem POSIX):

```bash
cd unifc_p0_lab
python -m unittest -v test_p0 test_contract
node reproduce_catalog_writer.mjs
python benchmark_synthetic.py
```

**Resultados:** **22 tests OK**.

| Grupo | Casos demostrados | Resultado |
|---|---|---|
| Guardado y recuperación | Corte tras blobs, evento, commit, manifiesto e IFC; detección de alteración; reparación de proyección IFC desactualizada | 3 tests, OK |
| Archivo documental | Deduplicación por bytes, detección de mismas etiquetas con contenido distinto, recuperación tras borrado del origen | 3 tests, OK |
| Colaboración transaccional sintética | Dos escritores misma propiedad, campos independientes, reintento idempotente, ID reutilizado, autorización, replay y versión obsoleta | 7 tests, OK |
| Política de exportación, formato sintético | Inclusión positiva de campos y ausencia de emails/rutas/historial internos | 1 test, OK; **no es IFC** |
| Contrato de dominio | Jerarquía válida, estado `0`/`null`, blob obligatorio, KG 400, padres correctos, revisión existente, comando válido, rechazo de campos desconocidos | 8 tests, OK |

**Importante:** el PoC de almacenamiento usa `os.replace()`/`fsync()` de un filesystem POSIX local. No demuestra atomicidad multiarchivo de File System Access API ni fiabilidad en Windows/SMB. El PoC SQLite usa transacciones reales locales, no D1/Durable Objects. La prueba de exportación sanitiza **JSON sintético**, no un IFC4 validado. Estos límites impiden cerrar P0.

### 4.2 Microbenchmark no representativo de producción

SHA-256 en streaming de datos aleatorios, filesystem local:

| Datos sintéticos | Tiempo observado | Rendimiento aproximado |
|---:|---:|---:|
| 1 MiB | 0,0039 s | 254 MiB/s |
| 10 MiB | 0,0185 s | 542 MiB/s |
| 32 MiB | 0,0526 s | 609 MiB/s |

No extrapolar a PDFs/IFC reales, K:/SMB, almacenamiento móvil ni R2. La ingestión productiva deberá usar streaming, límites de memoria, estado de carga, retries y verificación; el prototipo simplificado toma bytes en memoria.

### 4.3 Validaciones bloqueadas y motivo

| Prueba pendiente | Motivo observado | Condición para ejecutarla |
|---|---|---|
| `npx tsc -b`, lint, `npm test`, `npm run build`, E2E real | El laboratorio no tiene checkout ni dependencias instaladas de este repositorio privado; GitHub sí permitió inspección read-only | Ejecutar sobre clon autorizado en Mac/Windows o entorno aislado con acceso al código y sus dependencias |
| IFC4 round-trip con validador independiente | `ifcopenshell` no disponible; intento de instalación falló por ausencia de acceso DNS/red del contenedor | Preparar herramienta IFC de validación y fixture IFC4 anonimizado/sintético |
| Directorios/permiso de navegador | Chromium headless bloqueó `http://127.0.0.1` (`ERR_BLOCKED_BY_ADMINISTRATOR`); `about:blank` no es contexto seguro | Probar en navegador real Chrome/Edge, Firefox/Safari con origen HTTPS/localhost permitido |
| D1/DO/R2 aislado y WebSockets | No se crearon recursos cloud por restricciones de producción; el PoC demuestra solo SQLite local | Crear entorno Cloudflare **de prueba separado** y explícitamente autorizado |
| Agente SMB/K: | No existe acceso autorizado a recurso de red corporativo en este entorno | Entorno de laboratorio con ruta UNC de prueba y archivos sintéticos |
| Escape de información en IFC exportado | No hay exportador IFC oficial ni librería de validación independiente en laboratorio | Implementar exportador aislado, usar allowlist y escáner IFC4 externo |

## 5. ADR-01 — Persistencia local y recuperación (provisional)

**Recomendación:** el manifiesto es una referencia **atómica y verificable** a un commit inmutable que identifica `snapshotHash`, `eventHash` e `ifcHash`. Primero guardar y verificar objetos, luego confirmación del commit; por último sincronizar `Proyecto.ifc` como proyección legible. Reabrir verifica integridad; un `Proyecto.ifc` desactualizado tras caída se regenera desde el commit verificado. No mostrar «Guardado» antes del punto de confirmación.

**Alternativas descartadas para el núcleo oficial:** guardar solo en IndexedDB, o sobrescribir el IFC y el historial sin un protocolo de commit/recuperación.

**Riesgo abierto:** escrituras de carpeta en navegador, SMB y otros sistemas no comparten necesariamente las garantías de `os.replace`. Evaluar *staging*, guardado por contenido y fallback exportable; no prometer durabilidad si el usuario no ha concedido acceso real a carpeta. Añadir backup separado del historial.

## 6. ADR-02 — Identidad y migración IFC (provisional)

**Recomendación:** crear catálogo canónico con `catalogNodeId` inmutable; conservar `legacyPathId` para importación y crear tabla de correspondencia por versión del catálogo. Los nodos existentes deben actualizarse conservando `GlobalId` cuando no cambien semánticamente. Evitar reemplazos regex destructivos de entidades IFC.

**Regla de seguridad:** generar un backup exacto del IFC antes de migrar; modo lectura/diagnóstico; migración idempotente; validar correspondencia de `IfcGroup`, `IfcRelAssignsToGroup`, referencias documentales y ubicaciones PDF. Si un elemento es ambiguo por códigos/nombres repetidos, no asignar silenciosamente: registrar `needs_mapping_review`.

**Pendiente:** ejecutar migración real con fixture de legado, reabrir y validar con lector independiente, ejecutar segunda migración y comparar IDs/relaciones.

## 7. ADR-03 — Proyección IFC4 (provisional)

**Recomendación:** no escribir «todo el dominio» dentro del IFC. Proyectar solamente entidades interoperables (`IfcDistributionSystem` y entidades físicas cuando corresponda; clasificación, sistemas, documentos y relaciones IFC compatibles). Mantener en la capa interna decisiones, permisos, revisiones, eventos y elementos técnicos todavía conceptuales que no tienen mapeo IFC sólido.

**Precaución:** validar contra la semántica real de IFC4 cómo representar subsistemas (incluida agregación), unidades, documentos, ubicación, servicios y `GlobalId`; no dar por válida una relación únicamente porque el texto STEP se puede abrir. No asumir que un componente planificado necesita geometría ni fabricar `IfcDistributionCircuit` para cualquier rama.

## 8. ADR-04 — UniFC Hub y autoridad transaccional (provisional)

**Opción candidata a probar primero:** un **Durable Object con SQLite por proyecto** como secuenciador + registro oficial de comandos/eventos; almacenamiento R2 privado para blobs y snapshots de gran tamaño. Un Worker/Pages Function haría autenticación, validación, autorización y ruteo. Un índice D1 podría gestionar descubrimiento de proyectos/usuarios si realmente aporta valor, **pero no debe convertirse en una segunda autoridad de commits**.

**Justificación inicial:** documentación Cloudflare indica transacciones en Durable Objects SQLite y WebSockets con hibernación, compatibles conceptualmente con autoridad por proyecto. Sus límites publicados son de hasta 10 GB por objeto; los ficheros grandes vivirían fuera del log SQLite. La documentación D1 indica un máximo de 10 GB por base en plan Paid y 500 MB en Free (verificar plan y cambios de límites antes de implementar). PostgreSQL corporativo sigue siendo alternativa válida, especialmente por necesidades de administración, políticas empresariales o portabilidad.

**No elegida definitivamente:** hasta demostrar concurrencia real DO, reintentos, replay, reconexión, recuperación entre SQL y R2, coste/carga y exportación total del proyecto.

**Privacidad:** contemplar jurisdicción EU para R2 y Durable Objects; la residencia de un servicio no implica automáticamente la de logs, metadatos, backups, autenticación u otros servicios. Revisar acuerdos y política empresarial antes de mover datos reales.

## 9. ADR-05 — Registro documental y archivado (provisional)

**Recomendación:** objetos independientes para `Document`, `DocumentRevision`, `FileOccurrence`, `Delivery` y `Blob`. Archivo recibible en dos pasos: `observed/identified` y posterior `archived` solo cuando bytes/hash estén confirmados. Registro de entregas externas sin convertir emisores en usuarios UniFC.

Un renombre o movimiento no crea una revisión por sí solo. Un hash idéntico tampoco demuestra identidad documental. Una etiqueta de revisión repetida con hash distinto es discrepancia pendiente. Los sistemas técnicos pueden seguir referenciando `A-101 Rev. 02` aunque `Rev. 03` haya sido recibida.

**Garantía no demostrada:** detección de **todas** las ediciones intermedias mientras K: no es monitorizada o el agente está caído. El escáner al reabrir detecta diferencias presentes, no reconstruye el pasado no observado.

## 10. ADR-06 — Publicación limpia y aprobada (provisional)

**Recomendación:** generar cada IFC publicado a partir de una revisión inmutable, con política explícita de inclusión positiva de clases/propiedades. Guardar hash de archivo exportado y aprobaciones por responsables técnicos + coordinador publicador. No exportar `.unifc`, historial, rutas K:, usuarios internos, contactos, identificadores de operaciones, documentos externos no autorizados ni vínculos internos por defecto.

**Pendiente crítico:** verificar con lector IFC independiente el resultado, inspeccionar recursivamente propiedades, documentos y metadatos y repetir prueba de filtración con cadenas canario. No existe «IFC no editable» al entregar un archivo descargable: se protege únicamente el original, no la copia del destinatario.

## 11. Plan de cierre de P0 — acciones aún necesarias

**P0-F1 — Checkout y línea base.** En clon aislado del commit exacto: instalar dependencias; correr tests, lint, TypeScript, build y E2E; registrar hashes/artefactos. Sin tocar producción.

**P0-F2 — Spike IFC4 y migración.** Fixture sintético generado con rutas reales del proyecto, editor de catálogo antes/después, cambios de escalado PDF y `GlobalId` verificados; validación IFC4 independiente, idempotencia migratoria.

**P0-F3 — Acceso a directorios.** Pruebas manuales y automatizadas cuando sea posible en Chrome/Edge Windows/macOS, fallback Firefox/Safari y confirmación de guardado seguro. Incluye carpetas y reanudación tras permisos caducados.

**P0-F4 — Spike Cloudflare de laboratorio.** Cuenta/entorno/staging explícitamente autorizado, sin datos reales ni bindings productivos: DO SQLite y R2, `commandId`, dos escritores, reintentos, WebSockets, facturación y exportación/restore. Comprobar si D1 sirve para índices sin doble autoridad.

**P0-F5 — K:/SMB de laboratorio.** Probar ruta UNC, subcarpetas, renombre, reemplazo parcial, interrupción, reconciliación y archivo histórico de bytes sin acceder a datos sensibles.

**P0-F6 — Gate de P1.** Actualizar ADRs con evidencias, cuantificar riesgos abiertos, firmar plan de PR y pedir autorización específica antes de cambiar `main` o desplegar.

## 12. Esbozo de P1 por PR (NO autorizado a ejecutar)

| PR propuesto | Objeto | Prueba de aceptación |
|---|---|---|
| P1-01 | Pruebas fixture de legado, lectura de capacidades y contratos base | Línea base estable; diagnóstico no destructivo |
| P1-02 | Adaptador de almacenamiento local y flujo de creación de carpeta `unifc/` | Carpeta generada donde se autorice, fallback visible |
| P1-03 | Blobs inmutables, manifiesto, commits, snapshots y recuperación | Fallos inyectados en cada frontera sin pérdida de commit |
| P1-04 | Correspondencia/migración segura de IDs existentes | `IfcProject.GlobalId`, planos y catálogo conservados; migración idempotente |
| P1-05 | Reapertura, comprobación de integridad y exportación portable de copia | Proyecto movible y recuperable, errores explicados al usuario |
| P1-06 | Integración UI mínima sin cambio de diseño + regresiones y documentación | Funciones actuales intactas; textos DE/EN/ES; E2E |

La creación de instalaciones HLSKG, relaciones amplias y fichas técnicas pertenece a P2/P3 según la arquitectura aprobada. No mezclarla de forma incidental con la migración P1.

## 13. Resumen de estado y cambios realizados

| Elemento | Estado |
|---|---|
| Arquitectura maestra | **Aprobada por el usuario** |
| Inspección read-only de `main` | **Realizada** |
| Contrato experimental | **Generado y validado parcialmente** |
| Reproducción de riesgo en writer de catálogo | **Demostrada aisladamente** |
| Prototipos de journal, documentos y concurrencia | **22/22 tests OK** |
| Bench local sintético | **Realizado** |
| Prueba de navegador real | **Bloqueada en este entorno** |
| IFC4 round-trip con lector independiente | **Pendiente** |
| E2E, lint, build y tests sobre repo real | **Pendiente** |
| Cloudflare staging y K:/SMB | **Pendientes** |
| GitHub `main`, ramas/PR y despliegues | **Sin modificaciones** |
| Cloudflare bindings / D1 / R2 / Durable Objects | **No creados** |

**P0 permanece abierto.** Este informe es un avance con evidencia, no una aprobación para pasar automáticamente a P1.

## 14. Documentación externa consultada

- Cloudflare Durable Objects, SQLite storage y transacciones: https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- Cloudflare Durable Objects, WebSockets e hibernación: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Cloudflare Durable Objects, límites: https://developers.cloudflare.com/durable-objects/platform/limits/
- Cloudflare Durable Objects, jurisdicción: https://developers.cloudflare.com/durable-objects/reference/data-location/
- Cloudflare D1, límites: https://developers.cloudflare.com/d1/platform/limits/
- Cloudflare Pages, bindings: https://developers.cloudflare.com/pages/functions/bindings/
- Cloudflare R2, jurisdicción: https://developers.cloudflare.com/r2/reference/data-location/
- Cloudflare D1/R2, precios: https://developers.cloudflare.com/d1/platform/pricing/ y https://developers.cloudflare.com/r2/pricing/