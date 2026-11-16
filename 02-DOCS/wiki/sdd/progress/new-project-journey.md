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
| 4 conexión | T015 a T018 | mergeado (#58) |
| 5 archivos | T019 a T028 | mergeado (#59) |
| 6 planos de fondo | T029 a T037 | mergeado (PR de F3) |

## Decision queue

> 2026-11-16: el usuario aprobó las capturas y todas las decisiones Q1 a Q17 tal como están. Funcionalidad cerrada.

- [review-after] Q1 — Las plantas por defecto del recorrido son 0 inferiores y 2 superiores (EG, 1.OG, 2.OG); la spec no fija un valor inicial, solo los límites. Asumido en `journeyState.ts` (`DEFAULT_BELOW`, `DEFAULT_ABOVE`). Tarea T007.
- [review-after] Q2 — Con plantas tomadas de un IFC vinculado sin ninguna a cota 0, los contadores no las reconstruyen (se editan una a una); la pantalla de plantas (T013, T022) debe desactivar los contadores en ese caso. Revisor del PR 2, hallazgo L8. Tarea T007.
- [review-after] Q3 — Con una confirmación abierta, los eventos `fileFailed`, `addAttachment` y `addPlan` se descartan sin aviso; la pantalla no puede lanzarlos mientras hay un diálogo abierto. Revisor del PR 2, hallazgo L12 (aceptado). Tarea T007.
- [review-after] Q4 — El recorrido se abrió solo con `?journey=1` hasta el PR 4, que quita la marca (T015); así `main` nunca quedó con «Crear proyecto» a medias. Resuelto en el PR 4. Tarea T011.
- [review-after] Q5 — Un modelo sin geometría (todo proyecto nuevo) hace que el cargador del visor registre `Cannot read properties of undefined (reading 'index')`; el editor queda usable con la rejilla vacía. El error ya existía antes de este trabajo (también en el flujo antiguo) y el guion e2e lo declara como excepción conocida. Quitar la causa (no cargar nada en el visor si el proyecto es nuevo) se deja para más adelante. Tarea T011.
- [review-after] Q6 — `ProgressForm` tenía los textos de carga escritos en español dentro del código (incumplía la constitución 3.1); se pasaron a claves de traducción en los tres idiomas porque el recorrido termina en esa pantalla. Estaba fuera del plan, es un cambio pequeño. Tarea T015.
- [review-after] Q7 — La pantalla de archivos no lleva el botón doble «Sí, tengo archivos / No, empiezo desde cero» del boceto: el botón «Saltar» ya cubre el «no» y evita un clic más. Se mantienen la zona de arrastre y la lista de qué hace cada tipo. Tarea T021.
- [review-after] Q8 — Cuando se vincula otro IFC y el usuario conserva sus plantas editadas, el nuevo IFC queda vinculado y las plantas siguen siendo las suyas (son dos preguntas separadas, como pide la spec). Tarea T022.
- [review-after] Q9 — Se añadieron los eventos `removeAttachment` y `unlinkIfc` (no estaban en el plan): sin ellos un archivo elegido por error no se podía quitar. Quitar el IFC vinculado deja las plantas que ya se habían tomado. Tarea T021.
- [review-after] Q10 — Para leer la unidad de longitud de un IFC de más de 256 MB, la lectura condensada ahora conserva `IFCUNITASSIGNMENT`, `IFCSIUNIT`, `IFCCONVERSIONBASEDUNIT` e `IFCMEASUREWITHUNIT` (sentencias pequeñas). Tarea T020.
- [review-after] Q11 — Si el modelo vinculado no se puede dibujar en la vista previa, el recorrido sigue y vuelve a mostrar los bloques con un aviso; las plantas no se pierden. En el editor, el mismo fallo se avisa en la franja del modelo vinculado. Tareas T023, T025.
- [review-after] Q12 — El editor enmarca la cámara sobre el modelo vinculado cuando llega, porque un proyecto generado no tiene geometría propia; en un proyecto reabierto con un modelo propio con geometría, también lo enmarca. Tarea T025.
- [review-after] Q13 — Si el usuario abre un diálogo (salir) mientras se lee un IFC grande, o deja la pantalla de archivos antes de que termine la lectura, ese archivo se descarta sin aviso (el resultado tardío no se aplica a otra pantalla). Revisor del PR 5, hallazgo L26 (aceptado en parte). Tarea T021.
- [review-after] Q14 — Un plano se pone en la planta baja al subirlo y se abre su pantalla de ajuste; si el usuario cambia o quita esa planta después, el plano deja de dibujarse y la lista de archivos lo avisa («esa planta ya no existe»); el archivo sigue como adjunto en el IFC. Tarea T033.
- [review-after] Q15 — Hasta que el usuario mide la escala, un plano vale 1 metro por unidad del dibujo (un PDF sale de unos 600 m y un DXF en milímetros de kilómetros): es lo que fija la spec; la pantalla de ajuste lo explica en dos pasos (escala, posición). Tarea T033.
- [review-after] Q16 — Del DXF solo se leen LINE, LWPOLYLINE, POLYLINE, CIRCLE y ARC del espacio modelo y visibles; no se leen bloques (INSERT), texto ni arcos de polilínea (bulge). El plano se coloca por la esquina inferior izquierda de su dibujo (con un margen del 2 %), no por el 0,0 del archivo. Se rechaza un DXF de más de 30 MB, de más de 200 000 trazados o con coordenadas fuera de rango. Tarea T032.
- [review-after] Q17 — La alineación se hace arrastrando contra el contorno del edificio generado (14 × 10 m), no contra el IFC vinculado, cuyo tamaño no se conoce al subir el plano. Tarea T033.
