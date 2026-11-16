---
author: bimnodes
branch: main
status: done
merged: 2026-11-15
merged_by: bimnodes
---

# Feature: «Crear proyecto» como recorrido por pantallas

## Intent
Que crear un proyecto sea un recorrido tipo juego: una pregunta por pantalla, con el edificio en 3D creciendo a la derecha. Hecho con ASDD (spec, plan, tareas, análisis y revisión por tarea en `02-DOCS/wiki/sdd/`).

## Scope (hecho, PR #54 a #60)
- 9 pasos: nombre, archivos, tipo, uso, plantas (inferiores y superiores aparte), lugar, equipo, fase HOAI, resumen. Atrás, saltar, teclado, aviso de salida; textos en de/en/es.
- IFC vinculado (uno solo): se adoptan sus plantas (m, mm, pies) y su geometría se ve por el worker; el IFC generado es independiente y solo guarda el nombre. El editor lo dibuja en solo lectura; al reabrir pide volver a indicarlo.
- PDF (con página) y DXF como plano de fondo bajo su planta: escala por dos puntos, arrastre; DWG solo adjunto.
- Dependencias: `pdfjs-dist` 6.4.299 y `dxf-parser` 1.1.2 (ver `02-DOCS/wiki/sdd/decisions.md`).

## Checklist
- [x] PR 0 a 6 mergeados; ramas borradas en GitHub y en local
- [x] `npx tsc -b`, `npm run lint` (0 errores), `npm test` (157) verdes
- [x] Guion e2e de las tres fases verde (`node scripts/e2e/new-project-journey.mjs --phase all`)
- [x] Capturas y decisiones Q1 a Q17 aprobadas por el usuario (2026-11-16)

## Evidence
- Capturas: `02-DOCS/wiki/sdd/evidence/new-project-journey/`
- Libro de avance y cola de decisiones: `02-DOCS/wiki/sdd/progress/new-project-journey.md`
- Spec, plan y análisis: `02-DOCS/wiki/sdd/{specs,plans,analysis}/new-project-journey.md`

## Next step — pendiente (nada empezado; elegir qué sigue)
1. **Mapa en el paso «Lugar»** (el boceto lo marcaba como propuesta opcional): no construido.
2. **Planos de fondo**: alinear contra el IFC vinculado y no contra el contorno de 14 × 10 m; escala inicial más sensata que 1 m por unidad; DXF con bloques (INSERT), texto y arcos de polilínea; que los planos sobrevivan al reabrir (hoy no se guardan); releer el PDF una sola vez al cambiar de página.
3. **Pequeños cabos** (Q13 y otros): un IFC grande que termina de leerse con un diálogo abierto se descarta sin aviso; aviso de lint `set-state-in-effect` en `BuildingPreview.tsx`.
4. **Error ya existente (Q5)**: el cargador del visor registra `mergeBufferGeometries` con un modelo sin geometría (todo proyecto nuevo); el editor funciona, pero convendría no llamarlo cuando no hay geometría.
5. **Auditoría de textos escritos en el código** fuera del recorrido (se arregló `ProgressForm`; no se revisó el resto de la app).
6. **Fuera de alcance de la spec (ideas)**: borradores del recorrido, recordar archivos entre sesiones, varios IFC vinculados, DWG de fondo, convertir planos en 3D, editar el vinculado.
7. Convención: la constitución §3.2 pide `src/components/`; el repo ya no la sigue. Decidir si se actualiza la constitución.

## Cómo seguir desde otro ordenador
`git pull`, `npm install` (Node 22.18 o superior para los guiones e2e), `npm run dev`; comprobar con `npx tsc -b && npm run lint && npm test` y `node scripts/e2e/new-project-journey.mjs --phase all` (necesita el servidor en marcha). La rama `rsc/knowledge` en GitHub la gestiona rsc: no tocar.
