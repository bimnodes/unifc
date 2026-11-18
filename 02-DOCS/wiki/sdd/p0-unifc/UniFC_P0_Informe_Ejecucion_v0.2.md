# UniFC — P0: informe de ejecución y cierre (v0.2)

**Fecha:** 18/11/2026 · **Rama:** `docs/p0-cierre-integracion` · **Base:** `main` @ `e03e285` (sin modificar) · **Sustituye a:** informe v0.1 (parcial).
**Autorización:** pruebas aisladas, datos sintéticos, sin tocar `main`, producción ni recursos cloud.
**Cambios en `src/` o `package.json` respecto a `main`: ninguno** (solo `02-DOCS/`).

> Convención: **PROBADO** = ejecutado aquí, con evidencia en [`evidencia/`](evidencia/) · **HIPÓTESIS** = no probado · **BLOQUEADO** = falta entorno o autorización.

## 1. Conclusión

**P0 puede cerrarse para decidir la entrada a P1 (núcleo local), con una condición y dos puertas pendientes.** Decide la persona responsable del proyecto; este informe no inicia P1.

- **Cerrado con evidencia:** línea base real (F1), migración/IFC4 (F2) y capacidades de carpeta/escritura en navegador (F3, parcial: ver §4).
- **Hallazgo central confirmado sobre el código real:** el writer del catálogo regenera **todos** los `GlobalId` del catálogo, borra en silencio relaciones externas y puede dejar referencias colgantes (§3). Debe corregirse **antes** de que otras entidades cuelguen de esos grupos (P1-05).
- **Condición para P1:** que P1 sea solo el núcleo local (sin Hub ni K:). Es lo que plantea el plan.
- **Puertas pendientes (no bloquean P1, sí P3+):** F4 con Cloudflare real (staging autorizado, presupuesto) y F5 con recurso UNC de laboratorio. Solo se probó la lógica en local.
- **No se puede afirmar:** comportamiento en macOS y Safari, permisos de carpeta tras reiniciar el navegador con handles elegidos por el usuario, latencia/coste/límites reales de Cloudflare, SMB real.

## 2. Resultados PASS / FAIL / BLOCKED

| Id | Prueba | Resultado | Evidencia |
|---|---|---|---|
| F1 | `tsc -b` | **PASS** (0 errores) | `f1-tsc.txt` |
| F1 | `npm run lint` | **PASS**, 0 errores, **13 avisos preexistentes** (hooks/React) | `f1-lint.txt` |
| F1 | `npm test` | **PASS** 298/298 | `f1-test.txt` |
| F1 | `npm run build` | **PASS** (aviso preexistente: chunk de IFCViewer 4,1 MB) | `f1-build.txt` |
| F1 | E2E recorrido nuevo proyecto (fases 1-3, DE/EN/ES) | **PASS** 25 comprobaciones, sin errores de consola | `f1-e2e-journey.txt` |
| F1 | E2E `pdf-snap` (editor, escaneado, DXF) | **PASS** | `f1-e2e-pdfsnap.txt` |
| Lab | 22 tests del laboratorio | **PASS 22/22 tras parche**; **16 OK + 6 ERROR en Windows sin parche** (ver D6) | `lab-22-tests.txt`, `lab-22-tests-windows-ANTES-del-parche.txt` |
| F2 | Reproducir regeneración de `GlobalId` en el writer **real** | **CONFIRMADO** | `f2-resultados.json` |
| F2 | Conservación de GlobalId de proyecto/sitio/edificio/plantas/actores, relaciones de plano y documentos tras guardar y reabrir (5 ciclos) | **PASS** | `f2-tests-salida.txt` |
| F2 | Escala/página/offset de planos tras 5 ciclos guardar+reabrir | **PASS** | idem |
| F2 | Migración idempotente (4 variantes IFC4: sin catálogo, 1 línea, completa, CRLF) con writer preservador **prototipo** | **PASS** (bytes idénticos en 2.ª pasada) | idem |
| F2 | Validación independiente con IfcOpenShell 0.9 (apertura, GlobalId, relaciones) | **PASS** | `f2-ifcopenshell.json` |
| F2 | Validación formal de esquema IFC4 de la salida real de UniFC | **FAIL menor** (D4) | `f2-esquema-y-sistemas.json` |
| F2/ADR-03 | `IfcDistributionSystem` instalación→subsistema (Aggregates)→componente (AssignsToGroup)→documento, round-trip | **PASS**, 0 errores de esquema | idem |
| F3 | Capacidades y escritura en Chromium, Edge, Firefox | **PASS** | `f3-navegadores.json` |
| F3 | WebKit | **PARCIAL**: sin `showDirectoryPicker` (confirmado); OPFS falla en Playwright-WebKit/Windows | idem |
| F3 | Selector nativo con clic humano, Windows/macOS, permisos tras reinicio, Safari real | **BLOCKED** | §4 |
| F4 | Hub local DO-SQLite + R2 (miniflare) — 11 comprobaciones + reinicio | **PASS (local)** | `f4-hub-local.json`, `f4-persistencia-reinicio.txt` |
| F4 | Cloudflare real: límites, coste, latencia, jurisdicción EU, WebSocket en producción | **BLOCKED** | §5 |
| F5 | Escáner/archivo aislado (6 casos) | **PASS (local)** | `f5-escaner-local.json` |
| F5 | K:/SMB real | **BLOCKED** | §5 |
| F6 | Exportación IFC allowlist con cadenas canario | **BLOCKED** (no existe exportador; es trabajo P5) | ADR-06 |

