---
title: "P1-04e — Plan de vínculo persistente, migración y concurrencia (solo documentación)"
status: in-review
created: 2026-11-19
author: bimnodes
branch: docs/p1-04e-plan
---

# P1-04e — Plan de vínculo persistente, migración y concurrencia

## Intent
Dejar por escrito, antes de implementar, el desglose técnico de P1-04e: vínculo carpeta-proyecto persistente (`projectId`, `instanceId`, `clientId`), handle en IndexedDB y recuperación del permiso con gesto, manifiesto formato 2 y migración 1→2 con confirmación y respaldo verificable, testigos de operación y estrategia conservadora ante escritores independientes.

## Scope
Solo documentación: `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04e_Plan_Vinculo_Migracion_v0.1.md`. Sin código, sin conexión con la interfaz ni con el guardado IFC, sin Cloudflare, sin proyectos reales. Además, este PR **cierra el FTD de P1-04d-2** como entregado (PR #86, merge `b292ba2`), sin commits directos en `main`.

## Decisiones propuestas (pendientes)
D11 `instanceId` aleatorio · D12 varios vínculos por proyecto, uno activo · D13 confirmación de `advanced-by-other` · D14 arnés de desarrollo para la sesión manual · D15 tres PR (e-1 identidad y vínculo, e-2 migración, e-3 conexión y arnés, con la sesión manual condicionando e-3) · D16 carpetas nuevas del código nuevo ya en formato 2 · D17 relación IFC-carpeta por hash solo en acciones explícitas · D18 ampliación de los nombres reservados del guardado genérico.

## Non-Goals
Implementar nada; interfaz (P1-04f); resolución de bifurcaciones; commit v2; limpieza; Cloudflare; proyectos reales.

## Tasks
- [x] FTD de P1-04d-2 cerrado como entregado
- [x] Plan técnico de P1-04e con matriz de pruebas E01-E20 y sesión manual M1-M12
- [ ] Decisión de la persona responsable sobre D11-D18
- [ ] Revisión y merge

## Next step
Con D11-D18 decididas, P1-04e-1 (identidad y vínculo).
