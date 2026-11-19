---
title: "P1-04d — Plan de recuperación (solo documentación)"
status: shipped
created: 2026-11-19
author: bimnodes
branch: docs/p1-04d-plan
---

# P1-04d — Plan de recuperación

## Intent
Dejar por escrito, antes de implementar, el desglose técnico de la recuperación: `recover()` de solo lectura con verificación de la cadena completa, y `repair()` como operación aparte con vista previa, respaldo verificado y confirmación explícita.

## Scope
Solo documentación: `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04d_Plan_Recuperacion_v0.1.md`. Sin código, sin reparaciones, sin conexión con el guardado de UniFC. Además, este PR **cierra el FTD de P1-04c** como entregado (PR #83, merge `e8c2db1`), como manda la regla de no hacer commits directos en `main`.

## Decisiones (aprobadas en la revisión)
D7 solo diagnosticar bifurcaciones (sin commit v2); D8 respaldos y diarios en `unifc/recovery/`, solo ampliables; D9 `recover` en modo `chain` por defecto, con modo `head`, progreso y cancelación; D10 dos PR (`recover` y `repair`).

## Correcciones de la revisión
1. **R2 y respaldos:** publicar un commit pendiente puede reemplazar un HEAD anterior válido; todo reemplazo exige respaldo verificado de los bytes originales; casos de hueco ausente, vacío, válido anterior y dañado documentados.
2. **Idempotencia:** `already-applied` se decide por el estado resultante verificado (`expected`), aunque cambie el fingerprint, sin escribir; un estado distinto del esperado bloquea el plan (`stale-plan`).
3. **Concurrencia:** el fingerprint y Web Locks no excluyen entre navegadores o equipos; D19 es ahora una carrera determinista donde ambos comprueban antes de escribir, sin prometer detección a tiempo; un conflicto no verificable es `unknown`, nunca éxito.
4. **Seguridad:** ningún plan ejecutable con `complete:false`, bifurcación, formato futuro, proyecto ajeno o ambigüedad; contrato `ReadOnlyStorage` (`capabilities, read, size, exists, list`) sobre el adaptador v2, con pruebas de la separación (D27).
5. Plan general P1-04 (§4.5) alineado: las reparaciones son R1-R3, todas escrituras de un hueco de HEAD.

Matriz: D13, D14, D19, D22 reescritas; nuevas D24-D27.

## Non-Goals
Implementar nada; Cloudflare; proyectos reales.

## Tasks
- [x] FTD de P1-04c cerrado como entregado
- [x] Plan técnico de P1-04d con matriz de pruebas D01-D27
- [x] Decisión de la persona responsable sobre D7-D10
- [x] Revisión y merge (PR #84, merge `838951e`)

## Next step
P1-04d-1 (`recover`, solo lectura).