## 3. Hallazgos sobre el código real

| Id | Severidad | Hallazgo | Evidencia |
|---|---|---|---|
| D1 | **Alta** | `writeCatalog` ([ifcCatalogWrite.ts](../../../../src/projectSetup/ifcCatalogWrite.ts)) borra y recrea todos los grupos `unifc:hlsk`: con el **mismo** catálogo, **17/17 grupos y 10/10 relaciones cambian de GlobalId**. Cada guardado vuelve a cambiarlos. Los 9 objetos no catálogo conservan su GlobalId. *Matiz:* [IFCViewer.tsx](../../../../src/IFCViewer.tsx) solo llama al writer cuando cambia la elección, pero entonces regenera **todo**, no solo lo cambiado. | `f2-resultados.json` (`reproduce1`) |
| D2 | **Alta** | Una `IfcRelAssignsToGroup` **externa** (otra herramienta o futuras entidades UniFC hacia un grupo del catálogo) se elimina sin aviso; el objeto queda desligado. | `reproduce2`, `fixtures-ifc/03` y `04` |
| D3 | **Alta** | Una referencia externa (p. ej. `IfcRelAssociatesDocument`) a un grupo eliminado queda **colgante** (`#64` inexistente). IfcOpenShell la lee en silencio como relación **sin objetos**; solo la validación de esquema la detecta (`RelatedObjects` mínimo 1). | `reproduce3`, `fixtures-ifc/05` |
| D4 | Baja | Todo IFC generado por UniFC incumple el esquema IFC4 en la cabecera: `FILE_NAME` escribe `$` en `authorization` (obligatorio STRING). Los lectores lo toleran. | `f2-esquema-y-sistemas.json` |
| D5 | Media | `IfcDocumentReference` **no tiene GlobalId**; el id de plano que usa UniFC es el **número STEP** (`#33`), que cambia si un tercero renumera el archivo. El atributo `Identification` queda vacío y sirve como id estable. | `finding_planIdentity` |
| D6 | Baja (solo laboratorio) | El PoC hace `fsync` de directorio; en Windows falla (`PermissionError`). Parche mínimo en `p0_prototypes.py`. Los navegadores tampoco ofrecen fsync de directorio. | `lab-22-tests-windows-ANTES-del-parche.txt` |
| D7 | Info | Las limitaciones del informe v0.1 (sin red, sin navegador) eran del contenedor; aquí IfcOpenShell, Playwright y wrangler se instalaron sin problema. | — |
| P1 | Positivo | `IFCViewer.tsx` fija "guardado" solo **después** de `writable.close()`; un fallo activa `downloadFailed`. Coherente con ADR-01. En modo descarga el navegador no confirma la escritura. | lectura de código + E2E `save-in-place` |

**Alcance:** D1-D3 se reproducen sobre un fixture generado con `generateProjectIfc` y el módulo real importado. No demuestran qué relaciones tienen hoy los proyectos de producción (no se accedió a ninguno).

## 4. P0-F3 — navegadores (PROBADO sobre OPFS, mismo contrato `FileSystemWritableFileStream` que una carpeta)

| Motor | Selectores nativos | OPFS | `abort()` conserva la versión anterior | Sin `close()` el contenido anterior sigue siendo el visible | Handle en IndexedDB tras recargar | Otro origen / perfil limpio |
|---|---|---|---|---|---|---|
| Chromium 158 | sí | sí | sí | sí | sí (`granted`) | sin acceso |
| Edge 157 | sí | sí | sí | sí | sí (`granted`) | sin acceso |
| Firefox 159 | **no** | sí | sí | sí | sí (sin `queryPermission`) | sin acceso |
| WebKit 27 (Playwright, Windows) | **no** | API presente, **falla al usarla** | — | — | — | — |

