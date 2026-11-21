# UniFC — Programa maestro P0–P8: índice y estado

Este índice **no sustituye a la spec maestra**: la enlaza y registra el estado real frente a ella. La spec aprobada (`UniFC_Spec_Maestra_v0.1_APROBADA.md`) se conserva **byte a byte** tal como estaba en `docs/p0-cierre-integracion` @ `3df4d2fd945c026175d5943c09625bd756354801`. Cualquier cambio de la spec exige revisión explícita (spec §17.10).

- Programa y reglas de trabajo: issue #100. Arranque y automatización: issue #99.
- **No confundir** con el plan P1-04 (`../p1-04/`, una sola pieza de la fase P1) ni con la spec `new-project-journey` (`../specs/`, una funcionalidad ya entregada).

## Documentos de esta carpeta

| Documento | Qué es |
|---|---|
| [UniFC_Spec_Maestra_v0.1_APROBADA.md](UniFC_Spec_Maestra_v0.1_APROBADA.md) | Arquitectura y producto aprobados el 18/11/2026. §14 fases P0–P8, §15 criterios AC-01…AC-33 |
| [UniFC_P0_Plan_Tecnico_v0.1.md](UniFC_P0_Plan_Tecnico_v0.1.md) | Plan técnico de P0 (contratos de dominio, ADR-01…06) |
| [UniFC_P0_Informe_Ejecucion_v0.2.md](UniFC_P0_Informe_Ejecucion_v0.2.md) | Resultados reales de P0 (PASS/FAIL/BLOCKED), hallazgos D1–D7, desglose propuesto de P1 |
| [UniFC_ClaudeCode_Cierre_P0.md](UniFC_ClaudeCode_Cierre_P0.md), [INICIAR_EN_CLAUDE_CODE.md](INICIAR_EN_CLAUDE_CODE.md) | Encargos históricos de cierre de P0 (referencia; ya cumplidos) |
| `evidencia/`, `laboratorio/`, `pruebas-reales/` | Evidencias, laboratorio sintético y pruebas de P0 |

### Qué se recuperó de la rama histórica y qué no
Recuperado tal cual de `3df4d2f`: los cinco documentos, `evidencia/` (texto, JSON y siete IFC sintéticos de unos 6 KB), `laboratorio/` (fuentes pequeñas) y las fuentes de `pruebas-reales/`. La rama `docs/p0-cierre-integracion` **no se ha fusionado ni rebasado**; se conserva como referencia histórica.

**Excluido a propósito:** `pruebas-reales/f4-hub-local/package-lock.json` (50 KB, de un prototipo aislado de Hub; se regenera con `npm i`) y cualquier `node_modules` (no estaban versionados). **Sin binarios** añadidos. Los logs `evidencia/f1-build.txt` y `evidencia/lab-22-tests-windows-ANTES-del-parche.txt` conservan rutas locales de Windows tal como se registraron (el repositorio es privado y otras evidencias de `main` ya las contienen); no se ha editado ninguna evidencia.

Las rutas de los ejemplos de reproducción del informe (`§10`) y de las pruebas de `pruebas-reales/` se escribieron para la raíz del repositorio; los scripts de `pruebas-reales/` y `laboratorio/` **no forman parte** de `npm test` (que solo recoge `src/**/*.test.ts`) ni del build.

## Fases (spec §14) y estado

