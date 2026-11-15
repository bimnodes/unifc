---
type: analysis
title: Análisis de consistencia — Recorrido de nuevo proyecto
description: Lectura cruzada de constitución, spec, plan y tareas del recorrido de nuevo proyecto antes de implementar (segunda pasada, tras resolver el bloqueo).
tags: [sdd, analysis]
timestamp: 2026-11-15T17:30:00Z
topic: sdd
slug: new-project-journey
---

# Análisis de consistencia — `new-project-journey` (segunda pasada)

Entradas leídas: [constitución](../constitution.md), [spec](../specs/new-project-journey.md), [plan y tareas](../plans/new-project-journey.md).

**GATE: PASS** — 0 CRITICAL, 0 HIGH, 0 MEDIUM, 3 LOW.

Primera pasada (mismo día): BLOQUEADA por 1 HIGH y 8 MEDIUM. Todos quedaron resueltos en la spec, el plan y las tareas (ver «Resolución»).

## Mapa de cobertura

| REQ | Requisito (corto) | Sección del plan | Tareas | Estado |
|---|---|---|---|---|
| AC1 | «Crear proyecto» abre el paso 1 con barra de progreso | §2, §6 | T011, T015, T017, T041 | covered |
| AC2 | Solo el nombre es obligatorio; saltar | §3 `journeyState` | T006, T007, T012 | covered |
| AC3 | 2 inferiores + 3 superiores → 6 plantas en Estructura e IFC | §3 `levels`, `generateProjectIfc` | T001 a T005, T013, T015 | covered |
| AC4 | El 3D cambia al mover un contador | §2 `BuildingPreview` | T010, T013 | covered (comprobación en T013) |
| AC5 | IFC de 5 niveles rellena las plantas | §3 `linkedLevels` | T019 a T022, T038 | covered |
| AC6 | El IFC descargado no contiene la geometría del vinculado y nombra su archivo | §3 `generateProjectIfc` | T003, T004, T024 | covered |
| AC7 | PDF o DXF de fondo bajo su planta | §2 planos de fondo | T029 a T035 | covered |
| AC8 | DWG solo en Documentación | §4 | T024 | covered |
| AC9 | Nombres en el idioma del proyecto | §0, §3 `levels` | T001 a T005, T008, T009 | covered |
| AC10 | Volver atrás conserva respuestas | §3 `journeyState` | T006, T007, T011 | covered |
| AC11 | Archivo ilegible: mensaje y seguir | §3 `fileFailed` | T006, T007, T021 | covered |
| AC12 | Con vinculado, el 3D muestra solo ese modelo | §2 | T023, T025 | covered |
| AC13 | Segundo IFC pide confirmar el reemplazo | §3 `journeyState` | T006, T007, T021 | covered |
| AC14 | Salir a medias: aviso y sin proyecto | §3 `journeyState` | T006, T007, T011 | covered |
| AC15 | PDF multipágina: elegir página | §3 `Plan` | T032, T033 | covered |
| AC16 | Escala por dos puntos | §5 | T030 a T033 | covered |
| AC17 | Reabrir: se muestra el nombre del vinculado y se pide volver a indicarlo | §3 `linkedReference`, §4 | T003, T004, T024, T026, T039, T040 | covered |
| AC18 | Cambiar el IFC con plantas editadas a mano pide confirmar | §3 `journeyState` | T006, T007, T022 | covered |
| AC19 | Teclado y Enter | §0 | T011, T017 | covered |
| AC20 | Abrir proyecto existente sin cambios | §0 | T015, T017, T025 | covered |
| AC21 | Editar plantas y cambiar un contador conserva lo editado | §3 `levels.resize` | T001, T002, T013, T017 | covered |

No hay trabajo sin requisito detrás (drift): T016 (aviso de sin guardar) quedó aceptado en la spec.

## Resolución de la primera pasada

| # | Hallazgo | Cómo se resolvió |
|---|---|---|
| H1 | Nada marcaba cuál referencia es el IFC vinculado | Marca `unifc:linked-model` o `unifc:attachment` en la descripción; `linkedReference.read`; tareas T003, T004, T039, T040, T026 |
| M1 | Tipo `Plan` sin definir | Definido en plan §3 y en T033 |
| M2 | Sin archivos de muestra | T038 |
| M3 | T024 duplicaba T004 | T024 reducida a alimentar las referencias y listarlas |
| M4 | Done-checks de interfaz solo con `tsc` | Casi todas llevan ahora `--step` o `--case` del guion e2e (T041 crea el esqueleto) |
| M5 | Una rama, siete PR | Tabla de PR y ramas en plan §6 |
| M6 | Sin prueba del camino de error | `fileFailed` en T006 y T021 |
| M7 | Ediciones manuales al cambiar contador | Decisión del humano; AC21, `levels.resize`, T001, T002, T013 |
| M8 | Entregas intermedias sin definir | Decisión del humano; plan §6 y aclaración de la spec |
| L1, L3 | Carpeta de componentes; aviso de sin guardar | Aceptados y registrados |
| L2, L4 | Archivo de estilos; «añadir participante» | T011 y T014 |

## Hallazgos que quedan

| # | Severidad | Tipo | Lugar | Conflicto | Resolver en |
|---|---|---|---|---|---|
| L5 | LOW | Ambigüedad | tarea T010 | Su done-check es `tsc` y `lint`; la evidencia llega con el e2e de T013 | aceptar |
| L6 | LOW | Ambigüedad | tarea T041 | Los guiones suponen el servidor de desarrollo arrancado; no se dice cómo se levanta ni en qué puerto | `tasks` (una línea en T041) |
| L7 | LOW | Cumplimiento | constitución §3.2 | Carpeta `src/components/` no usada; ya aceptado | aceptar |

Carrier completeness: el plan trae §0. Hay bloques de interfaz en T002, T004, T007, T013, T015, T020, T023, T025, T033 y T040.
