# UniFC · P1-06 — Adenda v0.4 (P1-06b′: proyecto portable con recursos; respuestas a A, B y C)

Estado: **P1-06b′ autorizada y entregada** (PR de P1-06b′; ver FTD p1-06b2) por el propietario ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7078820693)) con las condiciones del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7078806125)). **No autoriza P1-06c, P1-06d, P1-07 ni P2.** No reescribe v0.1–v0.3 ni las ADR; las **extiende**. Base: `main` @ `aea65de`.

Convención: **[H]** hecho verificado en el repositorio · **[I]** inferencia · **[R]** decisión mía, revisable.

## 1. A — Versiones válidas fuera de la ascendencia de HEAD

**Análisis [H] (verificado con prueba, no supuesto).** `exportPackage` empaqueta la cadena que termina en HEAD. Con HEAD retrocedido a la generación 2 y un commit válido de generación 3 todavía en la carpeta, `readHead` lo trata como *pendiente* (hijo no publicado), `recover(chain)` lo lista en `head.pending` y en `versions`, y la exportación normal **tenía éxito y no lo mencionaba**: la palabra `complete` sonaba a «todo lo que hay». Lo mismo con una rama paralela de generación inferior (`readHead` la ignora; `recover` la señala como bifurcación).

**Decisión [R] (corrección mínima, sin recuperar ni fusionar ramas):**
1. `complete` deja de significar «todo»: en el manifiesto **v2** el paquete normal de versiones lleva `completeness: "chain-to-head"` y `scope: "chain-to-head"`: **la cadena verificada desde la generación 1 hasta el HEAD oficial, y nada más**. (`complete` se conserva solo como valor de **proyecto** —§3— y siempre acompañado de `scope`.)
2. El manifiesto v2 lleva el **inventario explícito** `outsideChain`: cada commit válido de la carpeta que **no** está en la cadena empaquetada, con `generation`, `commitId` y `relation` (`above-tip` = versión posterior o pendiente; `not-in-chain` = rama paralela o huérfana), con tope de 256 entradas y `truncated`. El resultado de la exportación y el de la verificación lo devuelven, así que ninguna interfaz puede ignorarlo por descuido.
3. **No se rechaza** la exportación normal por tener commits fuera de HEAD (un guardado interrumpido deja uno rutinariamente); **se informa**. Se rechaza, como antes, cuando HEAD no es oficial (bifurcación en la punta, etc.). La recuperación parcial sigue siendo la vía para empaquetar otra punta.
4. **Compatibilidad:** el lector entiende formato 1 (lo escrito por P1-06b: `completeness: "complete"` se lee como `chain-to-head` con `outsideChain` **desconocido**, nunca como «sin versiones fuera») y formato 2. El escritor produce 2. No existen paquetes v1 fuera de las pruebas (la función es experimental y está fuera de producción), así que no hay datos que migrar.

## 2. B — Frontera de confianza de `VerifiedPackage`

**Análisis [H].** `verifyPackage` devolvía vistas de los bytes recibidos y `applyPackage` aceptaba cualquier objeto con esa forma. Lo que ya impedía publicar algo malo: `BlobStore.put` calcula la huella de lo que recibe y se compara con la del commit; `CommitStore.put` y el id original se comprueban; y la lectura final con `openVerified(verifyChain: true)` es la que decide. Pero eso solo detectaba el daño **después** de escribir blobs y commits (huérfanos), y el contrato no impedía pasar un objeto fabricado.

**Decisión [R] (sin cambio incompatible; memoria acotada, sin copias):**
1. **Marca no falsificable:** `verifyPackage` registra su resultado en un `WeakSet` privado del módulo y `applyPackage` **rechaza** (`not-verified`, sin tocar el destino) todo objeto que no salga de ahí. Los objetos y listas se **congelan**.
2. **Revalidación dentro de `applyPackage`, antes de la primera escritura:** se recomprueba cada commit (hash = id, canónico y válido, proyecto, generación, `parent`) y cada IFC (tamaño y SHA-256 frente al commit) sobre los bytes **actuales**, así mutar los bytes entre `verify` y `apply` se detecta antes de escribir nada. Durante la escritura se mantienen las comprobaciones por paso y la lectura final.
3. **Un solo límite transaccional recomendado:** `importPackageBytes(destino, bytes, opciones)` verifica y aplica en una llamada; es lo que debe usar una interfaz. `applyPackage` sigue exportada para quien ya verificó.
4. Límite declarado: un `Uint8Array` no se puede congelar; la garantía es la **revalidación**, no la inmutabilidad.

