---
type: progress
title: Progreso — Recorrido de nuevo proyecto
description: Libro de avance de la implementación por tareas y cola de decisiones del recorrido de nuevo proyecto.
tags: [sdd, progress]
topic: sdd
slug: new-project-journey
---

# Progreso — `new-project-journey`

## Avance

| PR | Tareas | Estado |
| --- | --- | --- |
| 0 documentación | spec, plan, tareas, análisis | mergeado (#54) |
| 1 núcleo | T001 a T005, T038 | mergeado (#55) |
| 2 estado y claves | T006 a T009, T039, T040 | en curso |

## Decision queue

- [review-after] Q1 — Las plantas por defecto del recorrido son 0 inferiores y 2 superiores (EG, 1.OG, 2.OG); la spec no fija un valor inicial, solo los límites. Asumido en `journeyState.ts` (`DEFAULT_BELOW`, `DEFAULT_ABOVE`). Tarea T007.
- [review-after] Q2 — Con plantas tomadas de un IFC vinculado sin ninguna a cota 0, los contadores no las reconstruyen (se editan una a una); la pantalla de plantas (T013, T022) debe desactivar los contadores en ese caso. Revisor del PR 2, hallazgo L8. Tarea T007.
- [review-after] Q3 — Con una confirmación abierta, los eventos `fileFailed`, `addAttachment` y `addPlan` se descartan sin aviso; la pantalla no puede lanzarlos mientras hay un diálogo abierto. Revisor del PR 2, hallazgo L12 (aceptado). Tarea T007.
