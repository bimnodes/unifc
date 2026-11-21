# P1-04f-4 — Decisión de cierre y deuda técnica

Documento de cierre de P1-04f-4 (PR #98). Recoge **qué se ha aceptado y con qué límites**, y registra **tres asuntos abiertos** con identificadores estables (TD-F4-01, TD-F4-02, TD-F4-03) para retomarlos en fases futuras. No sustituye ni corrige las evidencias históricas: estas siguen en `README.md`, `RESULTADOS-SESION-MANUAL.md` y `GUIA-SESION-MANUAL.md` (misma carpeta).

Último SHA auditado: `b79c2d57fb70b7e87bef3e3129b0cb3684cfc5d2`. Aceptación comunicada por la persona responsable durante la sesión de trabajo; nombre y fecha de la aceptación: no registrados en este documento (la fecha del commit que lo introduce consta en git).

## 1. Decisión

| Asunto | Decisión | Base |
|---|---|---|
| **D30** (sesión manual real, plan P1-04f) | **ACEPTADO** con **7 PASS y 2 PARCIAL** (M-F3 y M-F6) | `RESULTADOS-SESION-MANUAL.md`, sección «Actualización posterior» y su evaluación de aceptación |
| **§7.4** (criterios automáticos del plan v0.3) | **ACEPTADO CON LIMITACIÓN DOCUMENTADA** | Batería automática sobre `6d010ad`; equivalencia F02/F14 acreditada **solo sobre el build de producción** (cinco ejecuciones consecutivas idénticas a la referencia); `README.md`, «Adenda — cierre de la validación automática» |
| **P1-04f-4** | **Cierre técnico aceptado**, **sin afirmar que las limitaciones estén resueltas** | Las tres deudas de abajo siguen ABIERTAS |

**Esta aceptación NO autoriza fusionar el PR #98 ni desplegar en producción.** La fusión y el despliegue son decisiones aparte; el PR sigue abierto y en borrador.

### Lo que NO se afirma
- Que «Reconectar» ni la recuperación automática del permiso funcionen en Chrome real (M-F3).
- Que exista recuperación tras cerrar la pestaña con un commit pendiente (M-F6, límite L1).
- Que el arnés de desarrollo de F02/F14 sea determinista; solo producción está acreditada, con cinco ejecuciones (estabilidad en esa configuración, no determinismo absoluto).
- Que los 17 escenarios o la sesión manual cubran Edge más allá de lo registrado (M-F2) ni Safari ni macOS.

## 2. Deuda técnica

Estados: ABIERTO · EN CURSO · CERRADO. Los tres están **ABIERTOS**. Cada asunto indica causa conocida, límites de la evidencia, objetivo, criterios de cierre y relación con P1-04f-4.

### TD-F4-01 — Reconexión de carpetas en Chrome (M-F3)

**Estado:** ABIERTO. Solución alternativa manual comprobada en Chrome real.

- **Causa conocida:** en Chrome real, sobre el handle persistido, `queryPermission`, `requestPermission` e `isSameEntry` **no responden** (promesas que no se resuelven). Se observó tras reabrir Chrome, tras clic y foco, y con DevTools cerrado. **La causa interna de Chrome es desconocida y no se afirma.**
- **Qué hay hoy (mitigación, no solución):** recuperación del vínculo al reabrir (I-1); plazo para las consultas de permiso y aviso seguro (I-2); plazo para `isSameEntry` con decisión humana, sin heredar la línea base (I-2c); guardas `alive(token)` en `folderBinding.ts` (I-2b); «Elegir otra carpeta» disponible, también en `advanced-by-other` (I-3). Con ellas la sesión continuó por selector, adopción y confirmación hasta la generación 2.
- **Límites de la evidencia:** un único equipo con Chrome real (versión no registrada); Edge no se probó en M-F3; no se sabe si el bloqueo depende de la versión, del perfil o de otra condición; las pruebas automáticas usan OPFS simulado y no reproducen el bloqueo real.
- **Objetivo:** una reconexión fiable tras reiniciar el navegador sin tener que seleccionar de nuevo la carpeta, o, si es un defecto del navegador sin remedio, una decisión documentada que lo acepte con su alternativa.
- **Criterios de cierre:**
  1. Causa identificada (o documentada como defecto del navegador con referencia).
  2. M-F3 repetida en Chrome real (y Edge si procede) con recuperación automática y «Reconectar» funcionando, o aceptación expresa de la alternativa.
  3. F21(c) demostrado manualmente.
  4. La salida segura de I-2/I-2c se conserva y sus pruebas siguen en verde.
- **Relación con P1-04f-4:** M-F3 PARCIAL; incidencias I-1, I-2, I-2b, I-2c; F07 y F21(c).

### TD-F4-02 — Recuperación tras cierre de pestaña (M-F6 / L1)

**Estado:** ABIERTO. Sin recuperación automática implementada.

- **Causa conocida:** si la pestaña se cierra entre escribir el commit y publicar HEAD, desaparece el snapshot exacto que la pestaña retenía en memoria. El commit y el blob con los bytes guardados parcialmente **pueden seguir existiendo físicamente** en la carpeta (en M-F6 así fue); no se afirma que esos bytes hayan desaparecido. Lo que falta es una recuperación **validada** para ese estado: la implementación actual no dispone de ella. Sin el snapshot, no se pueden reconstruir los bytes con `composeIfcBytes` (los GlobalIds serían otros), y el almacén rechaza una composición nueva sobre un commit pendiente (`head-blocked` / `pending-commit`). H1 se corrigió solo mientras los datos siguen en memoria (terminar con los mismos bytes). La reparación de P1-04d (`repair`) **no está integrada** en el controlador ni en la tarjeta.
- **Evidencia real (M-F6, caso c):** quedó un commit físico y un blob de 2.460 bytes sin HEAD publicado; UniFC no afirmó éxito; **el commit no se manipuló**. No consta si un «Guardar versión» posterior fue rechazado sin escribir (no registrado). No se ha demostrado ninguna reparación posterior.
- **Límites de la evidencia:** un único intento real en Chrome; cobertura de F18/F20 mediante cortes simulados en el almacén.
- **Objetivo:** recuperar de forma segura un commit pendiente sin HEAD tras cerrar la pestaña, evaluando la integración del mecanismo de reparación de P1-04d, **sin reconstruir bytes diferentes ni comprometer la integridad del historial**.
- **Criterios de cierre:**
  1. Diseño aprobado que solo repare con prueba de integridad y propiedad del commit, sin tocar HEAD a ciegas ni borrar commits.
  2. Pruebas de integridad de la cadena antes y después de reparar.
  3. M-F6 repetida en Chrome real con resultado verificado.
  4. Ningún estado ni texto presenta como guardado algo que no lo esté (§5.2).
- **Relación con P1-04f-4:** M-F6 PARCIAL; límite L1 del README (H1); F18 y F20. La carpeta física de esa prueba no debe manipularse mientras la persona responsable no decida otra cosa.

### TD-F4-03 — Determinismo del arnés F02/F14

**Estado:** ABIERTO. Equivalencia de producción aceptada; arnés de desarrollo aún intermitente.

- **Causa conocida:** `save-bytes.mjs` sustituye `crypto.getRandomValues` por un único generador determinista para toda la página. `newIdentity` (`identity.ts`, usado por `bindingStore.ts`, zona experimental) saca 16 bytes de ese mismo generador de forma asíncrona. Según el momento, el sorteo se cuela en medio de la composición del IFC (en una ejecución mala, en la posición 112) y desplaza los GlobalIds posteriores. Demostrado con instrumentación en copias aisladas; el mecanismo exacto del orden es hipótesis.
- **Límites de la evidencia:** el resultado varía entre ejecuciones contra un mismo código servido (la comparación de SHA y de caché de la adenda del `README.md` se corrigió el 2026-11-21: no se hizo con servidores independientes y no queda demostrada); en producción, cinco ejecuciones consecutivas coinciden con la referencia `97ccf56779f7367fa050830c14fbd1daf6f47339ab14144878c55ba1f0b62442`, lo cual respalda la estabilidad en esa configuración pero no es determinismo absoluto. La normalización de GlobalIds se usó solo como diagnóstico.
- **Objetivo:** aislar el consumo de aleatoriedad del arnés respecto a `newIdentity` para obtener comparaciones byte a byte reproducibles también en desarrollo, **sin modificar los GlobalIds ni relajar los criterios**.
- **Criterios de cierre:**
  1. Un cambio de arnés (no de producto) que impida la interferencia, revisado de forma independiente.
  2. Un número de ejecuciones consecutivas en desarrollo, a fijar al abrir la tarea (la evidencia de producción fue 5), con el primer guardado idéntico a la referencia y el oráculo de los guardados posteriores en verde.
  3. Referencia, hashes y aserciones sin cambios.
- **Relación con P1-04f-4:** §7.4 aceptado con limitación; F02/F14 acreditados solo en producción; `scripts/e2e/save-bytes.mjs` y `compare-successive-f02.mjs`.

## 3. Cómo retomar
Abrir una tarea por identificador (TD-F4-01, TD-F4-02, TD-F4-03) y enlazar este documento. No reutilizar los identificadores para otros asuntos. Al cerrar uno, cambiar su estado aquí con una nota fechada por commit, sin borrar el texto anterior.
