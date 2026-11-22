# UniFC · P1-06c — Plan técnico v0.1 (integración experimental de paquetes, restauración de recursos y adopción de carpetas importadas)

Estado: **propuesta para decisión del propietario y revisión del arquitecto. Este documento no autoriza ninguna implementación.** P1-06c, P1-06d, P1-07 y P2 **no están autorizadas**. Base: `main` @ `b4b8852` (P1-06b′ fusionado). Programa: issue #100. Condiciones de partida: la revisión arquitectónica de P1-06b′ ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079055887)), la adenda v0.4 §4 (C) y las ADR-P1-06-01/02. ADR nuevas de este plan: **ADR-P1-06-03** (identidad de recursos en el almacén de planos) y **ADR-P1-06-04** (procedencia persistente de una recuperación parcial).

Convención: **[H]** hecho verificado en el repositorio (con referencia) · **[I]** inferencia · **[R]** recomendación.

## 1. Qué es P1-06c y qué no

**Es [R]:** conectar, **solo en la zona experimental y fuera de producción**, el motor ya entregado (P1-06a reapertura, P1-06b/b′ paquetes) con lo que el usuario toca: *Exportar paquete* (`versions` o `project`), *Importar paquete* a una carpeta vacía, *Abrir versión*, restauración **no destructiva** de los archivos de planos, revinculación verificada, adopción de la carpeta importada (`advanced-by-other`) y los avisos, con textos DE/EN/ES. Reutiliza el controlador de P1-04e y la tarjeta de P1-04f; no los rehace.

**No es:** activación en producción (P1-07), E2E y sesión manual real ni medición de memoria (P1-06d), cambios en el IFC ni en el flujo de «Abrir/Guardar», migración física del almacén, corrección del defecto de producción de §2.1 (decisión aparte), ni registro documental (P4).

**Límite que fija el arquitecto para `recovery-partial`:** en P1-06c solo **inspección previa** (verificar y describir) y **sesión de lectura no persistente**; **ninguna escritura en carpeta ni guardado de versión** hasta que se acepte la ADR-P1-06-04 y exista una marca de procedencia persistente y comprobable.

## 2. Hechos que condicionan el diseño

### 2.1 Colisión de planos con el mismo nombre — ya existe en producción **[H]**
- `src/newProject/underlay/planStore.ts` guarda cada plano con la clave `${projectId}|${file.name}` (`keyOf`, `rememberPlan`) y lo recupera por `recallPlan(projectId, name)`.
- **Toda** la ruta de producción casa los planos por nombre: `IFCViewer.tsx:208, 260, 271, 273` (`plan.file.name === planRef.name`, `recallPlan(projectId, planRef.name)`) y el viaje de proyecto nuevo (`journeyState.ts:422, 429, 433`, por `event.name`).
- **Reproducido sin cambiar nada** (`02-DOCS/wiki/sdd/evidence/p1-06c-plan/planstore-name-collision.mts`, sobre `main`): dos planos `Grundriss.pdf` de plantas distintas con bytes distintos → el segundo `rememberPlan` sobrescribe al primero y `recallPlan` devuelve **el segundo para las dos plantas**. Salida: `recalled for BOTH floors: PLAN OBERGESCHOSS`.
- **[I]** No lo introduce P1-06; P1-06b′ lo distingue bien (rutas por SHA-256) y por eso lo deja al descubierto: **restaurar recursos desde un paquete sobre ese almacén reproduciría la pérdida**. Arreglarlo de verdad es un cambio de **producción** (el almacén y el editor); queda fuera de P1-06c y se somete a decisión (D-C1).

### 2.2 El manifiesto de carpeta es estricto **[H]**
`unifc.json` formato 2 admite exactamente `app`, `createdAt`, `format`, `instanceId`, `projectId`; un formato desconocido se clasifica `future-format` y **nunca se escribe encima** (`manifest.ts`). Hoy no existe una operación del controlador que cree una carpeta ya gestionada: se prepara con P1-03 (`prepareProjectFolder`, formato 1) y se migra 1→2 con confirmación y copia (`unifc.json.v1`).

### 2.3 Adopción **[H]**
`assessAdvance` trata una historia escrita por otros (`clientId` ajeno) como `advanced-by-other` (motivo `unseen` si este navegador nunca la vio) y **exige una confirmación explícita ligada al commit observado antes del primer guardado**; el guardado vuelve a comprobar HEAD bajo el cerrojo (`expectedHead`). Los commits importados conservan `instanceId` y `clientId` del origen (P1-06b).

