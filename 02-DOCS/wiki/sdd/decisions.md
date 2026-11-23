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

## 2026-11-22 · P1-06 (plan v0.1 → revisión del arquitecto)
- **D-1** paquete ZIP único, aprobada con condiciones (justificar lector propio frente a biblioteca; sin prohibición general de dependencias; formato versionado, interoperable, límites verificables). **D-2** restaurar = abrir una versión anterior y guardarla como versión nueva; nunca mover HEAD. **D-3** (modificada) la exportación normal se rechaza si la cadena no se verifica; la exportación parcial de recuperación es otra operación, voluntaria e identificada. **D-4** (corregida) no se llama «portable completo» a un paquete solo de versiones si depende de recursos externos; dos tipos de paquete y recursos pendientes explícitos. **D-5** integridad real de la versión abierta; la cadena no se declara verificada sin comprobarla. **D-6** (provisional) no migrar el formato físico; ADR-P1-06-01. **D-7** experimental, activación en P1-07.
- **P1-06a autorizada y fusionada** (PR #112). P1-06b, b′, c y d sin autorizar. Plan: `p1-06/UniFC_P1-06_Plan_Tecnico_v0.2.md`. *Quién decide:* el arquitecto revisó; la autorización de cada entrega es del propietario.
- **Abierta:** D-8 (reproducir versiones al importar o incluir commits tal cual) y elección final de D-1 (A: lector propio de perfil estricto, recomendada; B: fflate ≥ 0.8.3 solo lectura con filtro).

## 2026-11-22 · P1-06b (D-8 y D-1: decisión del arquitecto y autorización del propietario)
- **D-8:** el paquete **conserva el linaje original** (bytes canónicos de cada commit + IFC); la importación usa `BlobStore.put` y `CommitStore.put` con los commits originales y escribe HEAD el último en un destino vacío; **no** se reproduce con `save()`. ADR-P1-06-02; adenda v0.3. **D-1:** aprobada provisionalmente la opción A (ZIP STORED estricto, sin dependencia nueva), sujeta a auditoría adversarial y conformidad independiente; `fflate@0.8.3` es la alternativa si no supera los gates; los topes 1 024/50 MiB/256 MiB son techos de formato y el presupuesto operativo por defecto es 128 MiB.
- **P1-06b autorizada** por el propietario ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7078565508)); P1-06b′, c, d y P1-07 siguen sin autorizar.

## 2026-11-22 · P1-06b′ (decisión del arquitecto y autorización del propietario)
- **A:** `complete` no significa «todo lo de la carpeta»: el paquete normal de versiones es `chain-to-head` y el manifiesto v2 lista en `outsideChain` los commits válidos que deja fuera; el formato 1 se sigue leyendo con `outsideChain` desconocido. **B:** solo se aplica lo que devolvió `verifyPackage` (marca privada + congelado), `applyPackage` revalida los bytes antes de escribir y `importPackageBytes` verifica y aplica en una llamada. **R:** paquete `project` con recursos de HEAD (inventario recomputado al verificar, rutas `resources/<sha256>`, nombres reales solo como metadatos UTF-8, `complete` / `with-missing-resources`, referencias históricas no incluidas). **C:** diseño en la adenda v0.4 §4; sin implementar. Adenda: `p1-06/UniFC_P1-06_Plan_Tecnico_v0.4_adenda.md`.
- **P1-06b′ autorizada** por el propietario ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7078820693)); P1-06c, P1-06d y P1-07 siguen sin autorizar.

## 2026-11-22 · P1-06c (plan y ADR propuestos; sin autorización de implementación)
- Plan `p1-06/UniFC_P1-06c_Plan_Tecnico_v0.1.md`; ADR-P1-06-03 (identidad de recursos en el almacén de planos) y ADR-P1-06-04 (procedencia persistente de una recuperación parcial), **propuestas**. **Hallazgo:** el almacén de planos de producción identifica los planos por proyecto y nombre de archivo y el editor los casa por nombre: dos planos del mismo nombre en plantas distintas se pisan (reproducido en `evidence/p1-06c-plan/`); es preexistente y se propone tratarlo como entrega de producción aparte (D-C1). Decisiones pendientes D-C1…D-C7 en el plan. **P1-06c, P1-06d, P1-07 y P2 siguen sin autorizar.**

