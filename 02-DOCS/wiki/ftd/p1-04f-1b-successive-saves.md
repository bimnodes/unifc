---
title: "P1-04f-1b — Guardados IFC sucesivos sin pérdida de datos"
status: shipped
created: 2026-11-19
author: bimnodes
branch: feat/p1-04f-1b-successive-saves
---

# P1-04f-1b — Guardados IFC sucesivos sin pérdida

## Intent
Corregir un defecto **de producción** descubierto en P1-04f-1: el segundo guardado IFC de una misma sesión perdía el catálogo, las unidades, las vistas o la colocación de planos ya guardados si no se volvían a tocar, porque el editor componía cada archivo desde los bytes de origen más los grupos cambiados desde el último guardado, y tras guardar reiniciaba esa referencia sin actualizar el origen. Debe estar implementado y validado **antes** de que P1-04f-3 guarde versiones IFC reales.

PR de la implementación: **#94** (`feat/p1-04f-1b-successive-saves`). El **PR #95** (E4, lecturas del visor desde una sola decodificación) es un **experimento en borrador, detenido por no alcanzar su objetivo de pico, y queda fuera de esta entrega**; no se fusiona con ella.

## Plan y autorización
Plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04f-1b_Plan_Guardados_Sucesivos_v0.1.md` (contenido v0.5), aprobado y fusionado en el PR #93 (merge `5a7d137`). Implementación autorizada por separado; **la fusión del PR #94 sigue sin autorizar** (queda la autorización final).
**D37 — cerrada por excepción documentada para esta primera entrega** (decisión de auditoría independiente sobre `fcef18f`, 2026-11-20): **no se considera cumplido el presupuesto relativo provisional** (§4.3 del plan: retenida ≤ base + 1,1 ×, pico ≤ base + 1,5 ×, tiempo ≤ base + 15 %); se **acepta el rendimiento medido y el riesgo residual, sin convertir las medidas en garantías** ni fijar un tope absoluto. Detalle y cifras en `evidence/p1-04f-1b/decision-d37.md`.

## Scope
Alternativa A del plan (rebasar el origen con lo escrito tras un guardado confirmado) con las obligaciones P1-P11, las invariantes I1-I9 y las decisiones D36-D49: `src/saveCoordinator.ts` (nuevo), `src/projectSetup/saveSession.ts` (nuevo, puro), `src/IFCViewer.tsx`, `src/App.tsx`, `src/fileAccess.ts`, `src/locales/{de,en,es}.json`, pruebas y evidencias nuevas. **O1** (autorizada aparte): quitar el conjunto anterior en una sola pasada en `src/projectSetup/ifcProjectPset.ts` y `src/projectSetup/ifcSetup.ts` (`Cuts`), con la cadena antigua como respaldo para formatos irregulares. `composeIfcBytes()` y el algoritmo de GlobalId **no** cambian.

## Non-Goals
La alternativa B; un writer que preserve GlobalId (P1-05); P1-04f-2/3/4; Cloudflare; D27 (abierta e independiente); la relectura de archivos tras guardar (D45, no añadida); el defecto **preexistente** de eliminación de unidades compartidas (viene de `main`, PR #69; abierto y aparte); y las optimizaciones **E1-E4 / O2** (posibles trabajos futuros, **no se inicia ninguno ahora**).

## Decisiones de la primera entrega (auditoría, 2026-11-20)
- **P1 — aceptada:** el coste de rendimiento de la corrección (a 100 MiB, ciclo de guardado ≈ 3,4 s con la interfaz ocupada ≈ 2,4 s tras la escritura; picos de ≈ 8-10 × el tamaño en la ruta normal y de hasta ≈ 18 × cuando se usa el respaldo), con las limitaciones documentadas abajo.
- **P2 — opción A:** informar en la documentación de las mediciones hasta 100 MiB en Chromium, **sin aviso nuevo en la aplicación ni límite artificial**. No se presupone que los 50 MiB del almacén versionado (límite provisional por blob de P1-04b/c) sean el límite general de edición: es una decisión de P1-04f-3.
- **P3:** E1-E4 quedan como posibles trabajos futuros; no se inicia ninguno.
- **Confirmaciones de la auditoría:** (1) aceptada la interpretación del reintento tras un `write()` fallido: doble comprobación de metadatos, protección de generaciones y `close()` incierto siempre bloqueante (nunca se revalida por metadatos); (2) aceptadas las coberturas **unitarias** de S33b, S39, S37 y S14.

## Tasks
- [x] Plan v0.5 aprobado y fusionado (PR #93)
- [x] Commit 1: S01-S05, S08 y S10 **en rojo** contra `main` (0/11), evidencia en `evidence/p1-04f-1b/red/`
- [x] Commit 2: corrección (rebase del origen, dos líneas base, adopción condicionada, coordinador por destino, puerta de sesión, textos DE/EN/ES)
- [x] Commits 3-4: dos ajustes hallados al ejecutar los E2E (la copia descargada no borra el bloqueo; fecha de manejador confirmada con una segunda lectura)
- [x] Pruebas de la corrección: 34 nuevas; E2E `successive-saves.mjs` 32/32; oráculo S32; E2E de planos S11/S22/S29 (`ui-plans/`, repetidos en la regresión de O1)
- [x] Batería: `tsc`, `lint` (las 13 advertencias de `main`; las de más son de scripts de medición, ninguna en `src/`), `build`, `check:dist`, E2E existentes (recorrido en/de/es, P1-03, P1-04e, `pdf-snap`, arnés)
- [x] Primer guardado byte a byte idéntico a f-1 (`97ccf567…`)
- [x] D37: mediciones en Node y Chromium, investigación del pico, O1 y sus pruebas de equivalencia, ciclo completo de guardado (`perf-d37`, `perf-o1`…`perf-o1e`) y documento de decisión
- [x] Auditoría independiente (favorable, con la excepción de D37 de arriba)
- [x] D37 cerrada por excepción documentada (P1, P2, P3)
- [x] Confirmación del auditor sobre el reintento tras un fallo de `write()` y la cobertura unitaria de S33b/S39/S37/S14
- [ ] Comprobación funcional con el selector de archivos **nativo** de Chrome/Edge (un guardado sobre un archivo físico, otro cambio, segundo guardado sobre el mismo archivo y reapertura desde disco): **no realizada** (ver «Resultados»)
- [x] Revisión y merge: **fusionado el PR #94 (merge `d1cd9b6`, 2026-11-20)** con autorización expresa; Cloudflare Pages publicó la versión en producción (la fusión a `main` despliega automáticamente)

## Resultados y hallazgos (detalle en `evidence/p1-04f-1b/README.md` y `decision-d37.md`)
- **Pérdida corregida:** S01 rojo→verde; el escenario de f-1 conserva en `B-2` y `B-3` el catálogo, las vistas y las unidades; el oráculo suspende el código base.
- **Pruebas (HEAD del PR):** `npm test` 912 pruebas, 909 pasan, 0 fallan, 3 `todo` históricos. S01-S40: 32/32 E2E y el resto unitario (S33b con su control negativo; controles contra `main`: 3/32 y 4 problemas). **S11, S22 y S29 con plano PDF: E2E ejecutados y en verde** (la matriz de la primera entrega los daba por no ejecutados; se ejecutaron después y se repitieron en la regresión de O1). F02/S13: primer guardado `97ccf567…`; S32 conserva todo. Sin pérdida de datos en ninguna prueba.
- **O1 (cifras finales, `perf-o1c`, `perf-o1e`):** mismos bytes que la cadena antigua en 241 documentos con hashes dorados, 130 000 archivos corrompidos y 480 000 intercalados; el respaldo atiende los casos irregulares. Pico adicional del peor guardado, ruta **normal**: Node 7,0-8,0 × el tamaño (367 / 822 / 1418 MiB a 52 / 103 / 203 MiB); Chromium, ciclo completo, 10,0 × a 50 MiB (504) y 8,5 × a 100 MiB (853; máx 902). Ruta de **respaldo**: Node ≈ 11-12 ×; Chromium 14-18 × (714-890 MiB a 50 MiB; 1712-1769 a 100). RSS absoluta del pico en Chromium: 981 / 1539 MiB (normal) y hasta 2398 MiB (respaldo, 100 MiB). Tras cada guardado la interfaz queda ocupada ≈ 1,2 s (50 MiB) / ≈ 2,4 s (100 MiB). Memoria viva (heap + buffers) ≈ 1 ×, sin acumulación; RSS retenida tras GC ≈ 5 × (277 / 478 MiB), parte textos decodificados que retienen los lectores. **Medido solo en Chromium headless con disco simulado, IFC sintéticos y un equipo de 31,8 GiB; no son garantías.**
- **S16 en el navegador:** medido (`perf-o1c`, `perf-o1e`, hasta 100 MiB; 200 MiB en Chromium no medido por el límite de seguridad de RAM).
- **Límites declarados:** fecha y tamaño no detectan una modificación externa que los conserve; no hay comparar-y-escribir atómico; la generación de escrituras solo ve esta pestaña; un archivo > 256 MiB (`WHOLE_FILE_LIMIT`) se abre de forma limitada y no se guarda; medidas solo en Chromium; el guardado es más lento y consume más memoria que en `main` (precio de adoptar lo escrito).
- **Selector nativo real: no comprobado.** Todos los E2E usan un simulador de manejadores. La comprobación con un Chrome/Edge real **no pudo realizarse** en este entorno: el selector de archivos del sistema es un diálogo del sistema operativo que Playwright no puede operar, y accionarlo mediante pulsaciones de teclado sobre un escritorio en uso (con otras aplicaciones abiertas) no es seguro. Queda pendiente para una persona con acceso interactivo, o aceptada por escrito como limitación.

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04f-1b/` (`README.md`, `red/`, `green/`, `f02-successive/`, `perf/`, `regression/`, `ui-plans/`, `perf-d37/`, `perf-o1/`, `perf-o1b/`, `perf-o1c/`, `perf-o1d/`, `perf-o1e/`, `decision-d37.md`; `diagnostico.md` de la fase documental sin cambios). La evidencia del experimento E4 está solo en el PR #95 (`perf-e4/`), fuera de esta entrega.

## Next step
Entregada. **Pendiente de verificar:** la comprobación funcional con el selector nativo de Chrome/Edge (aceptada por escrito como limitación para fusionar, no como verificada), con un archivo IFC desechable. P1-04f-2 (puerta y aislamiento) está en revisión (PR #96); P1-04f-3 sigue sin empezar; D27 sigue abierta.
