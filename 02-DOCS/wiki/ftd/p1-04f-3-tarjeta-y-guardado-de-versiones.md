---
title: "P1-04f-3 — Tarjeta experimental y guardado de versiones IFC"
status: in-review
created: 2026-11-20
author: bimnodes
branch: feat/p1-04f-3-versioned-save
---

# P1-04f-3 — Tarjeta y guardado de versiones

## Intent
Completar la tarjeta experimental de la carpeta con versiones (la puerta de P1-04f-2) con todas las acciones, fases y mensajes de §5.2 y §5.3 del plan (`02-DOCS/wiki/sdd/p1-04/UniFC_P1-04f_Plan_Interfaz_v0.1.md`, v0.3) y conectar «Guardar versión» con el editor mediante `VersionSource` (§5.1). **Visible solo en desarrollo o en una compilación de pruebas** (D19, D25): la compilación de producción no cambia de comportamiento ni contiene la tarjeta. Base: `main` @ `98a2ecd`.

## Scope
- **Producción (sin código experimental):** `src/projectSetup/versionSource.ts` (solo tipos), `IFCViewer.tsx` (construye el `versionSource`: lee las entradas del último render por referencia, compone con `composeIfcBytes`, no cambia ningún estado, no toca `hasUnsaved`), `PropertiesDock.tsx` y `ExportView.tsx` (reenvían la prop; el único `import()` dinámico sigue en `ExportView`).
- **Zona experimental:** `versions.ts` (líneas base §5.5, intentos §5.6, política del registro §5.7, revalidación antes de cada llamada al controlador), `messages.ts` (vista pura de la tarjeta), `useVersionedFolder.ts`, `VersionedFolderCard.tsx`, `controller.ts` (añade la instancia de `versions`), textos DE/EN/ES propios (`folderStore.`).
- **Sin cambios:** `folderBinding.ts`, `migration.ts`, el almacén versionado, los escritores IFC, `composeIfc.ts`, «Guardar IFC» / «Guardar como» / «Descargar», `ProjectFolderCard`, PR #95.
- `composeIfc.test.ts`: la prueba F14 que exigía una sola llamada a `composeIfcBytes(` en `IFCViewer.tsx` pasa a exigir **dos** (el guardado y el `versionSource`) y que la composición de versión no establece ningún estado.

## Decisiones de implementación (dentro del plan)
- **Proyecto de la tarjeta:** solo `versionSource.projectId` (F23); `ExportView` ya no lee los bytes para la tarjeta experimental; la tarjeta de P1-03 conserva su cálculo.
- **Edición:** contador que sube cuando cambia cualquier entrada de la composición (identidad de `src`, valores, catálogo, unidades, vistas, planos). Tras «Guardar IFC» los bytes de origen cambian, así que la versión pasa a «pendiente»: conservador, como pide el plan.
- **Sesión:** el `sessionId` del editor (el contador de `App`), como texto.
- **Gesto:** `choose` y `reconnect` llaman al controlador de forma síncrona desde el `onClick` (sin `await` previo; probado con `userActivation`).
- **«Cancelar» de la adopción:** el plan lo menciona; el controlador no ofrece una operación de cancelar y no se modifica, así que la tarjeta ofrece «Adoptar» y «Elegir otra carpeta». Límite declarado.
- **Nombre de carpeta mostrado:** el que da el controlador (la subcarpeta `unifc`), no el de la carpeta elegida.
- **Intento fallido sin certeza** (`aborted`, `failed`, estados desconocidos) → `unresolved` (se puede comprobar); los que el controlador asegura que no publicaron nada (`denied`, `blocked`, `conflict`, `too-large`…) → `discarded`.
- **D35:** sonda real de IndexedDB (`getClientId`) al montar; la durabilidad se vuelve a leer en cada render y antes de cada operación; si deja de ser duradera, se bloquea lo posterior sin dar por cancelada una escritura en curso.
- **D28:** el límite de 50 MiB es solo del guardado versionado (se rechaza antes de componer si los bytes reales del IFC de origen superan el límite —`versionSource.sourceSize()`, sin composición ni vista condensada—, y después sobre `snapshot.data.length`; el controlador la repite); no afecta al guardado tradicional.

## Tasks
- [x] `versionSource`, composición sin estado, edición y puente por `PropertiesDock` → `ExportView`
- [x] Fases y botones de §5.3; resultados de §5.2; regla S (obsoleto no pinta ni mueve nada)
- [x] Línea base ligada a sesión, edición, vínculo efectivo y HEAD verificado (§5.5)
- [x] Protocolo de intentos (§5.6): hash, revalidación sin `await` antes de `binding.save()`, `unknown` no es éxito, comprobar → published / not-published / unresolved, reintento con los mismos bytes, versión nueva aparte con aviso
- [x] D35 (registro no duradero) y D28 (50 MiB solo para versiones)
- [x] Textos DE/EN/ES de todas las fases, resultados y botones
- [x] Pruebas F03–F11, F13, F19–F23 (integración con controlador real); E2E del flujo completo; aislamiento del paquete
- [ ] Auditoría independiente; fusión solo con autorización expresa (el merge despliega a producción)

## Resultados (evidencia en `evidence/p1-04f-3/`)
Ver `evidence/p1-04f-3/README.md`: qué pruebas se hicieron, cuáles son parciales y cuáles quedan para f-4.

## Non-Goals
La sesión manual con el selector nativo (M-F1…M-F9), el E2E completo `versioned-folder.mjs`, F12, F18 y el cierre (todo ello P1-04f-4); lista de versiones, abrir/restaurar; rendimiento (E4, D37); cambiar Cloudflare.

## Next step
Auditoría independiente de este PR; después P1-04f-4, que no empieza.
