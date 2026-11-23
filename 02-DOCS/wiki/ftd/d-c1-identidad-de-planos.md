---
title: "D-C1 — Identidad de los planos: Identification + SHA-256, registros inmutables y respaldo externo"
status: shipped
created: 2026-11-23
author: bimnodes
branch: feat/d-c1-plan-identity
---

# D-C1 — Identidad de los planos

## Intent
Eliminar el defecto D-C1 (TD-P1-06d-04, C00): dos planos con el mismo nombre, de plantas distintas o de copias divergentes de un mismo proyecto, ya no se pisan, no se confunden y no pierden su asociación. Entrega de **código de producción** autorizada de forma específica por el propietario ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7097093020)) con las condiciones del dictamen del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7096848006)) y la ADR-P1-06-03 (adendas 2 y 3). **No** incluye ADR-P1-06-04, TD-01, TD-03, el preflight de `chooseFile`, P1-07, P2 ni cambios en los límites del ZIP.

## Contrato → dónde se cumple
| Contrato | Dónde |
|---|---|
| Registro inmutable `projectId\|plan\|Identification\|sha256`, `add` + relectura | `underlay/planKeys.ts`, `planStore.ts` (`storePlan`, `recallPlanVersion`) |
| `Identification` al adjuntar, estable, sin regenerar | `journeyState.ts` (id por plano), `JourneySteps.tsx`, `generateProjectIfc.ts` |
| Huella `sha256=` en la referencia IFC, preservada al editar página/escala/posición y al guardar (Save IFC y guardado versionado) | `projectSetup/ifcPlans.ts` (`planDescription`, `writePlanPlacements`, `writePlanIdentity`); `composeIfcBytes` sin cambios (sus hashes dorados de P1-05 siguen iguales) |
| Nunca asociar por nombre; lo ambiguo solo se OFRECE y exige confirmación | `planPersistence.ts` (`resolveReference`, `offerFile`, `adoptOffered`) y `PlanStatusPanel.tsx` |
| `unifc-plans` v1; claves antiguas intactas y de solo lectura; sin doble escritura ni migración | `recallLegacyPlan` solo lee; ningún camino del código nuevo escribe una clave antigua (`rememberPlan` queda como escritor legado solo para pruebas); la única escritura de claves antiguas es una **restauración** explícita de un respaldo, con `add` |
| Respaldo externo multivolumen verificado, restauración real, handles no exportables, modelos vinculados fuera | `underlay/backup/*` |
| Puerta cerrada ⇒ sin persistencia nueva, modo sesión visible, sin falso «guardado» | `planGuarantee.ts`, `planPersistence.ts` (`gate-closed`), panel |
| Presupuesto provisional 64 MiB de persistencia, `File.size` antes de leer, secuencial, cuota | `planStore.ts` (`snapshotPlan`, `PLAN_PERSIST_BUDGET`), `planPersistence.ts` |
| Estados «solo memoria» / «bytes verificados» / «IFC guardado con referencia verificada» | `planPersistence.ts` (`persistLevel`), `IFCViewer.tsx` (`planEntries`, `diskKnown`) |
| Copias A/B con mismo `projectId` e `Identification` | claves con huella: dos registros, cada IFC pide la suya |
| Errores visibles | resultados explícitos en todo el camino; panel con el motivo |
| Motor experimental P1-06c sin romper su aislamiento | `projectFolder/experimental/*` guarda y lee por (Identification, huella); `check:dist`, E20 y aislamiento limpios |

## Los commits
1. Respaldo aislado: claves, inventario, volúmenes, verificación, restauración, garantía y puerta.
2. Identificación y huella en el IFC y su preservación.
3. Almacén inmutable y lectura legada de solo lectura.
4. Viaje de proyecto nuevo y vista previa.
5. Editor: estados de persistencia, ofertas con confirmación, puerta y respaldo (con el procedimiento de aportar el original).
6. Motor experimental P1-06c.
7. E2E, evidencia y esta ficha, más lo que el E2E real descubrió (ofertas con la puerta cerrada, ambigüedad por nombre compartido, cuota), la optimización de memoria, el movimiento de SHA-256/JSON canónico/ZIP/IndexedDB falso a `src/shared` (la prueba E20 prohíbe que el producto importe `projectFolder/storage` y `binding`; mismo código, límites del ZIP intactos) y los hallazgos de la auditoría.

## Decisiones tomadas al implementar
- **La Identification del paquete viene del IFC.** El manifiesto trae `identification` vacía para planos con registro de documento (el inventario la lee del documento, no de la referencia) y cambiarlo rompería la verificación de paquetes antiguos: se lee de la referencia en el IFC de la punta (`identificationsOf`) y el exportador se la entrega a la fuente (`identificationOf`, `declaredHashOf`). El formato no cambia.
- **Exportación del navegador**: un plano se atribuye a una referencia solo con la huella que el IFC declara; un IFC sin huella no nombra bytes y no se le atribuye nada.
- **Un plano de más de 64 MiB o sin cuota** se usa en la sesión con el motivo; el IFC conserva su `Identification` y no declara huella.
- **La oferta no se pierde** si la puerta está cerrada al confirmar: queda y se pide el respaldo.
- **«Guardado»** exige un IFC conocido en disco (el abierto o una escritura confirmada por el navegador; una descarga no cuenta) y la huella verificada.