### 2.4 Revinculación **[H]**
`matchRelink` (P1-06b′) acepta un candidato por **nombre idéntico** y archivo no vacío. Un nombre no prueba el contenido. Un recurso pendiente **nunca tuvo bytes ni huella en el paquete**.

### 2.5 La marca de verificación **[H]**
`verifiedBrand.ts` exporta `issue()`. El `WeakSet` es privado pero **cualquier módulo que importe `issue` puede marcar un objeto**; la seguridad real de los bytes es la revalidación en `applyPackage` y la comprobación de SHA-256 en `recreatableFiles`, no que la marca sea inaccesible.

## 3. Decisiones de diseño

### 3.1 Restauración de recursos: no destructiva y con colisiones bloqueadas (ADR-P1-06-03)
**Decisión [R] para P1-06c** (sin cambiar `planStore.ts` ni el editor): la restauración es un **plan puro** más una **aplicación comprobada**:
1. *Plan (puro):* a partir de los recursos incluidos de un paquete verificado (`recreatableFiles`, que vuelve a comprobar el SHA-256) y de una **instantánea de lo que ya hay** en el almacén del navegador para ese proyecto, decide por cada recurso: `write` (no hay nada con esa clave), `unchanged` (hay exactamente esos bytes: idempotente, no se escribe), o **`blocked`** con causa: `name-collision` (dos o más recursos del paquete comparten nombre real con contenido distinto: **no se escribe ninguno de ese nombre**, no se elige por la persona) o `store-has-different-file` (el almacén ya guarda otro archivo con esa clave: **nunca se sobrescribe**).
2. *Aplicación:* solo escribe los `write`, con «poner si no existe» y comprobación de huella al releer; todo lo `blocked` queda **pendiente y visible**, con el paquete intacto (los bytes siguen en él: nada se pierde).
3. *Procedencia:* cada registro escrito lleva campos añadidos (`unifcProvenance`: origen `package`/`relink`, SHA-256, si hubo confirmación) que `recallPlan` ignora (IndexedDB admite campos extra); no se atribuye verificación a lo que no la tuvo.
4. *Implementación:* un módulo **nuevo** en la zona experimental con su propio acceso mínimo a la misma base (`unifc-plans`, almacén `files`, clave `${projectId}|${name}`), sin tocar `planStore.ts`; una **prueba de conformidad** escribe con él y lee con `recallPlan` real (y al revés) para detectar cualquier deriva del esquema.
5. *Pruebas obligatorias (arquitecto):* dos `Grundriss.pdf` de plantas distintas con bytes distintos, recarga, importación repetida, revinculación; y que nada se pierde en silencio.

**Lo que esto NO arregla** es el defecto de §2.1 en el editor: un proyecto con dos planos del mismo nombre sigue mostrando uno solo en producción. La solución completa (D-C1) es la identidad por **referencia IFC estable** (`Identification`, escrita para los planos nuevos desde P1-02; vacía en archivos antiguos): clave nueva `${projectId}|ref|${identification}` con lectura que prueba primero la nueva y cae a la antigua, escritura compatible y sin migración destructiva, y el editor pasando la identificación. Es producción, necesita ADR, copia previa y decisión del propietario; **se propone como entrega separada anterior a P1-07** y no se mezcla con P1-06c.

### 3.2 Revinculación verificada
`matchRelink` pasa a devolver **tres estados**, no dos:
| Estado | Cuándo | Qué hace la interfaz |
|---|---|---|
| `verified` | el recurso tiene huella fiable (SHA-256 del paquete) y el candidato la reproduce | asocia sin pedir nada más |
| `mismatch` | huella fiable y el candidato **no** la reproduce | **rechaza** (no es ese archivo); la persona puede forzar solo con una confirmación aparte que queda anotada |
| `unverifiable` | **no hay huella fiable** (todo recurso pendiente: nunca tuvo bytes) | muestra la incertidumbre («el nombre coincide / no coincide; no hay forma de comprobar que sea el mismo contenido») y **exige confirmación explícita** antes de asociar; no se llama «verificado» jamás |
- Los **incluidos** llegan con huella (verificados al importar); los **pendientes** no: no se les atribuye verificación retrospectiva.
- Asociar un archivo **no escribe el IFC**: página, escala, desplazamiento y la referencia (`referenceId`, `identification`) están en el IFC y no cambian; la procedencia de la asociación (`relink`, confirmado o verificado, SHA-256 del archivo asociado) se guarda en el registro del almacén de planos, no en el IFC.
- Nunca se asocia un archivo a un recurso en `blocked` por colisión sin que la persona elija **explícitamente** a cuál de las referencias corresponde (la referencia, no el nombre).