## 2026-11-22 · P1-06c entregada (PR #118, #119, #120, #121)
- Integración **experimental y excluida de producción** de reapertura, exportación/importación de paquetes `versions` y `project`, restauración de archivos sin sobrescribir, revinculación de tres estados y adopción explícita de la carpeta importada. **D-C1 sigue abierta** (defecto de producción: el almacén de planos y el editor identifican los planos por nombre). **D-C4 corregida:** `FolderBinding.choose` ya crea carpetas gestionadas (fe de erratas del plan v0.1). **Pendiente de decisión del propietario:** ADR-P1-06-04 (marca persistente de recuperación parcial; mientras tanto solo inspección y lectura), D-C1, y P1-06d (E2E real, sesión manual y medición de límites), que **no** está autorizada.

## 2026-11-22 · Dictamen del arquitecto sobre P1-06c y documentos de la siguiente puerta (solo documentación)
- **Dictamen** ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079548454)): P1-06c favorable y cerrable dentro del alcance experimental; no equivale a E2E real ni a activación. **Orden recomendado:** P1-06d (solo evaluación) → D-C1 como entrega de producción separada antes de P1-07 → posponer P4 si la importación parcial sigue bloqueada → P1-07.
- **ADR-P1-06-03 (adenda):** la propuesta R1 **no se acepta tal como estaba escrita**. Se retira la doble escritura a la clave antigua («gana el último»); la clave antigua pasa a ser solo lectura y con respaldo únicamente inequívoco y verificado/confirmado; se separa identidad lógica y espacio de nombres de la copia (clave por instancia + referencia, a decidir con los hallazgos de P1-06d, prueba de dos copias A/B en el mismo navegador); IFC legado sin identificación válida pide revinculación; sin migración destructiva. D-C1 sigue **sin autorizar**.
- **ADR-P1-06-04 (adenda):** preferencia del arquitecto por P4 (`unifc.json` formato 3 con `origin`; los lectores de formato 2 caen en `future-format` y no escriben) y posibilidad de **aplazarlo** mientras `recovery-partial` siga bloqueada a inspección. Se formula la invariante I-04 con prueba permanente. P4 **no autorizada**.
- **Plan documental de P1-06d** (`p1-06/UniFC_P1-06d_Plan_Documental_v0.1.md`): matriz de escenarios AUTO/MANUAL/BLOQUEADO, plataformas, medición de memoria sin cifras previas, criterios de aceptación. **P1-06d, D-C1, la migración de procedencia, P1-07 y P2 siguen sin autorizar.** *Quién decide:* el propietario.

## 2026-11-22 · P1-06d (autorizada solo para evaluar y medir) — resultados
- Autorización del propietario ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079694271)): E2E real, sesión manual y medición, **sin corregir producto**. Ejecutado en Chromium (Playwright) y Microsoft Edge con carpetas del navegador (OPFS) y capa de control; Firefox/WebKit sin selector de carpeta. **Sesión manual real: NO ejecutada (BLOQUEADA)**: diálogo nativo, permisos reales, reinicio de navegador, Mac, móvil y IFC reales requieren a una persona o equipos que no hay aquí. Guía y acta en blanco: `evidence/p1-06d/GUIA-SESION-MANUAL.md`.
- **Resultado:** 9 PASS · 5 FINDING · 0 FAIL en cada navegador. **Defectos del producto reproducidos y NO corregidos:** TD-P1-06d-01 (primer clic de importar con otra carpeta vinculada), **TD-P1-06d-02 (media: una importación interrumpida no se puede reanudar desde la interfaz aunque el motor sí)**, TD-P1-06d-03 (botón de importar en navegadores sin selector), TD-P1-06d-04 = D-C1 (el recorrido de proyecto nuevo pierde el plano de una planta al repetir nombre en otra), TD-P1-06d-05 (la inspección lee todo el archivo antes de comparar con el presupuesto).
- **Límites:** con IFC sintéticos, una ejecución por caso y una máquina de 32 GiB, no apareció ningún fallo hasta 121 MiB importados/exportados y 225 MiB verificados; coste extra ≈1× (inspeccionar/verificar), ≈2–3× (importar), ≈2,3–3× (re-exportar). **No se propone reducir los límites ahora; no es una demostración de seguridad** (IFC reales, equipos con poca RAM y paquetes `project` grandes sin medir). El margen aceptable lo fija el arquitecto.
- No se implementó D-C1, la migración de ADR-P1-06-04, P1-07 ni P2. *Quién decide:* el propietario (autorizar correcciones de producto y ejecutar la sesión manual) y el arquitecto (margen de memoria).