Estado verificado frente a `main` @ `91b51a27b341c462a8f688e3ec990ff071527272` (PR #98). Las columnas de estado son un **registro factual**; las valoraciones marcadas «(inferencia)» las confirmará la auditoría.

| Fase | Resultado entregable (§14) | Estado |
|---|---|---|
| **S0** | Sincronización y coordinación automática (issue #99) | En curso |
| **P0** | Diseño técnico y prueba de riesgos | Ejecutado (esta carpeta). Puertas sin cumplir: F4 con Cloudflare real, F5 con recurso UNC real, F3 manual en macOS y Safari |
| **P1** | Proyecto portable y migración | Parcial. P1-01…P1-03 y P1-04a…f integradas (PR #77–#98); el guardado en carpeta es **experimental y solo en desarrollo** (D5 del plan P1-04). **Siguiente: P1-05** (writer de catálogo que preserva GlobalId, `legacyPathId`→`catalogNodeId`, backup). P1-06 (reapertura verificada y exportación portable) y P1-07 (UI mínima y decisión de activación productiva) pendientes |
| **P2** | Núcleo HLSKG | Sin código |
| **P3** | Grafo y eventos | Sin código |
| **P4** | Registro documental local | Sin código |
| **P5** | Aprobaciones y exportación por allowlist | Sin código |
| **P6** | Hub colaborativo | Sin código; requiere P1 y P3 |
| **P7** | Integración K:/SMB | Sin código; requisito del piloto en K: |
| **P8** | Extensiones | Sin spec propia todavía |

Hito mínimo útil previo a Hub (§14, «Entregable mínimo útil previo a Hub»): pendiente; necesita P2, P3 y P4.

### Deuda técnica abierta (fuera del plan maestro, a conservar)
TD-F4-01 (reconexión en Chrome), TD-F4-02 (recuperación tras cerrar la pestaña, L1) y TD-F4-03 (determinismo del arnés F02/F14 en desarrollo): `../evidence/p1-04f-4/CIERRE-Y-DEUDA-TECNICA.md`. PR #95 (experimento de rendimiento E4) detenido.

## Criterios de aceptación (spec §15) y estado

«Pendiente» = no hay implementación de producto que lo demuestre. «Parcial» = hay evidencia, pero no en la forma ni en el alcance que pide el AC (inferencia, a confirmar).

| AC | Resumen | Fase | Estado |
|---|---|---|---|
| AC-01 | Reabrir y guardar sin perder GlobalId de proyecto, planos, fuentes ni niveles | P1 | Parcial (P0 F2 y P1-01 lo comprueban sobre el writer actual; el catálogo se regenera, D1) |
| AC-02 | Editar KG persistido no regenera GlobalId de nodos que siguen | P1-05 | Pendiente (defecto D1 vigente) |
| AC-03 | Migración idempotente | P1-05 | Pendiente (solo prototipo en P0) |
| AC-04 | Migración interrumpida deja recuperable el IFC original | P1-05 | Pendiente. P1-04e migra el manifiesto de carpeta, no el IFC |
| AC-05…AC-09 | Instalaciones, subsistemas, componentes, plantillas, parámetros | P2 | Pendiente |
| AC-10…AC-13 | Relaciones, historial, replay, guardado interrumpido | P3 | AC-13 parcial (almacén P1-04 con commits, HEAD y recuperación, solo experimental); resto pendiente |
| AC-14…AC-18 | Documentos, revisiones, SHA-256, escaneo, copias parciales | P4 | Pendiente |
| AC-19…AC-23 | Aprobaciones, publicación IFC por allowlist, privacidad | P5 | Pendiente |
| AC-24…AC-28, AC-30 | Colaboración, conflictos, idempotencia, WebSocket, permisos, copia individual | P6 | Pendiente |
| AC-29 | Agente K: con reconciliación | P7 | Pendiente |
| AC-31 | Visor, planos, árbol, catálogo y guardado actual siguen funcionando | todas | Puerta de cada entrega (regresión por PR) |
| AC-32 | UI, estilo, textos y estados comprensibles | todas | Puerta de cada entrega |
| AC-33 | `tsc`, lint, tests, build y E2E | todas | Puerta de cada entrega |

## Decisión pendiente (no resuelta aquí): constitución inicial frente a la spec maestra

| Fuente | Dice |
|---|---|
| Constitución v1.0.0 (`../constitution.md`, 02/11/2026) | «Plataforma BIM de código abierto»; público no técnico; datos locales, «ningún servidor necesario en v1» |
| Spec maestra v0.1 (18/11/2026) | Uso **interno**; modo individual sin servidor obligatorio y modo colaborativo con Hub (Cloudflare) y K:/SMB |

La constitución no se enmendó tras aprobar la spec (su registro solo tiene dos entradas, del 02/11). **No se resuelve unilateralmente**: la decide el propietario del producto (registrada en `../decisions.md`).
