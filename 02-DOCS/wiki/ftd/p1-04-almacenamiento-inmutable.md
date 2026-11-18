---
title: "P1-04 — Almacenamiento inmutable, manifiesto transaccional y vínculo persistente"
status: in-progress
created: 2026-11-18
author: bimnodes
branch: docs/p1-04-plan
---

# P1-04 — Almacenamiento inmutable, manifiesto transaccional y vínculo persistente

## Intent
Pasar de «una carpeta preparada» (P1-03) a una carpeta donde guardar el proyecto sin riesgo de pérdida: contenido inmutable direccionado por hash, un punto de confirmación único, recuperación ante cortes y un vínculo persistente carpeta↔proyecto.

## Scope
Arquitectura **aprobada con ajustes** (decisiones D1-D6 y siete condiciones: resultado desconocido, semántica real del adaptador, confirmación lógica frente a durabilidad, recuperación de solo lectura, migración controlada, copias con el mismo GlobalId, pruebas de concurrencia y bifurcación). Plan completo, entregas P1-04a…f y matriz de pruebas en `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04_Plan_Tecnico_v0.1.md`.

## Entregas
| Entrega | Estado |
|---|---|
| P1-04a Contratos y banco de pruebas | autorizada |
| P1-04b…f | pendientes de autorización individual |

## Non-Goals
Historial de eventos, snapshots del dominio, colaboración, Cloudflare, writer del catálogo (P1-05), recolección de basura de blobs.

## Tasks
- [x] Plan técnico y desglose en entregas verificables
- [x] Revisión del alcance y decisiones D1-D6 registradas
- [ ] P1-04a · [ ] P1-04b · [ ] P1-04c · [ ] P1-04d · [ ] P1-04e (sesión manual D6 antes del merge) · [ ] P1-04f

## Next step
P1-04a (contratos y banco de pruebas con inyección de fallos), en su propia rama y PR.
