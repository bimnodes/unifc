---
title: "P1-06b′ — Proyecto portable con recursos (motor puro) y respuestas A, B y C"
status: shipped
created: 2026-11-22
author: bimnodes
branch: feat/p1-06b2-project-resources
---

# P1-06b′ — Proyecto portable con recursos

## Intent
Tercera entrega de P1-06 (plan v0.2 §4, adenda v0.4). **Autorizada por el propietario el 2026-11-22** ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7078820693)) con las condiciones del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7078806125)): motor puro del paquete `project`, resolver los hallazgos **A** y **B** antes de fusionar y documentar el diseño de **C**. **Sin interfaz, sin `planStore`, sin cambios en producción** (`check:dist` limpio; nada de esto aparece en `dist/`).

## Scope
- **A — versiones válidas fuera de la ascendencia de HEAD** (`exportPackage.ts`, `packageFormat.ts`). La exportación normal empaqueta la cadena verificada hasta HEAD y nada más; ahora lo dice con palabras que no engañan y **lista lo que deja fuera**:
  - manifiesto **v2**: `completeness: "chain-to-head"` (ya no «complete») y `scope: "chain-to-head"` · `outsideChain`: cada commit válido de la carpeta que no está en la cadena (`generation`, `commitId`, `relation`: `above-tip` o `not-in-chain`; tope 256 y `truncated`). `recover` ya los señala (`head.pending`, bifurcaciones). El resultado de la exportación, la verificación y la importación lo devuelven.
  - **Compatibilidad:** el formato 1 (P1-06b) se sigue leyendo; `complete` se normaliza a `chain-to-head` y `outsideChain` queda en **`null` = desconocido** (nunca «no había nada»). Un proyecto en formato 1, o campos de un formato en otro, se rechazan.
  - Se rechaza la exportación normal cuando HEAD no es oficial (como antes); no se rechaza por tener commits fuera de HEAD (un guardado interrumpido los deja rutinariamente): se **informa**.
- **B — frontera de confianza de `VerifiedPackage`** (`importPackage.ts`). `verifyPackage` registra su resultado en un `WeakSet` privado y lo **congela en profundidad**; `applyPackage` **rechaza** (`not-verified`, sin una sola llamada al destino) todo objeto que no salga de ahí; y **revalida antes de la primera escritura** cada commit (hash = id, canónico, proyecto, generación, `parent`) y cada IFC (tamaño y SHA-256) sobre los bytes que tiene **ahora**: mutar los bytes entre `verifyPackage` y `applyPackage` se detecta con el destino intacto. `importPackageBytes(destino, bytes, opciones)` verifica y aplica en una llamada: es lo que debe usar una interfaz.
- **R — paquete `project`** (`resources.ts`, `exportProjectPackage`, `verifyPackage`).
  - Inventario de las referencias del IFC de HEAD (`readProjectFiles` + `readPlanRefs` + `readDocuments`): `referenceId`, `identification`, `name` real (UTF-8), `kind` (`plan`, `attachment`, `linked-model`), `levelName`, `placement`.
  - `ResourceSource` inyectada (`read(request, {maxBytes})`): una fuente que lanza o devuelve basura es `missing: unreadable`; lo mayor que el límite por entrada, `too-large`; lo que no cabe en el presupuesto, `over-budget`; nada se trunca.
  - Rutas del ZIP **generadas**: `resources/<sha256>`; el nombre real solo vive en el manifiesto; contenidos idénticos comparten entrada; el mismo nombre con distinto contenido son dos.
  - `completeness: "complete"` **solo** si todas las referencias de HEAD van incluidas; si no, `with-missing-resources` y la causa de cada una. `historicalReferences: "not-included"` siempre.
  - Al verificar, el **inventario se recalcula** desde el IFC de la punta y debe ser exactamente el del manifiesto (`resources-mismatch`): un manifiesto que omita o invente una referencia, o cambie nombre, nivel, colocación o archivo, se rechaza.
  - `describeProject`, `recreatable` y `matchRelink` (revinculación sin interfaz: un archivo se acepta si su nombre real coincide **exactamente**; si no, pide confirmación con sus razones).
- **C — diseño de la integración de carpetas** (solo documento; no se implementa): adenda v0.4 §4 con el flujo de estados, `advanced-by-other`, «misma obra frente a copia», las cuatro opciones para una marca persistente de recuperación parcial y la condición de no permitir guardar sobre una recuperación parcial mientras no exista.
- Pruebas: `projectPackage.test.ts` (22), más cambios en `package.test.ts` (17) y `zipStored.test.ts` (13). `verifiedBrand.ts` (nuevo, mínimo) guarda qué objetos devolvió `verifyPackage`.

## Non-Goals
P1-06c (interfaz, `planStore`, vínculo de carpeta, marca persistente), P1-06d, P1-07, P2, registro documental (P4), migración del formato físico.

