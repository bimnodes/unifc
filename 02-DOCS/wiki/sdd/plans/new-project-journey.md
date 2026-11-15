---
type: plan
title: Plan — Recorrido de nuevo proyecto (por pantallas)
description: Plan técnico a nivel de estructura del asistente por pantallas de nuevo proyecto, con edificio 3D en vivo, IFC vinculado y planos de fondo.
tags: [sdd, plan]
timestamp: 2026-11-15T15:00:00Z
topic: sdd
slug: new-project-journey
status: draft
---

# Plan — Recorrido de nuevo proyecto (por pantallas)

> Spec: [../specs/new-project-journey.md](../specs/new-project-journey.md) · Constitution: [../constitution.md](../constitution.md) · Status: draft
> Last updated: 2026-11-15

## 0. Global Constraints

- **Idiomas:** todo texto visible vive en `src/locales/de.json`, `en.json` y `es.json`, con las mismas claves en los tres; nada de texto escrito en el código (constitución 3.1).
- **Nombres por idioma (suposición aprobada):** planta baja `EG`/`GF`/`PB`; superiores `1.OG`/`L1`/`P1`; sótanos `UG1`/`B1`/`S1`; parcela y edificio `Grundstück`+`Gebäude` / `Site`+`Building` / `Parcela`+`Edificio`.
- **Límites:** 0 a 10 plantas inferiores, 0 a 50 superiores; altura por defecto 3 m; planta baja en la cota 0.
- **Obligatorio:** solo el nombre del proyecto (sin espacios solos); todo lo demás se puede saltar.
- **Aspecto:** tarjetas y paneles con radio de 16 px y borde de 2 px, según el boceto aprobado (https://claude.ai/artifact/FDRZBwspfHRDBY59THUtZK).
- **IFC generado:** IFC4, independiente de cualquier IFC vinculado; no contiene su geometría; guarda solo los nombres de los archivos vinculados y adjuntos.
- **Dependencias:** se pinan en `package.json` y cada una nueva pasa revisión de seguridad (constitución 1); versiones con más de 2 semanas.
- **Calidad:** `npx tsc -b`, `npm run lint` y `npm test` sin errores; cada funcionalidad nueva con al menos una prueba (constitución 2); errores capturados y mostrados, no rompen la app.
- **Rama y entrega:** rama `feature/new-project-journey`, PR obligatorio, sin trailer de IA en commits ni PR.
- **Intocable:** abrir proyectos existentes (también los de más de 256 MB con visor progresivo) no cambia.

## 1. Context & constraints

- Criterios que dan forma al diseño: spec §Aceptación (pasos y saltos, plantas inferiores/superiores, IFC vinculado, planos de fondo, idioma, volver atrás, abrir proyecto existente sin asistente).
- Hoy «Crear proyecto» genera el IFC dentro de `App.tsx` y abre el editor directo; las plantas son 4 fijas y los nombres alemanes fijos.
- Los campos del recorrido ya existen en el editor: tipo de obra, uso, calle, código postal y ciudad, estado o país, referencia catastral, cliente, proyectista general, contratista, fase HOAI e idioma del proyecto. El recorrido solo los rellena.
- Estructura y Documentación leen el IFC de solo lectura; las plantas no son editables en el editor (corrección de la spec).
- Ya existe un cargador de geometría en un worker que lee un `File` del disco (`bigGeometry`), válido para cualquier tamaño: se reutiliza para el IFC vinculado.
- La constitución §3.2 pide una carpeta `src/components/`; el repo ya no la sigue, y el módulo nuevo `src/newProject/` mantiene la costumbre actual.
- Fuera de alcance (spec): convertir planos en 3D, DWG de fondo, editar el vinculado, borradores, varios IFC, recordar archivos entre sesiones.

## 2. Architecture

```text
 HomeScreen ──(Crear proyecto)──► NewProjectJourney ──(onFinish)──► App ──► IFCViewer (editor)
                                    │   │                                   ▲
                                    │   └─ BuildingPreview (3D)             │ reference File + underlays
                                    │        ├ bloques por planta           │
                                    │        └ modelo vinculado (worker)    │
                                    ▼
                    núcleo puro: levels · journeyState · answersToSetup · generateProjectIfc · linkedLevels
```

- **levels** (interno, puro) — convierte «inferiores + superiores + idioma + altura» en la lista de plantas con nombre y cota; aplica los límites.
- **linkedLevels** (interno, puro) — lee las plantas de un IFC vinculado (nombre y cota en metros, con la unidad del modelo) y las ofrece como lista inicial.
- **journeyState** (interno, puro) — máquina de estados de los 9 pasos: orden, nombre obligatorio, saltar, atrás sin perder respuestas, confirmación de reemplazo de IFC y de salida.
- **answersToSetup** (interno, puro) — traduce las respuestas a los campos existentes del editor.
- **generateProjectIfc** (interno, puro) — produce el IFC4 con nombre, parcela, edificio, plantas, y referencias de documento por cada archivo vinculado o adjunto. Sustituye a `generateIFC` de `App.tsx`.
- **NewProjectJourney** (interno, interfaz) — pantallas, barra de progreso, atrás/saltar/siguiente, teclado, aviso de salida.
- **BuildingPreview** (interno, interfaz) — escena 3D propia: bloques por planta, y, con IFC vinculado, ese modelo en lugar de los bloques.
- **Referencia en el editor** (interno) — `IFCViewer` recibe un `File` de referencia opcional y lo carga con el cargador en worker, junto al modelo propio, solo de lectura.
- **Planos de fondo** (interno, fase 3) — PDF y DXF como plano bajo una planta, con escala por dos puntos y arrastre; en el recorrido y en el editor.

**Decisión principal:** el recorrido es una pantalla propia con un estado puro y testeable, que **entrega un resultado** a `App` (IFC, valores, archivos) en lugar de escribir directamente en el editor. Motivo: la lógica que más puede fallar (plantas, nombres, IFC generado, niveles vinculados) queda en funciones puras que se prueban con `npm test`, que es el único tipo de prueba automática del proyecto (constitución 2). Alternativa descartada: meter el asistente dentro del editor como panel; mezcla dos ciclos de vida y obligaría a tocar `IFCViewer` (844 líneas) en cada paso.

## 3. Interfaces & contracts

```text
levels.build(below: int, above: int, language: Lang, height = 3) -> Level[]   // de arriba abajo
levels.resize(current: Level[], below: int, above: int, language: Lang, height = 3) -> Level[]
  - conserva las plantas que ya existen (también las editadas a mano) y solo añade o quita en los extremos
  - mismos límites que build
  - below se limita a 0..10 y above a 0..50 (fuera de rango se recorta, nunca falla)
  - la planta baja siempre existe, cota 0
  - superior i: cota i*height; sótano j: cota -j*height; nombres según el idioma
  Level = { name: string, elevation: metres, height: metres }

linkedLevels.read(structure: StructureNode[], lengthUnitToMetre: number) -> Level[] | NoLevels
  - solo plantas (IFCBUILDINGSTOREY), ordenadas por cota descendente
  - con IFC en milímetros convierte a metros; sin plantas devuelve NoLevels
  - altura = distancia a la planta superior contigua, o 3 m si no hay

journeyState.reduce(state, event) -> state
  - events: next | back | skip | set(field, value) | addPlan(file, level, page?) | linkIfc(file) | confirmReplaceIfc | fileFailed(file, reason) | requestExit | confirmExit
  - los pasos son una lista configurable: 8 hasta que exista la pantalla de archivos, 9 con ella; la barra muestra el total vigente
  - fileFailed no añade el archivo, deja una clave de mensaje de error en el estado y el estado sigue siendo válido
  - next sin nombre válido no avanza; skip en el paso 1 se ignora
  - back conserva todas las respuestas
  - linkIfc con otro ya vinculado exige confirmReplaceIfc antes de sustituir
  - cambiar de IFC con plantas editadas a mano exige confirmación antes de sustituirlas
  - requestExit con respuestas pide confirmación; confirmExit descarta todo

answersToSetup(answers) -> SetupValues     // solo campos rellenos; ids = los del editor
  - projectLanguage = idioma de la interfaz al crear

generateProjectIfc(input: { name, language, levels, references: Reference[] }) -> text (IFC4)
  Reference = { name: string, kind: 'linked-model' | 'attachment' }
  - sin geometría; guid nuevos; plantas = levels; nombres de parcela y edificio por idioma
  - un IFCDOCUMENTREFERENCE por referencia, con el nombre del archivo como ubicación y la marca en la descripción:
    `unifc:linked-model` para el IFC vinculado, `unifc:attachment` para el resto; así Documentación los lista y el editor distingue el vinculado

linkedReference.read(bytes) -> string | null     // nombre del IFC vinculado según la marca, o null
  - lee el IFCDOCUMENTREFERENCE con la marca `unifc:linked-model`; null si no hay

Plan = { file: File, levelName: string, page: int | null, scale: number, offset: { x: metres, y: metres } }
  - scale = metros por unidad del dibujo (1 hasta calibrar); offset = desplazamiento sobre el origen de la planta (0, 0 al subir)

NewProjectJourney props: { language, onFinish(result), onExit() }
  result = { ifcText, setup: SetupValues, reference: File | null, attachments: File[], plans: Plan[] }

IFCViewer props nuevas: reference: File | null · plans: Plan[] · setupBaseline: SetupValues
  - un proyecto nuevo arranca con baseline vacío, así lo rellenado cuenta como sin guardar
```

## 4. Data model & flow

- **Answers** (en memoria, solo durante el recorrido): nombre, tipo, uso, contadores o lista de plantas, lugar, participantes, fase, IFC vinculado (`File`), adjuntos (`File[]`), planos `{file, planta, página, escala, desplazamiento}`.
- **Flujo:** inicio → `createProject` abre el recorrido → cada decisión actualiza el estado y la vista previa → «Empezar a construir» llama a `generateProjectIfc` y `answersToSetup` → `App` guarda `ifcBytes`, `initialSetup`, `reference` y `plans` → abre el editor.
- **Al guardar** (sin cambios): `writeProject` escribe los campos del editor dentro del IFC.
- **Al reabrir:** Documentación lista los nombres de todas las referencias; el editor lee la marca `unifc:linked-model` (`linkedReference.read`), muestra el nombre del vinculado y ofrece volver a indicarlo; nada impide abrir sin él. Los planos de fondo no se guardan en ningún sitio.
- **IFC vinculado grande:** las plantas se leen con la lectura condensada existente; la geometría va por el worker, que no carga el archivo en memoria. Al salir del recorrido se termina el worker de la vista previa y el editor arranca el suyo.
- **Salir a medias:** `confirmExit` descarta el estado; no se crea ningún proyecto.

## 5. Testing strategy

Único ejecutor automático: `node --test` sobre lógica pura (`npm test`). La interfaz se comprueba con un guion de Playwright (`scripts/e2e/new-project-journey.mjs`) y capturas en `02-DOCS/wiki/sdd/evidence/new-project-journey/`; el humano las compara con el boceto.

| Criterio de la spec | Nivel | Qué comprueba | Qué simula |
|---|---|---|---|
| Crear proyecto abre el paso 1 con barra de progreso | e2e | paso 1 visible, editor no | navegador real |
| Nombre obligatorio; saltar en los demás | unidad (`journeyState`) + e2e | no avanza vacío o con espacios; saltar avanza | — |
| 2 inferiores + 3 superiores → 6 plantas con cotas | unidad (`levels`, `generateProjectIfc`) | nombres, cotas −6 a +9, estructura leída con `readStructureFromText` | — |
| El 3D cambia al mover un contador | e2e | el número de bloques de la vista coincide con los contadores (marca de datos en la escena) | WebGL de software |
| IFC vinculado con 5 niveles | unidad (`linkedLevels`) + e2e | 5 plantas con nombre y cota; incluye caso en milímetros | IFC de muestra |
| Descargar no contiene geometría vinculada y nombra el archivo | unidad (`generateProjectIfc`) | sin entidades de geometría; una referencia de documento con el nombre | — |
| 3D con vinculado muestra solo ese modelo | e2e | no hay bloques generados en la escena | IFC de muestra |
| Segundo IFC pide confirmación; cambio de IFC con plantas editadas a mano pide confirmación | unidad (`journeyState`) | el estado exige `confirm` antes de sustituir | — |
| Salir a medias pide aviso y no crea proyecto | unidad + e2e | `requestExit` con respuestas pide confirmación; tras confirmar vuelve al inicio sin editor | — |
| PDF multipágina: elegir página | unidad + e2e | evento `addPlan` con página; la página se usa | PDF de muestra |
| Escala por dos puntos | unidad (cálculo) + e2e | factor = distancia real / distancia medida | DXF y PDF de muestra |
| DWG solo adjunto | unidad + e2e | aparece en Documentación, no hay plano | archivo de muestra |
| PDF y DXF de fondo bajo la planta | e2e | el plano se ve a la cota de su planta | archivos de muestra |
| Idioma de nombres (de/en/es) | unidad (`levels`) + prueba de claves | mismos nombres que la tabla; **mismas claves en los tres JSON** | — |
| Volver atrás conserva respuestas | unidad (`journeyState`) | tras `back` el estado no cambia lo contestado | — |
| Editar plantas a mano y cambiar un contador conserva lo editado | unidad (`levels.resize`) + e2e | las plantas editadas siguen y solo se añaden o quitan en los extremos | — |
| Reabrir distingue el IFC vinculado de los adjuntos | unidad (`linkedReference.read`) | devuelve el nombre con marca `unifc:linked-model` y `null` sin ella | — |
| Reabrir con vinculado pide volver a indicarlo | e2e | se muestra el nombre y abre sin él | IFC generado |
| Teclado: completar y Enter avanza | e2e | recorrido completo sin ratón | — |
| Archivo ilegible: mensaje y seguir | unidad + e2e | error mostrado en el idioma, el estado sigue válido | archivo corrupto |
| Abrir proyecto existente: sin asistente y sin cambios | e2e (regresión) | archivo pequeño y archivo de más de 256 MB abren como antes | IFC de muestra |

Además: `npx tsc -b` y `npm run lint` en cada tarea; una prueba nueva que exige que de/en/es tengan exactamente las mismas claves.

## 6. Sequencing & dependencies

```text
F0 núcleo puro ──► F1 recorrido básico (sin archivos) ──► F2 archivos: adjuntos + IFC vinculado ──► F3 planos de fondo
```

- **F0 — Núcleo puro y pruebas** (`levels`, `journeyState`, `answersToSetup`, `generateProjectIfc` movido desde `App.tsx`, prueba de claves). Sin interfaz; verificable con `npm test`.
- **F1 — Recorrido sin archivos:** pantallas 1 y 3 a 9, vista previa 3D con bloques, `createProject` abre el recorrido, `onFinish` entrega el resultado, baseline vacío para lo sin guardar, textos en los tres idiomas, aviso de salida, teclado. Entrega valor por sí sola.
- **F2 — Archivos:** pantalla 2; adjuntos y DWG como referencias de documento; IFC vinculado (plantas, vista previa solo con ese modelo, reemplazo con confirmación); `IFCViewer` carga la referencia; al reabrir, nombre y petición de volver a indicarlo.
- **F3 — Planos de fondo (PDF y DXF):** dependencias nuevas, elección de planta y página, escala por dos puntos, arrastre, visibilidad en recorrido y editor.
- **Dependencias:** F1 requiere F0; F2 requiere F1; F3 requiere F2. Dentro de F0 las piezas son independientes entre sí.
- **Entrega:** un PR por fase, en orden. F1 ya reemplaza el comportamiento actual; F2 y F3 son aditivas.
- **Entregas intermedias:** tras F1 el recorrido tiene 8 pasos y la barra dice «Paso N de 8»; con F2 son 9. Hasta F3, los PDF y DXF subidos se guardan como adjuntos (igual que el DWG) y en F3 pasan a dibujarse de fondo.
- **Plan de PR (constitución §4: una rama por cambio):** la rama actual `feature/new-project-journey` lleva spec, plan, tareas y análisis y es el primer PR (documentación). Cada PR siguiente sale de `main` ya actualizado, con su propia rama:

| PR | Rama | Tareas |
| --- | --- | --- |
| 0 documentación | `feature/new-project-journey` | spec, plan, tareas, análisis |
| 1 núcleo | `feature/new-project-journey-core` | T001 a T005, T038 |
| 2 estado y claves | `feature/new-project-journey-state` | T006 a T009, T039, T040 |
| 3 pantallas | `feature/new-project-journey-screens` | T041, T010 a T014 |
| 4 conexión | `feature/new-project-journey-wire` | T015 a T018 |
| 5 archivos | `feature/new-project-journey-files` | T019 a T028 |
| 6 planos de fondo | `feature/new-project-journey-plans` | T029 a T036; T037 cierra |

- **Aislamiento:** ya estamos en la rama propia `feature/new-project-journey` (no en `main`), así que no hace falta worktree.

## 7. Risks & open decisions

1. **Dependencias nuevas en F3 (PDF y DXF)** — disparador: la constitución exige pinar y revisar seguridad. Impacto: sin una librería fiable de PDF y de DXF no hay planos de fondo. Mitigación: spike al empezar F3 verificando versión y fuente primaria (skill `source-grounded-development`), carga diferida para no engordar la app, y entrada en la cola de decisiones si no hay opción aceptable.
2. **Unidades del IFC vinculado** — disparador: un modelo en milímetros daría plantas a 3000 m. Impacto: plantas absurdas en el 3D. Mitigación: `linkedLevels` recibe el factor de unidad, con prueba en milímetros y metros.
3. **Regresión al tocar `IFCViewer` (844 líneas) en F2** — disparador: añadir la referencia y el baseline. Impacto: romper apertura de archivos grandes o pequeños. Mitigación: la referencia se carga solo si el prop no es nulo, en módulo aparte; regresión e2e con archivo pequeño y de más de 256 MB.
4. **Dos cargas del mismo IFC grande** (vista previa y editor) — impacto: tiempo y memoria al salir del recorrido. Mitigación: terminar el worker de la vista previa antes de abrir el editor; si molesta, reutilizar la escena (queda como decisión pendiente tras medir).
5. **Contextos WebGL** — disparador: vista previa y visor del editor a la vez o sin liberar. Mitigación: liberar el renderizador al desmontar y probarlo en el e2e.
6. **Alineación de planos de fondo** — impacto: planos fuera de sitio. Mitigación: colocación en el origen, arrastre manual y escala por medida (decisiones aprobadas); si la prueba lo desmiente, se amplía con coordenadas.
7. **Volumen de textos** (unas 100 claves por idioma) — impacto: un idioma incompleto muestra claves. Mitigación: prueba de igualdad de claves en `npm test`.
8. **Estructura es de solo lectura** — la spec asumía edición (corregida). Si se quiere editar plantas luego, es un cambio aparte.

**Decisiones abiertas para el humano:** ninguna bloqueante. Dos dependen de medir con archivos reales (dos cargas del IFC grande; alineación de planos).

## Tasks
<!-- generated by tasks on 2026-11-15; actualizada tras el análisis (T038 a T041 añadidas, IDs existentes intactos); IDs are stable, do not renumber -->

Criterios de la spec numerados en el orden de su sección *Acceptance criteria* (AC1 a AC20). Comandos: `T=node --test` sobre un archivo, `GATE=npx tsc -b && npm run lint && npm test`. Riesgo previsto con `npx @ericrisco/rsc risk <rutas>`: todas las rutas dan tier 1.

| ID | [P] | Task | Done-check | Depends-on | Trace | Risk |
| --- | --- | --- | --- | --- | --- | --- |
| T001 |  | Escribir la prueba de `levels.build` y `levels.resize` (nombres por idioma, límites, cotas, planta baja a 0; `resize` conserva las plantas ya editadas y solo añade o quita en los extremos) | `node --test src/newProject/levels.test.ts` falla: no existe el módulo | — | AC3, AC9, AC21 | 1 |
| T002 |  | Implementar `levels.build` y `levels.resize` | la prueba de T001 pasa; `npx tsc -b` limpio | T001 | AC3, AC9, AC21 | 1 |
| T003 |  | Escribir la prueba de `generateProjectIfc` (plantas y cotas leídas con `readStructureFromText`, nombres por idioma, sin geometría, una referencia de documento por archivo con su marca `unifc:linked-model` o `unifc:attachment`) | `node --test src/newProject/generateProjectIfc.test.ts` falla | T002 | AC3, AC6, AC8, AC9, AC17 | 1 |
| T004 |  | Implementar `generateProjectIfc` (mover y generalizar `generateIFC` de `App.tsx`) | la prueba de T003 pasa; `npx tsc -b` limpio | T003 | AC3, AC6, AC8, AC9, AC17 | 1 |
| T005 | [P] | Escribir e implementar `answersToSetup` (cada id producido existe en `SETUP_FIELD_IDS`; `projectLanguage` = idioma de la interfaz) | `node --test src/newProject/answersToSetup.test.ts` verde | — | AC3, AC9 | 1 |
| T038 | [P] | Crear los generadores de archivos de muestra en `scripts/e2e/fixtures/` (IFC pequeño de 5 niveles en metros y en milímetros, IFC de más de 256 MB, PDF de 3 páginas, DXF, DWG de ejemplo, archivo corrupto) | `node scripts/e2e/fixtures/make.mjs` genera los archivos en una carpeta temporal y termina con 0; `node --test scripts/e2e/fixtures/fixtures.test.ts` verde (lee los niveles de los IFC generados) | — | AC5, AC7, AC11, AC15, AC20 | 1 |
| T006 | [P] | Escribir la prueba de `journeyState` (nombre obligatorio, saltar, atrás conserva, reemplazo de IFC con confirmación, salida con confirmación, sustituir plantas editadas con confirmación, archivo ilegible deja el estado válido con mensaje, pasos configurables 8 o 9) | `node --test src/newProject/journeyState.test.ts` falla | — | AC2, AC10, AC11, AC13, AC14, AC18 | 1 |
| T007 |  | Implementar `journeyState` | la prueba de T006 pasa | T006 | AC2, AC10, AC11, AC13, AC14, AC18 | 1 |
| T039 |  | Escribir la prueba de `linkedReference.read` (marca presente, ausente, varias referencias) | `node --test src/newProject/linkedReference.test.ts` falla | T004 | AC17 | 1 |
| T040 |  | Implementar `linkedReference.read` | la prueba de T039 pasa | T039 | AC17 | 1 |
| T008 | [P] | Añadir la prueba que exige las mismas claves en de, en y es | `node --test src/locales/keys.test.ts` verde sobre los archivos actuales | — | AC9 | 1 |
| T009 |  | Añadir las claves del recorrido (pasos 1 y 3 a 9, botones, avisos, errores) en los tres idiomas | `node --test src/locales/keys.test.ts` sigue verde con las claves nuevas | T008 | AC9 | 1 |
| T041 |  | Crear el esqueleto del guion e2e `scripts/e2e/new-project-journey.mjs` con los modos `--step <n,n>`, `--phase <1|2|3|all>`, `--case <nombre>`, capturas y lectura del IFC descargado | `node scripts/e2e/new-project-journey.mjs --help` lista los modos y termina con 0 | T038 | AC1 | 1 |
| T010 |  | Crear `BuildingPreview` (bloques por planta, marca de datos con el número de plantas, libera el renderizador al desmontar) | `npx tsc -b` y `npm run lint` limpios; se comprueba con el e2e de T013 | T002 | AC4 | 1 |
| T011 |  | Crear el armazón `NewProjectJourney` con estilos en `new-project-journey.css` (barra de progreso, atrás, saltar, siguiente, Enter, aviso de salida, radio 16 px y borde 2 px) y conectarlo a `App`: «Crear proyecto» lo abre con pantallas provisionales | `node scripts/e2e/new-project-journey.mjs --step 1` abre el recorrido desde el inicio, captura el paso 1 y no hay errores de consola | T007, T009, T041 | AC1, AC2, AC10, AC14, AC19 | 1 |
| T012 |  | Añadir las pantallas de nombre, tipo de obra y uso | `node scripts/e2e/new-project-journey.mjs --step 1,3,4` captura los tres pasos sin errores de consola | T011 | AC2, AC3 | 1 |
| T013 |  | Añadir la pantalla de plantas (dos contadores con `levels.resize`, tabla editable de nombre, cota y altura, vista previa) | `node scripts/e2e/new-project-journey.mjs --step 5` cambia los contadores y el número de bloques de la vista coincide; una edición manual sobrevive a un cambio de contador | T002, T010, T011 | AC3, AC4, AC21 | 1 |
| T014 |  | Añadir las pantallas de lugar, equipo (con «añadir participante», que muestra el resto de campos del grupo de participantes), fase y resumen | `node scripts/e2e/new-project-journey.mjs --step 6,7,8,9` captura los cuatro pasos sin errores de consola | T005, T011 | AC2, AC3 | 1 |
| T015 |  | Cerrar la conexión de `App`: `onFinish` genera el IFC con `generateProjectIfc`, aplica `answersToSetup`, abre el editor y se elimina `generateIFC` de `App.tsx` | `GATE` verde; `grep -n "function generateIFC" src/App.tsx` sin resultados | T004, T005, T012, T013, T014 | AC1, AC3, AC20 | 1 |
| T016 |  | `IFCViewer`: prop `setupBaseline` (vacío en proyecto nuevo, así lo rellenado cuenta como sin guardar) | `GATE` verde; en T017, volver al inicio tras terminar el recorrido muestra el aviso de sin guardar | T015 | AC3 | 1 |
| T017 |  | Completar el guion e2e de la fase 1: recorrido completo en de, en y es; lectura del IFC descargado; teclado; atrás; salir; regresión con un IFC pequeño y otro de más de 256 MB; capturas | `node scripts/e2e/new-project-journey.mjs --phase 1` termina con 0 y deja las capturas en `02-DOCS/wiki/sdd/evidence/new-project-journey/` | T016, T038 | AC1, AC2, AC3, AC4, AC9, AC10, AC14, AC19, AC20, AC21 | 1 |
| T018 |  | Cierre de F1: `GATE` verde y PR de F1 con las capturas para comparar con el boceto | PR abierto; el humano aprueba las capturas | T017 | AC1 a AC4, AC9, AC10, AC14, AC19, AC20 | — |
| T019 |  | Escribir la prueba de `linkedLevels.read` (metros, milímetros, sin plantas, alturas) | `node --test src/newProject/linkedLevels.test.ts` falla | T018 | AC5 | 1 |
| T020 |  | Implementar `linkedLevels.read` y la lectura del factor de unidad | la prueba de T019 pasa | T019 | AC5 | 1 |
| T021 |  | Añadir la pantalla de archivos (IFC, PDF, DXF, DWG; un solo IFC; archivo ilegible con mensaje; reemplazo con confirmación). Hasta F3, PDF y DXF se guardan como adjuntos igual que el DWG | `node --test src/newProject/journeyState.test.ts` verde (incluye archivo ilegible y reemplazo) y `node scripts/e2e/new-project-journey.mjs --step 2` captura el paso sin errores de consola | T007, T018, T041 | AC11, AC13 | 1 |
| T022 |  | Adoptar las plantas del IFC vinculado en la pantalla de plantas (lista como fuente de verdad, contadores derivados, confirmar antes de sustituir ediciones manuales; con un IFC sin plantas se avisa y se parte de las plantas por defecto) | `node scripts/e2e/new-project-journey.mjs --phase 2 --case linked-levels` termina con 0 | T013, T020, T021 | AC5, AC18 | 1 |
| T023 |  | Vista previa con solo el modelo vinculado (cargador en worker, bloques ocultos, worker terminado al salir) | `node scripts/e2e/new-project-journey.mjs --phase 2 --case linked-only-model` termina con 0: la escena no contiene bloques | T010, T021 | AC12 | 1 |
| T024 |  | Alimentar `references` de `generateProjectIfc` con el IFC vinculado (marca `unifc:linked-model`) y los adjuntos (`unifc:attachment`); listar los adjuntos (DWG y, hasta F3, PDF y DXF) en Documentación | `node --test src/newProject/generateProjectIfc.test.ts` verde y `node scripts/e2e/new-project-journey.mjs --phase 2 --case attachments-doc` termina con 0 | T004, T021 | AC6, AC8 | 1 |
| T025 |  | `IFCViewer`: prop `reference` que carga el vinculado con el cargador en worker, solo lectura, junto al modelo propio | `GATE` verde; abrir un IFC pequeño y otro de más de 256 MB sigue igual (T027) | T015, T021 | AC12, AC20 | 1 |
| T026 |  | Reabrir: el editor lee `linkedReference.read`, muestra el nombre del vinculado y ofrece volver a indicarlo; abre igual sin él | `GATE` verde y `node scripts/e2e/new-project-journey.mjs --phase 2 --case reopen` termina con 0 | T024, T025, T040 | AC17 | 1 |
| T027 |  | Completar el guion e2e de la fase 2: IFC de 5 niveles (también en milímetros), IFC de más de 256 MB vinculado, reemplazo, adjuntos en Documentación, archivo corrupto, reapertura, regresión | `node scripts/e2e/new-project-journey.mjs --phase 2` termina con 0 y deja capturas | T022, T023, T024, T026 | AC5, AC6, AC8, AC11, AC12, AC13, AC17, AC18, AC20 | 1 |
| T028 |  | Cierre de F2: `GATE` verde y PR de F2 | PR abierto | T027 | AC5, AC6, AC8, AC11 a AC13, AC17, AC18 | — |
| T029 |  | Spike de dependencias: elegir librería de PDF y de DXF, verificar versión y fuente primaria, nota de seguridad en `decisions.md`, fijar versiones | entrada en `decisions.md`; `npm ls` muestra las versiones pinadas; si no hay opción aceptable, entrada `blocking` en la cola de decisiones | T028 | AC7 | 1 |
| T030 |  | Escribir la prueba del cálculo de escala por dos puntos | `node --test src/newProject/underlay/scale.test.ts` falla | T029 | AC16 | 1 |
| T031 |  | Implementar el cálculo de escala por dos puntos | la prueba de T030 pasa | T030 | AC16 | 1 |
| T032 |  | Convertir PDF (con elección de página) y DXF en un plano dibujable, con carga diferida | `node scripts/e2e/new-project-journey.mjs --phase 3 --case plan-render` termina con 0 | T029 | AC7, AC15 | 1 |
| T033 |  | Pantalla para asignar un `Plan` a una planta y página, medir la escala y arrastrarlo; desde aquí PDF y DXF dejan de ser solo adjuntos | `node scripts/e2e/new-project-journey.mjs --phase 3 --case plan-assign` termina con 0 | T031, T032, T021 | AC7, AC15, AC16 | 1 |
| T034 |  | Editor: mostrar los planos de fondo bajo su planta | `GATE` verde y `node scripts/e2e/new-project-journey.mjs --phase 3 --case editor-plan` termina con 0 | T033, T025 | AC7 | 1 |
| T035 |  | Guion e2e de la fase 3 con un PDF de varias páginas y un DXF de muestra | `node scripts/e2e/new-project-journey.mjs --phase 3` termina con 0 y deja capturas | T034 | AC7, AC15, AC16 | 1 |
| T036 |  | Cierre de F3: `GATE` verde y PR de F3 | PR abierto | T035 | AC7, AC15, AC16 | — |
| T037 |  | Cierre final: todos los done-checks anteriores pasan y las tres fases del guion e2e terminan con 0 | `npx tsc -b && npm run lint && npm test && node scripts/e2e/new-project-journey.mjs --phase all` termina con 0 | T018, T028, T036 | AC1 a AC21 | — |

**T002 — Interfaces**
- Consumes: idiomas `'de' | 'en' | 'es'`.
- Produces: `levels.build(below: int, above: int, language: Lang, height?: number) -> Level[]` con `Level = { name: string, elevation: number, height: number }`; ordenado de arriba abajo; `below` en 0..10, `above` en 0..50 (se recortan); la planta baja existe siempre con `elevation = 0`.

**T004 — Interfaces**
- Consumes: `Level[]` de T002; `readStructureFromText` para leer el resultado en pruebas.
- Produces: `generateProjectIfc({ name: string, language: Lang, levels: Level[], references: { name: string, kind: 'linked-model' | 'attachment' }[] }) -> string` (IFC4, sin geometría; un `IFCDOCUMENTREFERENCE` por referencia, con la marca `unifc:linked-model` o `unifc:attachment` en la descripción).

**T007 — Interfaces**
- Produces: `reduce(state, event) -> state`; eventos `next | back | skip | set(field, value) | linkIfc(file) | confirmReplaceIfc | addPlan(file, level, page?) | fileFailed(file, reason) | requestExit | confirmExit`; lista de pasos configurable (8 o 9); `fileFailed` no añade el archivo y deja una clave de mensaje; `next` sin nombre válido no cambia el paso; `linkIfc` con otro vinculado deja una confirmación pendiente hasta `confirmReplaceIfc`.

**T015 — Interfaces**
- Consumes: `NewProjectJourney` con `{ language, onFinish(result), onExit() }`.
- Produces: `result = { ifcText: string, setup: SetupValues, reference: File | null, attachments: File[], plans: Plan[] }`; `App` guarda `ifcBytes`, `initialSetup`, `reference` y `plans` y abre el editor.

**T020 — Interfaces**
- Consumes: `StructureNode[]` de `readStructure` y el factor de unidad a metros.
- Produces: `linkedLevels.read(structure, unitToMetre) -> Level[] | NoLevels`; solo `IFCBUILDINGSTOREY`; cotas en metros ordenadas de mayor a menor.

**T013 — Interfaces**
- Consumes: `levels.build` y `levels.resize(current: Level[], below, above, language, height?) -> Level[]` (T002); `BuildingPreview` con `{ levels: Level[] }` y la marca de datos `data-levels` con el número de plantas (T010).
- Produces: la lista de plantas editable que viaja en las respuestas; cambiar un contador llama a `resize` y conserva lo editado.

**T023 — Interfaces**
- Consumes: `loadBigGeometry({ file, scene, renderer, camera, onGrow, onProgress }) -> { cancel, done, ... }` (ya existe en `src/bigGeometry/loadBigGeometry.ts`).
- Produces: con IFC vinculado la escena de la vista previa no contiene bloques; `cancel()` se llama al salir del recorrido.

**T033 — Interfaces**
- Consumes: `Plan = { file: File, levelName: string, page: int | null, scale: number, offset: { x, y } }`; el cálculo de escala de T031.
- Produces: la lista `plans: Plan[]` del resultado del recorrido.

**T040 — Interfaces**
- Produces: `linkedReference.read(bytes: Uint8Array) -> string | null`: nombre del archivo vinculado según el `IFCDOCUMENTREFERENCE` con la marca `unifc:linked-model`, o `null`.

**T025 — Interfaces**
- Consumes: `loadBigGeometry({ file, scene, renderer, camera, onGrow, onProgress })` (ya existe).
- Produces: `IFCViewer` acepta `reference: File | null`; con `null` el comportamiento es idéntico al actual.

## Review Workload Forecast

| Dimension | Forecast | Why |
| --- | --- | --- |
| Estimated changed lines | 3.200 a 4.000 en total; F0 unas 600, F1 unas 1.200, F2 unas 900, F3 unas 800 | 41 tareas; mucha interfaz, pruebas, guiones y tres idiomas de textos |
| Files / areas | unos 45 archivos: módulo `src/newProject/`, `App.tsx`, `IFCViewer.tsx`, `src/locales/` (3), `package.json`, guiones e2e y evidencias | núcleo puro, interfaz, visor, traducciones, dependencias |
| Risk | máximo tier 1; ninguna tarea de tier 2 | `rsc risk` da tier 1 en todas las rutas previstas; las dependencias de T029 piden ojo extra por la constitución, no por el tier |
| Suggested delivery | `autochain`: 7 PR encadenados (tabla del plan en §6), cada uno desde `main` actualizado | el total supera con creces el presupuesto de 400 líneas; el PR de documentación va primero |