## 3. El paquete `project` (P1-06b′)

**Qué datos viajan [H]** (inventario de v0.2 §2): todo lo que está en el IFC viaja con cada versión (catálogo, niveles, unidades, vistas, identidad, **colocación** de cada plano). Lo que no está en el IFC son los **archivos** de los planos, adjuntos y modelo enlazado (IndexedDB `unifc-plans`, copia + asa). El paquete `project` añade, **para las referencias del IFC de HEAD**, esos archivos cuando se pueden leer, y declara los que no.

1. **Inventario completo desde el IFC de HEAD** (la punta del paquete), con los lectores que ya existen: `readProjectFiles` (toda referencia documental marcada `unifc:`: planos, adjuntos, modelo enlazado), `readPlanRefs` (colocación) y `readDocuments` (identificación). Cada recurso: `referenceId`, `identification`, `name` (el nombre real, **UTF-8**, en el JSON), `kind` (`plan` · `attachment` · `linked-model`), `levelName`, `placement` (página, escala, desplazamiento; solo planos), y su estado. Al **verificar**, el inventario se **recalcula** desde el IFC de la punta y se compara con el del manifiesto: un manifiesto que omita una referencia, o invente una, se rechaza (`resources-mismatch`).
2. **`ResourceSource` inyectada** (`read(request, {maxBytes}) → {status:'ok', bytes} | {status:'missing', reason}`): el motor no toca IndexedDB, asas ni red. Una fuente que lanza o devuelve algo que no son bytes es `missing: unreadable`; lo mayor que el límite por entrada es `missing: too-large`; lo que no cabe en el presupuesto total, `missing: over-budget`. **Nunca se trunca.**
3. **Rutas internas del ZIP generadas y seguras:** `resources/<sha256>`; el nombre real **solo** vive en el manifiesto. Contenidos idénticos comparten entrada (referencias duplicadas); contenidos distintos con el mismo nombre real (p. ej. dos plantas con `Grundriss.pdf`) son recursos distintos con rutas distintas; ningún nombre real llega a un nombre de entrada (sin colisiones ni extracción insegura, ni problemas de tildes, espacios o longitud).
4. **`completeness` de un `project`:** `complete` **solo** si todas las referencias de HEAD van incluidas; si falta alguna, `with-missing-resources` y la lista de pendientes con su causa. Ambas llevan `scope: "chain-to-head"`.
5. **Alcance histórico declarado:** el manifiesto dice siempre `historicalReferences: "not-included"`: los recursos referenciados **solo** por versiones anteriores y ausentes de HEAD **no** van. Este paquete **no** es un archivo histórico documental (eso es P4). También cuenta, de manera informativa, las referencias documentales **no marcadas** del IFC (de terceros) que no se inventarían.
6. **Contrato de recursos pendientes y revinculación (sin interfaz):** `describeProject(verificado)` da `included`, `pending`, `outsideChain` y la nota histórica; `recreatable(verificado)` da los archivos a restituir al almacén de planos del navegador con su colocación (que ya está en el IFC: no hay que recolocar); `matchRelink(pendiente, candidato)` decide `accepted` (mismo nombre real exacto) o `needs-confirmation` (con las razones). Escribir en `planStore` y pedir el archivo al usuario es **P1-06c**.
7. **No es P4:** ninguna estructura de registro, revisión, detección de cambios ni impacto; las huellas solo comprueban que el archivo es el empaquetado.

## 4. C — Diseño de la integración de carpetas y de la marca de recuperación parcial (para P1-06c; **no se implementa aquí**)

**Hechos [H] que condicionan el diseño:** (a) la importación escribe solo commits, blobs y HEAD; **no** `unifc.json`; (b) los commits importados **conservan** `instanceId`/`clientId` del origen; (c) el almacén no tiene dónde marcar «viene de una recuperación parcial» sin un cambio físico (D-6); (d) `recover` informa como «entrada inesperada» todo archivo fuera de su disposición.

