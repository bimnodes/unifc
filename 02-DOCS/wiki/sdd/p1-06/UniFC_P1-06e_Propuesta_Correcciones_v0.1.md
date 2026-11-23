# P1-06e — Propuesta de correcciones de producto acotadas (TD-P1-06d-02 y -05; TD-01 y -03 documentadas)

Estado: **propuesta documental. NO AUTORIZADA.** No toca `src/`, producción, la spec maestra, PR #95 ni `ifcopenshell.txt`. Origen: dictamen del arquitecto sobre P1-06d ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7085645011)) y FTD `ftd/p1-06d-evaluacion-e2e-y-limites.md`. Una corrección de código solo empieza con **autorización específica del propietario**; el arquitecto recomienda una entrega acotada **anterior a P1-07**, sin migraciones ni rediseño.

Las rutas y números de línea de abajo son de `main` = `9810278` y deben verificarse otra vez al implementar.

## 0. Alcance y exclusiones
| Dentro de la propuesta | Fuera (no se propone aquí) |
|---|---|
| TD-P1-06d-02 (recuperación desde la interfaz) y TD-P1-06d-05 (preflight de tamaño): **recomendadas** | D-C1 / TD-P1-06d-04 (entrega y autorización separadas; ADR-P1-06-03 adenda 2) |
| TD-P1-06d-01 y -03: **documentadas**, cerrables en la misma entrega **solo si el propietario lo autoriza** | ADR-P1-06-04, P1-07, P2, migración del formato físico |

Todo el código afectado está en el módulo experimental (`src/projectFolder/experimental/`), excluido de producción por el aislamiento verificado en P1-06d (`log-isolation.txt`). Ninguna de estas correcciones debe cambiar ese aislamiento.

## 1. TD-P1-06d-02 — Reanudar una importación interrumpida desde la interfaz (media)
**Defecto (reproducido: F03, F04, Chromium y Edge).** Tras una importación cortada (permiso revocado, pestaña cerrada) la carpeta queda `blocked` con razón `head-no-valid-head`. `PackagesSection.importIt` (`PackagesSection.tsx:116`) exige `state.phase === 'connected' && state.head === null`, así que responde «elige una carpeta vacía» y no reintenta; el controlador, llamado por API con el mismo paquete, **sí completa** con los commits originales. La persona no tiene camino de reanudación desde la UI.

**Cambio propuesto (mínimo).** Dejar pasar a la importación el estado `blocked` **solo** con razón `head-no-valid-head` (sin HEAD válido publicado), y nunca otra razón de `blocked`. Reutilizar el camino del controlador que ya reanuda; no escribir lógica nueva de reanudación en la interfaz. Texto honesto: «importación interrumpida; se puede reanudar con el mismo paquete».

**Criterios de aceptación**
1. Con `blocked/head-no-valid-head`, elegir el mismo paquete y pulsar importar **completa** la importación: los commits quedan **idénticos byte a byte** a los del paquete y se publica HEAD el último (invariante de ADR-P1-06-02: sin `save()`).
2. Con `blocked` por **cualquier otra razón**, importar sigue rechazado con su causa.
3. Con un paquete **distinto** del interrumpido (otro proyecto, otro HEAD o commits que contradicen los escritos): se rechaza sin escribir, o exige decisión explícita **[DECIDIR: política exacta; propuesta: rechazar]**.
4. Una carpeta con HEAD válido (`state.head !== null`) sigue sin ser destino (`not-empty`).
5. La ranura `HEAD.a.json` vacía de F04 (0 B) no se toma por publicación ni se borra a ciegas; si el controlador la sustituye, es la acción ya probada por su API.
6. La tarjeta no dice «completo» ni «guardado» antes de que la importación termine y se verifique.

**E2E (arnés `p1-06d-resilience.mjs`).** F03 y F04 dejan de ser `FINDING` y pasan a `PASS` **por la interfaz** (no por la API), más tres negativos: otra razón de `blocked`, paquete distinto, carpeta con HEAD. Repetición: ≥3 ejecuciones consecutivas limpias en Chromium y Edge (los registros de ejecuciones fallidas anteriores se conservan; la causa de la 2.ª sigue **indeterminada** y no se da por explicada).

**Regresión.** `packagesFlow.test.ts`: caso unitario por cada razón de `blocked`; V01/V02/V03/V05/V06, C01, C04, F02 de P1-06d siguen en PASS; aislamiento de producción sin cambios.

**Riesgos.** Reanudar sobre un destino modificado entre el corte y el reintento (otra pestaña, otra herramienta): el criterio 3 y la verificación de commits existentes lo cubren; añadir caso multi-pestaña.

## 2. TD-P1-06d-05 — Preflight de tamaño antes de leer el archivo (baja-media)
**Defecto (reproducido en medición, `measurements-limits.json`, caso `40x3r`).** `pickPackage` (`PackagesSection.tsx:97`) hace `file.arrayBuffer()` **antes** de comprobar el presupuesto: un paquete de 138,7 MiB se rechazó bien, pero costó +138,8 MiB de montón de JS antes. El presupuesto no acota la memoria de la inspección. Prerequisito mínimo exigido por el arquitecto antes de cualquier decisión de activar.

