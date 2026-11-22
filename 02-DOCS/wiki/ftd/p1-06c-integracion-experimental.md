---
title: "P1-06c — Integración experimental de paquetes, restauración de recursos y adopción de carpetas importadas"
status: in-progress
created: 2026-11-22
author: bimnodes
branch: feat/p1-06c0-mark-hardening (c.0, PR #118) · feat/p1-06c1-pure-modules (c.1) · siguientes entregas en su propia rama
---

# P1-06c — Integración experimental

## Intent
Cuarta entrega de P1-06 (plan `p1-06/UniFC_P1-06c_Plan_Tecnico_v0.1.md`, ADR-P1-06-03 y ADR-P1-06-04). **Autorizada por el propietario el 2026-11-22** ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079071180)) con las condiciones del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079055887)). Se entrega en cuatro PR separados (c.0 a c.3), cada uno con su auditoría. **Todo queda en la zona experimental, fuera del paquete de producción** (`check:dist`).

## c.0 — Endurecimiento de la marca de verificación
- `verifiedBrand.ts` **desaparece**: el registro de objetos verificados vive solo dentro de `importPackage.ts` (`WeakSet` privado; solo se puede **preguntar** con `isVerifiedPackage`, no marcar desde fuera). Se rompe el ciclo entre módulos moviendo el inventario y los tipos de la fuente a `resourceInventory.ts` (`resources.ts` los reexporta).
- El lenguaje deja de presentar la marca como «no falsificable»: protege frente a **datos** y errores honestos, no frente a código que corre en la misma página; la defensa definitiva es la revalidación de `applyPackage` (commits e IFC sobre los bytes actuales, antes de escribir) y el nuevo cálculo de SHA-256 de `recreatableFiles`. El comentario de `outsideChain` pasa a decir que es un inventario **declarado por la fuente** cuyos bytes no viajan.
- Pruebas (`verifiedMark.test.ts`, 3): ningún módulo exporta una forma de marcar; el registro está solo en `importPackage.ts`; el lenguaje no promete lo que no se puede; copias, spreads, clones, herencia y proxies de un paquete verificado no están verificados.
- Verificación: `tsc` 0 · `oxlint` 17 avisos / 0 errores (los de `main`) · `npm test` verde con los lectores independientes exigidos · build y `check:dist` limpios. Sin cambios de comportamiento (refactor aditivo).