**Flujo propuesto para P1-06c (máquina de estados):**
1. *Elegir carpeta destino* → la política de P1-04e decide sobre el manifiesto: sin `unifc.json` y vacía → la carpeta se **prepara** (el controlador escribe el manifiesto 2 con **su propio** `instanceId`); con otro proyecto → se rechaza; con el mismo proyecto → no vacía → `applyPackage` la rechaza.
2. *Importar* (`importPackageBytes`) → historia con identidades del origen.
3. *Vincular* → `assessAdvance` ve una historia escrita por otros (`clientId` ajeno): estado **`advanced-by-other`** (motivo `unseen`), que **ya exige confirmación explícita antes del primer guardado**. La interfaz debe explicar «esta carpeta contiene una **copia** de un proyecto: la historia es de otra instancia» con el `instanceId` abreviado del origen y la generación; confirmar adopta la copia sin reescribir ninguna identidad ni commit; los guardados siguientes llevan el `instanceId` y `clientId` del destino, así que **las copias que divergen se detectan como bifurcación**.
4. *Misma obra frente a copia:* el `projectId` es el mismo en ambos casos; lo que distingue es el `instanceId` (carpeta) y el `clientId` (navegador). Un paquete importado nunca comparte `instanceId` con el destino; la adopción es siempre explícita.

**Marca de recuperación parcial — opciones y recomendación:**
| Opción | Qué es | Coste |
|---|---|---|
| 1. Solo en el resultado y en la sesión | lo que hay hoy | **insuficiente**: al cerrar, la carpeta parece un proyecto normal |
| 2. Registro local del navegador (`unifc-folder-bindings`) | marca en el vínculo | no viaja con la carpeta; otro navegador no la ve |
| 3. **Archivo de procedencia en la carpeta** (p. ej. `unifc/ORIGIN.json`, canónico, con `kind`, huella del paquete, HEAD de origen no verificado, `unverifiedAbove`) | persistente y portable | cambio físico: exige **ADR + backup + autorización**, y que `recover`/`repair` lo conozcan (no lo traten como entrada inesperada) |
| 4. Campo `origin` en el manifiesto `unifc.json` formato 3 | persistente, ya es el archivo de identidad | migración de manifiesto (patrón de P1-04e), ADR y autorización |

**Recomendación [R]:** opción **3 o 4 mediante ADR en P1-06c**, y **mientras no exista, P1-06c no puede permitir guardar sobre una carpeta que contenga una recuperación parcial**: la interfaz la abre en solo lectura y con la etiqueta visible; para guardar hay que confirmar expresamente, y el aviso se repite en cada apertura mientras no haya marca persistente. Tampoco se hace ningún cambio físico sin ADR, copia previa y autorización.

**Pruebas que P1-06c deberá añadir:** importar a carpeta preparada y vincularla → `advanced-by-other`/`unseen`; confirmar adopción y guardar → commit con identidad del destino y la historia importada intacta; dos copias que divergen → bifurcación detectada; recuperación parcial importada → solo lectura hasta confirmación; ningún `instanceId`/commit reescrito.

## 5. Criterios de aceptación de P1-06b′
- **A1** HEAD retrocedido con commit posterior válido: la exportación normal **no pierde en silencio** (inventario `outsideChain`, `scope`); rama paralela inferior: inventariada como `not-in-chain`; `recover(chain)` lo señala; prueba **no condicional**.
- **B1** Forjado, mutación de bytes entre `verify` y `apply`, y mutación de la estructura: **no se publica nada** y el destino queda **sin escrituras** (la revalidación ocurre antes de escribir).
- **R1** inventario completo (y `resources-mismatch` ante manifiestos que omiten/inventan); **R2** bytes y SHA-256 de lo incluido tras la ida y vuelta, y paquete reexportado idéntico; **R3** colocación de cada plano, catálogo y demás datos intactos (la punta del paquete es byte a byte la versión original); **R4** `missing` con causa y `completeness` exacto; **R5** contrato de revinculación; **R6** sin estructuras de P4.
- **N1** nombres reales con espacios, tildes, caracteres alemanes, largos y duplicados: viajan como UTF-8 en el manifiesto; ninguna ruta del ZIP los contiene; misma referencia dos veces; mismo nombre con distinto contenido.
- **H1** referencias históricas no presentes en HEAD: declaradas como no incluidas.
- Compatibilidad: paquetes formato 1 siguen leyéndose; regresiones de P1-05, `tsc`, `oxlint`, `npm test`, build y `check:dist`; auditoría adversarial independiente.

## 6. Fuera de alcance
P1-06c (interfaz, `planStore`, vínculo de carpeta, marca persistente), P1-06d (E2E, medición), P1-07, P2; migración física; registro documental (P4); cambios en producción.
