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
| 2 estado y claves | T006 a T009, T039, T040 | mergeado (#56) |
| 3 pantallas | T041, T010 a T014 | mergeado (#57) |
| 4 conexión | T015 a T018 | en curso |

## Decision queue

- [review-after] Q1 — Las plantas por defecto del recorrido son 0 inferiores y 2 superiores (EG, 1.OG, 2.OG); la spec no fija un valor inicial, solo los límites. Asumido en `journeyState.ts` (`DEFAULT_BELOW`, `DEFAULT_ABOVE`). Tarea T007.
- [review-after] Q2 — Con plantas tomadas de un IFC vinculado sin ninguna a cota 0, los contadores no las reconstruyen (se editan una a una); la pantalla de plantas (T013, T022) debe desactivar los contadores en ese caso. Revisor del PR 2, hallazgo L8. Tarea T007.
- [review-after] Q3 — Con una confirmación abierta, los eventos `fileFailed`, `addAttachment` y `addPlan` se descartan sin aviso; la pantalla no puede lanzarlos mientras hay un diálogo abierto. Revisor del PR 2, hallazgo L12 (aceptado). Tarea T007.
- [review-after] Q4 — El recorrido se abrió solo con `?journey=1` hasta el PR 4, que quita la marca (T015); así `main` nunca quedó con «Crear proyecto» a medias. Resuelto en el PR 4. Tarea T011.
- [review-after] Q5 — Un modelo sin geometría (todo proyecto nuevo) hace que el cargador del visor registre `Cannot read properties of undefined (reading 'index')`; el editor queda usable con la rejilla vacía. El error ya existía antes de este trabajo (también en el flujo antiguo) y el guion e2e lo declara como excepción conocida. Quitar la causa (no cargar nada en el visor si el proyecto es nuevo) se deja para más adelante. Tarea T011.
- [review-after] Q6 — `ProgressForm` tenía los textos de carga escritos en español dentro del código (incumplía la constitución 3.1); se pasaron a claves de traducción en los tres idiomas porque el recorrido termina en esa pantalla. Estaba fuera del plan, es un cambio pequeño. Tarea T015.
