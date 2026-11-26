# ADR-P1-06-04 — Procedencia persistente de una recuperación parcial

Estado: **propuesta de alternativas** (decisión D-C3 del propietario y revisión del arquitecto). **No implementa nada y no autoriza ninguna migración ni archivo físico nuevo.** Relacionada con: ADR-P1-06-01/02; adenda v0.4 §4; plan P1-06c v0.1 §3.4; revisión del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079055887)).

## Problema
Un paquete `recovery-partial` (P1-06b) lleva una cadena verificada hasta una punta elegida y declara que lo anterior HEAD del origen no está verificado. Al importarlo, el almacén recibe commits y HEAD **como los de cualquier proyecto**: nada en la carpeta dice que viene de una recuperación parcial. Si se permitiera guardar y reabrir, **parecería un proyecto completo normal**. El aviso debe sobrevivir al cierre y a un reinicio, y debe ser comprobable.

## Hechos [H]
- El manifiesto de carpeta `unifc.json` formato 2 es **estricto** (`app`, `createdAt`, `format`, `instanceId`, `projectId`); un formato desconocido se clasifica `future-format` y **nunca se escribe encima** (`manifest.ts`, `folderBinding.ts`).
- `recover` informa como «entrada inesperada» todo archivo fuera de su disposición; `RESERVED_NAMES` en `folderAccess.ts` protege los nombres propios del almacén.
- Los commits son inmutables y canónicos: no pueden llevar la marca.
- Migrar el manifiesto tiene un patrón aprobado (P1-04e): detectar, mostrar qué cambia, confirmar, copia verificada del original, escribir, releer, recuperación documentada, idempotente.

## Alternativas
| Id | Qué es | Persiste | Viaja con la carpeta | Qué hace un build **actual** con ella | Coste y riesgo |
|---|---|---|---|---|---|
| **P1** | solo el resultado de la importación y la sesión | no | no | la trata como un proyecto normal | **insuficiente** (es lo que hay hoy) |
| **P2** | marca en el registro local del navegador (`unifc-folder-bindings`) | sí, en ese navegador | no | la ve normal | otro navegador u otra persona no la ven; se pierde con los datos del sitio |
| **P3** | archivo nuevo `unifc/ORIGIN.json` (canónico: tipo, huella del paquete, HEAD de origen no verificado, `unverifiedAbove`) | sí | sí | **lo ignora** (como entrada inesperada para `recover`) y **permite guardar** | cambio físico: ADR, copia, autorización, y `recover`/`repair`/`RESERVED_NAMES` deben conocerlo; **no protege frente a builds antiguos** |
| **P4** | **`unifc.json` formato 3** con campo `origin` (mismo archivo de identidad) | sí | sí | lo clasifica **`future-format`: solo lectura, nunca escribe encima** (fallo seguro) | migración del manifiesto (patrón P1-04e) y ADR; el controlador y `recover` deben entender el 3; una carpeta nueva importada de recuperación parcial **nace** en formato 3 (no hay migración); las carpetas formato 2 existentes **no se tocan** |

## Decisión propuesta
**P4**, en una entrega **posterior** a P1-06c, con ADR de implementación aceptada, copia previa y **autorización específica** (toca el contrato aprobado del manifiesto). Razones: es el archivo de identidad que ya existe (el arquitecto prefiere esta vía a un `ORIGIN.json` que obligaría a cambiar los escáneres); persiste y viaja con la carpeta; **degrada a solo lectura en los builds actuales**, que es exactamente lo que se quiere para una recuperación parcial; no añade archivos al almacén.

Contenido propuesto de `origin` (sin reloj: `createdAt` ya existe en el manifiesto): `{ kind: "recovery-partial", packageSha256, tip: {generation, commitId}, headGeneration|null, headCommit|null, unverifiedAbove }`. Ninguna afirmación de autenticidad.

## Mientras no exista
En P1-06c una recuperación parcial **solo se inspecciona y se abre en una sesión de lectura no persistente**; no se importa a carpeta ni se guarda versión (condición del arquitecto). El aviso no sobrevive al cierre y por eso no se permite persistir.

## Pruebas exigidas para la entrega que lo implemente
Carpeta nueva importada de recuperación parcial → manifiesto formato 3 con `origin`; un build de formato 2 la abre en solo lectura y no escribe; reabrir tras reiniciar muestra la etiqueta; ningún commit ni identidad reescritos; carpetas formato 2 intactas; cortes en cada frontera; copia del manifiesto previo cuando proceda.


---

## Adenda 2026-11-22 — criterio del arquitecto: preferencia P4 y posibilidad de aplazarla

Origen: dictamen del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079548454)). Esta adenda es **documental**: es una preferencia de arquitectura, **no** una aprobación del cambio físico ni una autorización de implementación.

