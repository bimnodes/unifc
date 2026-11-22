# UniFC · P1-05 — Plan técnico v0.1

Estado: **decisiones tomadas por el propietario; P1-05a autorizada** (2026-11-21, en la sesión de trabajo: «adelante con P1-05a, usa tus recomendaciones»). P1-05b (2026-11-22, fusionada) y P1-05c (2026-11-22: «sí, autorizo P1-05c, adelante») están autorizadas; P1-05d (2026-11-22: «sí, autorizo P1-05d, adelante») y P1-05b′ (2026-11-22: «sí, autorizo P1-05b′, adelante») también: cada una requiere su propia autorización tras revisar la anterior.

**Decisiones registradas (las recomendaciones de §5):** D-1 ids explícitos congelados · D-2 id en `Description` · D-3 lectura por id con respaldo por etiqueta · D-4 P1-05 = solo catálogo (los conjuntos de propiedades, en un P1-05b′ aparte) · D-5 opción (b): copia descargable del original, una vez, antes de reescribir un archivo antiguo (se implementa en P1-05c) · D-6 aviso mínimo en Estructura · D-7 sin interruptor en tiempo de ejecución, reversión por revert. El gas sigue en P2. Pendiente de revisión independiente del arquitecto en GitHub; si discrepa, se abre una ADR.

El resto de este documento conserva el texto de la propuesta original. Base: `main` @ `e38a691`. Programa: issue #100. Spec: `../p0-unifc/UniFC_Spec_Maestra_v0.1_APROBADA.md` (en adelante **spec**); informe: `../p0-unifc/UniFC_P0_Informe_Ejecucion_v0.2.md` (en adelante **informe P0**).

Convención: **[H]** hecho verificado en el repositorio o en la spec (con referencia) · **[I]** inferencia mía · **[R]** recomendación nueva, no requisito original.

## 1. Qué es P1-05 y de dónde sale

**Requisitos originales [H]:**
- Informe P0 §8: «P1-05 — Writer de catálogo **preservador de GlobalId** + `legacyPathId`→`catalogNodeId` + backup previo. Aceptación: D1–D3 corregidos; migración idempotente; planos y GlobalId de proyecto conservados. Rollback: revert + restaurar backup.»
- Spec §12 **M-02** «Estabilizar catálogo»: catálogo versionado con `catalogNodeId` estable y `legacyPathId`; resolver códigos repetidos **por identidad de prestación, no renumerando a ciegas**; incluir gas **tras revisión**; sustituir la recreación completa por sincronización incremental que preserve IDs y relaciones; sin regex que borren asociaciones ajenas. Spec §12 **M-01**: backup recuperable del IFC original, con huella, versión y fecha.
- Spec §15: **AC-01…AC-04** (regresión y migración). ADR-02 del informe P0 (§6): `catalogNodeId` inmutable + `legacyPathId` (ya en `Description`) + tabla de correspondencia; el writer debe preservar GlobalId y relaciones; los números STEP liberados no se reutilizan.
- Defectos D1–D3 del informe P0 §3 y objetivos `todo` de `ifcIdentity.test.ts:205-212`.
- Spec §14 reserva «Catalog IDs estables, **gas**, alcance separado» a **P2**.

**Fuera de P1-05 [H]:** instalaciones, subsistemas, componentes (P2); eventos e historial (P3); P1-06 y P1-07. Completar la categoría gas pertenece a P2 y exige confirmar la edición de DIN 276 (spec §3.1, §16): **no se hace aquí**.

## 2. Línea base verificada

