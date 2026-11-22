# UniFC · P1-06 — Plan técnico v0.1 (reapertura verificada y exportación portable)

Estado: **propuesta para decisión del propietario y revisión del arquitecto. Este documento no autoriza ninguna entrega.** Base: `main` @ `f958819` (P1-05a–d y P1-05b′ fusionados). Programa: issue #100. Spec: `../p0-unifc/UniFC_Spec_Maestra_v0.1_APROBADA.md` (en adelante **spec**). Informe P0: `../p0-unifc/UniFC_P0_Informe_Ejecucion_v0.2.md`. Plan de almacenamiento: `../p1-04/UniFC_P1-04_Plan_Tecnico_v0.1.md`.

Convención: **[H]** hecho verificado en el repositorio o en la spec (con referencia) · **[I]** inferencia mía · **[R]** recomendación nueva, no requisito original.

## 1. Qué es P1-06 y de dónde sale

**Requisito original [H]:** informe P0 §8, fila «P1-06 — Reapertura con verificación de integridad y exportación portable. Aceptación: proyecto movible y recuperable; errores explicados. Rollback: revert». Sale de la spec §5.3 («en apertura, escanear… verificar checksums: recuperar el estado confirmado anterior, reintentar o poner en cuarentena con mensaje claro»; «proponer exportación/importación… con límites explícitos» donde no hay carpeta), §5.4 (integridad ≠ recuperación ≠ autenticidad), §8.2 (`ProjectRepository … exportPortable / importPortable`), M-01 (backup recuperable con huella) y los criterios **AC-01** y **AC-04**.

**Qué quiere decir en la práctica [I]:** dos capacidades que hoy no existen:
1. **Reabrir lo guardado, comprobado.** Hoy el almacén de versiones sabe *escribir* con garantías y *diagnosticar* una carpeta, pero **ninguna parte de la aplicación abre un proyecto desde la carpeta**: «Abrir» sigue leyendo un `.ifc` suelto. P1-06 es abrir desde la carpeta (la última versión, o una anterior) verificando huellas y explicando cualquier problema.
2. **Mover el proyecto.** Un paquete que se pueda copiar, enviar o guardar, y volver a abrir en otro equipo o navegador, comprobado al entrar.

**Fuera de P1-06 [H]:** interfaz más allá de lo mínimo y la decisión de activar en producción (P1-07, informe P0 §8); exportación IFC **oficial** para terceros con allowlist (P5, spec §7: el paquete de P1-06 es el maestro **privado**, no una publicación); eventos e historial de dominio (P3); registro documental, relink de planos y archivos externos (P4, spec M-03); recolección de basura de blobs; Hub y sincronización.

## 2. Qué hay hoy (verificado)

| Pieza | Estado |
|---|---|
| Almacén de blobs, commits con cadena de padres, HEAD con dos huecos alternos (`HEAD.a/b.json`), commit con blob verificado | Hecho y probado (P1-04a–c). `versionStore.readHead({projectId, verifyBlob})` devuelve `official / none / unknown` con el motivo. |
| `recover()` solo lectura (modo `head` y modo `chain`) | Hecho (P1-04d-1). El informe ya trae `versions` (más antigua primero), `recoverable` (versiones con cadena verificada hasta el origen), `candidate`, `forks`, `foreignProjects`, `repairBlockers`, `orphans`, `findings`. **No escribe nunca** (invariante I4). |
| `repair(plan)` con confirmación y copia previa | Hecho (P1-04d-2). Fuera de P1-06 salvo para usarlo desde la interfaz si se decide (§6, D-6). |
| Vínculo carpeta↔proyecto, copias del mismo proyecto (`instanceId`), migración del manifiesto, controlador | Hecho (P1-04e). Reglas de §4.6 del plan P1-04: una copia de carpeta **no se adopta en silencio**. |
| Tarjeta «Guardar versión» | **Experimental y solo en desarrollo** (D5 de P1-04: constante de compilación, fuera del paquete de producción; `check-dist` lo vigila; E20 impide importarlo desde la interfaz de producción). |
| Abrir/listar/restaurar una versión | **No existe** (declarado fuera de alcance en P1-04f §2: «son alcance de P1-06 y P1-07»). |
| Exportar/importar paquete | **No existe.** No hay librería zip en las dependencias (`package.json`). |
| Carpeta de producción (P1-03) | `unifc/` con `unifc.json` formato 1 y guardado del IFC sin versiones. No cambia. |

