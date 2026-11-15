---
type: analysis
title: Análisis de consistencia — Recorrido de nuevo proyecto
description: Lectura cruzada de constitución, spec, plan y tareas del recorrido de nuevo proyecto antes de implementar.
tags: [sdd, analysis]
timestamp: 2026-11-15T16:00:00Z
topic: sdd
slug: new-project-journey
---

# Análisis de consistencia — `new-project-journey`

Entradas leídas: [constitución](../constitution.md), [spec](../specs/new-project-journey.md), [plan y tareas](../plans/new-project-journey.md).

**GATE: BLOCKED** — 0 CRITICAL, 1 HIGH, 8 MEDIUM, 4 LOW.

## Mapa de cobertura (spec → plan → tareas)

Cada criterio de aceptación (AC1 a AC20, numerados por orden en la spec) es un requisito.

| REQ | Requisito (corto) | Sección del plan | Tareas | Estado |
|---|---|---|---|---|
| AC1 | «Crear proyecto» abre el paso 1 con barra de progreso | §2, §6 F1 | T011, T015, T017 | covered |
| AC2 | Solo el nombre es obligatorio; saltar | §3 `journeyState` | T006, T007, T012 | covered |
| AC3 | 2 inferiores + 3 superiores → 6 plantas en Estructura e IFC | §3 `levels`, `generateProjectIfc` | T001 a T005, T013, T015 | covered |
| AC4 | El 3D cambia al mover un contador | §2 `BuildingPreview` | T010, T013 | AMBIGUOUS (done-check solo `tsc`; la comprobación llega en T017) |
| AC5 | IFC de 5 niveles rellena las plantas | §3 `linkedLevels` | T019 a T022 | covered |
| AC6 | El IFC descargado no contiene la geometría del vinculado y nombra su archivo | §3 `generateProjectIfc` | T003, T004, T024 | covered |
| AC7 | PDF o DXF de fondo bajo su planta | §2 planos de fondo | T029 a T035 | covered |
| AC8 | DWG solo en Documentación | §4 | T024 | covered |
| AC9 | Nombres en el idioma del proyecto | §0, §3 `levels` | T001 a T005, T008, T009 | covered |
| AC10 | Volver atrás conserva respuestas | §3 `journeyState` | T006, T007, T011 | covered |
| AC11 | Archivo ilegible: mensaje y seguir | §5 | T021 | AMBIGUOUS (sin prueba unitaria; done-check solo `tsc`) |
| AC12 | Con vinculado, el 3D muestra solo ese modelo | §2 | T023, T025 | covered |
| AC13 | Segundo IFC pide confirmar el reemplazo | §3 `journeyState` | T006, T007, T021 | covered |
| AC14 | Salir a medias: aviso y sin proyecto | §3 `journeyState` | T006, T007, T011 | covered |
| AC15 | PDF multipágina: elegir página | §3 | T032, T033 | covered |
| AC16 | Escala por dos puntos | §5 | T030 a T033 | covered |
| AC17 | Reabrir: se muestra el nombre del vinculado y se pide volver a indicarlo | §4 | T024, T026 | **GAP parcial** (ver H1) |
| AC18 | Cambiar el IFC con plantas editadas a mano pide confirmar | §3 `journeyState` | T006, T007, T022 | covered |
| AC19 | Teclado y Enter | §0 | T011, T017 | covered |
| AC20 | Abrir proyecto existente sin cambios | §0 | T015, T017, T025 | covered |

Casos límite de la spec sin tarea que los cubra: IFC vinculado sin plantas (T020 devuelve «sin plantas», pero ninguna tarea dice qué hace la pantalla de plantas), IFC con coordenadas muy lejanas, y edificio con muchas plantas legible. No hay trabajo sin requisito detrás salvo lo anotado como DRIFT.

## Hallazgos