| Pieza | Hecho | Referencia |
|---|---|---|
| Escritura de grupos | `IFCGROUP(GlobalId, $, Name=label, Description=id-ruta, ObjectType='unifc:hlsk')`; el GlobalId sale de `newGuid` **global** | `src/newProject/catalog/catalogIfc.ts:18` |
| Relaciones | una `IFCRELASSIGNSTOGROUP` por grupo padre, GlobalId nuevo | `catalogIfc.ts:21-30` |
| `writeCatalog` (D1) | borra **todos** los grupos marcados y **toda** relación que toque a uno, y añade los de la nueva selección al final con GlobalId nuevos | `src/projectSetup/ifcCatalogWrite.ts:8-9, 14-19` |
| D2 | la regex `RELATION` captura **cualquier** `IFCRELASSIGNSTOGROUP` (también las de otras herramientas) y la borra si **cualquiera** de las entidades que referencia es un grupo eliminado; con el mismo catálogo se eliminan todos los grupos, así que cae toda relación externa que apunte a uno | `ifcCatalogWrite.ts:9, 17-18` |
| D3 | si algo ajeno referencia a un grupo eliminado, queda `#id` colgante | informe P0 §3; `ifcIdentity.test.ts:195` |
| Lectura | **solo** por nombre: filtra por `ObjectType`, usa `Name` (`args[2]`) y empareja con el catálogo por etiqueta; **no lee** `Description` | `src/projectSetup/ifcCatalog.ts:27`; `hlsk.ts:345 matchCatalog` |
| Único punto de llamada | `composeIfcBytes` llama a `writeCatalog` solo si el catálogo cambió | `src/projectSetup/composeIfc.ts:46` |
| Catálogo | 245 nodos, 202 líneas de servicio; ids = **rutas posicionales** (`410.0.3`); códigos repetidos: 411×3, 412×4, 422×2, 431×6, 434×3, 473×3, 494×5; **0** ids repetidos y **0** etiquetas repetidas entre hermanos | `hlsk.ts` (cálculo de solo lectura con `node` sobre el módulo actual) |
| Otros usos de ids | las vistas guardan `Default.<código>` y `View.<id>` en un conjunto de propiedades; los planos dependen de la selección; ninguna lee `Description` del grupo | `ifcViews.ts:66-93`; `planSets.ts` |
| Prototipo de P0 | `writeCatalogPreserving` (132 líneas) con 5 reglas y informe; **no** es código de producto | `../p0-unifc/pruebas-reales/preservingCatalogWriter.ts` |

## 3. Hallazgos del análisis (no estaban en el informe P0)

1. **[H] La lectura ignora la identidad guardada.** `Description` ya contiene el id-ruta (el `legacyPathId` de ADR-02), pero ni el lector ni nadie lo usa: la identidad efectiva es el **texto de la etiqueta**. Renombrar un nodo en `hlsk.ts` desvincularía en silencio los proyectos existentes; reordenar cambia las rutas. Esto es el riesgo real que `catalogNodeId` debe cubrir.
2. **[H] Dos instancias del mismo problema fuera del catálogo.** Los conjuntos de propiedades del panel de proyecto, de unidades y de vistas **también regeneran GlobalId** en cada reescritura; el del panel, en cada guardado (plan P1-04f-1b §3.4, puntos 2 y 3). Ese plan los atribuye a P1-05, pero el informe P0 y la spec (AC-02) hablan solo del catálogo. **[I] Hay una ambigüedad de alcance que debe decidir el arquitecto** (decisión D-4).
3. **[H] El generador de GlobalId del catálogo es el global**, no el `newGuid` inyectado en `composeIfcBytes` (`composeIfc.ts:7-8`). El writer nuevo debería recibir el inyectado.
4. **[I] Las garantías de AC-04 ya existen en gran parte por arquitectura:** el writer es una función pura sobre bytes y la escritura en carpeta publica el archivo en `close()`; hasta entonces el original está intacto. Falta demostrarlo con una prueba, no construir un mecanismo nuevo.
5. **[H] El «backup previo» del informe P0 no tiene hoy dónde vivir en producción:** el guardado en carpeta con versiones inmutables (P1-04) es experimental y solo en desarrollo (D5). Es la decisión D-5.

## 4. Diseño propuesto

### 4.1 Identidad estable
- **`catalogNodeId`**: identificador opaco, inmutable, **escrito explícitamente** en los datos versionados del catálogo (no derivado del orden ni del texto). Se genera **una sola vez** a partir de las 245 rutas actuales mediante una tabla `legacyPathId → catalogNodeId` congelada en el código; los nodos futuros reciben ids nuevos y **nunca se reutiliza** uno. Un nodo renombrado, movido o reordenado conserva su id.
- **`catalogVersion`** del catálogo (el actual será la v1). Los códigos DIN repetidos siguen siendo solo clasificación, no clave (spec §3.1).
- Tabla de correspondencia bidireccional con prueba de biyección: 245 nodos, sin duplicados, sin ids reutilizados.

### 4.2 Cómo se guarda en el IFC (decisión D-2)
Se propone **mantener** el contrato actual del grupo (`Name`=etiqueta, `ObjectType='unifc:hlsk'`) y guardar el `catalogNodeId` en `Description`, de modo que las versiones anteriores de la app sigan leyendo el grupo por etiqueta (compatibilidad hacia atrás). Un `Description` que sea una ruta antigua se resuelve con la tabla.