**Dos hechos que condicionan el diseño:**
- **[H] El formato físico actual no es el de la spec §8.1.** Hoy: `unifc/` con `unifc.json`, `commits/`, `blobs/`, `HEAD.a.json`, `HEAD.b.json`. La spec propone `Proyecto.ifc` + `.unifc/` con `manifest.json`, `transactions/`, `objects/sha256/`, etc. **[I]** El paquete portable debe ser autodescriptivo y no depender del diseño físico interno; migrar el diseño físico a §8.1 **no** es P1-06 y se pregunta en D-6.
- **[H] TD-F4-01:** en Chrome real, recuperar el permiso sobre un handle persistido puede no responder; la salida segura es elegir de nuevo la carpeta. **[I]** Reabrir *desde un paquete* no depende de handles persistidos, lo que hace al paquete la vía de reapertura más fiable entre navegadores y reinicios.

## 3. Diseño propuesto

### 3.1 Reapertura verificada (solo lectura)
Una función `openVerified(storage, projectId)` que **no escribe nada** (se comprueba con un adaptador espía) y devuelve uno de:
- **Abierto:** los bytes IFC de HEAD, con su huella SHA-256 releída del disco y comparada con la del commit, y la lista de versiones anteriores (generación, fecha, tamaño, huella, si su cadena está verificada).
- **Abierto con aviso:** HEAD no verifica pero existe una versión anterior con cadena verificada: se **ofrece** (nunca se elige sola) abrirla, diciendo qué falló y qué versiones más recientes quedan sin verificar.
- **No se puede abrir, con causa explicada:** carpeta de otro proyecto, formato de un futuro, blob ausente o corrupto, cadena rota, bifurcación (varias ramas) o diagnóstico incompleto. Cada causa tiene un texto DE/EN/ES que dice **qué se comprobó, qué se encontró y qué puede hacer la persona**, sin afirmar más de lo que se verificó (spec §5.4: integridad, no autenticidad).
- Abrir cualquier versión anterior es abrirla **como una sesión nueva**; **restaurar** es guardar esa sesión como **una versión nueva** (D-2). La historia nunca se reescribe ni HEAD retrocede.

### 3.2 Paquete portable
Un único archivo `<proyecto>.unifc.zip` (D-1) con:
- `unifc-package.json`: formato, versión de UniFC, `projectId`, fecha, lista de entradas con tamaño y SHA-256, huella del conjunto, y un campo explícito `externalFiles: "not-included"`.
- Las versiones del proyecto tal como están en el almacén (commits + blobs de la cadena verificada) y la ruta de lectura para reconstruir HEAD.
- Nada fuera del almacén: **no** incluye planos ni archivos externos (D-4).

`exportPackage(storage, projectId)` verifica la cadena **antes** de empaquetar (modo `chain`) y **después** relee el paquete construido y lo compara con el original. `importPackage(bytes)` verifica manifiesto, tamaños, huellas, rutas (sin `..`, rutas absolutas ni duplicados), límites y que el proyecto sea coherente, y **solo entonces** deja escribir en una carpeta que la persona elija y que debe estar **vacía**; la carpeta resultante es una **copia del mismo proyecto** y entra por las reglas ya existentes de `instanceId` (confirmación explícita para adoptarla; las copias que divergen se detectan como bifurcación, no se mezclan).
- Un navegador sin selector de carpetas (Firefox, Safari) puede **descargar** el paquete y **abrirlo** en memoria sin escribirlo en ninguna carpeta (spec §5.3).
- El paquete **es el maestro privado**: la interfaz lo dice al exportarlo y no lo presenta como entrega a terceros (spec §7).

### 3.3 Qué no se promete
Antimanipulación (un paquete alterado *y* re-huellado por quien controla el archivo no se detecta: spec §5.4); recuperación de lo que nunca se guardó; durabilidad física (P0: no hay `fsync`); concurrencia entre navegadores.

## 4. Entregas (PR pequeños, cada uno desde `main`, con su FTD, y cada uno con su autorización)