| # | Severidad | Tipo | Artefacto A (lugar) | Artefacto B (lugar) | Conflicto | Resolver en |
|---|---|---|---|---|---|---|
| H1 | **HIGH** | Gap / contradicción | spec AC17: al reabrir se muestra el nombre del vinculado y se pide volver a indicarlo | plan §4: «el editor no los conoce»; T024 registra el vinculado y los adjuntos igual, como referencias de documento sin distinguir | Nada marca cuál de las referencias es el IFC vinculado, así que el editor no puede ofrecer volver a indicarlo. AC17 no es implementable tal como está | `plan` (definir cómo se marca) y `tasks` (T024, T026) |
| M1 | MEDIUM | Ambigüedad | plan §3 (`plans: Plan[]`, `addPlan(file, level, page?)`) | plan §3 y tareas | El tipo `Plan` no está definido (planta, página, escala, desplazamiento). Un implementador aislado no puede inventarlo | `plan` |
| M2 | MEDIUM | Ambigüedad | tareas T017, T027, T035 | tareas | Los guiones usan «IFC de muestra», «PDF de muestra», «DXF de muestra» e IFC de más de 256 MB, pero ninguna tarea crea esos archivos (los generadores existentes solo están fuera del repo) | `tasks` |
| M3 | MEDIUM | Duplicación | T004 / plan §3: `generateProjectIfc` ya recibe `referenceNames` y crea las referencias de documento | T024: «registrar el vinculado y los adjuntos como referencias de documento» | Dos tareas hacen la misma parte del trabajo; la de T024 queda reducida a alimentar los nombres | `tasks` |
| M4 | MEDIUM | Ambigüedad | tareas T010, T011, T012, T013, T014, T021 a T023, T032 a T034 | spec «Cómo lo demuestra» | Sus done-checks son `npx tsc -b` y «ver en T017/T027/T035». Una tarea de interfaz puede darse por hecha sin evidencia hasta el guion de su fase | `tasks` |
| M5 | MEDIUM | Contradicción | constitución §4: cada cambio en una rama nueva, un PR por cambio | plan §0: rama `feature/new-project-journey`; previsión de entrega: unos 7 PR encadenados | Con una sola rama no hay 7 PR. Falta fijar los nombres de rama por PR y qué PR lleva ya hechos los commits de spec y plan | `tasks` |
| M6 | MEDIUM | Ambigüedad | spec AC11 y «Errores» | tarea T021 | Archivo ilegible: no hay prueba unitaria del camino de error; se prueba solo en e2e | `tasks` |
| M7 | MEDIUM | Ambigüedad | spec «Qué puede hacer» paso 5 (nombre y altura editables) | tareas T001 a T013 | No se dice qué pasa con los nombres o alturas editados a mano al cambiar después un contador (¿se conservan, se regeneran?) | `clarify` |
| M8 | MEDIUM | Ambigüedad (entrega intermedia) | plan §6: F1 «ya reemplaza el comportamiento actual»; F2 añade la pantalla de archivos | spec: recorrido de 9 pasos; AC7 | Entre F1 y F2 el producto tiene 8 pasos; en F2 se aceptan PDF y DXF que no se dibujan hasta F3. Comportamiento intermedio sin definir | `clarify` (decisión del humano) |
| L1 | LOW | Cumplimiento | constitución §3.2 (carpeta `src/components/`) | plan: módulo `src/newProject/` | El proyecto ya no sigue esa carpeta; se mantiene la costumbre del repo | — |
| L2 | LOW | Cumplimiento | constitución §3.3 (CSS en kebab-case) | tarea T011 (estilos sin nombre de archivo) | Falta nombrar el archivo de estilos; el repo ya usa `HomeScreen.css` | `tasks` |
| L3 | LOW | Drift | tarea T016 (baseline vacío: lo rellenado cuenta como sin guardar) | spec (no pide aviso al salir sin guardar) | Comportamiento añadido por el plan; razonable, pero no está en la spec | `specify` o aceptar |
| L4 | LOW | Ambigüedad | spec paso 7 («otros participantes») | tarea T014 | La tarea no menciona el botón «añadir participante» del boceto | `tasks` |

Carrier completeness: el plan trae §0 Restricciones globales con valores exactos. Hay bloques de interfaz en T002, T004, T007, T015, T020 y T025. Les falta a T013 (consume `levels.build` y las propiedades de `BuildingPreview`) y a T023 (consume `loadBigGeometry`, cuya firma solo se cita en T025).

## Enrutamiento recomendado

- **`plan`:** H1 (cómo se marca el IFC vinculado entre las referencias de documento), M1 (definir el tipo `Plan`).
- **`tasks`:** M2 (tarea de archivos de muestra y de generadores), M3 (reducir T024), M4 y M6 (done-checks con evidencia propia), M5 (ramas por PR), L2, L4, interfaces de T013 y T023.
- **`clarify` (decisiones tuyas):** M7 (¿se conservan las ediciones manuales de plantas al cambiar un contador?) y M8 (qué ve el usuario entre F1, F2 y F3).
- **Aceptar o decidir:** L1 y L3.

La puerta se abre cuando H1 esté resuelto. Los MEDIUM se pueden resolver o aceptar conscientemente.