### 4.3 Lectura (decisión D-3)
Primero por `catalogNodeId` (o por ruta antigua vía la tabla); **solo si no hay identidad** (archivos de terceros o antiguos sin `Description`), por etiqueta, como hoy. Un grupo que no encaja se conserva y se informa; nunca se descarta en silencio.

### 4.4 Writer que preserva (sustituye a `writeCatalog`)
Partiendo del prototipo de P0, endurecido:
1. Identidad por `catalogNodeId`: el GlobalId de un grupo que sigue elegido **no cambia**; se actualiza su etiqueta en su sitio si procede.
2. Un grupo que deja de estar elegido se elimina **solo si nada ajeno al catálogo lo referencia**; si algo lo referencia, **se retiene** y se informa (`retainedBecauseReferenced`). Nunca se borra una relación ajena ni queda `#id` colgante (D2, D3).
3. Las relaciones internas padre→hijos se reescriben **en su sitio** conservando su GlobalId.
4. Los números STEP nuevos siguen tras el máximo del archivo **original**; un número liberado no se reutiliza.
5. **Idempotente:** aplicar dos veces la misma selección da bytes idénticos (AC-03).
6. Grupos ambiguos (sin id o duplicados) → `needsMappingReview`: no se tocan ni se asignan en silencio.
7. Recibe el `newGuid` **inyectado** (hallazgo 3).
8. Sin regex que cubran más de lo que modifican: el análisis de sentencias STEP debe respetar cadenas con `;` y comillas (el prototipo usa expresiones propias; se sustituyen por el lector de entidades ya existente en `ifcStructure.ts` donde sea posible).

### 4.5 Migración y compatibilidad
- **No se reescribe nada al abrir.** Un archivo antiguo solo se toca cuando la persona cambia el catálogo y guarda (como hoy). Al hacerlo, los grupos existentes mantienen su GlobalId y reciben su `catalogNodeId` en `Description`.
- Un archivo nuevo escrito por este writer sigue siendo legible por versiones antiguas (por etiqueta, hallazgo 1).

### 4.6 Backup (M-01) y recuperación (AC-04) — decisión D-5
Ver §5. El writer es puro y el original queda intacto hasta que el navegador publica el archivo nuevo; AC-04 se demuestra con una prueba de corte, no con un mecanismo nuevo.

## 5. Decisiones abiertas (necesito criterio del arquitecto y, donde se indica, del propietario)

| Id | Decisión | Opciones | Recomendación [R] |
|---|---|---|---|
| **D-1** | Formato y fuente de `catalogNodeId` | (a) ids explícitos escritos en los datos del catálogo, congelando la tabla desde las rutas actuales; (b) hash de ruta+etiqueta (se rompe al renombrar); (c) reutilizar las rutas (se rompe al reordenar; descartada por la spec §12 M-02) | (a). El formato exacto (p. ej. `hlsk.0001`) lo fija el ADR |
| **D-2** | Dónde guardar el id en el IFC | (a) `Description` (contrato actual, compatible); (b) un conjunto de propiedades por grupo (hasta 245 conjuntos y 245 relaciones más, y más GlobalId que mantener); (c) `ObjectType` con el id (rompe la detección de versiones antiguas) | (a) |
| **D-3** | Lectura | id primero con respaldo por etiqueta; o solo por id | id primero con respaldo |
| **D-4** | Alcance de «preservar GlobalId» | (a) P1-05 = solo catálogo; los conjuntos de propiedades (panel, unidades, vistas) en un P1-05b posterior; (b) todo en P1-05 | (a): AC-02 exige solo el catálogo y reduce el riesgo; pero el plan P1-04f-1b lo asignó a P1-05, así que debe confirmarlo el arquitecto |
| **D-5** | Backup (M-01) en producción | (a) ninguno automático: el writer es sin pérdida por construcción, con pruebas; las versiones inmutables cubren el caso cuando el guardado en carpeta esté activo; (b) ofrecer **una vez** una copia descargable del original antes de la primera reescritura de un archivo antiguo, con huella; (c) copia automática en IndexedDB (descartada: la spec §17.6 prohíbe guardar solo en IndexedDB lo oficial) | (b) como compromiso entre M-01 y no entorpecer. **Es decisión del propietario** (experiencia de uso) |
| **D-6** | Retención y aviso | informar de los grupos retenidos en Estructura (texto en DE/EN/ES) o solo registrarlos | aviso mínimo en Estructura |
| **D-7** | Despliegue | cambia el comportamiento de «Guardar IFC» en producción cuando cambia el catálogo; se propone **sin interruptor en tiempo de ejecución** (un único camino de código) y reversión por revert del PR, con regresión F01/F02 | confirmar con el arquitecto, porque la spec §17.9 menciona interruptores «si procede» |