- **Probado:** la escritura es atómica **por archivo** (se publica al `close()`); **no hay atomicidad multiarchivo**: un corte entre `proyecto.ifc` y su historial deja `IFC-v2` + `LOG-v1`. Eso justifica el manifiesto/commit de ADR-01. `move()` renombra. `keepExistingData` funciona.
- **HIPÓTESIS (no probada):** con handles elegidos por el usuario, tras cerrar el navegador el permiso vuelve a `prompt`, y hay que pedirlo con un gesto. OPFS siempre devuelve `granted`, por eso no sirve para concluirlo.
- **BLOQUEADO:** el diálogo nativo exige un clic humano; macOS (sin equipo Mac); Safari real; cierre de proceso con escritura en curso sobre una carpeta real. **Se necesita:** una sesión manual de 15 minutos en Chrome/Edge Windows y macOS, y Safari, siguiendo la lista del Anexo A.
- En Firefox/Safari rige el *fallback* actual (`<input>` + descarga); el E2E `save-in-place` ya lo cubre sin selectores.

## 5. P0-F4 y P0-F5

### F4 — Hub (PROBADO solo en local con `wrangler dev --local`; no se creó ningún recurso cloud)

Código en [`pruebas-reales/f4-hub-local/`](pruebas-reales/f4-hub-local/). Un Durable Object SQLite por proyecto como autoridad, R2 para blobs.

| Comprobación | Resultado |
|---|---|
| 20 comandos paralelos, misma propiedad y misma versión esperada | 1 aceptado, 19 conflictos con versión actual |
| Propiedades independientes | ambas aceptadas |
| Versión obsoleta | `conflict` |
| Reintento con el mismo `commandId` | misma respuesta, **un solo evento** |
| `commandId` con otro contenido | rechazado |
| Sin token | 401 |
| Blob: comando antes de subir → rechazado; hash falso → 422; subida correcta → aceptado | OK |
| Blob subido sin comando (fallo entre blob y BD) | blob huérfano, estado oficial intacto → **hace falta GC** |
| WebSocket: caída y reconexión con `replay since` | eventos 9 y 10 recibidos, sin huecos ni duplicados |
| Exportación | 10 eventos contiguos |
| Reinicio (kill de workerd y wrangler) | evento persistido y versión de entidad conservada |
| 60 reintentos concurrentes del mismo `commandId` con blob | 1 evento; la carrera `await`-entre-lectura-y-escritura **no se reprodujo**, pero el diseño debe **re-comprobar dentro de la transacción** (defensivo) |
| Latencia local | ≈15 ms/comando, **no representativa** |

**BLOQUEADO (necesita autorización):** una cuenta/proyecto Cloudflare **de pruebas separado** con presupuesto máximo fijado y datos ficticios, para medir: límites reales de DO/R2, coste por proyecto, latencia desde la oficina, hibernación de WebSocket, jurisdicción EU y destino de logs/backups, y migración/exportación a gran escala. Tampoco se compararon en la práctica D1 ni PostgreSQL.

### F5 — Escáner de carpetas (PROBADO solo en disco local, sin UNC)

Código en [`pruebas-reales/f5-scanner.test.ts`](pruebas-reales/f5-scanner.test.ts). 6/6 casos:

- Detecta recursivamente alta, modificación, borrado, **renombre (mismo hash, no crea revisión)** y copia duplicada; nombres Unicode y profundidad 3.
- **Copia parcial**: archivo en crecimiento → «inestable», no se archiva hasta estabilizarse (heurística por tamaño; un escritor con bloqueo exclusivo exige otra comprobación en SMB real).
- **Desconexión**: raíz ausente → `offline`, **no** «todo borrado»; al reconectar, reconcilia. En SMB real una unidad caída puede devolver lista vacía sin error: usar un archivo centinela en la raíz (HIPÓTESIS).
- **Revisiones intermedias no observables**: dos ediciones entre escaneos → solo se archiva la última. Se detectan diferencias presentes, no el pasado.
- Archivo por SHA-256: deduplica, sobrevive al borrado del origen; misma etiqueta con bytes distintos ⇒ discrepancia pendiente, no sobrescritura.
- Windows: renombre solo de mayúsculas detectado como renombre; ruta de 382 caracteres funciona (en este equipo).

**BLOQUEADO:** recurso UNC de laboratorio autorizado con archivos sintéticos (latencia SMB, bloqueos, `ReadDirectoryChangesW` sobre SMB, desconexión real, permisos). **No se accedió a K: ni a unidades corporativas.**

