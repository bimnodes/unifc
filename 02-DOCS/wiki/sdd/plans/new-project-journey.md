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
  - below se limita a 0..10 y above a 0..50 (fuera de rango se recorta, nunca falla)
  - la planta baja siempre existe, cota 0
  - superior i: cota i*height; sótano j: cota -j*height; nombres según el idioma
  Level = { name: string, elevation: metres, height: metres }

linkedLevels.read(structure: StructureNode[], lengthUnitToMetre: number) -> Level[] | NoLevels
  - solo plantas (IFCBUILDINGSTOREY), ordenadas por cota descendente
  - con IFC en milímetros convierte a metros; sin plantas devuelve NoLevels
  - altura = distancia a la planta superior contigua, o 3 m si no hay

journeyState.reduce(state, event) -> state
  - events: next | back | skip | set(field, value) | addPlan(file, level, page?) | linkIfc(file) | confirmReplaceIfc | requestExit | confirmExit
  - next sin nombre válido no avanza; skip en el paso 1 se ignora
  - back conserva todas las respuestas
  - linkIfc con otro ya vinculado exige confirmReplaceIfc antes de sustituir
  - cambiar de IFC con plantas editadas a mano exige confirmación antes de sustituirlas
  - requestExit con respuestas pide confirmación; confirmExit descarta todo

answersToSetup(answers) -> SetupValues     // solo campos rellenos; ids = los del editor
  - projectLanguage = idioma de la interfaz al crear

generateProjectIfc(input: { name, language, levels, referenceNames: string[] }) -> text (IFC4)
  - sin geometría; guid nuevos; plantas = levels; nombres de parcela y edificio por idioma
  - un IFCDOCUMENTREFERENCE por nombre de archivo (vinculado y adjuntos) para que Documentación los liste

NewProjectJourney props: { language, onFinish(result), onExit() }
  result = { ifcText, setup: SetupValues, reference: File | null, attachments: File[], plans: Plan[] }

IFCViewer props nuevas: reference: File | null · plans: Plan[] · setupBaseline: SetupValues
  - un proyecto nuevo arranca con baseline vacío, así lo rellenado cuenta como sin guardar
```

## 4. Data model & flow

- **Answers** (en memoria, solo durante el recorrido): nombre, tipo, uso, contadores o lista de plantas, lugar, participantes, fase, IFC vinculado (`File`), adjuntos (`File[]`), planos `{file, planta, página, escala, desplazamiento}`.
- **Flujo:** inicio → `createProject` abre el recorrido → cada decisión actualiza el estado y la vista previa → «Empezar a construir» llama a `generateProjectIfc` y `answersToSetup` → `App` guarda `ifcBytes`, `initialSetup`, `reference` y `plans` → abre el editor.
- **Al guardar** (sin cambios): `writeProject` escribe los campos del editor dentro del IFC.
- **Al reabrir:** Documentación lista los nombres de los archivos vinculados (referencias de documento); el editor no los conoce, así que ofrece volver a indicarlos; nada impide abrir sin ellos. Los planos de fondo no se guardan en ningún sitio.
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