### 3.3 Importar un paquete completo a una carpeta: flujo y adopción
Solo para `versions` y `project` (con `outsideChain` mostrado como **inventario declarado por la fuente**, no como versiones omitidas cuyos bytes pueda comprobar quien recibe: esas versiones no viajan). Estados y orden:
1. *Elegir carpeta destino* (gesto del usuario; permisos con la política de P1-04e: nunca se pide por sorpresa).
2. *Preparar:* **operación nueva y acotada del controlador** (`createManagedFolder`, experimental): solo sobre una carpeta **vacía** (sin `unifc/` ni archivos ajenos), escribe `unifc/unifc.json` **formato 2** con un `instanceId` propio del destino y el `projectId` del paquete. No hay copia `.v1` porque no hay formato 1 que conservar; cortes probados en cada frontera. Una carpeta con contenido ajeno, de otro proyecto o con manifiesto: **se rechaza sin escribir**.
3. *Importar:* `importPackageBytes` (verifica y aplica en una llamada) sobre el almacén de esa carpeta: requisito de destino vacío ya garantizado por el motor; commits y blobs originales, HEAD el último.
4. *Vincular y abrir:* el controlador abre la carpeta; la historia es de otro escritor → **`advanced-by-other` / `unseen`**. Texto: «esta carpeta contiene una **copia** de un proyecto: su historia es de otra instancia (`<instanceId` abreviado del origen`>`, generación N)». **Hasta que la persona confirma, solo lectura**; confirmar adopta la copia sin reescribir ninguna identidad ni commit; los guardados siguientes llevan el `instanceId` y `clientId` del destino, de modo que **las copias que divergen se detectan como bifurcación**.
5. *Recursos:* si es `project`, se ofrece restaurar (§3.1) y, para lo pendiente, revincular (§3.2).
- **Misma obra frente a copia:** el `projectId` es el mismo; lo distingue el `instanceId` (carpeta) y el `clientId` (navegador). Un paquete importado **nunca** comparte `instanceId` con el destino.
- **Conflictos:** destino no vacío, manifiesto ajeno o de otro proyecto, importación interrumpida (se reanuda solo con la misma cadena: motor de P1-06b), permisos denegados o perdidos a mitad (estado `unknown`/`denied` de P1-04e, sin reintentos silenciosos).

### 3.4 `recovery-partial` en P1-06c: inspección y sesión de lectura (ADR-P1-06-04)
- **Inspección:** `verifyPackage` + descripción (tipo, alcance `chain-to-tip`, `origin` **no verificado**, versiones superiores declaradas por la fuente).
- **Sesión de lectura no persistente:** abrir la versión punta en el editor como un archivo abierto cualquiera (bytes en memoria), con la etiqueta de recuperación parcial visible en todo momento; el botón de **guardar versión en carpeta está deshabilitado** en esa sesión y no se ofrece importar a una carpeta. Lo que la persona haga después con el IFC (descargarlo) es el flujo ordinario de siempre y es **suyo**; el aviso no sobrevive al cierre y por eso **no se permite persistir** hasta la ADR.
- **ADR-P1-06-04 (alternativas, sin implementar):** ver ese documento. **Recomendación:** `unifc.json` **formato 3** con un campo `origin` (el arquitecto prefiere esta vía a un `ORIGIN.json`): los builds actuales lo clasifican `future-format` y **no escriben encima** (fallo seguro), mientras que un archivo nuevo obligaría a cambiar `recover` y no protege frente a versiones antiguas. Requiere ADR aceptada, copia previa y autorización específica; no se hace en P1-06c.

### 3.5 Endurecimiento de la marca de verificación (tarea c.0)
Refactor **aditivo**: el registro de objetos verificados pasa a vivir dentro de `importPackage.ts`; `verifiedBrand.ts` deja de exportar `issue()` (solo se pregunta, no se marca desde fuera); se parte `inventoryResources` en su propio módulo para no crear ciclos; los comentarios dejan de presentar la marca como «no falsificable» (lo es frente a datos externos, no frente a código interno; la garantía es la revalidación) y una prueba comprueba que no hay otra vía de marcado. La interfaz usará `importPackageBytes`.

