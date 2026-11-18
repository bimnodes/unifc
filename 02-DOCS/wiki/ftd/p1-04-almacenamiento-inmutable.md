---
title: "P1-04 — Almacenamiento inmutable, manifiesto transaccional y vínculo persistente (plan)"
status: proposed
created: 2026-11-18
author: bimnodes
branch: docs/p1-04-plan
---

# P1-04 — Almacenamiento inmutable, manifiesto transaccional y vínculo persistente

## Intent
Pasar de «una carpeta preparada» (P1-03) a una carpeta donde guardar el proyecto sin riesgo de pérdida: contenido inmutable direccionado por hash, un punto de confirmación único, recuperación ante cortes y un vínculo persistente carpeta↔proyecto.

## Scope
**Solo el plan.** No hay código de P1-04 ni PR de implementación hasta revisar el alcance. El plan completo, con las entregas P1-04a…f, la matriz de pruebas y las decisiones abiertas, está en `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04_Plan_Tecnico_v0.1.md`.

## Non-Goals
Historial de eventos, snapshots del dominio, colaboración, Cloudflare, writer del catálogo (P1-05), recolección de basura de blobs.

## Tasks
- [x] Plan técnico y desglose en entregas verificables
- [ ] Revisión del alcance por la persona responsable
- [ ] Decisiones D1-D6 del plan

## Next step
Tras la revisión: P1-04a (contratos y banco de pruebas con inyección de fallos), en su propia rama y PR.