| Entrega | Contenido | Aceptación (verificable) | Rollback |
|---|---|---|---|
| **P1-06a** | `openVerified` + lista de versiones sobre el almacén simulado (`simFs`), sin interfaz | A1–A5 de §5 | revert |
| **P1-06b** | Formato del paquete + `exportPackage` / `importPackage` puros (bytes↔archivos), escritor y lector ZIP mínimos sin dependencias nuevas, sin interfaz | B1–B6 | revert |
| **P1-06c** | Integración **experimental** en la tarjeta de carpeta: «Abrir versión», «Verificar proyecto», «Exportar paquete», «Importar paquete», textos DE/EN/ES, aislada de producción como P1-04f (E20, `check-dist`) | C1–C4 | revert |
| **P1-06d** | E2E (Chromium, Firefox y WebKit donde el selector exista o se simule), cortes simulados, sesión manual real, evidencia y FTD de cierre | D1–D3 | revert |

**[R]** a–d en ese orden: a y b son motor puro verificable sin navegador; c es la única que toca interfaz y sigue detrás de la constante de compilación; la **activación en producción es de P1-07** y requiere decisión expresa del propietario.

## 5. Criterios de aceptación

**P1-06a — reapertura**
- **A1** Con una carpeta sana, `openVerified` devuelve los bytes del último commit y su huella coincide con la guardada; **cero escrituras** (adaptador espía).
- **A2** Cortes simulados en cada paso del guardado (blob, commit, HEAD): el resultado es el último commit completo o el anterior, nunca uno a medias (I1) — **AC-04**.
- **A3** Blob ausente, blob corrupto, commit corrupto, cadena rota, formato futuro, proyecto ajeno y bifurcación: cada uno da su causa, nunca «abierto», y nunca elige una versión por la persona.
- **A4** Lista de versiones: orden, huellas y estado de cadena exactos frente a `recover`.
- **A5** Abrir una versión anterior no cambia HEAD ni ningún archivo.

**P1-06b — paquete**
- **B1** Ida y vuelta: exportar → importar → los bytes de **cada** versión son idénticos a los originales (comparación byte a byte y por huella).
- **B2** Importar dos veces el mismo paquete a carpetas distintas da estados equivalentes (idempotencia, **AC-03** en espíritu).
- **B3** Paquete alterado (una entrada, el manifiesto, truncado, entrada duplicada, entrada de más), rutas peligrosas (`../`, absolutas, nombres reservados de Windows), tamaño declarado distinto del real, y límites excedidos: **rechazados sin escribir nada**, con su causa.
- **B4** Exportar con la cadena rota **no** produce un paquete «válido»: se rechaza o se marca explícitamente (D-3).
- **B5** El paquete **no** contiene nada fuera del almacén (inventario negativo) y declara `externalFiles`.
- **B6** El escritor ZIP produce archivos que abre un lector independiente (Python `zipfile` y el lector propio) y rechaza los que no cumplen el formato.

**P1-06c/d — integración**
- **C1** Producción no contiene nada de esto (`check-dist` ampliado con marcadores nuevos; E20 se mantiene).
- **C2** Ningún texto afirma «guardado», «verificado» o «portable» por encima de lo comprobado (mismo control que `saveIntegration.test.ts`).
- **C3** Los flujos actuales (Abrir, Guardar, Guardar como, Descargar, copia previa de P1-05c) no cambian: F02, `successive-saves`, `copy-offer`, `retained-notice` siguen en verde.
- **C4** Textos DE/EN/ES con las mismas claves.
- **D1** Recorrido real: guardar tres versiones → exportar → importar en otra carpeta → abrir la versión 2 → guardar como versión nueva → HEAD avanza y la historia se conserva.
- **D2** Sesión manual real (Chrome y Edge en Windows; Safari si hay equipo) con la plantilla de P1-04f-4.
- **D3** Medición con ficheros sintéticos de tamaño creciente (hash, memoria y zip en memoria) y límite provisional del paquete.

## 6. Decisiones que necesito del propietario (con mi recomendación)

