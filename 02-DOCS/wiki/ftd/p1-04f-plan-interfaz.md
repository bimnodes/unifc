---
title: "P1-04f — Plan de la interfaz mínima del almacenamiento versionado (solo documentación)"
status: shipped
created: 2026-11-19
author: bimnodes
branch: docs/p1-04f-plan
---

# P1-04f — Plan de la interfaz mínima del almacenamiento versionado

## Intent
Dejar por escrito, antes de implementar, cómo se integran con los mínimos cambios las piezas ya aprobadas (el controlador `FolderBinding` de P1-04e) con la tarjeta de carpeta del Export y el guardado IFC real, detrás del indicador experimental de D5.

## Scope
Solo documentación: `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04f_Plan_Interfaz_v0.1.md`. Sin código, sin cambios en el guardado IFC ni en la interfaz, sin Cloudflare, sin proyectos reales, sin tocar las evidencias de P1-04e.

## Qué contiene el plan
Estado real del código; alcance y exclusiones; flujo exacto de la interfaz al almacenamiento; cambios por archivo; contratos de datos, resultados y fases; decisiones **D19–D35** pendientes; matriz de pruebas F01–F23 (automática/manual) y criterios de aceptación; riesgos y rollback; desglose en cuatro entregas (f-1 composición compartida, f-2 puerta y aislamiento, f-3 tarjeta y guardado, f-4 E2E y sesión manual).

Hallazgo clave: el guardado IFC actual **no es determinista** (GlobalIds nuevos del conjunto de propiedades en cada composición), lo que condiciona «repetir el mismo contenido» y la línea base de cambios pendientes (D21, D22).

## Non-Goals
Implementar nada; historial de versiones; P1-05, P1-06, P1-07; despliegue.

## Tasks
- [x] Revisión del código real y de los contratos (IFCViewer, ExportView, P1-03, FolderBinding, almacén, E20, `check-dist`)
- [x] Plan P1-04f v0.3 (tras las auditorías primera y segunda: línea base ligada al vínculo, protocolo de intentos para `unknown`, política de IndexedDB) con decisiones D19–D35, matriz F01–F23 y desglose en entregas
- [x] Primera auditoría independiente (PR #91, SHA `f0f5319`): arquitectura aceptada, correcciones A–D aplicadas en v0.2
- [x] Segunda auditoría independiente (SHA `2309faf`): correcciones A–D aprobadas, D19–D26 y D28–D35 aceptadas, D27 abierta; precisiones 1-4 aplicadas en v0.3
- [x] Auditoría final del plan v0.3 (aprobado por la persona responsable)
- [x] Decisión de la persona responsable: D19–D26 y D28–D35 aprobadas; **D27 sigue abierta** (comando de Cloudflare Pages por confirmar antes de P1-04f-2)
- [x] Merge del PR documental (PR #91, merge `3f2d1a5`)

## Next step
P1-04f-1 (composición compartida del IFC): ver `p1-04f-1-compose-ifc.md`.

**Dependencia propuesta (pendiente de decisión y de revisión independiente; el plan v0.3 no se modifica):** P1-04f-3 no podrá guardar versiones IFC reales hasta que esté implementada y validada la corrección de los guardados sucesivos (`p1-04f-1b-successive-saves.md`, D39).