## Verificación
- `tsc -b` 0 · `oxlint` 17 avisos y 0 errores (los de `main`) · `npm test` **1109 pasan, 0 fallan, 0 omitidas, 0 `todo`** (con `UNIFC_REQUIRE_INDEPENDENT_READERS=1`) · `npm run build` + `check:dist` limpios; nada de este motor aparece en `dist/`. **Ningún archivo fuera de `src/projectFolder/storage/` cambia** (`git diff --stat` contra `main`).
- **Regresiones:** toda la batería de P1-05 y P1-04/P1-06a/b dentro de las 1109; F02 sobre el build de producción (`save-bytes.mjs --realistic-handles`) sigue **idéntico a la referencia de P1-05b′** (B-2 `19bb995f…`, B-3 `4f4929ea…`, oráculo en verde): P1-06b′ no cambia ningún byte que produzca el producto.
- **A (prueba no condicional):** HEAD retrocedido con un commit válido de generación 3 (y guardado interrumpido sin HEAD): `recover` lo señala (`head.pending`), la exportación normal **lo lista** en `outsideChain` (`above-tip`) y el paquete dice `chain-to-head`; rama paralela inferior: `recover` la señala como bifurcación y la exportación la lista como `not-in-chain`; bifurcación en la punta: rechazada; la exportación de recuperación también enumera lo que deja fuera. Formato 1 sigue leyéndose con `outsideChain: null` («desconocido»).
- **B (pruebas negativas):** un objeto fabricado (spread, clon estructurado, JSON, `Object.create`) no se aplica y **no llega ni una llamada al destino**; mutar los bytes (IFC de la primera, intermedia o última versión, un commit, o por el array original de entrada) entre `verifyPackage` y `applyPackage` se detecta antes de escribir (destino sin una sola llamada); la estructura está congelada en profundidad (asignar, añadir o quitar lanza `TypeError`); `importPackageBytes` verifica y aplica en una llamada (un paquete alterado no toca el destino; la parcial exige aceptarla).
- **R / N / H:** inventario completo con los lectores del producto y recalculado al verificar (un manifiesto que omite, inventa o cambia una referencia, su nivel, nombre, colocación o archivo se rechaza); nombres con espacios, tildes, `ß`, `Ä`, un nombre de 240 caracteres y el mismo nombre en dos plantas: **ningún nombre real llega a una ruta del ZIP**, viajan como UTF-8 en el manifiesto y los lee Python; contenidos idénticos comparten entrada y contenidos distintos con el mismo nombre no; recursos ausentes con su causa (`no-copy`, `handle-denied`, `too-large`, `over-budget`, `unreadable`) y `completeness` exacto; recursos solo históricos no incluidos y declarado; ida y vuelta y **paquete de proyecto reexportado idéntico byte a byte**; revinculación (`matchRelink`: nombre real exacto o confirmación con razones); mutación aleatoria con semilla fija (1 500 casos) sin lanzar y con lo aceptado idéntico.

## Revisión independiente (antes de fusionar)
Un auditor de solo lectura, con instrucciones de romper el motor, **no consiguió publicar un HEAD sin verificar ni falsificar la marca de `verifyPackage`** (`Object.create`, `Proxy` y spread dan `not-verified`; una segunda aplicación da `destination-not-empty`; dos importaciones concurrentes: una ok y otra `destination-not-empty`; una fuente que muta su búfer tras devolverlo la caza la comprobación final del paquete). Reprodujo **4 defectos**, todos corregidos con su prueba:
1. **(Medio-bajo)** un nombre o identificación de más de 1 024 / 512 caracteres, o un sustituto UTF-16 sin pareja (`\X2\D800\X0\`), hacía fallar toda la exportación del proyecto con una causa engañosa. Ahora los límites del manifiesto son 16 384 caracteres y 4 096 recursos; un sustituto sin pareja se registra como U+FFFD (la misma función recalcula el inventario al verificar, así que exportador y verificador coinciden); y lo que aun así no cabe falla con `too-large` y su causa, nunca con «comprobación interna».
2. **(Bajo-medio)** una `ResourceSource` hostil abortaba la exportación (bytes sobre `SharedArrayBuffer`, getters que lanzan). Ahora la lectura, el juicio y el hash de cada respuesta están dentro de una sola guarda y el recurso queda `missing: unreadable`.
3. **(Bajo-medio)** `recreatable()` entregaba bytes sin comprobar y aceptaba objetos fabricados. Ahora es `recreatableFiles()`, **async**, solo sobre lo que devolvió `verifyPackage` (`verifiedBrand.ts`) y **vuelve a comprobar el SHA-256** de cada archivo (`changed` si cambió); `describeProject` lanza `TypeError` con cualquier otra cosa.
4. **(Bajo)** `outsideChain` solo se validaba de forma. Ahora se comprueba que ningún elemento sea de la propia cadena, que no haya duplicados, que `relation` cuadre con la punta, el orden y que `truncated` implique lista llena; y cuando hay más de 256 se conservan **las más nuevas**.
Además, `revalidate` compara también el objeto commit que recibe `CommitStore.put` con el que dicen los bytes (cinturón y tirantes si algún día dejara de estar congelado). **Residual declarado, no reproducido:** entre `revalidate` y `BlobStore.put` los bytes podrían cambiar por una mutación concurrente; en ese caso el blob escrito (huérfano, nunca referenciado) no se publica: la comprobación de la huella y de los ids antes de HEAD lo impide. No se revisaron las pruebas del auditor más allá de las de este PR.

## Límites declarados
- **No es un archivo histórico documental:** los recursos referenciados solo por versiones anteriores no van (el manifiesto lo dice). Las referencias **no marcadas** (de terceros) no se inventarían; solo se cuentan (`unmarkedDocumentReferences`).
- **Integridad no es autenticidad** (spec §5.4).
- **Memoria:** el paquete se construye y se lee en memoria; el presupuesto por defecto sigue siendo 128 MiB y la medición real es de P1-06d. Los archivos de la `ResourceSource` se mantienen en memoria hasta escribir el ZIP (la comprobación final del paquete recién construido detecta que una fuente los haya cambiado).
- Un `Uint8Array` no se puede congelar: la garantía de B es la **revalidación**, no la inmutabilidad.
- La etiqueta de recuperación parcial sigue sin quedar en la carpeta (C: diseño, no implementación).

## Reversión
Revert del PR: motor aditivo en `src/projectFolder/storage/`; ningún módulo de producción lo importa.
