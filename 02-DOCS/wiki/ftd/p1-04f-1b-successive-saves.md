---
title: "P1-04f-1b — Plan de corrección de la pérdida de datos en guardados IFC sucesivos (solo documentación)"
status: in-review
created: 2026-11-19
author: bimnodes
branch: docs/p1-04f-1b-plan
---

# P1-04f-1b — Guardados IFC sucesivos sin pérdida (plan)

## Intent
Dejar por escrito, antes de tocar código, el diagnóstico, las invariantes, la comparación de alternativas y la matriz de pruebas para corregir un defecto **de producción** descubierto en P1-04f-1: el segundo guardado IFC de una misma sesión pierde el catálogo, las unidades, las vistas o la colocación de planos ya guardados si no se vuelven a tocar. Debe resolverse **antes** de que P1-04f-3 guarde versiones IFC reales.

## Scope
Solo documentación: `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04f-1b_Plan_Guardados_Sucesivos_v0.1.md` y la evidencia del diagnóstico `02-DOCS/wiki/sdd/evidence/p1-04f-1b/diagnostico.md`. Sin cambios en `IFCViewer.tsx`, `composeIfc.ts`, pruebas existentes, Cloudflare ni el plan P1-04f v0.3 aprobado.

## Qué contiene el plan
Diagnóstico (causa en `IFCViewer.tsx`, datos y modos afectados, reproducido frente a deducido); invariantes I1-I9 (incluida la coherencia con ediciones concurrentes); comparación de A (rebasar tras guardar), B (componer desde el origen con diferencias) y C (reescribir siempre), con mediciones; recomendación **A con condiciones** (puertas G1-G5; B como reserva); integración con `composeIfcBytes()` y `VersionSource`; política de coherencia del guardado (P1-P10, obligaciones de prueba), escrituras físicas entre sesiones de la misma pestaña (barrera por destino + revalidación de la base con **testigo de generación interno**, sin depender del orden de `close()`; «Guardar como» no elude la protección), ciclo completo del guardado desde la pulsación (selector pendiente), lista mínima de módulos autorizables, etapas del resultado físico y excepciones posteriores, estados derivados tras el rebase, presupuesto de rendimiento y de `#id`; matriz de pruebas S01-S40 (con S33b) (la primera, roja con el código actual); entrega independiente; riesgos y decisiones D36-D49.

Hallazgo que condiciona la elección: B regenera los GlobalId de todos los grupos y conjuntos de propiedades en cada guardado (medido); A los conserva.

## Non-Goals
Implementar la corrección; cambiar el plan P1-04f v0.3 (solo se propone la dependencia D39); resolver los defectos de GlobalId de P1-05; P1-04f-2/3/4; D27 (sigue abierta e independiente).

## Tasks
- [x] Diagnóstico con reproducción en la aplicación real y mediciones de composición
- [x] Plan P1-04f-1b v0.1 (invariantes, alternativas, pruebas, entrega, riesgos)
- [x] Primera auditoría independiente (PR #93, SHA `82e7f4d`): diagnóstico y alternativa A aceptados como dirección técnica; precisiones A-D aplicadas en v0.2
- [x] Segunda auditoría independiente (SHA `63d8036`): correcciones A-D verificadas; alternativa A y arquitectura P1-P9 aceptadas, condicionadas a las pruebas; dos precisiones de seguridad aplicadas en v0.3
- [x] Tercera auditoría independiente (SHA `b62846b`): fases E1-E5, errores posteriores a `close()` y D37 provisional aceptados; dos ajustes y un ajuste de alcance aplicados en v0.4
- [x] Comprobación de la tercera auditoría: D44, D47 y D48 aceptadas como dirección técnica; dos ajustes documentales aplicados en v0.5 (testigo de generación; «Guardar como»)
- [ ] Comprobación final de esas dos modificaciones
- [ ] Decisión de la persona responsable sobre D36-D49 (el presupuesto absoluto de rendimiento, D37, requiere aprobación expresa y mediciones reproducibles; no se fijan cifras)
- [ ] Autorización separada para implementar
- [ ] Merge del PR documental (solo con autorización expresa)

## Next step
Comprobación final del plan v0.5 (limitada a los dos ajustes). Solo después y con autorización separada, la implementación de P1-04f-1b (pruebas rojas primero).