### B1. Criterio: `unifc.json` formato 3 con `origin` canónico (P4), no un archivo nuevo
El arquitecto prefiere **P4** sobre un `ORIGIN.json` (P3) por una razón de seguridad: los lectores existentes de formato 2 tratan un formato desconocido como `future-format`, es decir, **abren en solo lectura y nunca escriben**. Un archivo nuevo junto al almacén sería ignorado por esos lectores, que seguirían permitiendo guardar sobre una recuperación parcial. Con P4 el fallo es seguro por construcción.

Condiciones del criterio:
1. **Formato 2 se conserva en los proyectos normales.** El formato 3 aparece solo en carpetas creadas por importar una recuperación parcial (nacen en 3; no hay migración de carpetas existentes).
2. **La marca sobrevive** al cierre, al reinicio y a la copia de la carpeta (viaja en el archivo de identidad).
3. **Integridad ≠ autenticidad:** el texto de la marca lo dice; `origin` no afirma procedencia fiable de nadie.
4. Contenido propuesto sin cambios (`kind: "recovery-partial"`, `packageSha256`, `tip`, `headGeneration|null`, `headCommit|null`, `unverifiedAbove`).
5. **Requiere**, antes de cualquier código: ADR final de implementación, autorización **específica** del propietario (toca el contrato aprobado del manifiesto), copia previa verificada cuando proceda, y pruebas de **fallos por corte** y de **lectores antiguos** (un build de formato 2 abre la carpeta en solo lectura y no escribe, comprobado con un binario real de formato 2, no con un doble).

### B2. Se puede aplazar P4 si la importación parcial sigue bloqueada
El arquitecto precisa que **P4 no es imprescindible para P1-07** mientras `recovery-partial` permanezca **estrictamente bloqueada a inspección y solo lectura**. Lo imprescindible es una invariante, no un formato:

> **Invariante I-04:** ninguna interfaz ni API habilita importar a una carpeta, guardar versión ni escribir cualquier recurso derivado de un paquete `recovery-partial` mientras no exista una marca persistente de procedencia que sobreviva al cierre.

Hoy la invariante se cumple en dos sitios independientes (la política `partialPolicy` consultada por la interfaz y el rechazo propio del controlador `importPackage`, con prueba de que no se escribe). Para poder **aplazar** P4 sin riesgo se exige que, en P1-07 y fases siguientes:
- La invariante I-04 tenga **prueba automática permanente** (en `npm test`) que falle si alguna ruta de la interfaz o del controlador permite escribir desde un `recovery-partial`.
- La interfaz de P1-07 **no añada** ningún botón de importar para parciales; la sesión de lectura sigue siendo no persistente y lo dice.
- Un cambio que relaje I-04 sin P4 aceptada se trata como defecto bloqueante de revisión.
- P1-06d verifica I-04 en un escenario real (V-05 del plan documental).

### B3. Recomendación de calendario
1. **Aplazar** la implementación de P4 mientras la importación parcial siga bloqueada: aporta más riesgo (cambio del contrato del manifiesto) que valor para P1.
2. Preparar la ADR final de implementación de P4 (revisada) **sin implementarla** salvo permiso expreso, y volver a decidir cuando exista una necesidad real de persistir una recuperación parcial (p. ej. un caso del propietario).
3. Hasta entonces, el valor de la recuperación parcial es: exportar lo recuperable con su declaración de lo no verificado, y **leerlo** en una sesión no persistente.

### Estado tras la adenda
| Tema | Estado |
|---|---|
| P1, P2, P3 | descartadas (insuficiente / local / no protege frente a builds antiguos) |
| **P4** | **preferencia del arquitecto**; implementación **aplazable**, no autorizada |
| Invariante I-04 (parcial solo lectura, sin escritura) | **vigente y exigible**; prueba permanente a mantener |
| Decisión D-C3 del propietario | pendiente: aplazar P4 (recomendado) o autorizar su ADR de implementación |

## Adenda del 26-11-2026 · Decisión del propietario

El propietario decide **aplazar D-C3/P4** para el cierre administrativo de P1-06 como entrega experimental de alcance limitado. Se mantiene **I-04** y su regresión permanente en interfaz y controlador. `recovery-partial` sigue limitado a inspección en una sesión no persistente. Cualquier ruta de escritura desde un parcial sigue siendo bloqueante.

La necesidad futura de persistir un parcial requiere revisar esta ADR y obtener autorización específica para cambiar el contrato. El aplazamiento conserva la obligación de tratar defectos de integridad y mantiene **P1-07 en NO-GO**. [Cierre administrativo y decisión](../UniFC_Cierre_P1-06_y_Preparacion_P2.md)
