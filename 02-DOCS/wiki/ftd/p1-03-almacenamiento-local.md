---
title: "P1-03 — Adaptador de almacenamiento local y carpeta de proyecto"
status: shipped
created: 2026-11-18
author: bimnodes
branch: feat/p1-03-almacenamiento-local
---

# P1-03 — Adaptador de almacenamiento local y carpeta de proyecto

## Intent
Primer paso hacia el proyecto en una carpeta propia del usuario (plan técnico de P0, ADR-01): que la persona elija y autorice una carpeta, que UniFC prepare `unifc/` dentro sin tocar nada de lo que ya hay, y que los navegadores sin acceso a carpetas sigan funcionando como hoy.

## Scope
- `src/projectFolder/folderAccess.ts` — adaptador sobre File System Access API, sin dependencias de React. Cada fallo vuelve como código, nunca como excepción:
  - `pickProjectFolder`: abre el selector nativo (`readwrite`) y pide el permiso de escritura. `unsupported` / `cancelled` / `denied` / `write-failed`.
  - `prepareProjectFolder`: crea `unifc/` y `unifc/unifc.json` (`{app, format, createdAt}`) **solo si faltan**; cuenta lo que ya existe. `name-taken` (un archivo llamado `unifc`), `foreign-manifest` (un `unifc.json` que no es de UniFC, ilegible, o cuya versión no es un **entero admitido**: `1.5`, `0`, `-1`, `"1"`, `null`, ausente o más nueva; no se toca).
  - `saveInProjectFolder`: **no puede tocar `unifc.json`** (código `protected`, con cualquier política, confirmada o no, y sin distinguir mayúsculas: Windows y macOS tratan `UNIFC.JSON` como el mismo archivo). Política `create-only` (nunca toca un archivo existente) o `replace` (solo si el llamador confirma, tras preguntar a la persona). Rechaza nombres con ruta. Ya está probado, pero **la pantalla todavía no lo usa**: guardar el IFC sigue siendo el de siempre.
- `src/projectFolder/projectFolderStore.ts` y `ProjectFolderCard.tsx` — estado por pestaña y tarjeta en la pestaña **Exportar** (`ExportView` recibe `ifcBytes` solo para leer el GlobalId del proyecto). Mismas tarjetas y botones del panel, sin cambios de diseño. Textos en alemán, inglés y español.
- Sin cambios en abrir/guardar IFC (`fileAccess.ts`, `IFCViewer.tsx` intactos).

## Revisión del PR #79: estado y vínculo con el proyecto
- **Estado y handle van juntos.** `commit()` cambia estado, handle y proyecto en un solo paso. Un fallo al cambiar de carpeta (selector bloqueado, error inesperado, permiso rechazado, `unifc` ocupado) **suelta el handle anterior**: nunca hay un handle accesible tras una pantalla «failed» o «idle». Cancelar el selector conserva a la vez el estado y el handle anteriores.
- **La carpeta pertenece al proyecto para el que se eligió.** Se vincula al GlobalId del `IfcProject` (estable entre guardados y reaperturas). `getProjectFolder(id)` solo devuelve el handle si el id coincide; al mostrarse otro proyecto en la misma pestaña, la tarjeta suelta la carpeta anterior (`dropForeignFolder`) y empieza en blanco. El error de un intento tampoco se muestra en otro proyecto. Sin GlobalId estable (archivos muy grandes) no se puede vincular: `no-project`, sin abrir el selector ni escribir nada.
- **Vinculación definitiva (siguiente fase).** Hoy el vínculo vive solo en memoria de la pestaña. Queda escribir el GlobalId del proyecto dentro de `unifc.json` (formato 2), comprobarlo al reabrir y recordar el handle entre visitas; hasta entonces, recargar la pestaña olvida la carpeta. Un archivo IFC copiado con «Guardar como» conserva el GlobalId y por tanto comparte vínculo con el original dentro de la pestaña.

## Reglas de seguridad (cada una con prueba)
1. Nada se escribe antes de que la persona elija la carpeta y conceda el permiso de escritura; si lo rechaza, no se escribe nada.
2. Los archivos y carpetas existentes se conservan; el módulo **no llama nunca a `removeEntry`** (hay una prueba que lo vigila).
3. Un archivo existente solo se reemplaza con confirmación explícita; si la escritura falla, el original queda intacto (el navegador publica el contenido nuevo solo al `close()`).
4. `unifc.json` solo lo escribe `prepareProjectFolder`, y solo si falta o está vacío. Un `unifc.json` ajeno o ilegible no se toca; uno **vacío** (resto de una escritura cortada) se vuelve a escribir porque no hay nada que perder.