## 4. Entregas propuestas (cada una con su autorización; una sola autorización de «P1-06c» las cubriría si el propietario así lo decide)
| Entrega | Contenido | Aceptación | Rollback |
|---|---|---|---|
| **P1-06c.0** | Endurecimiento de la marca (§3.5) y textos de `outsideChain` como «declarado por la fuente» | C0 | revert |
| **P1-06c.1** | Módulos puros: plan de restauración con colisiones (§3.1), `matchRelink` de tres estados (§3.2), procedencia de la sesión de lectura (§3.4); acceso experimental al almacén de planos con prueba de conformidad contra `planStore` real | C1–C5 | revert |
| **P1-06c.2** | Controlador: `createManagedFolder`, flujo de importación y exportación sobre `FolderBinding`, adopción `advanced-by-other`, sesión de solo lectura para parciales | C6–C10 | revert |
| **P1-06c.3** | Tarjeta experimental (zona `experimental/`, constante de compilación D5), textos DE/EN/ES, `check-dist` y E20 ampliados | C11–C13 | revert |

## 5. Criterios de aceptación
- **C0** `issue` no es importable desde fuera de `importPackage.ts`; los objetos fabricados siguen sin aplicarse; ningún texto presenta la marca como imposible de forjar.
- **C1 — colisiones:** dos `Grundriss.pdf` de plantas distintas con bytes distintos: plan `blocked: name-collision` para ambos, **cero escrituras**, paquete intacto, lista de pendientes visible; con la misma clave y distinto contenido en el almacén: `store-has-different-file`, nunca sobrescrito; mismo contenido: `unchanged` (idempotente); **recarga** (reabrir el almacén) e **importación repetida** dan el mismo estado.
- **C2 — conformidad:** lo que escribe el módulo nuevo lo lee `recallPlan` real y al revés; el esquema de la base no cambia; `planStore.ts` y `IFCViewer.tsx` **no cambian** (comprobado con el diff).
- **C3 — relink:** `verified`/`mismatch`/`unverifiable` exactos; sin huella nunca `verified`; el IFC no se escribe; página, escala y desplazamiento intactos; la procedencia queda en el registro.
- **C4 — procedencia de la sesión parcial:** etiqueta visible, guardar versión deshabilitado, cero escrituras en carpeta (traza).
- **C5** pruebas de datos sintéticos realistas (nombres con espacios, tildes, `ß`, `Ä`, 240 caracteres, mismo nombre en dos plantas, contenidos repetidos).
- **C6 — carpeta nueva:** `createManagedFolder` solo en carpeta vacía; cortes en cada frontera; manifiesto formato 2 con `instanceId` propio; carpeta con contenido ajeno/otro proyecto/manifiesto: rechazada sin escribir.
- **C7 — adopción:** importar → vincular → `advanced-by-other`/`unseen`; **solo lectura hasta confirmar**; confirmar y guardar produce un commit con la identidad del destino y la historia importada intacta (ids de commit idénticos); dos copias que divergen → bifurcación detectada; ninguna identidad ni commit reescritos.
- **C8** exportación `versions` y `project` desde la carpeta vinculada: rechazada si la cadena no verifica; `outsideChain` mostrado como inventario declarado.
- **C9 — parcial:** `recovery-partial` no se puede importar a carpeta ni guardar versión; sí inspeccionar y abrir en lectura.
- **C10** permisos denegados o perdidos a mitad, reintentos, importación interrumpida y reanudada, cancelar: estados correctos sin escrituras silenciosas.
- **C11** ningún texto dice «completo», «portable» ni «verificado» por encima de lo comprobado: `chain-to-head` se explica, `with-missing-resources` lista lo que falta, `outsideChain` es «declarado por la fuente», la integridad no se llama autenticidad; mismas claves en DE/EN/ES.
- **C12 — producción excluida:** `check-dist` con marcadores nuevos y E20 extendidos; el paquete de producción sigue limpio.
- **C13 — regresiones:** F02/F14 (referencia de P1-05b′), `successive-saves`, `copy-offer`, `retained-notice`, batería de P1-04f, P1-05 y P1-06a/b/b′, `tsc`, `oxlint`, `npm test`, build y `check:dist`; auditoría adversarial independiente de cada entrega.

