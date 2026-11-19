---
title: "P1-04d — Plan de recuperación (solo documentación)"
status: in-review
created: 2026-11-19
author: bimnodes
branch: docs/p1-04d-plan
---

# P1-04d — Plan de recuperación

## Intent
Dejar por escrito, antes de implementar, el desglose técnico de la recuperación: `recover()` de solo lectura con verificación de la cadena completa, y `repair()` como operación aparte con vista previa, respaldo verificado y confirmación explícita.

## Scope
Solo documentación: `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04d_Plan_Recuperacion_v0.1.md`. Sin código, sin reparaciones, sin conexión con el guardado de UniFC. Además, este PR **cierra el FTD de P1-04c** como entregado (PR #83, merge `e8c2db1`), como manda la regla de no hacer commits directos en `main`.

## Decisiones pendientes
D7 (bifurcaciones), D8 (ubicación de respaldos y diarios), D9 (verificación completa por defecto), D10 (dos PR: `recover` y `repair`).

## Non-Goals
Implementar nada; Cloudflare; proyectos reales.

## Tasks
- [x] FTD de P1-04c cerrado como entregado
- [x] Plan técnico de P1-04d con matriz de pruebas D01-D23
- [ ] Decisión de la persona responsable sobre D7-D10
- [ ] Revisión y merge

## Next step
Con D7-D10 decididas, P1-04d-1 (`recover`).