## 6. ADR (actualizados con evidencia)

### ADR-01 — Persistencia local y recuperación · **Aceptada**
Manifiesto que referencia un commit inmutable (`snapshotHash`, `eventHash`, `ifcHash`); orden: blobs verificados → evento → commit → manifiesto → `Proyecto.ifc` como proyección regenerable. «Guardado» solo tras confirmar el commit. **Evidencia:** no hay atomicidad multiarchivo en los navegadores (§4); la escritura por archivo sí es atómica; el lab (22 tests, parche Windows) prueba recuperación en cada frontera en un FS local. **Límite:** no probado sobre carpeta real elegida por el usuario ni SMB.

### ADR-02 — Identidad y migración IFC4 · **Aceptada, con cambios**
`catalogNodeId` inmutable + `legacyPathId` (ya presente en `Description` del grupo) + tabla de correspondencia. **Nuevo por evidencia:** (a) el writer debe **preservar GlobalId y relaciones** (D1-D3): prototipo en [`preservingCatalogWriter.ts`](pruebas-reales/preservingCatalogWriter.ts) pasa idempotencia, conserva relaciones externas, **retiene** (no borra) grupos referenciados desde fuera y marca duplicados como `needs_mapping_review`; (b) los números STEP liberados no se reutilizan; (c) identidad de plano en `IfcDocumentReference.Identification` (D5); (d) backup exacto previo y modo diagnóstico.

### ADR-03 — Proyección IFC4 · **Aceptada**
**Probado con IfcOpenShell:** `IfcDistributionSystem` (instalación) agrega `IfcDistributionSystem` (subsistema) con `IfcRelAggregates`; componentes por `IfcRelAssignsToGroup`; documentos por `IfcRelAssociatesDocument`; GlobalId estables en round-trip; 0 errores de esquema. Parámetros, aprobaciones, decisiones y eventos permanecen en el dominio interno. Corregir D4 (cabecera).

### ADR-04 — Hub · **Propuesta con evidencia local; decisión definitiva tras staging**
Ver §7.

### ADR-05 — Registro documental · **Aceptada**
Objetos `Document`, `DocumentRevision`, `FileOccurrence`, `Delivery`, `Blob`. Renombre ≠ revisión; hash igual ≠ identidad documental; etiqueta repetida con hash distinto = discrepancia (probado en §5). **Garantía no existente:** detectar ediciones intermedias no observadas.

### ADR-06 — Publicación limpia · **Aceptada como política, sin verificar**
Allowlist positiva, hash del archivo publicado, aprobación por versión exacta. **No hay exportador ni prueba de canarios en IFC**; el test del laboratorio es sobre JSON. Debe probarse en P5 con cadenas canario y lectura independiente (el lector ya está disponible).

## 7. Recomendación de backend colaborativo

**Recomendado: un Durable Object SQLite por proyecto como autoridad única de comandos/eventos, R2 privado para blobs y snapshots, un Worker para autenticación/validación. D1 solo como índice de descubrimiento, nunca como segunda autoridad. PostgreSQL corporativo queda como alternativa de salida.**

Por qué (**probado en local**): un único turno síncrono del DO da serialización por proyecto sin bloqueos propios; `commandId`+versión esperada resuelven conflictos e idempotencia; el replay por secuencia cubre reconexiones; el esquema sobrevive a reinicios; el blob se valida por hash antes del commit; el huérfano no altera el estado oficial. Y es coherente con la regla «una sola autoridad».

**No probado:** coste, límites y latencia reales, jurisdicción EU, comportamiento con proyectos grandes y exportación masiva. **Puerta:** decisión definitiva tras el staging autorizado (F4 real), antes de P3. **Alternativa si falla:** PostgreSQL + almacenamiento por adaptador, manteniendo el mismo contrato de comandos (por eso el dominio debe ser independiente del proveedor). Refinamientos de diseño: re-comprobar idempotencia **dentro** de la transacción; GC periódica de blobs huérfanos; token de laboratorio ≠ autenticación real.

## 8. Plan P1 en PR pequeños (NO autorizado; cada PR parte de `main`, con rollback = revert del PR)