| Id | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-1** | Forma del paquete | (a) un único `.unifc.zip`; (b) solo copia de carpeta a otra carpeta; (c) ambas | **(a)**: funciona en todos los navegadores (descarga), se puede enviar y se verifica entero. La copia de carpeta ya la permite el explorador de archivos. Coste: escritor y lector ZIP propios (~200 líneas, sin dependencias nuevas). |
| **D-2** | Qué es «restaurar» | (a) abrir la versión como sesión nueva y guardarla como versión **nueva**; (b) mover HEAD atrás | **(a)**: es la regla de la spec («reversión = evento compensatorio, no reescritura del pasado») y la de I3 de P1-04. |
| **D-3** | Exportar con la cadena dañada | (a) negarse; (b) exportar solo las versiones verificadas, diciendo cuáles; (c) exportar todo marcado como no verificado | **(b)** con aviso claro; nunca (c). |
| **D-4** | Qué entra en el paquete | (a) solo el almacén de versiones; (b) también planos y archivos externos | **(a)** en v1: los planos viven en IndexedDB o en archivos del usuario (spec M-03); incluirlos mezcla P1-06 con P4. El manifiesto lo declara. |
| **D-5** | Cuándo se verifica | (a) siempre al abrir, cadena completa; (b) al abrir solo HEAD y cadena completa bajo demanda («Verificar proyecto») | **(b)**: rápido por defecto; la verificación completa es explícita y cabe una barra de progreso. |
| **D-6** | Formato físico (spec §8.1 frente al actual) | (a) el paquete es autodescriptivo y la migración a `.unifc/` se decide en otra fase con su ADR; (b) migrar ahora | **(a)**. Migrar el formato físico es una decisión de arquitectura aparte y reabriría P1-04. Necesita criterio del arquitecto. |
| **D-7** | Alcance de la activación | (a) P1-06 queda experimental y solo en desarrollo; P1-07 decide producción; (b) activar ya | **(a)**, como D5 de P1-04. |

**Decisión abierta que afecta a todo el programa, sin resolver (S0):** la constitución (código abierto, sin servidor) frente a la spec (uso interno, Hub). No bloquea P1-06 porque este trabajo es local y sin servidor en ambos casos. Registrada en `../decisions.md`.

## 7. Riesgos

| Riesgo | Mitigación |
|---|---|
| El paquete se construye en memoria: un proyecto con muchas versiones grandes agota la memoria | límite provisional configurable medido en D3 (como D2 de P1-04); rechazo explicado, nunca truncar |
| Un lector ZIP propio es superficie de ataque (rutas, bombas de descompresión) | v1 **sin compresión** (solo `stored`): no hay descompresión que explotar; límites de entradas y de tamaño; rutas normalizadas y rechazo de las peligrosas; pruebas negativas B3 |
| Confundir el paquete con una entrega a terceros (contiene versiones y datos internos) | texto explícito en DE/EN/ES al exportar; nombre `.unifc.zip`; no se llama «exportación IFC» |
| El mensaje «verificado» se entiende como autenticidad | los textos dicen «las huellas coinciden» y la spec §5.4 se reproduce en el FTD; prueba C2 |
| Reapertura desde carpeta depende de permisos de Chrome (TD-F4-01) | el paquete no depende de handles; la ruta por carpeta conserva la salida segura de P1-04e |
| Dos copias del mismo proyecto divergen | ya cubierto: `instanceId` + bifurcación; B1/D1 lo ejercitan al importar |
| Alcance que crece hacia la interfaz | la interfaz queda en P1-06c experimental y mínima; todo lo demás es P1-07 |

## 8. Pruebas exigidas (resumen)
Unitarias sobre `simFs` con cortes en cada paso, corrupción de cada tipo de archivo, y adaptador espía de escrituras; round trip del paquete con comparación byte a byte; pruebas negativas del formato; `check-dist` y E20 ampliados; E2E con carpeta simulada (OPFS) y flujo completo D1; regresión F02/F14, `successive-saves`, `copy-offer`, `retained-notice`; `tsc`, `oxlint`, `npm test`, `npm run build` + `check:dist`.

## 9. Qué necesito para empezar
1. Respuesta a **D-1 a D-7** (o «usa tus recomendaciones»).
2. Autorización de **P1-06a** como primera entrega (motor de solo lectura, sin interfaz, sin cambio en ningún archivo de producción) y, tras revisarla, de b, c y d. Este plan **no** autoriza ninguna.
3. Opcional: criterio del arquitecto sobre D-6 y sobre el límite del paquete antes de P1-06b.

## 10. Referencias
Spec §5.3, §5.4, §7, §8, M-01, M-03, M-05, §15 (AC-01…AC-04) · informe P0 §8 (P1-06), §9 · P1-04 plan §4.1–4.9 y §8 · P1-04f §2 · `src/projectFolder/storage/{versionStore,recover,repair,commitStore,blobStore}.ts` · `src/projectFolder/binding/folderBinding.ts` · `evidence/p1-04f-4/CIERRE-Y-DEUDA-TECNICA.md` (TD-F4-01/02/03).
