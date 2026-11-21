---
type: decisions
title: Decisiones SDD
description: Registro append-only de decisiones tomadas en la cadena ASDD y la tarea donde se tomaron.
tags: [sdd, decisions]
topic: sdd
---

# Decisiones

## 2026-11-15 · new-project-journey (plan)

- **El recorrido entrega un resultado a `App`; no escribe en el editor.** El estado del asistente y la generación del IFC son funciones puras. *Por qué:* la lógica que más puede fallar se prueba con `npm test`; evita tocar `IFCViewer` en cada paso.
- **Fases F0 a F3, un PR por fase.** F1 sustituye el comportamiento actual; F2 (archivos) y F3 (planos de fondo) son aditivas.
- **El IFC vinculado se muestra con el cargador en worker ya existente** (cualquier tamaño, sin cargarlo en memoria).
- **Corrección de la spec:** la edición de plantas en Estructura no existe en el código (cambio #41); no se añade en esta funcionalidad.

## 2026-11-15 · new-project-journey (T029, dependencias de la fase 3)

- **PDF: `pdfjs-dist` 6.4.299 (Mozilla, Apache-2.0), versión exacta.** Publicada el 2026-10-03 (más de 2 semanas, constitución 1). Fuente primaria: repositorio `mozilla/pdf.js` y el registro de npm. Seguridad: se carga con carga diferida (solo al subir un PDF), se ejecuta en su propio worker, con `isEvalSupported: false` y sin scripting; los archivos son locales del usuario y nunca se envían a ningún sitio. `npm audit`: 0 vulnerabilidades. Alternativas descartadas: dibujar el PDF a mano (inviable) o `pdf-lib` (no renderiza).
- **DXF: `dxf-parser` 1.1.2 (MIT), versión exacta, una dependencia (`loglevel`).** Última versión de 2021: estable y pequeña (190 kB), sin evaluación dinámica ni red; solo lee texto y devuelve entidades, que dibuja el código propio (LINE, LWPOLYLINE, POLYLINE, CIRCLE, ARC). `npm audit`: 0 vulnerabilidades. Riesgo asumido: sin mantenimiento activo; si apareciera un fallo, se sustituye por un lector propio de las pocas entidades usadas.
- **Los planos se colocan por la esquina inferior izquierda de su dibujo en el origen de la planta**, escala en metros por unidad del dibujo (unidad del PDF: punto; del DXF: la del dibujo), y se alinean arrastrando contra el contorno del edificio generado.

## 2026-11-21 · S0 (decisión PENDIENTE, sin resolver)

- **Constitución inicial frente a spec maestra.** La constitución v1.0.0 (2026-11-02) dice «plataforma BIM de código abierto», público no técnico y «ningún servidor necesario en v1». La spec maestra v0.1 aprobada (2026-11-18) establece uso **interno**, modo individual sin servidor obligatorio y modo colaborativo con Hub y K:/SMB. La constitución no se enmendó tras aprobar la spec. *Por qué se registra:* son dos fuentes que hoy no concuerdan. *Quién decide:* el propietario del producto; no se resuelve unilateralmente ni se edita la constitución ni la spec en S0. Referencia: `p0-unifc/README.md`.
