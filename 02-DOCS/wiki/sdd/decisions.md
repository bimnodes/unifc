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