## c.1 — Módulos puros y acceso experimental al almacén de planos
**Todo en la zona experimental; `planStore.ts`, `IFCViewer.tsx` y `projectSetup/` no cambian** (`git diff --stat` contra `main`: vacío). Nada de esto está conectado a la interfaz todavía (c.3).
- `restorePlan.ts` (puro): decide, **antes de escribir**, qué haría restaurar los archivos de un paquete verificado en el almacén de planos: `write`, `unchanged`, `blocked` (`name-collision`, `store-has-different-file`, `store-content-unknown`) o `no-store` (adjuntos: el navegador no los guarda). Dos o más archivos con el mismo nombre y distinto contenido: **no se escribe ninguno** salvo una **elección expresa** de la persona (y aun así solo uno, y los demás siguen bloqueados). El mismo contenido para varias referencias se guarda una vez y las demás **comparten el destino de la primera**.
- `planStoreAccess.ts`: acceso mínimo a la **misma** base que usa el producto (`unifc-plans`, v1, `files`, claves `proyecto|nombre` y `proyecto|linked-model|nombre`) sin tocar `planStore.ts`: `putIfAbsent` es **una sola transacción** (leer la clave y escribir solo si no había nada), nunca sobrescribe; los registros llevan el campo extra `unifcProvenance` que el producto ignora; la instantánea lee solo el rango de claves del proyecto; las conexiones se cierran siempre; un identificador de proyecto con «|» se rechaza. **Prueba de conformidad contra el `planStore` real**: lo que escribe el acceso lo lee `recallPlan`/`recallLinked` y al revés.
- `restoreApply.ts`: solo los `write` tocan el almacén, con «poner si no existe» y relectura del SHA-256; si la primera referencia de un nombre falla, se bloquea o se aborta, **sus seguidoras comparten ese resultado** (nunca «unchanged» sin estarlo); nunca se borra nada.
- `relink.ts`: veredicto de **tres estados** — `verified` (huella fiable reproducida), `mismatch` (huella fiable no reproducida: no se asocia, ni con confirmación), `unverifiable` (sin huella: todo recurso pendiente; exige confirmación y **nunca** se llama verificado). El nombre no acredita el contenido; el veredicto se **recalcula** sobre los bytes recibidos (uno hecho para otros bytes no se acepta); no escribe el IFC; el archivo se guarda con el nombre que busca el editor (el de la **referencia**) y la procedencia (origen, verificación, hash, nombre original) en el registro; un nombre **compartido por varias referencias** exige elegirlo expresamente (`name-shared`); un archivo vacío solo se acepta si reproduce la huella de un recurso vacío.
- `partialPolicy.ts`: la política en **un solo sitio** (lista permitida: solo `versions` y `project` pueden entrar en una carpeta; la recuperación parcial y cualquier cosa desconocida son de solo lectura) y `inspect`, que no dice más que el manifiesto (`declaredOutside` es `null` en formato 1: desconocido, no cero).
- `browserResources.ts`: la `ResourceSource` del navegador sobre `planStore`: un nombre **compartido por varias referencias** (planos o modelo enlazado) responde `missing: name-collision` para **todas** (el almacén guarda un archivo por nombre y no sabe de cuál es), los adjuntos `no-copy`, un archivo mayor que el límite no se carga, un asa denegada es `handle-denied`.
- Motor: nuevo motivo `name-collision` (aditivo; no hay paquetes fuera de las pruebas, así que ningún lector desplegado lo rechaza); la fuente recibe como tercer argumento el inventario (una **copia congelada**, no el array que recorre el bucle); `matchRelink` desaparece (lo sustituye `relink.ts`).
- `check-dist`: marcadores nuevos. Una auditoría mostró que los nombres de funciones **no sobreviven al minificador** y no protegían nada; se sustituyeron por **literales** que sí sobreviven (`content-hashes-only-not-authenticity`, `head-references-only`, `store-has-different-file`, `store-content-unknown`, `name-collision`, `unifcProvenance`, `partial-read-only`, `unifc-package`), comprobado que ningún archivo de producción los contiene. El control positivo con una compilación experimental que importe el motor llega con c.3.
- Pruebas (`restoreAndRelink.test.ts`, 16): colisión de dos `Grundriss.pdf` de plantas distintas con bytes distintos (nada escrito, almacén intacto, paquete íntegro), elección expresa, recarga e importación repetida, almacén con otro archivo, carrera entre plan y escritura, registro con asa y copia vacía, mismo contenido, tres veredictos, nombre compartido, fuente del navegador (asa, lectura que falla, enorme), política y los casos de la revisión.

### Verificación c.1
`tsc` 0 · `oxlint` 17 avisos / 0 errores (los de `main`) · `npm test` **1128 pasan, 0 fallan, 0 omitidas** (con `UNIFC_REQUIRE_INDEPENDENT_READERS=1`; incluye las compilaciones reales de F15) · build y `check:dist` limpios (26 marcadores).

### Revisión independiente de c.1
Un auditor de solo lectura **no encontró ninguna vía de sobrescritura, de pérdida silenciosa ni de veredicto falsificado** (`putIfAbsent` es atómico: el `put` ocurre dentro del `get`, la transacción sigue viva). Reprodujo 1 defecto alto, 2 medios y varios menores, **todos corregidos con su prueba**:
1. **(Alto)** una referencia duplicada figuraba como `unchanged` aunque la primera escritura hubiera fallado, se hubiera bloqueado o abortado → ahora comparte el resultado real de la primera.
2. **(Medio)** `policyOf` fallaba abierto con valores desconocidos o mal escritos (`'Recovery-Partial'`, `undefined`…) → ahora es una lista permitida.
3. **(Medio)** `applyRelink` no veía los nombres compartidos y atribuía en silencio el archivo a una planta hermana → `name-shared`: hay que elegirlo expresamente y la procedencia anota con qué referencias comparte el nombre.
4. **(Bajo-medio)** los marcadores de `check-dist` por identificador no protegían nada → literales.
5. **(Bajo-medio)** la instantánea cargaba todo el almacén → rango de claves.
6. **(Bajo)** conexiones sin cerrar en errores; identificadores con «|»; la fuente podía mutar el inventario que recorre el bucle; modelo enlazado duplicado; archivo vacío verificado que no se podía revincular.
**Documentado, no corregido:** el nuevo motivo `name-collision` haría que un lector de formato 2 anterior rechazara el paquete (no hay ninguno desplegado); `planRestore` confía en el `sha256` de un recurso verificado y `judgeRelink` en el recurso que recibe (ambos vienen de `verifyPackage`).