| PR | Contenido | Aceptación | Rollback |
|---|---|---|---|
| P1-01 | Mover fixtures y tests F2 a `src/` (`*.test.ts`); inventario diagnóstico de solo lectura | `npm test` verde; tests D1-D3 marcados como defecto conocido | revert; sin efecto en producto |
| P1-02 | Corregir cabecera `FILE_NAME` (D4); escribir `Identification` estable en planos **nuevos** | esquema IFC4 sin errores; lectura de archivos antiguos intacta | revert |
| P1-03 | Adaptador de almacenamiento + carpeta `unifc/` con permiso explícito y *fallback* visible | E2E: carpeta creada donde se autoriza; Firefox/Safari siguen funcionando | revert; carpeta ignorada |
| P1-04 | Blobs inmutables, manifiesto, commits, recuperación | inyección de fallo en cada frontera sin perder el commit | desactivar por flag; IFC original intacto |
| P1-05 | Writer de catálogo **preservador de GlobalId** + `legacyPathId`→`catalogNodeId` + backup previo | D1-D3 corregidos; migración idempotente; planos y GlobalId de proyecto conservados | revert + restaurar backup |
| P1-06 | Reapertura con verificación de integridad y exportación portable | proyecto movible y recuperable; errores explicados | revert |
| P1-07 | UI mínima sin cambio de diseño, textos DE/EN/ES, E2E | funciones actuales intactas | revert |

Instalaciones HLSKG, relaciones amplias y fichas son P2/P3; no mezclar con la migración.

## 9. Riesgos residuales

1. **Pérdida de identidad por D1-D3** hasta P1-05 (mientras tanto, no colgar nada de los grupos del catálogo).
2. Permisos de carpeta tras reiniciar el navegador (hipótesis sin probar) → posible fricción de uso.
3. Sin soporte de carpeta en Firefox/Safari: modo degradado (descarga).
4. Proyectos reales con relaciones propias hacia grupos del catálogo: desconocido; P1-05 debe empezar por diagnóstico.
5. Coste/latencia/jurisdicción de Cloudflare sin medir.
6. SMB real: bloqueos, cambios de red y detección de copias parciales sin medir.
7. Exportación limpia sin implementar ni verificar.
8. Código IFC por texto (regex): frágil ante archivos de terceros con formato distinto (el lector tolerante existe, el writer no).

## 10. Reproducir

```bash
npx tsc -b && npm run lint && npm test && npm run build
npx vite --port 5199 &   # y luego:
node scripts/e2e/new-project-journey.mjs --phase all --url http://localhost:5199
node scripts/e2e/pdf-snap.mjs --url http://localhost:5199
node --test 02-DOCS/wiki/sdd/p0-unifc/pruebas-reales/f2-real-writer.test.ts
node --test 02-DOCS/wiki/sdd/p0-unifc/pruebas-reales/f5-scanner.test.ts
python -m venv v && v/Scripts/pip install ifcopenshell jsonschema
v/Scripts/python -I pruebas-reales/f2_validate_ifcopenshell.py evidencia/fixtures-ifc
v/Scripts/python -I pruebas-reales/f2_schema_and_systems.py evidencia/fixtures-ifc <carpeta-temporal>
node pruebas-reales/f3-browser.mjs        # requiere `npx playwright install firefox webkit`
cd pruebas-reales/f4-hub-local && npm i && npx wrangler dev --local --port 8799 & node f4-test.mjs a <nombre>
(cd laboratorio && python -m unittest -v test_p0 test_contract)
```
Entorno completo en [`evidencia/entorno.txt`](evidencia/entorno.txt). Los GlobalId del fixture son reproducibles (PRNG con semilla).

## Anexo A — Lista manual pendiente (F3)

En Chrome y Edge (Windows y macOS) y Safari, con una carpeta de prueba vacía: (1) elegir carpeta y guardar; (2) cerrar y reabrir el navegador, ¿pide permiso? (3) revocar el permiso desde el candado; (4) cerrar la pestaña durante un guardado grande; (5) renombrar la carpeta fuera del navegador; (6) abrir desde otro origen (dominio distinto). Registrar versión de navegador y resultado.

## Anexo B — Autorizaciones que se necesitarían

| Para | Se necesita |
|---|---|
| F4 real | cuenta/proyecto Cloudflare de pruebas separado, presupuesto máximo, datos ficticios, permiso para crear DO, R2 (y D1 si se compara) |
| F5 real | ruta UNC de laboratorio con archivos sintéticos y permiso de lectura/escritura |
| F3 manual | una persona con Windows, macOS y Safari |
| P1 | autorización expresa; este informe no la da |

## 11. Documentación externa

Sin cambios respecto al v0.1: documentación de Cloudflare sobre Durable Objects (SQLite, WebSockets, límites, jurisdicción), D1, R2 y Pages; **los límites y precios citados allí no se verificaron aquí** (solo se ejecutó en local).
