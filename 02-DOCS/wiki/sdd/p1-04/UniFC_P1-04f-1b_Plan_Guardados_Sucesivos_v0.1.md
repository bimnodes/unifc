# UniFC P1-04f-1b — Plan de corrección de la pérdida de datos en guardados IFC sucesivos v0.1

> **Estado: PROPUESTA para auditoría. Solo documentación: no se ha cambiado ningún código.** Base: `main` @ `ae443bc7bce41de2ed99bd07f2f821b5aa623f78` (tras el PR #92). La corrección funcional necesita autorización separada, tras la auditoría independiente de este plan.
> Origen: hallazgo de P1-04f-1 (FTD `p1-04f-1-compose-ifc.md`, evidencia `evidence/p1-04f-1/README.md`, hallazgo 3), confirmado y ampliado en este documento. Evidencia de este diagnóstico: `evidence/p1-04f-1b/diagnostico.md`.
> Relación con el plan P1-04f v0.3 (aprobado): **no se modifica en nada sustantivo**; solo se propone la dependencia de §6 (decisión pendiente, D39).

## 0. Resumen

El guardado IFC de producción compone cada archivo desde los **bytes de origen** del editor más los grupos que **cambiaron desde el último guardado**. Tras guardar, el editor reinicia esa referencia de «cambiado» pero no actualiza los bytes de origen. Resultado: un grupo guardado una vez (catálogo, unidades, vistas o colocación de planos) **desaparece del archivo en el guardado siguiente** si no se vuelve a tocar, aunque la pantalla lo siga mostrando y el aviso de cambios sin guardar ya no salga. Está en producción hoy.

Este plan fija el diagnóstico, las invariantes de integridad, compara tres alternativas **con mediciones**, recomienda una, define la matriz de pruebas (empezando por una que falle con el código actual) y propone una entrega independiente que debe estar **implementada y validada antes de que P1-04f-3 guarde versiones IFC reales**.

Hallazgo de la comparación, que cambia la recomendación inicial: la alternativa B («componer desde el origen con diferencias») **regenera los GlobalId de todos los grupos y conjuntos de propiedades en cada guardado**, medido en §3; la alternativa A («rebasar tras guardar») los conserva. Se recomienda A, con condiciones (§4); no está aprobada por adelantado.

## 1. Diagnóstico confirmado

### 1.1 Causa exacta (`src/IFCViewer.tsx`, `main` @ `ae443bc`)
Tres cosas distintas que el código trata por separado:

| Concepto | Dónde | Qué es |
|---|---|---|
| `ifcBytes` | línea 146 (`useState(sourceBytes)`); cambia solo en 152 (efecto al cambiar la propiedad `sourceBytes`: reabrir), 439 y 448 (`addLevel`, `removeLevel`) | Los bytes del archivo tal como se abrió, más las ediciones de estructura. **No incorpora** el catálogo, las unidades, las vistas ni los planos editados |
| Estado editable | `catalog` (321), `units` (326), `viewConfig` (198), `planChanges` (187), `setup` (303) | Lo que la persona ve y edita. Es lo que muestran los paneles |
| Líneas base de guardado | `savedCatalog` (322), `savedUnits` (327), `savedViewsKey` (200), `planDirty` (188), `savedSetup` (318) | Qué se considera ya guardado. De ellas salen `catalogChanged`, `unitsChanged`, `viewsChanged`, `planDirty` y `hasUnsaved` (331-336) |

`saveIfc()` pasa a `composeIfcBytes` el grupo **solo si cambió respecto de la línea base** (`catalog: catalogChanged ? catalog : undefined`, etc., líneas 384-391; antes de P1-04f-1 era la misma lógica en línea). Tras escribir con éxito reinicia las líneas base (`setSavedCatalog(catalog)`, `setSavedUnits(units)`, `setSavedViewsKey(...)`, `setPlanDirty(false)`, líneas 418-424) y **deja intactos** `ifcBytes` y el estado editable. En el guardado N+1 el grupo guardado en N ya no figura como cambiado y `ifcBytes` no lo contiene: el archivo se escribe sin él.

### 1.2 Datos afectados
| Dato | Se pierde en el guardado siguiente | Origen |
|---|---|---|
| Unidades del proyecto | Sí, si no se cambian de nuevo | **Reproducido** (UI real y composición) |
| Catálogo (selección de grupos) | Sí, si no se cambia de nuevo | **Reproducido** en el escenario de F02 de f-1 (de 122 a 83 líneas `IFCGROUP`) y a nivel de composición |
| Vistas (valores por defecto y vistas cambiadas) | Sí | **Reproducido** en el escenario de F02 (de 5 a 0 líneas de vistas) y a nivel de composición |
| Colocación de planos (escala, posición, página) | Sí, por lectura del código (`planChanges` se conserva en pantalla, `planDirty` se reinicia) | **Reproducido a nivel de composición**; **deducido** para la UI (no se ejecutó un guardado real con un plano de fondo) |
| Valores del panel de proyecto | **No** (`writeProject` los escribe enteros en cada guardado) | Reproducido |
| Estructura (niveles) | **No**: `addLevel`/`removeLevel` actualizan `ifcBytes` | Reproducido a nivel de composición; deducido para la UI |

### 1.3 Modos afectados
- **Descarga** (navegadores sin selector): cada descarga posterior en la misma sesión es parcial. Es el caso más común en Firefox y Safari.
- **Sobrescribir** (archivo ya asociado): además **pisa el archivo del disco** con la versión parcial.
- **Primer guardado con diálogo** («guardar como» sin archivo previo): el archivo es completo; los siguientes, no.
- **«Guardar como» con archivo ya asociado:** escribe un archivo parcial y después reabre desde él (`onReopen`), así que la sesión nueva parte de un archivo que ya perdió datos.
- **Reabrir** el archivo guardado reinicia el editor desde él: lo perdido no vuelve.

### 1.4 Evidencia: qué se reprodujo y qué se dedujo
- **Reproducido con la aplicación real y un IFC abierto desde archivo** (fixture de 5 plantas, modo descarga): guardado 1 con la longitud en `cm` → el archivo tiene el conjunto de unidades; guardado 2 cambiando solo el catálogo → **sin conjunto de unidades** (`unitsPset: false`), con 40 grupos de catálogo. Ver `evidence/p1-04f-1b/diagnostico.md`.
- **Reproducido en el escenario de F02 de f-1** (proyecto nuevo, cinco modos de guardado): 122 → 83 grupos y 5 → 0 líneas de vistas entre el primer guardado y el de sobrescribir; el de «guardar como» pierde también las unidades.
- **Reproducido a nivel de composición** (`composeIfcBytes` con las banderas que `saveIfc` calcula): unidades, planos y vistas desaparecen en el guardado siguiente; la estructura sobrevive.
- **Deducido por lectura del código, no ejecutado:** la pérdida de planos **en la interfaz**, la persistencia de la pantalla tras el guardado (`planChanges` y demás estados se conservan; verificado por lectura) y el comportamiento con un IFC de otro programa (Revit, ArchiCAD…): **no se ha probado con un IFC real de producción**, solo con fixtures sintéticos y el proyecto generado por la propia aplicación.
- **No reproducido:** guardado de un archivo muy grande (el guardia de `hugeFile` impide guardar).

## 2. Invariantes de integridad
Tras la corrección deben cumplirse **todas**:
1. **I1.** Un segundo guardado nunca pierde información válida del primero si la persona no la eliminó.
2. **I2.** Las modificaciones nuevas coexisten con las ya guardadas.
3. **I3.** El archivo generado representa el estado **actual** del editor (lo que muestran los paneles).
4. **I4.** Un guardado fallido, incompleto o desconocido **no** marca cambios como guardados ni rebasa nada.
5. **I5.** No se modifican GlobalId existentes sin justificación: los grupos y conjuntos de propiedades **no tocados** entre dos guardados conservan su GlobalId; el `GlobalId` de `IfcProject` y los de los elementos del modelo no cambian nunca por un guardado. *(Excepción documentada y preexistente: el conjunto de propiedades del panel de proyecto se regenera en cada guardado; pertenece a P1-05, §3.4.)*
6. **I6.** El **primer** guardado conserva su comportamiento y sus bytes (F02 de f-1: mismos hashes), salvo que una corrección justificada y aprobada exija otra cosa.
7. **I7.** El futuro guardado versionado recibe un IFC **completo y coherente**, nunca una reconstrucción que omita datos (§5).
8. **I8.** La corrección no cambia el aviso de cambios sin guardar (`hasUnsaved`, `beforeunload`, `goBack`) más allá de lo que la propia corrección exija y documente.

## 3. Comparación de alternativas (con mediciones)

Mediciones hechas sobre `composeIfcBytes` real con el proyecto sintético de f-1 (`evidence/p1-04f-1b/diagnostico.md`, E1-E7). **Límite:** fixture sintético; no un IFC de producción.

### 3.1 Alternativa A — actualizar `ifcBytes` con los bytes verificados tras guardar («rebasar»)
Tras un guardado correcto, `setIfcBytes(data)` con **exactamente** los bytes escritos, en el mismo paso en que se reinician las líneas base. El siguiente guardado compone sobre un origen que ya contiene lo anterior.

- **A favor (medido):** los escritores releen su propia salida (E3); tras un guardado en el que solo cambia un campo, los GlobalId de los **7 grupos de catálogo y de los conjuntos de unidades y vistas no cambian** y el de `IfcProject` tampoco (E4); no hay crecimiento de entidades en 10 guardados (102 en todos, E6).
- **A favor (lectura):** reutiliza la lógica de líneas base y el aviso tal cual (I8); `ifcBytes` solo alimenta lecturas derivadas (`fileViews`, `fileCatalog`, `fileUnits`, `levels`, `projectId`, `linkedName`, líneas 197-324) y ya lo reemplazan `addLevel`/`removeLevel`; los estados editables no dependen de él (se inicializan una vez con `useState`).
- **En contra / a medir:** (a) **memoria**: el editor retendría los bytes guardados además de la propiedad `sourceBytes` del padre: hasta un original y un compuesto por sesión (límite de lectura 256 MiB); **no medido**; (b) los `#id` de las entidades nuevas crecen en cada guardado (huecos), **deducido**, sin efecto medido en el recuento; (c) hay que garantizar que `data` solo se adopta tras éxito de escritura (I4) y que en descarga, donde el éxito no se puede verificar, se mantiene la semántica actual; (d) un error futuro en un escritor se arrastraría de un guardado al siguiente (se compone sobre lo ya compuesto).

### 3.2 Alternativa B — componer desde el origen con las diferencias frente al contenido original, separando esas diferencias de los avisos de cambios pendientes
`compose` parte siempre del origen y escribe cada grupo que **difiere del origen** (`fileCatalog`, `fileUnits`, `fileViews`; `planChanges` frente a las referencias de plano), no del último guardado. Las líneas base `savedX` quedan solo para el aviso.

- **A favor (lectura):** la composición es una función pura de (origen, estado): no depende del historial de guardados; encaja con un guardado versionado determinista; no retiene bytes extra.
- **En contra (medido):** **regenera en cada guardado los GlobalId de todos los grupos de catálogo y de los conjuntos de propiedades de unidades y vistas** (E5: `IFCGROUP` y conjuntos distintos entre dos guardados B con el mismo contenido). Es decir, cada guardado cambiaría los GlobalId de todo el catálogo seleccionado aunque nadie lo haya tocado: **viola I5** y es peor que el comportamiento actual, donde se escriben una vez. Evitarlo exige que los escritores conserven GlobalId (el «writer preservador», P1-05), que **no** es alcance de esta entrega ni de f-1b.
- **En contra (lectura):** la comparación «difiere del origen» hay que implementarla grupo a grupo (catálogo: selección; unidades: 4 tipos; vistas: por defecto y por vista; planos: por id), con casos límite: un grupo que vuelve al valor del origen **se deja de escribir** (correcto) pero un grupo equivalente con otra forma canónica podría reescribirse sin necesidad.

### 3.3 Alternativa C — reescribir siempre los cuatro grupos
**Descartada.** Añadiría conjuntos de propiedades (unidades, vistas) a archivos que nunca los tuvieron y rescribiría el catálogo y los planos de cualquier IFC con su estado por defecto en el primer guardado, violando **I6** (el primer guardado cambiaría de bytes) y **I5** (GlobalId nuevos en todo, cada vez). Tampoco conserva la intención del código original de «dejar el archivo como estaba si no se tocó».

### 3.4 GlobalId: lo que pertenece a P1-05 y no se resuelve aquí
Defectos conocidos del generador de GlobalId, **ajenos a esta corrección y reservados al «writer del catálogo IFC preservador de GlobalId» (P1-05)**: (1) `writeCatalog` genera los GlobalId de los grupos con el generador **global** (`ifcGuid.ts`), no con el `newGuid` inyectado; (2) cada reescritura de catálogo, de un conjunto de propiedades (unidades, vistas) o del conjunto del panel de proyecto **crea GlobalId nuevos** en lugar de conservar los anteriores; (3) el conjunto del panel de proyecto se regenera **en cada guardado** aunque no haya cambios. La alternativa A **reduce** el efecto de (2) (los grupos no tocados dejan de reescribirse) pero **no lo elimina** ni cambia (1) y (3).

### 3.5 Efectos por aspecto
| Aspecto | A (rebasar) | B (origen + diferencias) | C |
|---|---|---|---|
| **Reabrir** | Sin cambio: el editor se reinicia desde el archivo guardado | Sin cambio | Sin cambio |
| **Guardar como** (cambio de nombre) | `values` con el nombre nuevo se compone y, si el guardado es correcto, se adopta como origen; con archivo previo se reabre igualmente | Sin cambio | — |
| **Estructura** | Ya vive en `ifcBytes`: se compone sobre el rebasado, sin cambios | Ya vive en `ifcBytes`: el origen incluye la estructura editada | — |
| **Planos** | La colocación guardada pasa a formar parte del origen; `planChanges` se conserva y coincide | Se compara `planChanges` con las referencias del origen | — |
| **GlobalId** | **Conservados** para lo no tocado (E4); el setup se regenera como hoy | **Regenerados en cada guardado** (E5) | Regenerados siempre |
| **Memoria** | +1 buffer retenido por sesión (a medir) | Sin retención extra | Sin retención extra |
| **Estados React** | `setIfcBytes` recalcula las lecturas derivadas (como `addLevel`); los estados editables no se reinician | Cambia el cálculo de las banderas, no el de los estados | — |
| **Aviso de pendientes (I8)** | Intacto | Se separan dos conceptos (diferencia con el origen / aviso) | — |

## 4. Solución recomendada y justificación
**Recomendación: A (rebasar tras un guardado verificado), con condiciones.** Justificación basada en la evidencia, no en el tamaño del cambio:
1. **I5 es medible y decide:** B cambia los GlobalId de todo el catálogo y de los conjuntos de unidades y vistas en cada guardado; A no (E4 frente a E5). Conservar B exigiría el trabajo de P1-05.
2. A mantiene sin tocar la lógica de avisos y de líneas base (I8) y no exige comparar cuatro tipos de datos contra el origen.
3. Los riesgos de A son **medibles antes de aprobar** (memoria, acumulación de ediciones, idempotencia), y se convierten en puertas de aceptación.

**Condiciones (puertas):**
- **G1:** se adopta `data` como nuevo origen **solo tras un guardado correcto**, en el mismo paso que se reinician las líneas base (I4). En descarga se mantiene la semántica actual (el éxito no es verificable: se adopta cuando hoy se reinician las líneas base).
- **G2:** prueba de idempotencia y de no crecimiento: N guardados sin cambios no aumentan el recuento de entidades ni cambian GlobalId de lo no tocado (extender E4/E6 a catálogo, unidades, vistas y planos, sobre archivos de más de un tamaño).
- **G3:** medición de memoria y tiempo con el fixture grande de `scripts/e2e/fixtures` (varios tamaños, hasta 150 MiB como mínimo) antes y después; umbral a fijar por la persona responsable (D37). Si la retención no es aceptable, se evalúa liberar la propiedad `sourceBytes` del padre o recurrir a B con la limitación de GlobalId documentada.
- **G4:** primer guardado idéntico al código base (I6), comprobado con el mismo escenario de F02.
- **G5:** matriz de §6 en verde, incluida la prueba roja inicial.

**No aprobada por adelantado:** la decisión entre A y B (y una eventual variante) es de la persona responsable tras la auditoría (D36). B queda como plan de reserva si G3 falla.

## 5. Integración con P1-04f
- **`composeIfcBytes()`** (`src/projectSetup/composeIfc.ts`, fusionada en f-1): su contrato **no cambia** con A: sigue recibiendo `ifcBytes` y los grupos cambiados; lo que cambia es **qué `ifcBytes` entrega el editor** (el rebasado). Con B, el cambio estaría en cómo `IFCViewer` decide qué grupos pasa, no en la función.
- **`VersionSource` (plan P1-04f v0.3 §5.1):** su `compose()` debe tomar **el mismo estado corregido**: origen vigente más los grupos pendientes **respecto del último guardado de archivo**. Como el guardado versionado **no** reinicia las líneas base de archivo (D22: «dos líneas base separadas»), un guardado versionado compone origen rebasado + grupos pendientes: **completo**, tanto si la persona guardó el archivo antes como si no (I7). El contador `edition` de `VersionSource` debe subir también cuando el origen se rebasa. Esto **no cambia ninguna decisión aprobada**; solo precisa qué entrega `compose()`.
- **Dependencia propuesta (D39): P1-04f-3 no puede guardar versiones IFC reales hasta que f-1b esté implementada y validada.** P1-04f-2 (puerta experimental y aislamiento, sin guardado real) **no** depende de f-1b y puede ir antes, después o en paralelo; el plan v0.3 no se modifica hasta la revisión independiente de esta dependencia.
- **D27 permanece abierta e independiente** (comando de compilación de Cloudflare por confirmar antes de P1-04f-2).

## 6. Pruebas de regresión (matriz propia: prefijo S)

Niveles: **U** unitaria (Node) · **I** integración · **E** E2E (Playwright, aplicación real) · **M** medición. «Oráculo»: los lectores de la aplicación (`readUnits`, `readCatalogSelection`, `readViews`, `readPlanRefs`, `readStructure`, `readProjectValues`) aplicados al archivo guardado deben devolver el **estado del editor** en ese momento.

| ID | Qué se comprueba | Nivel |
|---|---|---|
| **S01 (primero, roja)** | **Reproduce la pérdida con el código actual:** guardado 1 cambiando las unidades; guardado 2 cambiando solo el catálogo; el archivo 2 **debe** tener las unidades. **Falla en `main`** (se adjunta la salida roja como evidencia **antes** de escribir la corrección) y pasa con ella | E + U |
| S02 | Dos guardados consecutivos cambiando grupos distintos: las **12 parejas ordenadas** de {catálogo, unidades, vistas, planos}; oráculo en el archivo 2 | E (6 parejas) + U (12) |
| S03 | Tres o más guardados: permutaciones de 3 grupos y una cadena de 5 guardados alternando grupos y campos | E + U |
| S04 | Todas las combinaciones no vacías de los cuatro grupos (15) cambiadas en el guardado 1, y otra combinación en el 2 | U |
| S05 | Guardar un grupo, modificar otro y volver a guardar; modificar el **mismo** grupo dos veces (el último valor gana); volver un grupo al valor del origen (se refleja, no se pierde ni se «resucita» el anterior) | E + U |
| S06 | «Guardar como» con cambio de nombre: como primer guardado, como segundo, y seguir editando y guardando después; el nombre nuevo es el nombre del proyecto y no se pierde nada | E |
| S07 | **Sobrescribir un IFC abierto desde archivo** (selector real simulado con OPFS): guardado, edición de otro grupo, guardado; el contenido **del archivo del disco** conserva ambos | E |
| S08 | Descargas sucesivas (sin selector): cada archivo descargado contiene todo lo editado hasta ese momento | E |
| S09 | Reabrir el archivo tras varios guardados: los paneles muestran catálogo, unidades, vistas y planos guardados | E |
| S10 | Guardado fallido seguido de reintento: tras la escritura fallida **no** se marcan cambios como guardados, **no** se rebasa, el aviso sigue y el reintento incluye todo (I4) | E + I |
| S11 | Estructura y planos: añadir/quitar un nivel entre guardados no pierde grupos; la colocación de un plano guardada **sobrevive** a un guardado posterior que no la toca (con un plano de fondo real, como `editor-plan`) | E |
| S12 | **Control de pendientes (I8):** tras cada paso de S02-S10, `hasUnsaved`, el aviso de salir y el mensaje «sin cambios» coinciden con la tabla del código base (se comparan con el escenario de F02: 10 estados de pantalla) | E |
| S13 | **Primer guardado byte a byte frente al código base** (I6): mismo escenario y mismos hashes que `evidence/p1-04f-1/f02` (`A-download.ifc` y `B-1-first-save.ifc`, SHA-256 `97ccf56779f7367f…`; los archivos de los guardados posteriores `B-2` y `B-3` **cambian a propósito** y se documentan con su nuevo oráculo) | E |
| S14 | **GlobalId (I5):** el de `IfcProject` y los de elementos de un IFC abierto no cambian nunca; los de grupos y conjuntos **no tocados** entre dos guardados coinciden; el conjunto del panel de proyecto se declara regenerado (preexistente, P1-05) | U + E |
| S15 | Idempotencia y crecimiento (G2): N guardados sin cambios; recuento de entidades y GlobalId estables; sin entidades huérfanas nuevas | U |
| S16 | Memoria y tiempo (G3): fixtures grandes, antes/después, retención tras guardar | M |
| S17 | Archivo enorme (`hugeFile`): el guardia sigue impidiendo guardar; los bytes condensados nunca se adoptan como origen | E + U |
| S18 | Regresión: las suites existentes (recorrido en/de/es, carpeta de P1-03, almacenamiento de P1-04e) y F01/F02 de f-1 siguen en verde | E |
| S19 | **Entrada de `VersionSource`:** el estado corregido que recibe `composeIfcBytes` para un guardado versionado equivale al de un guardado de archivo en el mismo momento (mismo oráculo) | U (se ejecuta cuando exista `VersionSource`; en f-1b, sobre la función que expone el estado) |

**Criterios de aceptación de P1-04f-1b:** (1) S01 documentada en rojo antes de la corrección y en verde después; (2) S02-S15 y S17-S19 en verde; (3) S13: los hashes del primer guardado coinciden con los de f-1; (4) G1-G5; (5) batería completa (`tsc -b`, `lint` sin advertencias nuevas, `npm test`, `build`, `check:dist`, E2E existentes); (6) evidencias sin datos personales ni de organización (los `.ifc` solo con sumas); (7) ningún cambio fuera de `IFCViewer.tsx` y de, como mucho, un módulo puro nuevo de sesión de guardado (D38).

## 7. Entrega propuesta
**P1-04f-1b — «Guardados IFC sucesivos sin pérdida»**, un PR independiente, **antes de f-3**:
1. Commit 1: pruebas S01-S05, S10 y la utilidad de oráculo, **en rojo contra `main`**; se adjunta la salida roja como evidencia.
2. Commit 2: la corrección aprobada (A por defecto), con S06-S19.
3. Commit 3: evidencias (F02 ampliado: el mismo escenario con guardados sucesivos, base frente a corregido, con controles negativos) y FTD.
Solo si D38 se aprueba, la lógica de líneas base y origen se extrae a un módulo puro (`src/projectSetup/saveSession.ts`) que permita probar las secuencias en Node; `IFCViewer.tsx` pasa a usarlo. Si no, las secuencias se prueban solo por E2E y por composición.

## 8. Riesgos y decisiones pendientes

| # | Riesgo | Mitigación |
|---|---|---|
| 1 | La corrección cambia el comportamiento de producción (no es solo documentación) | PR propio, rojo primero, S13 (primer guardado idéntico), auditoría independiente, rollback por `git revert` |
| 2 | Memoria con archivos grandes (A) | G3 antes de aprobar; B como reserva |
| 3 | Un escritor defectuoso se arrastra de un guardado al siguiente (A) | S15 y oráculo en cada guardado; el primer guardado ya sigue la misma cadena |
| 4 | Fixtures sintéticos no representan IFC de otros programas | Declarado; se pide un IFC real autorizado para una prueba manual (M) antes de fusionar |
| 5 | El aviso de cambios sin guardar cambia de forma sutil | S12 contra el escenario de F02 |
| 6 | Que la sesión de f-3 use la composición antes de la corrección | D39: f-3 no puede guardar versiones reales hasta validar f-1b |

**Decisiones pendientes (numeración correlativa a D19-D35):**
- **D36:** elección entre A (recomendada), B (reserva) o variante, tras la auditoría.
- **D37:** umbral aceptable de retención de memoria y tiempo (G3).
- **D38:** extraer un módulo puro de sesión de guardado para probar secuencias en Node (recomendado) o limitarse a E2E.
- **D39:** dependencia «f-3 no guarda versiones IFC reales hasta f-1b validada» (y su registro en el plan P1-04f cuando se revise).
- **D40:** autorización de un IFC real de producción (no de cliente sin permiso) para la prueba manual S-M1; si no se autoriza, se declara como límite.

## 9. Historial
- **v0.1 (2026-11-19):** primera versión, a partir del informe técnico posterior a f-1 y de las mediciones de `evidence/p1-04f-1b/diagnostico.md`. Pendiente de auditoría independiente; sin código.