## RESULTADOS (código final; `evidence/d-c1/`)
| Control | Resultado |
|---|---|
| `tsc -b` | 0 errores |
| `oxlint` | 17 avisos / 0 errores (los de `main`) |
| `npm test` (con `UNIFC_REQUIRE_INDEPENDENT_READERS=1`) | **1198 / 1198** (1164 al cierre de P1-06e) |
| `npm run build` + `check:dist` | limpio (28 marcadores) |
| E2E D-C1, Chromium 158 (`results-chromium-final.json`) | **9 / 9 PASS** (D00…D08) |
| E2E D-C1, Edge 157 (`results-msedge-final.json`) | **9 / 9 PASS** |
| Suite E2E de P1-06d/P1-06e, Chromium (regresión de P1-06c) | **22 PASS · 2 FINDING (U01=TD-01, N01=TD-03, sin cambios) · 0 FAIL**; C00 pasa a PASS |
| P1-06d, subconjunto en Edge (V02, V03, C00, C01, C04, F03, F04, R01, R05) | 9 / 9 PASS |
| Aislamiento de producción | ok (sin sección experimental ni marcadores; control positivo en desarrollo) |

**Escenarios D-C1:** D00 dos `Grundriss.pdf` de plantas distintas (C00 cerrado: ambos en el viaje, ambos guardados bajo su `Identification`, el IFC declara cada huella) · D01 guardar y reabrir (`ifc-saved`) y copias A/B con la misma `Identification` · D02 IFC antiguo (candidato ofrecido, nunca mostrado; confirmar guarda bajo clave nueva con la antigua intacta byte a byte; nombre compartido no se ofrece; `Identification` acuñada una vez) · D03 respaldo a carpeta con relectura, puerta, plano que esperaba en la sesión, restauración en un **navegador limpio** y restauración sin sustituir · D04 respaldo por descarga (archivo manipulado, ajeno, correcto; la garantía solo tras reseleccionar; revocada si un build antiguo añade o cambia un registro) · D05 cuota (pista del navegador y fallo de escritura) · D06 dos pestañas · D07 plano de 64 MiB + 1 byte · D08 archivo que cambia en disco.

**Antes → después en la regresión de P1-06c:** los escenarios C01 y C04 fijaban el bloqueo por nombre (R0); ahora fijan el contrato nuevo (ambos planos se restauran, cada uno bajo su referencia). La primera pasada de P1-06d tras el cambio (`results-p1-06d-suite-first-run.json`: 20 PASS · 2 FINDING · 2 FAIL) muestra exactamente esos dos y se conserva.

### Mediciones (Windows 11, Intel i7-14700, 32 GiB, Chromium 158; 3 ejecuciones; `measurements-final.json`)
| Caso | Montón extra | Pico de proceso (base ≈102 MiB) | Notas |
|---|---|---|---|
| Plano 8 MiB: guardar / reabrir | ×2,0 / ×1,0 | 130 MiB | 1 ejecución |
| Plano 32 MiB | ×3,0 / ×2,0 | 259 MiB | 1 ejecución |
| **Plano 64 MiB (presupuesto)** | **×3,0 (192 MiB) / ×2,0 (128 MiB)** | **418–421 MiB** | 3 ejecuciones, sin caída ni fallo |
| Respaldo de un conjunto de 200 MiB (4 registros de 60/40/60/40 MiB) | 441 MiB (×2,2 del conjunto) | 586–588 MiB | 2 volúmenes (60 y 100 MiB), releídos y verificados |
Antes de quitar las copias de más al guardar y al devolver el archivo, el plano de 64 MiB costaba ×6 (384 MiB de montón, 679 MiB de pico). Dentro del criterio del arquitecto para paquetes (≤3,5×); **no** valida el presupuesto en equipos con menos RAM.

## Limitaciones y riesgos residuales
- **Sesión manual real BLOQUEADA/NO EJECUTADA**: selector nativo de carpetas, permisos del sistema, reinicio del navegador. Los E2E usan OPFS, un diálogo sustituido y páginas de un mismo contexto; no son equivalentes. Safari, Firefox y móvil: sin selector de carpeta, solo la ruta de descarga y reselección (probada en Chromium/Edge).
- **Memoria**: sin equipo de 8 GiB, sin PDF/IFC reales representativos (relleno sintético), sin la métrica de compromiso (`PeakPagefileUsage`); el presupuesto de 64 MiB sigue siendo provisional.
- **Ventana de carrera** con builds anteriores, documentada (ADR adenda 3): un build sin D-C1 puede escribir claves antiguas en cualquier momento; la puerta lo detecta en el siguiente control (clave al operar, profundo al iniciar y al reactivar) y se cierra, pero no hay atomicidad entre respaldo, nota, IndexedDB e IFC. La nota de `localStorage` es evidencia auxiliar, no prueba del respaldo.
- **Un registro dañado bajo (Identification, huella) no se repara** (la inmutabilidad lo impide): se avisa y el plano queda en la sesión hasta elegir otro archivo.
- Los planos que se pisaron **antes** de D-C1 no se pueden reconstruir.
- Un IFC reescrito por otra herramienta puede perder la huella: el plano vuelve a ser ambiguo y pide confirmación; si la edición del IFC no encuentra la referencia (forma no compacta), se dice y el archivo queda en la sesión.
- Fuera de alcance, sin cambios: adjuntos que no son planos siguen identificándose por nombre en el viaje; `unlinkIfc` conserva planos de plantas que ya no existen (preexistente); el modelo vinculado sigue por nombre.
- **Restauración**: hay control en la sección de respaldo (aparece cuando se pide el respaldo) y la función `restoreBackup`; un punto de entrada propio fuera de esa sección queda como decisión futura.

## Rollback
Las claves antiguas no se tocan: dejar de usar este build devuelve el comportamiento anterior sobre los datos antiguos; los registros nuevos son inofensivos y se conservan (un build anterior no los ve y vuelve a pedir el plano: fallo seguro). El respaldo externo permite restaurar los registros antiguos con `add`.
