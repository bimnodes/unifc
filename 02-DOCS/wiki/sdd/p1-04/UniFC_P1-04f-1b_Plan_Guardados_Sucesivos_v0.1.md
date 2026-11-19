# UniFC P1-04f-1b — Plan de corrección de la pérdida de datos en guardados IFC sucesivos v0.4

> **Estado: v0.4, PROPUESTA tras la tercera auditoría independiente (PR #93, SHA `b62846b`: fases físicas E1-E5, errores posteriores a `close()` y D37 provisional aceptados; dos ajustes concretos y un ajuste de alcance aplicados aquí: D44 sin depender del orden de `close()`, ciclo de guardado desde la pulsación y lista mínima de módulos autorizables). Solo documentación: no se ha cambiado ningún código.** Base: `main` @ `ae443bc7bce41de2ed99bd07f2f821b5aa623f78` (tras el PR #92). La corrección funcional necesita autorización separada, tras la auditoría independiente de este plan.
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
| Estado editable | `catalog` (320), `units` (325), `viewConfig` (198), `planChanges` (187), `setup` (302) | Lo que la persona ve y edita. Es lo que muestran los paneles |
| Líneas base de guardado | `savedCatalog` (321), `savedUnits` (326), `savedViewsKey` (199), `planDirty` (188), `savedSetup` (317) | Qué se considera ya guardado. De ellas salen `catalogChanged` (329), `unitsChanged` (327), `viewsChanged` (200), `planDirty` y `hasUnsaved` (330-335) |

`saveIfc()` pasa a `composeIfcBytes` el grupo **solo si cambió respecto de la línea base** (`catalog: catalogChanged ? catalog : undefined`, etc., líneas 384-391; antes de P1-04f-1 era la misma lógica en línea). Tras escribir con éxito reinicia las líneas base (`setSavedCatalog(catalog)`, `setSavedUnits(units)`, `setSavedViewsKey(...)`, `setPlanDirty(false)`, líneas 416-423) y **deja intactos** `ifcBytes` y el estado editable. En el guardado N+1 el grupo guardado en N ya no figura como cambiado y `ifcBytes` no lo contiene: el archivo se escribe sin él.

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

### 1.5 Carreras y ediciones durante el guardado (hallazgos adicionales; por lectura del código, **no reproducidos**)
`saveIfc()` es asíncrono (el diálogo de «guardar como», `writeToHandle` y `saved.getFile()` esperan) y la persona puede seguir editando. Lo que el código hace **hoy** (`main` @ `ae443bc`):
- **Bien:** las líneas base de catálogo, unidades y vistas se fijan con los valores **capturados** al guardar (`setSavedCatalog(catalog)` 418, `setSavedUnits(units)` 419, `setSavedViewsKey(configKey(viewConfig))` 420, todos de la invocación): una edición posterior queda como cambio pendiente por comparación de valores.
- **Defecto de carrera (a):** `setPlanDirty(false)` (421) y `setStructureDirty(false)` (422) son **booleanos incondicionales** tras la escritura: un plano ajustado o un nivel añadido **mientras se escribía** deja de figurar como pendiente (y, con la pérdida de §1.1, se perdería en el guardado siguiente).
- **Defecto de carrera (b):** `setSetup(values)` (416) vuelve a poner en el panel los valores **del instante del guardado**: un campo tecleado durante la escritura se **sobrescribe**.
- **Sin exclusión (c):** no hay guardia de guardado en vuelo; dos pulsaciones lanzan dos `saveIfc` solapados que escriben al mismo archivo o descargan dos veces.
- **Resultados tardíos (d):** tras `onBack`, reapertura o cambio de proyecto, el `saveIfc` en vuelo sigue y, al terminar, ejecuta `setTarget` (411) y `onReopen(await saved.getFile(), saved)` (426) con el valor `target` capturado; el estado de un componente desmontado se ignora, pero `onReopen` actúa sobre la aplicación.
- **Entre sesiones (e), por lectura del código:** `onBack` (`App.tsx` 170, `setView('home')`), `onReopen` (171, `openProject`), la apertura desde inicio y el recorrido de proyecto nuevo **desmontan o sustituyen** `IFCViewer` (`key={session}`, 160), pero la promesa de `writeToHandle()` (`fileAccess.ts`: `createWritable` → `write` → `close`, sin `AbortController` ni `abort()`) **sigue su curso** tras el desmontaje: React no cancela promesas. Una sesión B puede leer el archivo antes de que la sesión A cierre su escritura y puede escribir antes o después que ella.
- **Selector pendiente (g), por lectura del código:** en «Guardar como» y en el primer guardado, `saveIfc()` puede quedar **suspendida en `await pickSaveTarget(...)`** (366-375) **antes de tener destino y antes de cualquier escritura física**, durante un tiempo que decide la persona. Si mientras tanto la sesión cambia, la función **continúa al resolverse el selector** con las variables de su cierre: compone, ejecuta `writeToHandle(...)` (410) sobre el destino elegido, `setTarget` (411) y `onReopen` (426) como si la sesión siguiera viva; y si el selector rechaza con un error, el `catch` interno cae a `mode = 'download'` (372) y **descarga el archivo de una sesión abandonada**. No hay identificador de operación ni comprobación de sesión.
- **Errores (f), por lectura del código:** `writeToHandle` no captura nada ni llama a `abort()` del escritor si `write()` falla; y un único `try/catch` (427-430) cubre toda `saveIfc`, de modo que una excepción **posterior** a una escritura ya completada (p. ej. `await saved.getFile()` en 426, tras haber reiniciado las líneas base en 416-423) activa `setDownloadFailed(true)`: la pantalla diría «no se pudo guardar» sobre un archivo que sí se escribió.
- **Descarga:** el «éxito» es haber ejecutado `link.click()` (402): el navegador puede cancelar o fallar después y la API no lo comunica; con `writeToHandle()` (410) el éxito sí se conoce porque el archivo se publica al cerrar el escritor.

Estos puntos (a-f) existen **antes** de cualquier corrección; la alternativa A los agravaría si adopta bytes sin la política de §4.1 (ver corrección A de la auditoría).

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
9. **I9 (coherencia con ediciones concurrentes).** Ninguna edición hecha después del snapshot se pierde, se sobrescribe ni se marca como guardada; ningún resultado de un guardado antiguo (obsoleto por edición, sesión, proyecto o reapertura) sustituye bytes más recientes del editor ni cambia el editor actual; no hay dos guardados de archivo solapados **ni siquiera entre sesiones distintas de la misma pestaña** (una escritura física antigua no puede terminar después de otra más reciente al mismo archivo ni leerse una base obsoleta mientras se escribe).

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

### 3.6 Estados derivados tras `setIfcBytes(data)` (corrección B de la auditoría)
Qué recalcula React cuando `ifcBytes` cambia de identidad y qué se **mide** o **deduce** (mediciones E8-E9 en `evidence/p1-04f-1b/diagnostico.md`, fixture sintético con dos planos).

| Derivado | Dónde se usa | Qué ocurre con el rebase | Base |
|---|---|---|---|
| `fileCatalog`, `fileUnits`, `fileViews` (319, 324, 197) | **Solo** siembran los `useState` iniciales (`catalog` 320-321, `units` 325-326, `viewConfig`/`savedViewsKey` 198-199); después no se vuelven a leer | Se recalculan pero nadie las lee: **no reinicializan** `catalog`, `units`, `viewConfig` ni las ediciones nuevas | Deducido por lectura; **S28** lo comprueba |
| `projectId` (183) | `readProjectId`; tarjeta de carpeta y `rememberPlan` | Sin cambio: el GlobalId de `IfcProject` no cambia (E4) | **Medido** |
| `planRefs` (184) | `allPlans` (233-247), recuperación de archivos de plano (253-258), listeners de medición (≈901), ajuste de plano (1103, 1615) | Nueva identidad del arreglo; **ids, nombres y niveles iguales** tras 4 guardados con 2 planos (E8). `triedPlans` evita volver a pedir archivos; `allPlans` y el efecto de listeners **sí se recalculan/reenganchan** | Ids: **medido**. Efectos: deducido; **S29** |
| `levels` (209), `structureBytes` (165), Estructura | `levelsOf(readStructure(...))`, `StructureView` | La lectura de estructura (ids, nombres, elevaciones, jerarquía) es **igual** tras 1 guardado y tras 4 rebasados (E8, control) | **Medido**; selección y plegados: **S30** |
| `linkedName` (260) | `readLinkedReference` | Sin cambio (deducido) | Deducido |
| Vista 3D | Usa `viewBytes` (145-153), copia **independiente** que solo cambia al quitar geometría | El rebase **no** recarga el modelo 3D | Deducido; **S31** |
| Reinicio por `sourceBytes` (150-154) | Compara la **propiedad** del padre | El rebase no toca la propiedad: no se dispara; si el padre pasa otra, todo se reinicia como hoy | Deducido |

Riesgos que estas pruebas deben descartar: (1) que `allPlans`/listeners reconstruyan el plano o reinicien la herramienta de medida al guardar (si ocurre, el derivado debe **estabilizarse por contenido**, p. ej. por clave de plano, no por identidad); (2) que un nodo seleccionado o plegado de Estructura se pierda; (3) que se pidan de nuevo archivos de plano (diálogos) por el recálculo. **Medido además (E9):** con A, el `#id` máximo crece de forma lineal (≈25 por guardado en el fixture: 108, 128, 202, 316, 672, 1256 tras 1, 2, 5, 10, 25, 50 guardados alternando unidades y vistas) mientras el recuento de entidades se mantiene (117 tras 50 guardados): se estudia en §4.3.

## 4. Solución recomendada y justificación
**Recomendación: A (rebasar tras un guardado verificado), con condiciones.** Justificación basada en la evidencia, no en el tamaño del cambio:
1. **I5 es medible y decide:** B cambia los GlobalId de todo el catálogo y de los conjuntos de unidades y vistas en cada guardado; A no (E4 frente a E5). Conservar B exigiría el trabajo de P1-05.
2. A mantiene sin tocar la lógica de avisos y de líneas base (I8) y no exige comparar cuatro tipos de datos contra el origen.
3. Los riesgos de A son **medibles antes de aprobar** (memoria, acumulación de ediciones, idempotencia), y se convierten en puertas de aceptación.

**Condiciones (puertas):**
- **G1:** la adopción de `data` como origen y el reinicio de líneas base siguen la **política de coherencia de §4.1** (snapshot atómico, un solo guardado en vuelo, adopción condicionada a éxito, sesión vigente e identidad de `ifcBytes`, dos líneas base, resultados tardíos sin efecto). Sin esa política demostrada por las pruebas S20-S27 y S33-S39, A no se acepta (I1, I4 e I9).
- **G2:** prueba de idempotencia y de no crecimiento: N guardados sin cambios no aumentan el recuento de entidades ni cambian GlobalId de lo no tocado (extender E4/E6 a catálogo, unidades, vistas y planos, sobre archivos de más de un tamaño).
- **G3:** medición de memoria, tiempo y crecimiento de `#id` con el protocolo y el **umbral aprobado por la persona** de §4.3 (D37), antes y después, sobre el código base y sobre A. Si no se cumple, se evalúa B con la limitación de GlobalId documentada.
- **G4:** primer guardado idéntico al código base (I6), comprobado con el mismo escenario de F02.
- **G5:** matriz de §6 en verde, incluida la prueba roja inicial.

**No aprobada por adelantado:** la decisión entre A y B (y una eventual variante) es de la persona responsable tras la auditoría (D36). B queda como plan de reserva si G3 falla.

### 4.1 Política de coherencia del guardado (D36/G1; corrección A de la auditoría)
**Esto es un conjunto de obligaciones de prueba, no una implementación.** No se propone una implementación concreta hasta demostrar, con S20-S27, que mantiene I1-I9. Vocabulario: **`edition`** (contador que sube con cualquier cambio de entrada de la composición: valores del panel, catálogo, unidades, vistas, planos y estructura); **identidad de `ifcBytes`**; **`sessionId`** (por montaje del editor); **`saveId`** (por operación de guardado).

| # | Obligación | Protege |
|---|---|---|
| P1 | **Snapshot atómico:** (`ifcBytes`, `values`, `catalog`, `plans`, `units`, `views`, `edition`, `sessionId`) se leen **a la vez** y la composición se hace sobre esos mismos valores; las líneas base posteriores se calculan **desde el snapshot**, nunca desde el estado vivo | I3, I9 |
| P2 | **Un solo guardado de archivo en vuelo por sesión, contado desde la pulsación e incluyendo la espera del selector** (D41): una pulsación durante el vuelo se ignora con aviso («guardando»); **no se encola**. Dos escrituras solapadas al mismo archivo, o dos descargas, pueden dejar en disco el orden contrario al de los snapshots | I1, I4, I9 |
| P3 | **Tres hechos independientes:** **escrito** (el archivo se publicó), **adoptado** (el origen del editor es ahora `data`), **limpiado** (líneas base y avisos actualizados). El resultado físico de la escritura no decide por sí solo los otros dos (§4.2) | I4, I9 |
| P4 | **Adopción condicionada:** `data` sustituye al origen **solo si** (a) la escritura tuvo éxito, (b) `sessionId` es el vigente y (c) `ifcBytes` es **la misma identidad** que la del snapshot (ninguna edición de estructura intermedia). Se aplica con una actualización funcional que compara identidad, no con un valor capturado. Si (c) falla, **no se adopta ni se reinicia la línea base de origen**: los grupos siguen «cambiados» respecto del origen y se recomponen en el siguiente guardado (degradación segura: ningún dato se pierde, a costa de reescribir esos grupos) | I1, I2, I9 |
| P5 | **Dos líneas base (D42):** la de **origen** (qué grupos contiene ya `ifcBytes`; decide qué se compone) y la de **disco** (qué contiene el último archivo escrito; decide `hasUnsaved`). Hoy son una sola. En éxito la de disco se fija a los **valores del snapshot**; la de origen solo si hubo adopción (P4). Los booleanos `planDirty` y `structureDirty` (421-422) se sustituyen por **comparaciones con el snapshot** (colocaciones capturadas; identidad de `ifcBytes` capturada), de modo que una edición posterior sigue figurando como pendiente | I8, I9 |
| P6 | `setSetup(values)` (416) solo sirve para aplicar el nombre de «guardar como»: pasa a una actualización funcional que cambia **únicamente `projectName`** y solo si el campo **no se editó** desde el snapshot; nunca devuelve al panel los valores del snapshot | I9 |
| P7 | **Sesión y resultados tardíos** (desmontar un componente **no cancela** una escritura iniciada: ésta sigue y se trata como «escrito»; lo que evita otros daños son P10 y P11): al terminar, si `sessionId` ya no es el vigente (desmontaje, `onBack`, reapertura, cambio de proyecto), el resultado es solo «escrito»: **no** adopta, **no** limpia, **no** ejecuta `setTarget` ni `onReopen`. `onReopen(await saved.getFile(), saved)` solo con la sesión vigente | I9 |
| P8 | **Fallo:** el `catch` no adopta, no limpia (como hoy) y libera el guardado en vuelo | I4 |
| P9 | **Descarga:** el «éxito» es haber entregado el archivo al navegador; no se puede saber si llegó a disco. Se mantiene la semántica actual de limpieza (límite documentado en §4.2). La adopción de origen **no depende** de que la descarga llegue a disco (el origen es el modelo del editor, no el disco) pero se ata a las mismas condiciones (b) y (c) | I4 (límite), I9 |
| P10 | **Escrituras físicas entre sesiones de la pestaña (D44, §4.4):** la integridad **no depende del orden de `close()` ni de una cola**: una sesión solo escribe en un destino si, **justo antes**, la **base** con la que se construyó el archivo sigue siendo la del archivo (revalidación por tamaño y fecha de modificación) y no hay otra escritura en vuelo al **mismo destino** (barrera por destino, a nivel de módulo, fuera de React). Una base obsoleta **bloquea** la escritura; no se sobrescribe en silencio | I1, I9 |
| P11 | **Ciclo completo del guardado, desde la pulsación (D47, §4.5):** cada operación lleva un `saveId` desde el inicio y se **revalida** (sesión vigente, proyecto, `saveId` no sustituido) **después de cada espera relevante** (selector, barrera, comprobación de base) y **justo antes** de empezar una escritura física; un selector antiguo que se resuelve tarde **no** inicia escritura, descarga, `setTarget` ni `onReopen` | I1, I9 |

**Qué queda demostrado por razonamiento y qué por pruebas.** Razonado aquí: P1 y P5 hacen que toda edición posterior al snapshot siga siendo «cambio» respecto de ambas líneas base (I9); P4(c) impide reemplazar bytes más recientes del editor (I1, I2); P2 impide solapes (I9); P7 impide efectos tardíos (I9). **Por demostrar con las pruebas S20-S27 y S33-S39**, con escrituras retrasadas artificialmente y ediciones durante la operación (en especial estructura y planos): que no hay otra carrera (por ejemplo, entre el cálculo de la clave `edition` y las actualizaciones de React por lotes), que la actualización funcional de P4 se comporta como se espera en el renderizado concurrente y que P5 no altera el aviso fuera de los casos documentados.

### 4.2 Resultado físico de la escritura y excepciones posteriores (precisión 2 de la segunda auditoría)
**No se afirma que una excepción garantice que el archivo anterior sigue intacto**, ni que un éxito garantice que el contenido es el esperado en el disco. Etapas distintas, con lo que se **sabe** de cada una:

| Etapa | Cómo se conoce | Qué garantiza | Qué **no** garantiza |
|---|---|---|---|
| **E1 · Escritura iniciada** | `createWritable()` resuelve | El navegador aceptó abrir un escritor sobre el archivo | Nada sobre el contenido; el archivo aún no se ha tocado según el modelo del API (el contenido nuevo se publica al cerrar), **sin que el plan lo dé por verificado** |
| **E2 · `write()` terminado** | `write(data)` resuelve | Los bytes fueron aceptados por el flujo | No que estén en disco ni publicados: pueden estar en un búfer o en un archivo temporal |
| **E3 · `close()` terminado** | `close()` resuelve | **Confirmación de éxito comunicada por el navegador**: el contenido se ha publicado como archivo | No que el archivo del disco coincida con los bytes (no se relee); no durabilidad |
| **E4 · Relectura opcional** | `handle.getFile()` y comparación de tamaño/hash | Que lo que el navegador entrega **ahora** es lo enviado | **No existe hoy** en el guardado de archivo; tiene coste (leer todo el archivo) y `getFile()` es una instantánea (una sincronización en la nube puede intervenir); se decide en D45 y, si no se adopta, **ninguna parte del plan ni de la interfaz dice «verificado»** |
| **E5 · Durabilidad ante fallo del equipo** | **No hay** API de vaciado a disco | — | Ninguna: tras E3 un corte de energía, un fallo de la unidad o de red puede perder o dejar parcial el archivo; el plan P1-04 §4.2 ya no promete durabilidad absoluta en unidades de red |

**Fallos y excepciones (qué se sabe y qué se hace).** Se separan **dos fases**: **física** (componer, E1-E3) y **posterior** (actualizar el estado, `saved.getFile()`, `onReopen`, `setTarget`). Hoy un solo `try/catch` las mezcla (§1.5-f); P10 y esta tabla exigen distinguirlas:

| Resultado | ¿Se escribió? | Adoptar origen (P4) | Limpiar línea base de disco (P5) | Mensaje (sin verificación inexistente) |
|---|---|---|---|---|
| **Falla antes de E3**, en `createWritable()` o `write()` | **No consta** (según el modelo del API el contenido se publica al cerrar, por lo que el archivo anterior probablemente sigue; **no verificado**: `writeToHandle` no aborta el escritor) | **No** | **No** | «No se pudo guardar» (el actual `downloadError`); **sin** frases como «el archivo anterior no se ha modificado» |
| **Falla durante `close()`** (rechaza o no termina) | **Desconocido**: puede haberse publicado, no haberse publicado o haber quedado a medias en el sistema | **No** | **No** (se conserva el aviso de cambios) | Mensaje nuevo, prudente: «No se pudo confirmar el guardado; el archivo puede haber cambiado o no» y se invita a volver a guardar; **no** se presenta como «no guardado» ni como «guardado». Se trata como resultado desconocido (no hay protocolo de comprobación en f-1b salvo la relectura de D45) |
| **`close()` resuelve** (E3 correcto) y luego **falla algo posterior** (`saved.getFile()` en «Guardar como», `onReopen`, un `setState`) | **Sí**: una excepción posterior **no convierte una escritura completada en una que nunca ocurrió** | **Sí**, si se cumplen (b) y (c) de P4 | **Sí** (con los valores del snapshot) | Mensaje nuevo: «Guardado, pero no se pudo reabrir el archivo guardado» (o equivalente según la fase); el editor sigue sobre la sesión actual; **no** se muestra `downloadError` |
| **`close()` resuelve**, sin más errores | **Sí** (confirmación del navegador; **no releído**; sin garantía de durabilidad) | Sí, con (b) y (c) | Sí | Como hoy (sin mensaje) |
| **Descarga** (`link.click()`) | **No verificable**: solo se sabe que se entregó al navegador; cancelación o fallo posteriores no se comunican | Sí, con (b) y (c): el origen es el modelo del editor, no el disco | Como hoy: se limpia al entregar; **límite documentado** | Como hoy |
| **Sesión obsoleta al terminar** (P7) | Según lo anterior | **No** | **No** | Sin mensaje en la interfaz actual; solo registro |

Los mensajes nuevos son **textos de producción** (pantalla «Guardar IFC»): requieren las tres lenguas (DE/EN/ES) y la prueba de claves de `src/locales`; se decide en D46. Un fallo no cambia ninguno de los tres hechos (escrito/adoptado/limpiado) salvo lo indicado en la tabla; un resultado de sesión obsoleta deja solo «escrito».

### 4.3 Presupuesto de rendimiento y crecimiento de `#id` (D37/G3; corrección D de la auditoría)
**Métricas.** M1 **pico** durante el guardado (máximo de memoria del proceso de la pestaña, muestreado cada 50 ms; en Chromium con el protocolo de depuración —`Performance.getMetrics`, `Runtime.getHeapUsage`, memoria del proceso— y, para la composición pura, `process.memoryUsage()` con `--expose-gc` sumando `arrayBuffers`, porque los buffers de bytes no cuentan en el montón de JavaScript); M2 **retenida tras guardar** (tras recolección forzada y 3 s de reposo); M3 retenida tras **5 guardados consecutivos** (comprueba que no se acumula); M4 **tiempo** de guardado (composición + escritura); M5 `#id` máximo, recuento de entidades y tamaño tras N guardados.
**Tamaños.** 1, 10, 50 (límite del almacén versionado), 100 y 200 MiB (el límite de lectura completa es 256 MiB, `WHOLE_FILE_LIMIT`), con el generador `bigIfc` de `scripts/e2e/fixtures` y, si D40 lo autoriza, un IFC real.
**Comparación.** Mismo escenario, equipo y navegador, tres repeticiones por tamaño (mediana y rango), sobre el código base `ae443bc` y sobre A (y sobre B si se evalúa como reserva). Se analiza que A retiene **un buffer más por sesión** (el origen rebasado además de la propiedad `sourceBytes` del padre; hoy ambos son el mismo): en estado estable **2×** el tamaño del archivo frente a 1×.
**Presupuesto provisional relativo** (se conserva como propuesta de trabajo; **no es un criterio de aceptación cerrado**). El **presupuesto absoluto** queda **pendiente de aprobación expresa de la persona responsable y de mediciones reproducibles** (scripts, equipo, navegador, tamaños y repeticiones registrados) **antes de aceptar la implementación**; este plan **no fija cifras absolutas** ni las estima: retenida tras guardar ≤ base + **1,1×** el tamaño del archivo; tras 5 guardados ≤ la de un guardado + 5 %; pico ≤ base + **1,5×** el tamaño; tiempo ≤ base + **15 %**; y un **tope absoluto de pico por tamaño**, que **no se propone aquí**: lo fija la persona responsable a la vista de las mediciones. Si el umbral no se cumple se evalúa liberar la propiedad `sourceBytes` o recurrir a B.
**Crecimiento de `#id` (no solo del recuento de entidades).** Curva del `#id` máximo, el recuento de entidades y el tamaño con 1, 2, 5, 10, 25, 50, 100, 250 y 500 guardados en cuatro escenarios (solo panel; unidades y vistas alternando; catálogo alternando; planos). **Medido ya** (E9, fixture, 50 guardados): `#id` máximo 108 → 1256 (≈25 por guardado, **lineal**), entidades constantes (117), sin entidades huérfanas. Criterios: entidades constantes y sin huérfanas; pendiente de `#id` acotada y documentada; extrapolación a 10 000 guardados muy por debajo de 2³¹ (límite práctico de enteros de los lectores; **deducido**); el archivo se reabre sin errores en los lectores de la aplicación. **Límite honesto:** no se pudo validar con un lector externo (IfcOpenShell no está instalado en este equipo); los huecos de `#id` son legales en STEP (deducido). Compactar la numeración queda **fuera de alcance**.

### 4.4 Escrituras físicas entre sesiones de la misma pestaña (D44, D47; precisión 1 y ajuste 1 de las auditorías)
**Problema.** Una escritura iniciada **no se cancela** al desmontar el componente (§1.5-e). Entre la sesión A (escritura en curso) y la sesión B (abierta después, en la misma pestaña) hay dos fallos distintos:
- **F1, orden invertido:** el `close()` de A termina **después** del de B y el contenido más antiguo sustituye al más reciente.
- **F2, base obsoleta:** B **leyó** el archivo antes de que A lo publicara; el guardado de B, posterior en el tiempo, no contiene lo de A y lo sobrescribe (pérdida de actualización) **aunque el orden de cierre sea el correcto**.

**Principio (corrige la v0.3).** La garantía de integridad **no puede depender del orden de `close()`** ni de una cola de escrituras: una cola ordena las escrituras pero **no actualiza los bytes que B ya leyó**. Se exige, para escribir sobre un destino, **(a) exclusión** frente a otra escritura al mismo destino y **(b) revalidación de la base**: que el archivo siga siendo el que B leyó. Si no se cumple, **no se escribe**.

**Opciones reconsideradas.**
| Opción | F1 | F2 | Veredicto |
|---|---|---|---|
| 1-2. Puerta: bloquear/esperar las transiciones mientras haya escritura | Sí | Sí, **mientras no se eluda** | Se conserva como **ayuda de interfaz** (evita que la persona llegue al conflicto), **no** como garantía: puede eludirse («salir de todos modos») y no cubre el cierre ni la recarga |
| 3. Serializar por destino (cola por archivo) | Sí | **No** | Insuficiente sola |
| 4. Cola **global** de escrituras de la pestaña (v0.3) | Sí | **No** | **Descartada**: bloquea destinos que no tienen relación con una escritura detenida y no resuelve F2 |
| 5. **Barrera por destino + revalidación de la base** | Sí | **Sí, también si la puerta se eluda** | **Elegida (D44)** |

**Mecanismo elegido (obligaciones, no implementación).**
1. **Registro a nivel de módulo, fuera de React,** de las escrituras físicas en vuelo (E1-E3) con su destino. No se asume que desmontar cancele nada ni que `lockMode: 'exclusive'` exista.
2. **Identidad del destino:** dos manejadores son el mismo destino si `isSameEntry()` lo afirma; si **demuestra** que son distintos, no hay relación; si **no se puede comprobar** (falta el método o falla), se trata como **el mismo** (conservador). El nombre del archivo **nunca** basta.
3. **Base de la sesión.** Cuando una sesión obtiene el contenido de un destino (abrir o reabrir desde un manejador) guarda un **testigo de base**: `{ destino, tamaño, fecha de modificación }` del objeto `File` que leyó (gratis: ya vienen en él). Tras **cada escritura propia completada** el testigo se renueva con `handle.getFile()` (solo metadatos). Sin manejador (archivo abierto con el campo de archivo, proyecto nuevo) **no hay destino ni base**: solo se puede descargar o elegir uno con el selector.
4. **Revalidación justo antes de escribir** (E1): tras esperar la barrera del destino (si hay otra escritura al mismo destino en vuelo), se llama a `getFile()` y se **compara tamaño y fecha con el testigo**. Iguales → se escribe. **Distintos → base obsoleta: se bloquea** la escritura a ese destino y se ofrece: **reabrir el archivo guardado** (se avisa de que se pierden los cambios no guardados de esa sesión), **«Guardar como» otro archivo** o **descargar**. **No hay «sobrescribir de todos modos»** en f-1b (D47: descartado; sería una pérdida deliberada de datos válidos, contraria a I1).
5. La revalidación **no se apoya en suposiciones sobre el resultado de A**: en vez de «si A falló, el archivo está intacto», se **mide** si el archivo cambió.

**Política por escenario** (sesión A con la escritura, sesión B que intenta guardar):
| Situación de A | B guarda **el mismo archivo** | B guarda **otro archivo** |
|---|---|---|
| **A termina correctamente** | Si B leyó **antes** de que A publicara: tamaño o fecha distintos → **bloqueado** (base obsoleta, §4.4-4). Si B leyó **después**: iguales → se escribe | Se escribe de inmediato (destino distinto **demostrado**); no hay espera |
| **A informa de fallo** (antes de E3) | La barrera se libera; se revalida **midiendo**: si el archivo no cambió, se escribe; si cambió (no se asume lo contrario), **bloqueado** | Se escribe de inmediato |
| **Resultado de A desconocido** (`close()` rechaza o no se confirma) | La escritura de A **ya terminó** (con error): se revalida midiendo; archivo igual → se escribe; distinto → **bloqueado**. Residual: una publicación tardía de A tras su error no es detectable (sin verificación posible) | Se escribe de inmediato |
| **A nunca termina** (`close()` colgado) | **Bloqueado** mientras la barrera siga tomada (no se fuerza): B ve el estado «hay una escritura sin terminar en este archivo» con **descargar** y **«Guardar como» otro archivo** como alternativas | Se escribe de inmediato (destino distinto demostrado). Si la identidad **no** se puede demostrar, se trata como el mismo y queda bloqueado |
| **B elige un archivo existente en el selector** | Es una elección explícita y el navegador pide confirmar el reemplazo; si ese destino tiene una escritura en vuelo, **espera** a que termine; no hay base que revalidar (no lo leyó) | — |
| **B descarga** | No toca ningún destino: **permitida** siempre | — |

**«Salir de todos modos».** Se **permite abandonar la pantalla** (la puerta es una ayuda, no una trampa) pero **no** permite que una sesión nueva sobrescriba en silencio un archivo desde una base obsoleta: la barrera y la revalidación se aplican igual. Si B se monta mientras A escribe el mismo destino, B recibe un testigo de base **no fiable** (anotado «leído durante una escritura») y su primer guardado a ese destino se revalida; el resultado depende solo de lo que se mida.

**Aviso de salida.** `beforeunload` activo mientras haya una escritura en vuelo aunque no haya cambios pendientes: **aviso genérico, no una garantía**. Ante cierre o recarga la escritura puede abortarse y **no se afirma en qué estado queda el archivo**.

**Límites que se declaran.** (1) Fecha y tamaño no detectan un cambio que conserve ambos (resolución del sistema de archivos; **residual**); una sincronización en la nube que toque la fecha produce **falsos bloqueos** (seguros). Una comparación exacta de contenido sería más fuerte pero lee el archivo entero: queda como opción de D45 (relectura), no por defecto. (2) Hay un **intervalo** entre la comprobación y `createWritable()` (la API no ofrece comparar y escribir de forma atómica): dentro de la pestaña lo cubre la barrera; frente a otros escritores externos **no** hay garantía y **no se afirma** (otras pestañas, ventanas, perfiles, navegadores o equipos están fuera de alcance, aunque la medida de fecha y tamaño pueda detectar algunos cambios ajenos). (3) El cierre o la recarga de la pestaña no se pueden impedir. (4) El selector de archivos puede crear un archivo vacío al elegirlo (§4.5).

**Compatibilidad:** I1 (una base obsoleta nunca se escribe en silencio; ninguna escritura antigua sustituye a una reciente), I2, I4 (sin cambios) e I9 (sin solapes por destino, entre sesiones); P2, P7, P8 y P11 siguen vigentes.

### 4.5 Ciclo completo del guardado: de la pulsación a la escritura (D47; ajuste 2 de la tercera auditoría)
El ciclo **no empieza en `createWritable()`**: empieza en la pulsación y puede quedar suspendido en `await pickSaveTarget(...)` (§1.5-g) sin destino ni escritura física. Fases: **intención** (pulsación) → **selector** (opcional; la persona decide cuánto tarda) → **barrera y revalidación de la base** → **E1-E3** (escritura física) → **posterior** (§4.2).

**Protección (obligaciones de prueba):**
1. **Identificar la operación desde su inicio:** `saveId` (único), `sessionId`, `projectId` y el **snapshot** (P1) se fijan **en la pulsación**; el guardado en vuelo de P2 se cuenta **desde ese instante**, de modo que una segunda pulsación con el selector abierto se ignora.
2. **No se bloquea el cambio de sesión durante el selector:** esperar a una acción humana sin límite atraparía a la persona en un cuadro modal que quizá nunca cierre, y **todavía no existe estado físico que proteger**. En su lugar, el cambio de sesión (o de proyecto, o la reapertura) **invalida** la operación pendiente (`saveId` pasa a «sustituido»). La **puerta de §4.4** sí protege **E1-E3** (de la barrera a `close()`), donde existe un estado físico.
3. **Revalidar después de cada espera relevante** (selector, barrera del destino, comprobación de la base) y **justo antes** de empezar la escritura: sesión vigente, proyecto, `saveId` no sustituido. La última comprobación y la llamada a `createWritable()` van **sin ningún `await` entre medias**.
4. **Un selector antiguo que se resuelve tarde** (acepta, cancela o **rechaza**): si la operación está invalidada, **no** compone, **no** escribe, **no** cae al camino de **descarga** (hoy el `catch` interno cambia a `download`, 372-374: una descarga de una sesión abandonada es también un efecto obsoleto), **no** ejecuta `setTarget` ni `onReopen` y **no** reactiva ninguna sesión. El manejador elegido se descarta.
5. **Callbacks antiguos:** ningún callback posterior a una espera (`setTarget`, `onReopen`, actualizaciones de estado, apertura del archivo guardado) se ejecuta sin revalidar `saveId` y `sessionId`; se evita **reactivar** una sesión o proyecto abandonados (cf. D31 del plan P1-04f).
6. **Efecto que no se puede evitar:** el selector del sistema puede haber **creado un archivo vacío** al elegir un nombre nuevo antes de que se descarte la operación; el plan lo **declara** y no lo borra (no se borra nada).
7. **Cancelación y error del selector con la operación vigente** (cancelar: sin cambios y se libera el guardado en vuelo; error: se mantiene el comportamiento actual de recurrir a la descarga, **solo** si la operación sigue vigente).

## 5. Integración con P1-04f
- **`composeIfcBytes()`** (`src/projectSetup/composeIfc.ts`, fusionada en f-1): su contrato **no cambia** con A: sigue recibiendo `ifcBytes` y los grupos cambiados; lo que cambia es **qué `ifcBytes` entrega el editor** (el rebasado). Con B, el cambio estaría en cómo `IFCViewer` decide qué grupos pasa, no en la función.
- **`VersionSource` (plan P1-04f v0.3 §5.1):** su `compose()` debe tomar **el mismo estado corregido**: origen vigente más los grupos pendientes **respecto del último guardado de archivo**. Como el guardado versionado **no** reinicia las líneas base de archivo (D22: «dos líneas base separadas»), un guardado versionado compone origen rebasado + grupos pendientes: **completo**, tanto si la persona guardó el archivo antes como si no (I7). El contador `edition` de `VersionSource` debe subir también cuando el origen se rebasa. Esto **no cambia ninguna decisión aprobada**; solo precisa qué entrega `compose()`.
- **Alcance de S19 (aclaración de la auditoría):** en f-1b tiene un **criterio provisional verificable**, porque `VersionSource` aún no existe: con el mismo estado y el mismo `newGuid`, la entrada de composición de un guardado de archivo y la que usaría una versión producen **los mismos bytes** y el oráculo devuelve el estado del editor. **La prueba con la `VersionSource` real es obligatoria en f-3** (criterio de entrada de f-3) y no se da por cubierta por S19 provisional.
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
| S13 | **Primer guardado byte a byte frente al código base** (I6): mismo escenario que f-1. **F02 histórico conservado intacto:** los manifiestos y hashes de `evidence/p1-04f-1/f02` **no se modifican, no se regeneran ni se actualizan**; solo se exige que el **primer** guardado (`A-download.ifc` y `B-1-first-save.ifc`, SHA-256 `97ccf56779f7367f…`) siga siendo idéntico. Los archivos de guardados posteriores (`B-2`, `B-3`) **ya no se comparan con esos hashes** (ver S32) | E |
| S14 | **GlobalId (I5):** el de `IfcProject` y los de elementos de un IFC abierto no cambian nunca; los de grupos y conjuntos **no tocados** entre dos guardados coinciden; el conjunto del panel de proyecto se declara regenerado (preexistente, P1-05) | U + E |
| S15 | Idempotencia y crecimiento (G2, §4.3): N guardados sin cambios no aumentan el recuento de entidades ni cambian GlobalId de lo no tocado; **curva del `#id` máximo** (1…500 guardados, cuatro escenarios) con pendiente lineal acotada y sin entidades huérfanas | U + M |
| S16 | Memoria y tiempo (G3): métricas M1-M5 de §4.3, tamaños 1-200 MiB, base frente a A (y B si procede), contra el **umbral aprobado** (D37) | M |
| S17 | Archivo enorme (`hugeFile`): el guardia sigue impidiendo guardar; los bytes condensados nunca se adoptan como origen | E + U |
| S18 | **Regresión del comportamiento no afectado:** F01 intacto (`composeIfcBytes` no cambia), E2E existentes (recorrido en/de/es, carpeta de P1-03, almacenamiento de P1-04e), primer guardado (S13) y guardados únicos idénticos al código base. **Excluye** `B-2` y `B-3` de F02, que cambian por diseño al corregir la pérdida: no se declara regresión ni se «actualizan» hashes históricos para ocultarla | E |
| S19 | **Entrada de `VersionSource` (provisional en f-1b):** misma entrada de composición para guardado de archivo y para una versión con el mismo estado → mismos bytes y mismo oráculo. **La prueba con la `VersionSource` real queda obligatoria en f-3** | U |
| **S20** | **Escritura retrasada y ediciones durante la operación:** el cierre del escritor simulado tarda 2 s; durante la espera se edita cada tipo (campo del panel, catálogo, unidades, vistas, **nivel nuevo**, **colocación de plano**). Al terminar: la edición posterior **sigue pendiente** (aviso activo), el archivo escrito **no** la contiene (snapshot) y el siguiente guardado la incluye junto a lo anterior | E |
| **S21** | **Estructura durante la escritura:** añadir y quitar un nivel mientras se escribe → `data` no sustituye al origen más reciente (P4c); el nivel sobrevive; el siguiente guardado contiene los grupos y el nivel | E |
| **S22** | **Planos durante la escritura:** ajustar la colocación de un plano mientras se escribe → sigue pendiente (no se limpia por booleano, P5); el siguiente guardado contiene las dos colocaciones | E |
| **S23** | **Texto del panel tecleado durante la escritura** y renombrado de «guardar como»: no se sobrescribe con los valores del snapshot (P6); el nombre nuevo solo se aplica si el campo no se editó | E |
| **S24** | **Un solo guardado en vuelo** (P2): doble clic o clic durante el vuelo → una escritura/descarga; el botón lo indica; tras terminar se puede guardar de nuevo | E |
| **S25** | **Sesión y proyecto durante la escritura:** `onBack`, reabrir otro archivo o cambiar de proyecto mientras se escribe → el resultado tardío **no** adopta, **no** limpia, **no** ejecuta `onReopen`/`setTarget` y no hay errores en consola; el archivo físico queda escrito con el snapshot | E |
| **S26** | **Fallo durante la escritura con ediciones concurrentes:** nada se limpia ni se adopta; el reintento incluye todo (también lo editado durante el fallo) | E |
| **S27** | **Tabla de §4.2 completa:** para cada combinación (éxito/fallo antes de E3/fallo durante `close()`/fallo posterior × edición posterior × sesión vigente/obsoleta × handle/descarga) se cumplen los tres hechos (escrito/adoptado/limpiado) y el mensaje correcto; **ningún mensaje afirma una verificación inexistente** | U |
| **S28** | **Estados derivados tras el rebase (§3.6):** `catalog`, `units`, `viewConfig` y `setup` y lo que muestran los paneles son los mismos antes y después (comparación de lo que muestra el DOM); las ediciones recientes **no se reinicializan** | E |
| **S29** | **Planos tras el rebase:** no se piden de nuevo archivos de plano, no se redibuja el plano, la medida y la escala en curso se conservan; si el derivado no es estable por identidad se **estabiliza por contenido** | E |
| **S30** | **Estructura tras el rebase:** lista de niveles, nodo seleccionado y nodos plegados iguales; los ids de `structure-node-*` estables | E |
| **S31** | **Vista 3D:** el rebase **no** vuelve a cargar el modelo (contador de cargas), ni cambia la cámara ni los cortes | E |
| **S32** | **F02 sucesivo (nuevo harness, manifiestos propios en `evidence/p1-04f-1b/`, no toca los de f-1):** el mismo escenario de f-1 con guardados sucesivos. (a) el **primer** guardado: hash igual al de f-1; (b) los **posteriores**: **no** se comparan con hashes antiguos; se exige el **oráculo** (cada dato del editor está en el archivo) más la **tabla de diferencias intencionadas** siguiente; (c) controles negativos como en f-1 (un byte alterado y una mutación inyectada deben detectarse) | E |
| **S33** | **Escrituras entre sesiones con base obsoleta (§4.4, D44), con oráculo de conservación.** Cambios de A: `LengthUnit = cm` y un grupo de catálogo; cambios de B: `AreaUnit = ft2` y un campo del panel. El `close()` de A se retrasa. Sin y con el escape «salir de todos modos»: B se monta (leyó **antes** de que A publicara) y **intenta guardar el mismo archivo**. **Oráculo:** el archivo final contiene **los cambios de A** (lectores de la aplicación) y **no ha sido sobrescrito por B** (sus bytes son los de A: hash igual); B **sigue mostrando sus cambios como pendientes** y no se pierden en el editor; B ofrece reabrir, «Guardar como» y descargar, **y el archivo descargado/guardado como contiene los cambios de B**. Segunda parte: B **reabre** el archivo (ya con A), repite sus cambios y guarda → el archivo final contiene **los cambios de A y de B**. Se repite con A **terminando bien**, **informando de fallo** (antes de `close()`), con **resultado desconocido** (`close()` rechaza) y **sin terminar nunca** (B queda bloqueado en el mismo archivo y puede descargar). Se comprueba además que **desmontar no cancela la escritura de A** (su `close()` se ejecuta) y que su resultado tardío no cambia a B (P7). **La prueba no se limita a comprobar que el último archivo es el de B** | E |
| **S34** | **Fallo antes de `close()`:** `createWritable()` que rechaza y `write()` que rechaza (dos casos): mensaje «no se pudo guardar» **sin** afirmar que el archivo anterior sigue intacto; sin adopción ni limpieza; reintento íntegro | E |
| **S35** | **Fallo durante `close()`:** (a) rechaza **sin** haber publicado, (b) rechaza **habiéndolo publicado**, (c) no termina; en todos: mensaje de resultado no confirmado, **sin** adopción ni limpieza, y la interfaz **no** distingue (a) de (b) porque no puede | E |
| **S36** | **Fallo después de una escritura completada:** `saved.getFile()` rechaza en «Guardar como»; `onReopen` falla: el archivo **sí** está escrito, se adopta y se limpia, el mensaje es el de «guardado, pero…» y **no** aparece `downloadError` | E |
| **S37** | **Aviso de salida y barrera por destino:** `beforeunload` activo con una escritura en vuelo sin cambios pendientes; la barrera impide dos `close()` **simultáneos al mismo destino** (registro de órdenes) y **no** retiene escrituras a un destino distinto demostrado; la descarga sigue disponible con la barrera tomada | E |
| **S38** | **Selector retrasado (§4.5, D47):** el selector de «guardar como» se retrasa artificialmente (promesa que resuelve la prueba); mientras está pendiente se (i) pulsa de nuevo (se ignora), (ii) vuelve a inicio y abre otro archivo, (iii) reabre otro proyecto. Se resuelve el selector (aceptando, cancelando y **rechazando con error**): **no se produce ninguna escritura física** (registro de escrituras vacío), **no** se descarga el archivo de la sesión abandonada, **no** se ejecuta `setTarget` ni `onReopen`, **no** hay errores en consola y la sesión nueva queda intacta (su destino, sus avisos y sus cambios pendientes). Con la sesión **vigente**: aceptar escribe, cancelar libera el guardado en vuelo y rechazar recurre a la descarga como hoy | E |
| **S39** | **Destinos (§4.4):** B guarda **otro archivo** con A en vuelo o detenida → se escribe de inmediato; un manejador **sin** `isSameEntry` (o que falla) se trata como el **mismo** destino; el **nombre** no decide (dos archivos con el mismo nombre en carpetas distintas); B elige en el selector **un archivo existente** con A en vuelo en él → espera; B **descarga** con la barrera tomada → permitida; tras la escritura propia el testigo de base se renueva y el guardado siguiente de B **no** se bloquea | E + U |

**Diferencias de bytes que son correcciones intencionadas en S32** (predicción a confirmar al implementar; cualquier otra diferencia es regresión): en `B-2`, **reaparecen** las líneas de catálogo (`IFCGROUP`: de 83 a las 122 del primer guardado) y de vistas (de 0 a 5) escritas en el primer guardado, y los `#id` de las entidades nuevas se **renumeran** (por la adopción del origen); en `B-3`, además, reaparece el conjunto de unidades. Los GlobalId de los grupos y conjuntos **no tocados** entre guardados **se conservan** (en la base se regeneraban solo en el guardado donde cambiaban, y luego se perdían). El GlobalId de `IfcProject`, los de los elementos del modelo y el conjunto del panel de proyecto (se regenera en cada guardado, preexistente) se tratan como en S14.

**Criterios de aceptación de P1-04f-1b:** (1) S01 documentada en rojo antes de la corrección y en verde después; (2) S02-S15 y S17-S39 en verde (S16 contra el presupuesto aprobado; S19 provisional); (3) S13: los hashes del **primer** guardado coinciden con los de f-1, y los manifiestos de f-1 permanecen **sin modificar**; (4) G1-G5; (5) batería completa (`tsc -b`, `lint` sin advertencias nuevas, `npm test`, `build`, `check:dist`, E2E existentes); (6) evidencias sin datos personales ni de organización (los `.ifc` solo con sumas); (7) **ningún cambio funcional fuera de la lista mínima de módulos autorizables de §7** (D48); ampliarla exige consulta previa y justificación.

## 7. Entrega propuesta
**P1-04f-1b — «Guardados IFC sucesivos sin pérdida»**, un PR independiente, **antes de f-3**:
1. Commit 1: pruebas S01-S05, S10 y la utilidad de oráculo, **en rojo contra `main`**; se adjunta la salida roja como evidencia.
2. Commit 2: la corrección aprobada (A por defecto, con la política §4.1, §4.4 y §4.5), con S06-S39.
3. Commit 3: evidencias (harness sucesivo con oráculo y tabla de diferencias intencionadas, base frente a corregido, con controles negativos), mediciones de §4.3 y FTD.

### 7.1 Módulos autorizables para la implementación (D48) — lista mínima y justificada, sin ampliar funcionalidades
La versión anterior limitaba el código funcional a `IFCViewer.tsx` y, como mucho, un módulo puro; D44 (coordinación entre sesiones) y D46 (textos de producción) lo hacen insuficiente. Lista **cerrada** (cualquier otro archivo funcional requiere consulta):

| Módulo | Qué se cambia | Justificación |
|---|---|---|
| `src/IFCViewer.tsx` | `saveIfc` en fases (intención, selector, barrera, física, posterior), `saveId`, adopción condicionada, dos líneas base, sustitución de `planDirty`/`structureDirty`/`setSetup(values)`, estado «guardando», mensajes nuevos | Causa del defecto y de las carreras de §1.5 |
| `src/App.tsx` | **Puerta de sesión**: las transiciones `onBack` (170), `onReopen` (171), apertura de archivo, recorrido de proyecto nuevo y cambio de proyecto pasan por la puerta; contador de sesión | D44: es el único sitio que crea y sustituye sesiones (`key={session}`) |
| `src/projectSetup/saveSession.ts` (**nuevo**, puro) | Líneas base de origen y de disco, adopción condicionada, tabla de resultados (§4.2), invalidación por `edition`/`saveId` | D38: permite probar secuencias en Node sin React |
| `src/saveCoordinator.ts` (**nuevo**, a nivel de módulo, con partes puras) | Registro de escrituras físicas y operaciones, barrera por destino, identidad por `isSameEntry`, testigo de base, `beforeunload`, puerta | D44 y D47: debe vivir **fuera de React** para sobrevivir al desmontaje |
| `src/fileAccess.ts` | `writeToHandle` expone las etapas E1-E3 al coordinador y, **solo si D46 lo aprueba**, aborta el escritor ante un fallo de `write()`; metadatos de `getFile()` para el testigo | §4.2 y §4.4 |
| `src/locales/de.json`, `en.json`, `es.json` | Claves nuevas (resultado no confirmado, guardado pero no reabierto, guardando/continuará al terminar, base obsoleta y sus alternativas, escritura sin terminar) | D46: textos de producción en tres idiomas |
| Pruebas **nuevas** | `src/saveCoordinator.test.ts`, `src/projectSetup/saveSession.test.ts`, una prueba nueva de claves de los textos nuevos, `scripts/e2e/successive-saves.mjs` y su comparador | La matriz S01-S39. **No se modifican pruebas existentes** (`keys.test.ts` incluido) salvo que sea imprescindible y se justifique antes |
| Evidencia y documentación | `evidence/p1-04f-1b/`, FTD, plan | Reglas del repositorio |

**Quedan fuera:** `composeIfc.ts` (solo cambiaría si una prueba demuestra que es necesario), `folderBinding.ts`, el almacén versionado, la migración, `ExportView.tsx` y los archivos de P1-03, `check-dist.mjs`, el arnés, Cloudflare y cualquier funcionalidad nueva (ni historial ni interfaz experimental). Solo si D38 no se aprueba se omite `saveSession.ts` y sus secuencias se prueban por E2E y composición.

## 8. Riesgos y decisiones pendientes

| # | Riesgo | Mitigación |
|---|---|---|
| 1 | La corrección cambia el comportamiento de producción (no es solo documentación) | PR propio, rojo primero, S13 (primer guardado idéntico), auditoría independiente, rollback por `git revert` |
| 2 | Memoria con archivos grandes (A) | G3 antes de aprobar; B como reserva |
| 3 | Un escritor defectuoso se arrastra de un guardado al siguiente (A) | S15 y oráculo en cada guardado; el primer guardado ya sigue la misma cadena |
| 4 | Fixtures sintéticos no representan IFC de otros programas | Declarado; se pide un IFC real autorizado para una prueba manual (M) antes de fusionar |
| 5 | El aviso de cambios sin guardar cambia de forma sutil | S12 contra el escenario de F02 |
| 6 | Que la sesión de f-3 use la composición antes de la corrección | D39: f-3 no puede guardar versiones reales hasta validar f-1b |
| 7 | **Carreras durante el guardado** (booleanos que se limpian, `setSetup(values)`, solapes, resultados tardíos): existen hoy y A las agravaría sin la política | Política §4.1 (P1-P9) como condición de A; pruebas S20-S27 con escrituras retrasadas |
| 8 | Que el rebase provoque recálculos visibles (planos, estructura, 3D) | §3.6 y pruebas S28-S31; estabilizar por contenido si hace falta |
| 9 | Crecimiento lineal del `#id` máximo con A (≈25 por guardado en el fixture) | Medido en §4.3 con curva hasta 500 guardados y criterio acotado; compactar queda fuera de alcance |
| 10 | Que se «actualicen hashes históricos» de f-1 para ocultar un cambio | S13/S32: manifiestos de f-1 intactos; oráculo y tabla de diferencias intencionadas |
| 11 | **Una escritura antigua termina tras otra más reciente, o una sesión nueva escribe desde una base obsoleta**, entre sesiones de la misma pestaña | Barrera por destino + **revalidación de la base midiendo** (no suponiendo) + bloqueo sin sobrescritura en silencio (§4.4, D44, D47); puerta de sesión como ayuda; pruebas S33, S37, S39. Residuales declarados: resolución de la fecha, intervalo comprobación-escritura, otros escritores externos |
| 12 | Una escritura que no termina bloquea al mismo destino | Sin forzar: estado visible y alternativas (descargar, «Guardar como» otro archivo); los destinos distintos demostrados no se bloquean |
| 13 | Mensajes que afirmen más de lo que se sabe (archivo intacto, verificado, durable) | Tabla de §4.2 y S27, S34-S36; E4 solo si D45 se aprueba; E5 no garantizada |
| 14 | **Selector antiguo que se resuelve tarde** inicia una escritura o una descarga de una sesión abandonada, o ejecuta callbacks antiguos | `saveId` desde la pulsación, invalidación por cambio de sesión, revalidación tras cada espera y antes de escribir (§4.5, P11); prueba S38 |
| 15 | La lista de módulos autorizados se queda corta o se amplía sin control | Lista cerrada y justificada (§7.1, D48); cualquier ampliación se consulta antes |
| 16 | Falsos bloqueos por una fecha de modificación alterada (sincronización en la nube) | Bloqueo **seguro** con alternativas (reabrir, «Guardar como», descargar); se documenta; la comparación exacta es opcional (D45) |

**Decisiones pendientes (numeración correlativa a D19-D35):**
- **D36:** elección entre A (recomendada), B (reserva) o variante, tras la auditoría; **condicionada a la política de coherencia de §4.1** (obligaciones de prueba P1-P10, pruebas S20-S27 y S33-S37).
- **D37:** el **presupuesto relativo** de §4.3 es **provisional**; el **presupuesto absoluto** (tope de pico por tamaño y demás cifras) requiere **aprobación expresa por escrito y mediciones reproducibles** antes de aceptar la implementación. Este plan no inventa cifras.
- **D38:** extraer un módulo puro de sesión de guardado para probar secuencias en Node (recomendado) o limitarse a E2E.
- **D39:** dependencia «f-3 no guarda versiones IFC reales hasta f-1b validada» (y su registro en el plan P1-04f cuando se revise).
- **D40:** autorización de un IFC real de producción (no de cliente sin permiso) para la prueba manual S-M1; si no se autoriza, se declara como límite.
- **D41:** política de **un solo guardado de archivo en vuelo** (ignorar con aviso, recomendada) frente a encolar el último (descartado por ahora: añade orden y estados).
- **D42:** separar la **línea base de origen** de la **línea base de disco** (P5), con los booleanos `planDirty`/`structureDirty` sustituidos por comparaciones con el snapshot.
- **D43:** harness F02 **sucesivo** (S32) con manifiestos propios y tabla de diferencias intencionadas; los de f-1 no se tocan.
- **D44:** política entre sesiones de la misma pestaña (§4.4): **barrera por destino + revalidación de la base** (tamaño y fecha del archivo frente al testigo de la sesión) como garantía de integridad, **independiente del orden de `close()`**; **puerta de sesión** como ayuda de interfaz; **sin «sobrescribir de todos modos»**; sustituye a la cola global FIFO de la v0.3.
- **D45:** **relectura opcional** de los bytes tras `close()` en el guardado de archivo (E4): por defecto **no incluida** en f-1b (coste, instantánea de `getFile()`, sin durabilidad); si se aprueba, una discrepancia se trata como resultado desconocido.
- **D46:** separar la **fase física** de la **posterior** en `saveIfc` y añadir **textos nuevos** de producción en DE/EN/ES (resultado no confirmado; guardado pero no reabierto; guardando/continuará al terminar); si `writeToHandle` debe abortar el escritor ante un fallo de `write()` queda como decisión aparte (hoy no lo hace).
- **D47:** protección del **ciclo completo** del guardado (§4.5): `saveId` desde la pulsación, el cambio de sesión **invalida** (no bloquea) un selector pendiente, revalidación tras cada espera y antes de escribir, ningún selector antiguo inicia escritura, descarga ni callbacks; y **descartar** el override «sobrescribir de todos modos» sobre una base obsoleta.
- **D48:** **lista mínima y cerrada de módulos autorizables** para la implementación (§7.1): `IFCViewer.tsx`, `App.tsx`, `saveSession.ts` (nuevo, puro), `saveCoordinator.ts` (nuevo), `fileAccess.ts`, `src/locales/{de,en,es}.json` y pruebas/evidencias nuevas; sin ampliar funcionalidades.

## 9. Historial
- **v0.4 (2026-11-19):** ajustes de la tercera auditoría independiente (SHA `b62846b`). **1:** D44 reescrita: la integridad ya **no depende del orden de `close()` ni de una cola** (la cola global se descarta); barrera por destino + revalidación de la base por tamaño y fecha, política por escenario (A termina/falla/desconocido/no termina × B mismo archivo/otro archivo), «salir de todos modos» sin sobrescritura en silencio, S33 con oráculo de conservación y S39 (§4.4). **2:** ciclo completo del guardado desde la pulsación: selector pendiente, `saveId`, revalidación tras cada espera, selector tardío sin efectos (§1.5-g, §4.5, P11, D47, S38). **Alcance:** lista mínima y cerrada de módulos autorizables (§7.1, D48), criterio (7) actualizado. No cambian D19-D43 ni D45-D46.
- **v0.3 (2026-11-19):** precisiones de la segunda auditoría independiente (SHA `63d8036`). **1:** escrituras físicas entre sesiones de la misma pestaña (§1.5-e, §4.4, P10, D44; opciones bloquear/esperar/serializar por destino/cola global; elegida puerta de sesión + cola global; prueba S33 y S37). **2:** resultado físico y excepciones posteriores (§1.5-f, §4.2: escritura iniciada, `write()`, `close()`, relectura opcional, durabilidad no garantizada; fases física y posterior; D45-D46; pruebas S34-S36). **D37:** presupuesto relativo provisional; absoluto pendiente de aprobación y mediciones, sin cifras inventadas. No cambian D19-D43.
- **v0.2 (2026-11-19):** precisiones de la primera auditoría independiente (SHA `82e7f4d`). **A:** política de coherencia del guardado ante operaciones asíncronas y ediciones concurrentes (§1.5, I9, §4.1 con P1-P9, §4.2, D41-D42, pruebas S20-S27). **B:** coherencia de estados derivados tras `setIfcBytes(data)` (§3.6, E8-E9, pruebas S28-S31). **C:** F02 histórico intacto; S13/S18 reformuladas y nuevo S32 con oráculo y tabla de diferencias intencionadas (D43). **D:** presupuesto de rendimiento y crecimiento de `#id` (§4.3, D37), distinción escritura verificada frente a descarga (§4.2) y alcance provisional de S19. Citas de línea corregidas a `main` @ `ae443bc`.
- **v0.1 (2026-11-19):** primera versión, a partir del informe técnico posterior a f-1 y de las mediciones de `evidence/p1-04f-1b/diagnostico.md`. Pendiente de auditoría independiente; sin código.