## 6. Entregas (PR pequeños, cada uno desde `main`)

| PR | Contenido | Criterio de aceptación | Rollback |
|---|---|---|---|
| **P1-05a** | Modelo de identidad: `catalogNodeId`, `catalogVersion`, tabla `legacyPathId↔catalogNodeId`, lector por id con respaldo por etiqueta. **Sin cambiar ningún byte de salida** | Biyección de 245 nodos; lectura de archivos antiguos idéntica a hoy; lector por id; `tsc`, lint, tests, build y `check:dist` | revert |
| **P1-05b** | Writer preservador integrado en `composeIfc.ts`; D1–D3 corregidos; los tres `todo` de `ifcIdentity.test.ts` se activan y los tres «DEFECTO CONOCIDO» se retiran | AC-02, AC-03 y pruebas negativas de §7; un guardado **sin** cambio de catálogo produce los mismos bytes que antes (F02/F14 en producción) | revert del PR |
| **P1-05c** | Corte durante el guardado y backup según D-5 | AC-04 (original recuperable y reintento posible); M-01 según la opción elegida | revert |
| **P1-05d** (opcional) | Aviso de grupos retenidos, textos DE/EN/ES | D-6; texto en los tres idiomas | revert |
| **P1-05b′** (si D-4 = a) | Conjuntos de propiedades sin regenerar GlobalId | propuesta aparte | — |

## 7. Pruebas previstas (incluidas las negativas)

- **Identidad:** biyección de los 245 ids; ningún id reutilizado; renombrar o mover un nodo en una copia de prueba del catálogo no cambia su id.
- **AC-01:** reabrir y guardar conserva el GlobalId del proyecto, la posición de los planos, las fuentes y los niveles (ya cubierto en parte por `ifcIdentity.test.ts`; se mantiene como regresión).
- **AC-02:** cambiar la selección conserva el GlobalId de **cada** nodo que continúa y de las relaciones internas que continúan.
- **AC-03:** misma selección dos veces → bytes idénticos; migración repetida no duplica grupos ni relaciones.
- **D2/D3 (negativas):** una relación externa hacia un grupo del catálogo se conserva; si el grupo deja de estar elegido y algo lo referencia, se **retiene** y se informa; nunca queda una referencia colgante.
- **Ambigüedad:** grupos sin id o duplicados no se tocan y se informan.
- **Compatibilidad:** archivo antiguo (ids-ruta, sin `Description`), CRLF y LF, acentos y comillas en etiquetas, STEP renumerado por una herramienta externa, archivo sin catálogo, selección vacía.
- **AC-04:** corte a mitad de la escritura: el original sigue intacto y se puede reintentar.
- **Regresión:** `tsc -b`, `oxlint` (sin avisos nuevos), `npm test`, `npm run build` + `check:dist`, E2E existentes en DE/EN/ES, y F02/F14 sobre producción.

## 8. Riesgos

| Riesgo | Mitigación |
|---|---|
| Análisis de STEP por texto frágil ante archivos de terceros (informe P0 §9, riesgo 8) | usar el lector de entidades existente, prohibir regex que sobreborren, pruebas con archivos renumerados |
| Cambiar `Description` desconcierta a un lector externo | el contrato `Name`/`ObjectType` no cambia; se documenta |
| Rendimiento del escaneo de referencias externas en IFC grandes | medirlo en P1-05b con datos sintéticos; los archivos muy grandes no pasan por este writer (guardia `hugeFile`) |
| `needsMappingReview` oculto al usuario | D-6 |
| Cambio de comportamiento en producción | criterio de despliegue D-7, regresión F02/F14 y reversión por revert |

## 9. Qué se necesita para empezar

1. Decisiones **D-1 a D-7** (en particular D-4 y D-5).
2. Autorización de **P1-05a** como primera entrega (no cambia ningún byte de salida) y, tras su revisión, de P1-05b y siguientes. Este plan **no** autoriza ninguna.
3. Confirmar que **completar el gas** y la separación alcance/instalaciones se quedan en P2.

## 10. Trazabilidad

Spec §3.1, §12 M-01/M-02, §14, §15 AC-01…AC-04, §16, §17 · informe P0 §3 (D1–D3), §6 ADR-02, §8, §9 · P1-04f-1b §3.4 · `ifcIdentity.test.ts:172-212` · código citado en §2.
