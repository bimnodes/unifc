---
title: "P1-03 — Adaptador de almacenamiento local y carpeta de proyecto"
status: in-review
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
  - `prepareProjectFolder`: crea `unifc/` y `unifc/unifc.json` (`{app, format, createdAt}`) **solo si faltan**; cuenta lo que ya existe. `name-taken` (un archivo llamado `unifc`), `foreign-manifest` (un `unifc.json` que no es de UniFC o de un formato más nuevo; no se toca).
  - `saveInProjectFolder`: política `create-only` (nunca toca un archivo existente) o `replace` (solo si el llamador confirma, tras preguntar a la persona). Rechaza nombres con ruta. Ya está probado, pero **la pantalla todavía no lo usa**: guardar el IFC sigue siendo el de siempre.
- `src/projectFolder/projectFolderStore.ts` y `ProjectFolderCard.tsx` — estado por pestaña y tarjeta en la pestaña **Exportar**. Mismas tarjetas y botones del panel, sin cambios de diseño. Textos en alemán, inglés y español.
- Sin cambios en abrir/guardar IFC (`fileAccess.ts`, `IFCViewer.tsx` intactos).

## Reglas de seguridad (cada una con prueba)
1. Nada se escribe antes de que la persona elija la carpeta y conceda el permiso de escritura; si lo rechaza, no se escribe nada.
2. Los archivos y carpetas existentes se conservan; el módulo **no llama nunca a `removeEntry`** (hay una prueba que lo vigila).
3. Un archivo existente solo se reemplaza con confirmación explícita; si la escritura falla, el original queda intacto (el navegador publica el contenido nuevo solo al `close()`).
4. Un `unifc.json` ajeno o ilegible no se toca; uno **vacío** (resto de una escritura cortada) se vuelve a escribir porque no hay nada que perder.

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
| Carpeta elegida equivocada | Mensaje con el nombre de la carpeta y cuántos elementos se respetaron | — |
| `unifc/` ajena con el mismo nombre | Se reutiliza sin tocar su contenido; solo se añade `unifc.json` | Decidir si se avisa antes de añadirlo |

## Non-Goals
Historial inmutable, snapshots, sincronización colaborativa, recordar la carpeta entre visitas, guardar el IFC dentro de la carpeta, Cloudflare, cambios de diseño.

## Tasks
- [x] Adaptador, almacén y tarjeta
- [x] Pruebas unitarias: selector no soportado, cancelado y bloqueado; permiso rechazado; carpeta vacía y con datos; repetir; `unifc/` y `unifc.json` ajenos o vacíos; archivo `unifc`; disco lleno y fallo de `close`; sobrescritura; nombres peligrosos
- [x] E2E `scripts/e2e/project-folder.mjs`: Chromium en de/en/es, Chromium sin selector, Firefox y WebKit reales
- [x] `tsc -b`, lint (0 errores, 13 avisos que ya existían), `npm test`, build, E2E del recorrido
- [ ] Revisión y merge por la persona responsable

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-03-almacenamiento-local/` (tsc, lint, test, build, e2e-journey, e2e-project-folder; todos con `exit=0`).

## Next step
Guardar el IFC dentro de `unifc/` con `saveInProjectFolder` (confirmación visible antes de reemplazar), y recordar la carpeta entre visitas con su permiso. Después, el historial inmutable y los snapshots.