## Limitaciones de los navegadores
- **Chrome, Edge y otros Chromium (escritorio):** soportado. El permiso se pide al elegir; tras cerrar el navegador el permiso suele volver a pedirse (hipótesis de P0, sin probar en esta tarea). UniFC **no recuerda la carpeta** entre visitas todavía.
- **Firefox y Safari:** sin `showDirectoryPicker`. La tarjeta lo explica, no muestra botón y todo sigue como hoy (abrir IFC, guardar por descarga). Probado con Firefox y WebKit de Playwright.
- **Carpetas de sistema** (Documentos raíz, Escritorio, Descargas, la raíz de una unidad): Chromium las rechaza con `SecurityError`; la app lo trata como «permiso denegado».
- **Unidades de red / SMB:** dependen del navegador y del sistema; no se han probado (P0-F5 sigue bloqueado sin recurso UNC).
- **Móvil:** sin soporte útil; se trata como navegador sin carpetas.
- El selector nativo exige un clic humano: los E2E lo sustituyen por el sistema de archivos privado del navegador (OPFS), con el mismo contrato de handles. **No se ha probado un selector real sobre una carpeta de disco**: eso queda para una sesión manual.

## Riesgos de pérdida de datos
| Riesgo | Mitigación hoy | Pendiente |
|---|---|---|
| Sobrescribir un documento del usuario | `create-only` por defecto; `replace` solo con confirmación | La pantalla de guardado en carpeta (no existe aún) deberá usar el diálogo de confirmación |
| Borrar algo | El módulo no sabe borrar | — |
| Escritura cortada deja un archivo nuevo vacío | Un `unifc.json` vacío se reescribe; un archivo nuevo vacío no pierde datos | Historial y manifiesto atómico (P1 posteriores) |
| Corte entre dos archivos (sin atomicidad multiarchivo, hallazgo de P0) | No se escribe más de un archivo a la vez | Manifiesto/commit de ADR-01 |
| Otra persona o programa modifica la carpeta a la vez | Ninguna: no hay bloqueo | Sincronización colaborativa (fase posterior) |
| Usar la carpeta de un proyecto en otro | Vínculo por GlobalId en memoria; se suelta al cambiar de proyecto | Vínculo definitivo dentro de `unifc.json` |
| Carpeta elegida equivocada | Mensaje con el nombre de la carpeta y cuántos elementos se respetaron | — |
| `unifc/` ajena con el mismo nombre | Se reutiliza sin tocar su contenido; solo se añade `unifc.json` | Decidir si se avisa antes de añadirlo |

## Non-Goals
Historial inmutable, snapshots, sincronización colaborativa, recordar la carpeta entre visitas, guardar el IFC dentro de la carpeta, Cloudflare, cambios de diseño.

## Tasks
- [x] Adaptador, almacén y tarjeta
- [x] Pruebas unitarias: selector no soportado, cancelado y bloqueado; permiso rechazado; carpeta vacía y con datos; repetir; `unifc/` y `unifc.json` ajenos o vacíos; archivo `unifc`; disco lleno y fallo de `close`; sobrescritura; nombres peligrosos
- [x] E2E `scripts/e2e/project-folder.mjs`: Chromium en de/en/es, Chromium sin selector, Firefox y WebKit reales
- [x] Ajustes de la revisión: estado/handle coherentes, manifiesto protegido y versión entera, vínculo con el proyecto (12 pruebas nuevas, más un caso E2E de segundo proyecto)
- [x] `tsc -b`, lint (0 errores, 13 avisos que ya existían), `npm test` (349: 346 OK, 3 todo, 0 fallos), build, E2E del recorrido
- [x] Revisión y merge por la persona responsable

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-03-almacenamiento-local/` (tsc, lint, test, build, e2e-journey, e2e-project-folder; todos con `exit=0`).

## Next step
Guardar el IFC dentro de `unifc/` con `saveInProjectFolder` (confirmación visible antes de reemplazar), y recordar la carpeta entre visitas con su permiso. Después, el historial inmutable y los snapshots.

## Resultado
Fusionado en `main` (PR #79, merge `0193713`); rama borrada. El siguiente paso (vinculación persistente, almacenamiento inmutable) está planificado en `02-DOCS/wiki/sdd/p1-04/`.