**Cambio propuesto.** Comprobar `file.size` contra el presupuesto operativo **antes** de `arrayBuffer()`, y rechazar sin leer con el mismo mensaje de `too-large`. Aplicarlo a **todos** los sitios que leen un `File` completo: `pickPackage` (línea 97), **`chooseFile` de revinculación (línea 135)** y cualquier otro que se encuentre en la implementación. El presupuesto se toma de la misma constante que usa el motor (no duplicar el 128 MiB).

**Criterios de aceptación**
1. Un archivo de tamaño > presupuesto se rechaza **sin llamar a `arrayBuffer()`** (prueba unitaria con un `File`/objeto espía que falle si se lee).
2. Un archivo ≤ presupuesto se inspecciona como hoy (resultado idéntico en V01…V06).
3. Medición: el caso `40x3r` pasa de +138,8 MiB de montón a un coste ≈0 antes del rechazo (mismo instrumento y método de `p1-06d-measure.mjs`; ≥3 ejecuciones).
4. El tamaño del archivo es una cota **previa y no fiable** (un archivo puede crecer o ser un enlace): el motor mantiene su comprobación posterior; el preflight la **complementa**, no la sustituye.
5. El mensaje al usuario conserva el texto actual de `too-large` en DE/EN/ES; sin textos nuevos sin traducir.

**E2E.** Escenario nuevo (propuesta `P01`): paquete de 138,7 MiB entregado como archivo → rechazado, sin importación ofrecida, sin caída de pestaña, y medición de montón ≈ línea base. Escenario de revinculación con archivo enorme (`chooseFile`): rechazado sin leer.

**Regresión.** Los casos de la escalera 1×3…35×3 y 42×1 siguen idénticos; el re-exportado sigue siendo idéntico byte a byte.

**Relación con los criterios de memoria.** Es solo el prerequisito mínimo; **no** valida import/export a 128 MiB ni demuestra seguridad. Ver `UniFC_P1-06_Criterios_de_memoria_y_pruebas_pendientes.md`.

## 3. TD-P1-06d-01 — Primer clic de «importar» con otra carpeta ya vinculada (baja, UX) — documentada
**Defecto (`U01`, y en V01/V02/V03).** Con otra carpeta vinculada, el primer clic solo deja la carpeta nueva «por adoptar» y dice «elige primero una carpeta vacía» aunque ya se eligió; nada se escribe. Hay que adoptar y pulsar de nuevo.
**Opciones.** (a) explicar el paso en el texto; (b) adoptar en el mismo gesto. **Recomendación: (a)**: (b) cambia una decisión de seguridad (la adopción es explícita por diseño, ver `bindingPolicy`) y no debe esconderse en una corrección de UX.
**Aceptación.** El texto dice qué falta y qué botón pulsar; U01 pasa a PASS con el texto nuevo; ninguna escritura antes de adoptar; DE/EN/ES sin claves ni llaves visibles.
**Regresión.** V01 (no hay botón de guardar antes de confirmar la adopción) sin cambios.

## 4. TD-P1-06d-03 — «Importar» ofrecido sin selector de carpeta (baja, UX) — documentada
**Defecto (`N01`, Firefox y WebKit).** La tarjeta dice «no disponible», pero el botón «importar» se ofrece y responde «elige una carpeta vacía», algo que ese navegador no puede hacer.
**Cambio.** No ofrecer (o deshabilitar con motivo) el botón con la tarjeta en `unsupported`.
**Aceptación.** N01 pasa a PASS en Firefox y WebKit; Chromium/Edge sin cambios; inspección del paquete sigue funcionando (es solo lectura); DE/EN/ES.
**Regresión.** `folder-gate.mjs` en Chromium, Firefox y WebKit × DE/EN/ES.

## 5. Estrategia de regresión común
1. `tsc -b`, `oxlint` (los 17 avisos de `main`, ninguno nuevo), `npm test` con `UNIFC_REQUIRE_INDEPENDENT_READERS=1` (hoy 1154 pasan), `npm run build` + `check:dist`.
2. E2E de P1-06d completo en Chromium y Edge: el conteo **debe cambiar de forma explicada** (F03, F04, U01, N01 de FINDING a PASS; C00 sigue FINDING mientras D-C1 no se entregue) y **no** puede aparecer un FAIL nuevo. No se convierte un FINDING en PASS por la salida del proceso.
3. Aislamiento de producción (`p1-06d-isolation.mjs`) idéntico; `git diff origin/main -- src` solo en `src/projectFolder/experimental/`.
4. Sesión manual: M-10 deja de ser FINDING solo cuando la reanudación funciona **por la interfaz** en la sesión real.
5. Cada corrección en su commit; un PR; sin tocar evidencias históricas (los `results-*.json` y logs de P1-06d no se reescriben: las nuevas ejecuciones van a una carpeta nueva).

## 6. Decisiones pendientes del propietario
| Id | Decisión | Recomendación |
|---|---|---|
| E-1 | ¿Autorizar la entrega acotada TD-P1-06d-02 + TD-P1-06d-05, antes de P1-07? | Sí |
| E-2 | ¿Incluir TD-P1-06d-01 y -03 en la misma entrega? | Sí, con (a) en TD-01 |
| E-3 | Política de TD-02 con un paquete distinto del interrumpido | Rechazar |
| E-4 | D-C1 (entrega separada) | Autorizar aparte tras decidir los puntos [DECIDIR] de ADR-P1-06-03 adenda 2 |