## 2026-11-23 · Dictamen sobre P1-06d y documentos de la siguiente puerta (solo documentación)
- **Dictamen** ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7085645011)): P1-06d aceptada como entrega de **evaluación** (9 PASS + 5 FINDING por navegador, sin convertir FINDING en PASS); **no** como validación manual completa ni como autorización de P1-07 (**NO-GO**). Manual M-01…M-14 sigue BLOCKED/NO EJECUTADA.
- **Guía manual corregida** (`evidence/p1-06d/GUIA-SESION-MANUAL.md`): M-04 en copia aislada con restauración comprobada, M-05 con las entradas reales del ZIP (`versions/<generación>/commit.json`, `model.ifc`, `resources/<sha256>`, `unifc-package.json`), M-11 con carpetas frescas, M-10 anota FINDING de TD-P1-06d-02. Acta en blanco.
- **Propuesta P1-06e** (`p1-06/UniFC_P1-06e_Propuesta_Correcciones_v0.1.md`): TD-P1-06d-02 y -05 con criterios de aceptación, E2E y regresión; TD-01 y TD-03 documentadas. **No autorizada.**
- **ADR-P1-06-03, adenda 2:** D-C1 sin pérdida de datos (identidad referencia + instancia, clave antigua solo lectura, sin doble escritura ni migración, copias divergentes, respaldo y rollback). **D-C1 no autorizada.**
- **Criterios de memoria** del arquitecto y pruebas pendientes (`p1-06/UniFC_P1-06_Criterios_de_memoria_y_pruebas_pendientes.md`): 128 MiB solo provisional en escritorio experimental; la puerta **ni superada ni suspendida** hasta medir `project`, ciclo completo, ≥3 repeticiones, IFC reales y RAM moderada (BLOCKED).
- Sin cambios en `src/`, producción, spec maestra, PR #95, ADR-P1-06-04, P1-07 ni P2. *Quién decide:* el propietario (E-1…E-4 y D-C1).

## 2026-11-23 · P1-06e — TD-P1-06d-02 y TD-P1-06d-05 corregidos (autorización específica del propietario)
- **Autorización** ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7093896679)): solo estas dos correcciones, en la sección experimental. **TD-02:** la sección deja pasar al controlador solo una carpeta vacía vinculada o el único estado recuperable (`blocked/head-no-valid-head`, sin HEAD), siempre que el diálogo de carpeta del clic haya devuelto una carpeta; el controlador conserva todas sus comprobaciones y escribe HEAD el último. **TD-05:** `File.size` se compara con el presupuesto operativo (134 705 174 B = 128 MiB + cabeceras, la primera comprobación del lector ZIP) antes de `arrayBuffer()`; la verificación completa sigue; sin límites nuevos.
- **Hallazgo propio durante la entrega:** el gate heredado aceptaba una carpeta `connected` aunque el diálogo del clic se hubiera cancelado (importaba en la carpeta ya vinculada); reproducido y corregido dentro de TD-02.
- **Resultado:** Chromium 21 PASS · 3 FINDING (D-C1, TD-01, TD-03: sin cambios) · 0 FAIL; Edge, escenarios afectados 12/12; aislamiento de producción ok. F03/F04 pasan por la interfaz. Evidencia en `evidence/p1-06e/`; FTD `ftd/p1-06e-correcciones-td02-td05.md`.
- **Pendiente:** sesión manual real; `chooseFile` (revinculación) sin preflight de tamaño (deuda, no autorizada); D-C1, TD-01, TD-03, ADR-P1-06-04, P1-07, P2 sin autorizar. *Quién decide:* el propietario.
