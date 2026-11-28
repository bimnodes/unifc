---
author: bimnodes
branch: work/2026-11-27
status: done
merged: 2026-11-28
pr: #137
---

# FTD index

One feature document per change: intent, scope, checklist, evidence, next step.

| Feature | Date | Status |
|---|---|---|
| [3D IFC viewer for empty projects](3d-ifc-viewer.md) | 2026-11-03 | ✅ Shipped |
| [Fix Cloudflare build: `three` types](fix-cloudflare-build-three-types.md) | 2026-11-04 | ✅ Shipped |
| [Lazy-load IFC viewer and web-ifc](lazy-load-ifc-viewer.md) | 2026-11-04 | ✅ Shipped and verified |
| [Loading indicator](loading-indicator.md) | 2026-11-04 | ✅ Shipped and verified |
| [Shared language state](shared-language-context.md) | 2026-11-04 | ✅ Shipped and verified |
| [Language selector in every browser](language-selector-cross-browser.md) | 2026-11-04 | ✅ Shipped and verified |
| [Code review hardening](code-review-hardening.md) | 2026-11-04 | ✅ Shipped and verified |
| [Project setup side panel](project-setup-panel.md) | 2026-11-04 | ✅ Shipped (PR #16) |
| [Project setup saved inside the IFC](project-setup-persistence.md) | 2026-11-05 | ✅ Shipped and verified (PR #18) |
| [Project setup pre-filled from the IFC](project-setup-native-read.md) | 2026-11-05 | ✅ Shipped (PR #20) |
| [Project setup written to the IFC's standard places](project-setup-native-write.md) | 2026-11-05 | ✅ Shipped (PR #22) |
| [Project setup: clearing data and large files](project-setup-clear-and-speed.md) | 2026-11-06 | ✅ Shipped (PR #24) |
| [Editable project title and UniFC logo](editable-title-and-logo.md) | 2026-11-06 | ✅ Shipped and verified (PR #28) |
| [Home header like the editor, and saving next to the opened file](home-header-and-save-location.md) | 2026-11-06 | ✅ Shipped and verified (PRs #30–#32) |
| [Structure and Documentation panels](structure-and-documentation-windows.md) | 2026-11-06 | ✅ Shipped and verified (PRs #33–#41) |
| [«Crear proyecto» como recorrido por pantallas](new-project-journey.md) | 2026-11-15 | ✅ Shipped (PRs #54–#60; pending list inside) |
| [Quitar el IFC vinculado libera las plantas](unlink-ifc-resets-levels.md) | 2026-11-16 | ✅ Shipped |
| [Uso mixto con varias opciones y pantalla de plantas](journey-use-and-levels-ui.md) | 2026-11-16 | ✅ Shipped (PR #62) |
| [Dirección en la primera pantalla y mapa de Google Maps](journey-address-and-map.md) | 2026-11-16 | ✅ Shipped |
| [Dirección desde un enlace, enlaces cortos y márgenes](journey-address-from-link.md) | 2026-11-16 | ✅ Shipped (PR #64) |
| [Modo oscuro legible y «IFC speichern»](dark-mode-and-save-ifc.md) | 2026-11-16 | ✅ Shipped |
| [Recorrido: solo IFC, archivos por nivel, equipo con contacto y catálogo HLSK](journey-files-team-catalog.md) | 2026-11-16 | ✅ Shipped |
| [Kostengruppen completas, planos que vuelven solos, guardado en el sitio](catalog-tree-and-plan-reopen.md) | 2026-11-16 | ✅ Shipped |
| [Ajustes de vista, unidades del proyecto, valores por Kostengruppe y escala de PDF](view-settings-units-pdf-scale.md) | 2026-11-17 | ✅ Shipped (PR #69) |
| [Struktur con vistas 3D por nivel y habitación, slider vertical y view cube](struktur-vistas-3d-slider-viewcube.md) | 2026-11-17 | ✅ Shipped (PR #70) |
| [PDFs más nítidos: resolución adaptativa](pdf-resolucion-adaptativa.md) | 2026-11-18 | ✅ Shipped (PR #75) |

| [Snap en líneas vectoriales de PDF al reescalar](pdf-snap-reescalado.md) | 2026-11-18 | ✅ Shipped (PR #73 spec, #74) |
| [P1-01 Pruebas de regresión y diagnóstico de la identidad IFC](p1-01-identidad-ifc.md) | 2026-11-18 | ✅ Shipped (PR #77) |
| [P1-02 Cabecera FILE_NAME válida e Identification estable en planos](p1-02-cabecera-e-identificacion-planos.md) | 2026-11-18 | ✅ Shipped (PR #78) |
| [P1-03 Adaptador de almacenamiento local y carpeta de proyecto](p1-03-almacenamiento-local.md) | 2026-11-18 | ✅ Shipped (PR #79) |
| [P2.0 Anlagenstruktur (prototipo) y Geschosse und Räume](p2-0-anlagenstruktur-y-geschosse-raeume.md) | 2026-11-27 | ✅ Shipped |
| [Pantalla principal: «abrir un proyecto» se divide en dos](home-abrir-proyecto-dividido.md) | 2026-11-27 | ✅ Shipped |

## Open decisions
- `three@0.135.0` (pinned) vs peer dependency `three@0.149` of `web-ifc-three`: left as is until a real runtime problem appears.
| [P1-04 Almacenamiento inmutable, manifiesto transaccional y vínculo persistente](p1-04-almacenamiento-inmutable.md) | 2026-11-18 | 🚧 In progress (plan aprobado; P1-04a) |
| [P1-04a Contratos del almacenamiento y banco de pruebas](p1-04a-contratos-banco-pruebas.md) | 2026-11-18 | ✅ Shipped (PR #81) |
| [P1-04b Almacén de blobs inmutables](p1-04b-almacen-blobs.md) | 2026-11-18 | ✅ Shipped (PR #82) |
| [P1-04c Commits inmutables y puntero transaccional HEAD](p1-04c-commits-head.md) | 2026-11-19 | ✅ Shipped (PR #83) |
| [P1-04d Plan de recuperación](p1-04d-plan-recuperacion.md) | 2026-11-19 | ✅ Shipped (PR #84) |
| [P1-04d-1 recover(): recuperación de solo lectura](p1-04d-1-recover.md) | 2026-11-19 | ✅ Shipped (PR #85) |
| [P1-04d-2 planRepair() y repair(): reparaciones R1-R3](p1-04d-2-repair.md) | 2026-11-19 | ✅ Shipped (PR #86) |
| [P1-04e Plan de vínculo, migración y concurrencia](p1-04e-plan-vinculo.md) | 2026-11-19 | ✅ Shipped (PR #87) |
| [P1-04e-1 Identidad, manifiesto 2 y registro de vínculos](p1-04e-1-identity.md) | 2026-11-19 | ✅ Shipped (PR #88) |
| [P1-04e-2 Migración del manifiesto formato 1 → 2](p1-04e-2-migration.md) | 2026-11-19 | ✅ Shipped (PR #89) |
| [P1-04e-3 Controlador FolderBinding, arnés y sesión manual](p1-04e-3-controller.md) | 2026-11-19 | ✅ Shipped (PR #90, merge `110d83e`) |
| [P1-04f Plan de la interfaz mínima del almacenamiento versionado](p1-04f-plan-interfaz.md) | 2026-11-19 | ✅ Shipped (PR #91; plan v0.3 aprobado) |
| [P1-04f-1 Composición compartida del IFC](p1-04f-1-compose-ifc.md) | 2026-11-19 | ✅ Shipped (PR #92, merge `ae443bc`) |
| [P1-04f-1b Guardados IFC sucesivos sin pérdida](p1-04f-1b-successive-saves.md) | 2026-11-19 | ✅ Shipped (PR #94, merge `d1cd9b6`; D37 cerrada por excepción documentada; comprobación con el selector nativo de Chrome/Edge pendiente) |
| [P1-04f-2 Puerta y aislamiento de la carpeta con versiones](p1-04f-2-puerta-aislamiento.md) | 2026-11-20 | ✅ Shipped (PR #96, merge `788eda9`; D27 cerrada con la confirmación del panel de Cloudflare Pages) |
| [P1-04f-3 Tarjeta experimental y guardado de versiones IFC](p1-04f-3-tarjeta-y-guardado-de-versiones.md) | 2026-11-20 | 🔎 In review (PR de f-3; pendiente de auditoría; sesión manual y E2E completo en f-4) |
| [S0 Alinear con la spec maestra P0 y coordinación automática](s0-spec-maestra-y-coordinacion.md) | 2026-11-21 | ✅ Shipped (PR #101 y #102; Claude en la nube pendiente de credencial; spec en `02-DOCS/wiki/sdd/p0-unifc/`) |
| [P1-05a Identidad estable del catálogo HLSK y lectura por identidad](p1-05a-identidad-catalogo.md) | 2026-11-21 | ✅ Shipped (sin cambio de bytes de salida; P1-05b pendiente de autorización) |
| [P1-05b Writer del catálogo que preserva GlobalId (D1–D3)](p1-05b-writer-preservador.md) | 2026-11-22 | ✅ Shipped (cambia los bytes solo si cambia el catálogo; P1-05c y d pendientes de autorización) |
| [Vorlage de la Anlagenstruktur (DIN 276 HLS) y tarjetas divididas](vorlage-anlagenstruktur-hls.md) | 2026-11-27 | ✅ Shipped (prototipo; Safari sin sobrescritura) |
| [Pantalla principal en dos pasos (qué tratar → crear o abrir)](home-dos-pasos.md) | 2026-11-28 | ✅ Shipped |

## Next
Fusionado en main el 2026-11-28 (ccb39d4).