## 6. Riesgos
| Riesgo | Mitigación |
|---|---|
| La restauración reproduce la pérdida de §2.1 | bloqueo explícito de colisiones y de sobrescritura; el defecto del editor se trata aparte (D-C1) |
| Una confirmación de relink se entiende como verificación | tres estados, texto de incertidumbre y registro de procedencia; sin huella nunca «verificado» |
| Una recuperación parcial acaba pareciendo un proyecto completo | solo sesión de lectura sin persistir; la persistencia exige la ADR-P1-06-04 |
| Escritura en el almacén de planos con esquema que cambie | módulo aparte con prueba de conformidad contra `planStore` real; sin tocar producción |
| Permisos de Chrome sobre asas (TD-F4-01) | los recursos incluidos vienen del paquete, no de asas; lo que no se pueda leer queda pendiente, nunca simulado |
| Alcance que crece hacia producción o hacia la medición | P1-07 y P1-06d siguen fuera; todo detrás de la constante de compilación de D5 |

## 7. Decisiones que necesito
| Id | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-C1** | Defecto de producción §2.1 (planos de igual nombre se pisan en el almacén y el editor los casa por nombre) | (a) dejarlo; (b) entrega de producción aparte «identidad de plano por referencia» con ADR y copia previa, antes de P1-07; (c) meterlo en P1-06c | **(b)**: es producción, no es de P1-06; hasta entonces P1-06c lo bloquea sin pérdidas |
| **D-C2** | Política de restauración en P1-06c | (a) bloquear colisiones y sobrescrituras (§3.1); (b) sobrescribir el último; (c) renombrar | **(a)** (lo único sin pérdida silenciosa) |
| **D-C3** | Marca persistente de recuperación parcial | ver ADR-P1-06-04: 1 solo sesión · 2 registro local · 3 `ORIGIN.json` · 4 `unifc.json` v3 con `origin` | **4**, en una entrega posterior con ADR, copia y autorización; en P1-06c, inspección y lectura no persistente |
| **D-C4** | Operación nueva `createManagedFolder` (carpeta vacía → manifiesto formato 2 sin pasar por formato 1) | (a) sí, acotada y con cortes probados; (b) preparar con formato 1 y migrar con confirmación y copia | **(a)**; (b) obliga al usuario a un paso de migración sin sentido en una carpeta nueva |
| **D-C5** | Relink | tres estados de §3.2 | los tres |
| **D-C6** | Endurecimiento de la marca como c.0 | (a) sí; (b) solo documentar | **(a)** |
| **D-C7** | Cómo autorizar | una autorización «P1-06c» que cubra c.0–c.3 con PR separados, o una por entrega | una sola, con PR separados y auditoría de cada uno |

## 8. Qué necesito para empezar
1. Respuesta a **D-C1 a D-C7** (o «usa tus recomendaciones»).
2. Autorización expresa del propietario. **Este plan no autoriza nada.**
3. Del arquitecto: revisión de las ADR-P1-06-03/04 y del flujo de §3.3.

## 9. Referencias
Adendas v0.3 y v0.4 (§4 C); ADR-P1-06-01/02/03/04; `planStore.ts`; `IFCViewer.tsx:208–273`; `journeyState.ts:422–433`; `folderBinding.ts`, `bindingPolicy.ts`, `manifest.ts`, `folderAccess.ts` (P1-03/P1-04e); `experimental/versions.ts` (P1-04f); `evidence/p1-06c-plan/planstore-name-collision.mts`; spec §5.3, §5.4, §8, M-03, M-05.

---

## Fe de erratas (2026-11-22, al ejecutar P1-06c)
- **§2.2 y D-C4 eran incorrectos.** Dije que el controlador no tenía una operación que cree una carpeta ya gestionada y propuse `createManagedFolder`. **Sí la tiene:** `FolderBinding.choose` crea `unifc/unifc.json` formato 2 con identidad propia sobre una carpeta **sin ninguna señal de uso previo** (ni HEAD, ni commits, ni blobs, ni copias del manifiesto) y la vincula; en cualquier otro caso no escribe y lo explica. Es más estricta que la operación que yo planeaba. P1-06c **no crea ninguna operación nueva de carpeta**: importa con `choose` + `importPackage`. Ver FTD `p1-06c-integracion-experimental.md` (c.2).
- **§7 D-C1 sigue abierta** (colisión de planos del mismo nombre en producción): P1-06c solo la bloquea sin pérdidas; la solución de fondo (clave por referencia IFC estable) sigue siendo una entrega de producción aparte anterior a P1-07.
