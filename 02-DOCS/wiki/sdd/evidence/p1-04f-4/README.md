# P1-04f-4 — E2E, regresión y sesión manual: evidencias

Rama `feat/p1-04f-4-e2e-and-manual`, desde `main` @ `8ba0ecc` (P1-04f-3 fusionada y publicada). FTD: `02-DOCS/wiki/ftd/p1-04f-4-e2e-y-sesion-manual.md`. Plan: `UniFC_P1-04f_Plan_Interfaz_v0.1.md` (v0.3), §§7.1–7.4, D30, §9.
**No cambia `migration.ts`, el almacén, los escritores IFC ni Cloudflare, ni el comportamiento de producción. Añade `scripts/e2e/versioned-folder.mjs`, documentación, las correcciones acotadas de H1, I-1 e I-2 (zona experimental: `versions.ts`, `messages.ts`, tarjeta y textos) y, con autorización expresa de la auditoría de I-2, cuatro guardas `alive(token)` en `open`/`verify` de `folderBinding.ts` (I-2b) y, con autorización expresa de la auditoría de I-2c, un plazo para `isSameEntry` en `bindingPolicy.ts`/`folderBinding.ts` (I-2c).**

> **Estado: pruebas automáticas realizadas; sesión manual (M-F1…M-F9, D30) NO realizada. P1-04f-4 NO está validada.** Guía: `GUIA-SESION-MANUAL.md`; resultados (todo «NO EJECUTADO»): `RESULTADOS-SESION-MANUAL.md`.

> **Actualización posterior:** el estado de la línea anterior y las secciones de abajo son la **cronología histórica** y se conservan sin cambios. La sesión manual D30 **sí se ejecutó** después: 7 PASS (M-F1, M-F2, M-F4, M-F5, M-F7, M-F8, M-F9) y 2 PARCIAL (M-F3, M-F6), con las incidencias I-3 e I-4 y la evaluación de aceptación en la sección final de [`RESULTADOS-SESION-MANUAL.md`](RESULTADOS-SESION-MANUAL.md#actualización-posterior--cierre-de-la-sesión-manual). Los límites siguen abiertos: L1 (sin recuperación tras cerrar la pestaña) no está resuelto y «Reconectar» no funcionó en Chrome real. En el repositorio **no hay capturas de pantalla archivadas**: las salidas de PowerShell y lo visto en pantalla se comunicaron en el chat de la sesión y constan en los resultados como comunicados, no como archivos.

## Qué se ejecutó (todo contra `main` @ `8ba0ecc` + este PR)

| Prueba | Resultado | Fichero |
|---|---|---|
| `versioned-folder.mjs`, 16 escenarios × DE/EN/ES (Chromium; OPFS como carpeta, selector simulado y capa de control sobre los manejadores reales) | **48/48 PASS** (16 escenarios por idioma tras I-2c; S12 y S13 nuevos) | `e2e/versioned-folder-{en,de,es}.txt/.json` |
| `folder-gate.mjs` en desarrollo (tarjeta experimental): Chromium, Firefox, WebKit × DE/EN/ES | OK (F12) | `e2e/folder-gate-dev-experimental.txt` |
| `folder-gate.mjs` sobre el build de producción (`vite preview`), mismos navegadores e idiomas | OK: solo la tarjeta de P1-03, también con parámetros de URL y `localStorage`; ningún chunk experimental pedido | `e2e/folder-gate-production.txt` |
| F02/F14: `save-bytes.mjs --realistic-handles` + `compare-successive-f02.mjs` | Primer guardado **idéntico** a la referencia de f-1 (`97ccf567…`) | `regression/` |
| `tsc -b` | limpio | `regression/tsc.txt` |
| `oxlint` | 17 advertencias, **las mismas que `main`**, ninguna nueva | `regression/lint.txt` |
| `npm test` | 958 pruebas, 955 pasan, 0 fallan, 3 `todo` históricos (6 nuevas de H1; tras I-1 solo se repitió `src/projectFolder/**` + `src/projectSetup/*.test.ts`: 747 pruebas, 744 pasan, 0 fallan, 3 `todo`; `regression/test-projectFolder.txt`) | `regression/test.txt` |
| `npm run build` (encadena `check:dist`) y `check:dist` | `dist is clean (no harness, none of 18 experimental markers)` | `builds/` |
| `build:experimental` + `check-dist` sobre él (control positivo) | contiene `VersionedFolderCard-<hash>.js` y los marcadores; `check-dist` sale con 1 (lo esperado) | `builds/` |

No se repitieron benchmarks ni pruebas de archivos grandes. **Tras la corrección de H1** se repitieron: `versioned-folder.mjs` (3 idiomas, 36/36), `tsc`, `oxlint` (17 = `main`), `npm test`, `npm run build` + `check:dist` y el control positivo. **No se repitieron** `folder-gate.mjs` ni F02/F14 (`save-bytes`): H1 no toca producción, y de la tarjeta solo cambia un botón que aparece únicamente en el estado `finishable`; sus resultados siguen siendo los de la primera ejecución (mismo `main`).

## Escenarios de `versioned-folder.mjs`

| ID | F | Qué comprueba | Resultado |
|---|---|---|---|
| S01 | F03 F14 | Con el azar y el reloj fijados y reiniciados, la versión guardada tiene **exactamente los mismos bytes** que «Descargar IFC» del mismo estado | PASS |
| S02 | F07 | `prompt` → solo «Reconectar», nada se pide solo; «Reconectar» pide permiso **dentro del clic** (con gesto); permiso rechazado → `denied` sin volver a pedir; revocado antes de escribir → aviso de permiso, nada escrito | PASS |
| S03 | F08 F16 | Carpeta formato 1: elegir y ver el plan **no escriben nada**; confirmar el plan migra a formato 2 y permite guardar | PASS |
| S04 | F08 F19 | Copia física: exige «Adoptar» (sin escribir antes) y luego «Confirmar y continuar» (HEAD nuevo para ese vínculo); no hereda la línea base de la otra carpeta; la original no cambia | PASS |
| S05 | F09 | Versión de otro escritor → `advanced-by-other`, sin botón de guardar hasta confirmar; si HEAD se mueve tras confirmar, se rechaza y no se escribe; nada se pierde | PASS |
| S06 | F10 F20 | Acceso cortado justo tras publicar HEAD → `unknown`, nunca éxito; al comprobar, `published`, una sola versión; pide confirmar esa versión antes de otro guardado | PASS |
| S07 / S07b | F10 F20 | **H1 corregido.** Acceso cortado **antes** de publicar HEAD con los bytes aún en la pestaña (guardado posterior / primero): nunca éxito; la comprobación **demuestra** que el commit pendiente es el propio (mismos bytes, mismo navegador y carpeta, mismo padre) y ofrece «Terminar el guardado interrumpido con los mismos datos»; al pulsarlo se publica **el mismo** commit (sin nueva composición ni blob extra) y solo entonces se da por guardado | PASS |
| S07c | F20 | Control del controlador: publica el commit interrumpido si recibe los **mismos bytes** (en lo que se apoya «Terminar») | PASS |
| S08 | F18 F20 F22 | Pestaña cerrada de verdad a mitad de un guardado (escritura de HEAD retenida antes / después): al reabrir y verificar, el estado es el real — 0 o 1 versión publicada; nunca «guardado» sin que lo esté. Con commit pendiente y la pestaña ya cerrada: sin «Terminar» ni «Comprobar», una composición nueva no es éxito y la carpeta no cambia (límite L1) | PASS |
| S09 | F21 | IndexedDB inexistente: la tarjeta se bloquea (`registry-not-durable`), sin botones, nada escrito | PASS |
| S10 | F13 F22 | La tarjeta conserva estado y línea base al cambiar de sección | PASS |

## Cobertura frente a la matriz §7.1 (sin afirmar de más)

| F | Estado |
|---|---|
| F03 | Realizada (S01; integración en f-3) |
| F07, F08, F09, F10, F20 | Realizadas en navegador con capa de control (S02–S07c) |
| F12 | Realizada (puerta en Chromium/Firefox/WebKit, desarrollo y producción) |
| F13 | Realizada en navegador en DE/EN/ES (escenarios y puerta); **la lectura por una persona sigue pendiente (M-F9)** |
| F14 | Realizada (S01, `save-bytes` idéntico, suite de la tarjeta de P1-03 en `npm test`) |
| F18 | **PARCIAL:** cierre real de pestaña con escritura retenida (S08), sin disco ni navegador reales; falta M-F6 |
| F21 | **PARCIAL:** (a) realizada (S09). (b) fallo de IndexedDB a mitad de `save` solo en integración (f-3). (c) recuperación tras reabrir en S08 y `prompt` + gesto en S02, pero **sin reinicio real del navegador** (M-F3) |
| F22 | Realizada (S10 y S08) |
| F15 / F17 | Sin cambios respecto a f-2/f-3; verificación única de aislamiento repetida (`builds/`, puerta de producción) |
| M-F1, M-F2 | PASS (comunicado por la persona que ejecuta la sesión) |
| M-F3 | **FAIL** (I-1 corregida; después I-2: `queryPermission` no responde en Chrome, salida segura implementada); a repetir |
| M-F4…M-F9 | **NO EJECUTADO** |

## Límites declarados de la capa de control
- Los manejadores son de OPFS: mismo contrato que una carpeta del disco, pero **no** el selector de Windows, el aviso real de permiso, la revocación real ni el sistema de archivos real (OneDrive, antivirus…).
- La capa parchea los prototipos de `FileSystemDirectoryHandle/FileHandle` en el navegador de pruebas para devolver permiso `prompt`/`denied`, cortar el acceso o retener una escritura de HEAD. No toca la aplicación.
- No se probó concurrencia real entre dos navegadores/equipos (límite heredado).

## H1 — guardado interrumpido antes de publicar HEAD: corregido de forma acotada, con límites

**Qué pasaba (detectado en S07/S07b/S07c de la primera entrega de f-4):** si un guardado se interrumpía después de escribir el commit y **antes** de publicar HEAD, la comprobación no podía concluir nada mientras existiera el commit pendiente (`unresolved`), no se ofrecía «Reintentar con los mismos datos» y los bytes de una composición nueva los rechaza el almacén (`head-blocked` / `pending-commit`). La tarjeta quedaba sin salida aunque el controlador sí publica ese commit con los mismos bytes.

**Corrección (solo `versions.ts`, `messages.ts`, tarjeta y textos DE/EN/ES de la zona experimental; ni `folderBinding.ts`, ni el almacén, ni `migration.ts`, ni los escritores):**
- `judgeAttempt` tiene una **tercera respuesta**, `finishable`, que **no es** `not-published`. Exige prueba positiva: informe completo y cadena verificada; sin forks ni ambigüedad; **un solo** commit pendiente; es **de este intento** (mismo hash y tamaño, mismo `clientId` y `instanceId`, cadena y blob íntegros); y HEAD sigue siendo **exactamente** lo que el intento seguía (ninguno aún en un primer guardado; el padre del commit pendiente en uno posterior). Cualquier duda: `unresolved`, con el aviso explícito «hay un guardado a medias que esta pestaña no puede demostrar que sea suyo» (`pendingBlocked`) en lugar de adivinar.
- La tarjeta ofrece, solo en ese estado, **«Terminar el guardado interrumpido con los mismos datos»** (y «Comprobar»). No ofrece «Guardar versión nueva» (el almacén lo rechazaría) ni «Reintentar» (no es «no publicado»).
- La acción reutiliza `retrySame`: **mismos bytes retenidos del intento, ninguna composición ni GlobalId nuevos**, el mismo `binding.save()`. Antes de llamar: revalidación de sesión, proyecto, vínculo efectivo, permisos y fase del controlador (`gate`, `startable`, `attemptIsLive`) y, además, que HEAD siga siendo lo que el intento seguía; si cambió, no se escribe nada y el intento vuelve a «sin confirmar». El almacén vuelve a comprobar y solo termina **el mismo** commit.
- Solo se muestra éxito tras `ok` del controlador, no obsoleto (`settle`); cualquier otro resultado conserva el aviso prudente.

**Pruebas (`versions.test.ts`, controlador real sobre carpeta simulada, y `versioned-folder.mjs`):** primer guardado y guardado posterior interrumpidos → `finishable` → «Terminar» publica el mismo commit (sin recomponer, sin commit extra, bytes liberados); controles negativos: otro proyecto, otra sesión, otro vínculo (no se llama a `binding.save()`), HEAD movido tras la comprobación (no se escribe, vuelve a «sin confirmar»); `judgeAttempt` con 20 variantes de información insuficiente o de otro propietario (nunca `finishable`, nunca `not-published`); tras recargar sin bytes (nada se ofrece ni se reconstruye). Con la prueba de propiedad o la comprobación de HEAD desactivadas fallan las pruebas correspondientes.

### Qué puede y qué no puede recuperar la versión experimental
| Situación | ¿Se puede? |
|---|---|
| Interrupción **con la pestaña abierta** y los bytes del intento en memoria; commit pendiente propio y HEAD intacto | **Sí:** «Comprobar» → «Terminar con los mismos datos» publica el mismo commit |
| Misma situación pero el commit pendiente **no se puede demostrar propio** (otro navegador, otros bytes, otra instancia, dos pendientes, HEAD movido, informe incompleto) | **No se escribe nada;** aviso explícito; sigue sin confirmar |
| **Pestaña cerrada o recargada** (los bytes exactos ya no existen) | **No (límite L1).** No se reconstruye con `composeIfcBytes` (los GlobalIds serían otros), ni se toca HEAD, ni se borran commits pendientes. Una composición nueva la rechaza el almacén sin escribir. Recuperar esa carpeta exige la **reparación de P1-04d** (`repair`), que **no está integrada** en el controlador ni en la tarjeta, o una ampliación del controlador: **pendiente de decisión**, sin implementar |
| Guardado cuyo HEAD sí se publicó pero la respuesta se perdió | Sí: «Comprobar» → `published` (S06) |

## Incidencia I-1 (sesión manual, M-F3): el vínculo no se recuperaba al reabrir un proyecto — corregida

**Qué pasó:** en Chrome real, tras guardar dos versiones, cerrar Chrome del todo y volver a abrir el mismo proyecto IFC, la tarjeta mostraba `idle` («Elegir carpeta») en lugar de recuperar el vínculo (`connected` o `needs-permission`). M-F3 quedó en **FAIL**.

**Causa (confirmada en el código):** `useVersionedFolder` solo llama a `versions.activate()`, y `activate` no llamaba a `binding.open(projectId)`. `open` es lo único que lee el registro persistente y consulta el permiso (sin pedirlo). En la zona experimental `open` solo se usaba en el botón «Comprobar carpeta», así que tras una recarga el controlador arrancaba en `idle` aunque el registro conservara el vínculo.

**Por qué no lo detectaron las pruebas automáticas (reconocido):** las pruebas de integración de F21 (c) y de f-3 llamaban a `binding.open` a mano, y el escenario S08 del E2E, al ver `idle`, volvía a pulsar «Elegir carpeta» como si fuera lo normal. Ninguna comprobaba que la tarjeta se recuperara **sola**. Por eso M-F3 era necesaria (D30).

**Corrección (solo `versions.ts` de la zona experimental; ni `folderBinding.ts`, ni el almacén, ni escritores):** al activarse la tarjeta, tras la sonda de durabilidad del registro, se llama **una vez por (sesión, proyecto) montados** a `binding.open(projectId)`. Condiciones: el registro es duradero (D35: si no, no se llama al controlador); la activación sigue siendo la vigente tras la sonda (otra sesión, otro proyecto o un remontaje la sustituyen); el proyecto es válido; y el controlador aún no tiene nada hecho para él (`idle`). `open` solo **consulta** el permiso: con `prompt` la tarjeta muestra «Reconectar» y el permiso se pide únicamente al pulsar (con gesto); con permiso concedido muestra la carpeta conectada y su HEAD verificado; sin vínculo registrado se mantiene el estado inicial. Nunca abre el selector.

**Pruebas:**
- Integración (`versions.test.ts`, controlador real): recarga con permiso concedido (conectada, HEAD verificado, sin selector ni petición de permiso, nada escrito); con `prompt` («Reconectar» sin pedir; se pide una vez, dentro del clic); sin vínculo (estado inicial); montajes repetidos (una sola búsqueda); cambio de proyecto o de sesión antes de la sonda (solo la activación vigente; el proyecto abandonado no se toca); registro no duradero (no se llama al controlador). Sin la corrección, 4 de ellas fallan (reproducen el incidente).
- E2E (`versioned-folder.mjs`): S11 (reapertura con permiso concedido y con `prompt`), S11b (sin vínculo) y S08 endurecido (ya no acepta `idle` ni vuelve a elegir carpeta). Sin la corrección, S08 y S11 fallan con «the card is in "idle"», que es exactamente el incidente.
- **Límite declarado:** son reaperturas **simuladas** (otra pestaña del mismo contexto, controlador nuevo sobre el mismo registro y la misma carpeta OPFS); **no** son el reinicio real de Chrome, el selector real ni el permiso real. M-F3 hay que **repetirla en Chrome** (sigue en FAIL hasta entonces).

## Incidencia I-2 (sesión manual, M-F3 repetida): `queryPermission` del handle persistido no responde en Chrome — salida segura implementada

**Qué pasó:** en Chrome real, tras I-1, al reabrir el proyecto la tarjeta quedaba en «Trabajando…» (`working`) sin fin. M-F3 siguió en **FAIL**.

**Diagnóstico (instrumentación temporal solo de lectura, ya retirada):** `binding.open()` completa la lectura del registro (IndexedDB) y se queda en `dir.queryPermission({mode:'readwrite'})` sobre el handle persistido, que **nunca responde**. Tres comprobaciones manuales en Chrome real dieron lo mismo: Chrome recién abierto; tras un clic y recuperar el foco; tras recargar con DevTools cerrado (consultas `readwrite` y `read` sin respuesta en 5 s con la página visible y enfocada; `open` en curso 29 s). **La causa interna de Chrome sigue siendo desconocida y no se afirma.** Tampoco se reproduce con OPFS: lo que sí se prueba es la reacción de la tarjeta ante una promesa que nunca se resuelve (simulada).

**Salida segura (solo `versions.ts`, `messages.ts`, tarjeta y textos de la zona experimental; ni `folderBinding.ts`, ni el almacén, ni los escritores):**
- Plazo: 8 s para `open` (la consulta) y 20 s para `reconnect` (la petición, que puede esperar legítimamente a la persona). Pasado el plazo la tarjeta muestra «La consulta de permisos del navegador no responde» (fase `permission-stalled`). **El plazo solo cambia lo que se muestra**: no produce `granted`, `denied`, `connected` ni ningún resultado, no verifica nada y no escribe nada.
- En ese estado no se ofrece ni se acepta guardar (`startable` lo rechaza con `notReady`), y solo hay dos botones, ambos por clic: **«Reconectar»** (usa el handle persistido) y **«Elegir otra carpeta»** (selector nativo).
- Cada uno **libera primero el controlador por su API pública** (`switchProject(null)` y luego `switchProject(proyecto)`, de forma síncrona, sin esperar a la promesa colgada) y **después** llama a `requestPermission` / al selector, sin ningún `await` por medio: el gesto de la persona llega intacto. Mientras espera la petición la tarjeta muestra «Esperando…» (`permission-asking`) con «Elegir otra carpeta» ya accesible; si la petición tampoco responde, vuelve el aviso al pasar el plazo.
- Se libera **solo** una espera de permiso de este módulo (`open`/`reconnect`). Se rechaza liberar si hay un guardado o una comprobación de este módulo en marcha (`switchProject` aborta todos los tokens en vuelo): un guardado que pudo empezar nunca se cancela ni se da por fallido. Esa guarda es defensiva: en el flujo normal un aviso de bloqueo no puede coexistir con un guardado en marcha, y por eso no tiene prueba propia.
- Cuando algo responde bien, es el controlador quien verifica permiso, manifiesto, cadena y HEAD; la tarjeta solo ofrece guardar cuando el controlador está en `connected` (o `advanced-by-other` confirmado). Si la respuesta tardía de la consulta llega **antes** de que la persona actúe, el controlador termina su verificación y el aviso desaparece.

**Respuestas tardías (revisadas, no solo los mensajes visibles):** tras liberar, la época del controlador cambia, así que `show` no pinta nada de la operación vieja, `settle` la marca `stale`, y `end` solo libera `busy` si el token es el mismo. En el módulo, la espera vieja deja de ser la dueña del proyecto: su resultado se fuerza a `stale` y no limpia el aviso de la operación nueva. **Hallazgo (corregido después, ver «I-2b — protección en `folderBinding.ts`»):** una `open` vieja que reciba tarde `granted` seguiría leyendo (solo lectura) y `verify` asigna `entry.record` y, si el manifiesto es de otra instancia, `entry.decision` **sin comprobar `alive`**. `entry.record` se relee del registro (el mismo vínculo); `entry.decision` podría pisar la de una operación nueva que justo esté decidiendo una adopción. La ventana es mínima (hace falta que Chrome conteste tarde, tras liberar, y con una carpeta de otra instancia) y, si ocurre, la adopción sigue exigiendo confirmación explícita y repite sus comprobaciones. **La auditoría autorizó expresamente una modificación mínima de `folderBinding.ts`; ver el apartado siguiente.**

**Pruebas:**
- Integración (`versions.test.ts`, controlador real, promesas de permiso que nunca se resuelven y reloj controlado por la prueba): aviso tras el plazo sin decidir nada ni ofrecer guardar; «Reconectar» tras el bloqueo (libera con dos `switchProject`, pide dentro del clic, verifica y solo entonces permite guardar; respuesta tardía opuesta sin efecto); respuesta tardía `granted` de `open` con la petición nueva aún pendiente (no cambia el estado de la operación nueva, no escribe); petición que tampoco responde (vuelve el aviso, «Elegir otra carpeta» abre el selector dentro del clic, respuesta tardía sin efecto); segundo «Reconectar» tras un segundo bloqueo; respuesta que llega antes de actuar; otra sesión que encuentra el `open` colgado (no lanza otro, vigila la misma espera); cambio de sesión después de liberar; sin bloqueo no se libera nada.
- Controles de mutación: sin la liberación fallan 5; sin la guarda de «dueña de la espera» falla la de la respuesta tardía; sin el bloqueo de guardado durante el aviso falla la primera. **La mutación que fuerza `stale` en el resultado de la espera vieja no se detecta**: es una segunda capa redundante (el controlador ya devuelve `stale` y `write` descarta las sesiones antiguas), no una protección que ninguna prueba distinga.
- E2E (`versioned-folder.mjs`, escenario **S12**): promesas que nunca se resuelven en el navegador de Playwright; (a) la consulta cuelga → aviso, solo los dos botones, nada solicitado ni escrito → «Reconectar» → conectada, una petición dentro del clic, y solo entonces se ofrece guardar; (b) también la petición cuelga → «Elegir otra carpeta» sigue accesible y abre el selector una vez desde el clic.
- **Límite declarado:** todo esto es **simulado** (promesas que no se resuelven). No es Chrome real, ni el handle real, ni el reinicio real. **M-F3 hay que repetirla en Chrome real.** Si Chrome no responde tampoco a «Reconectar», «Elegir otra carpeta» es la salida; no se ha probado en Chrome real que esa salida funcione.
- Instrumentación temporal I-2 **retirada por completo** antes del commit (`diag.ts` borrado, `controller.ts` sin cambios respecto de `main`; no queda recuadro ni diagnóstico).

## I-2b — protección en `folderBinding.ts`: una operación invalidada no toca `record`, `dir` ni `decision`

**Autorizada expresamente por la auditoría de I-2; es la única modificación de `folderBinding.ts` y no toca otros componentes del almacenamiento (9 líneas añadidas, 1 cambiada).**

`entry.record`, `entry.dir` y `entry.decision` son compartidos por todas las operaciones de un proyecto. Se añadió `alive(token)` en cada continuación posterior a un `await` que precede a una de esas asignaciones; una operación invalidada devuelve su resultado `stale` y no cambia nada:
1. `open`, tras `store.listByProject` y antes de asignar `entry.record` / `entry.dir` (una `open` vieja habría devuelto el `record` y el `dir` al vínculo anterior aunque la persona ya hubiera adoptado otra carpeta).
2. `open`, tras `queryWrite`: no sigue leyendo carpeta ni registro con una operación invalidada.
3. `verify`, tras `bindingHolds` y antes de `entry.record = record`.
4. `verify`, tras `decideBinding` y antes de `entry.decision = …`.
Las asignaciones de `evaluate`, `confirmAdoption` y `reconnect` ya estaban protegidas por `alive` antes de asignar (revisadas, sin cambios).

**Pruebas negativas (`folderBinding.test.ts`):** `open` antigua suspendida (a) en la consulta de permiso, (b) en la lectura del registro con una carpeta nueva adoptada después, (c) dentro de `verify` leyendo la decisión de adopción, (d) dentro de `verify` comprobando el vínculo con una adopción nueva confirmada después; en todos: liberación con `switchProject`, selección/adopción nueva, respuesta tardía; se verifica que `decision` es el mismo objeto, `record` no vuelve al vínculo anterior, la fase vigente es la nueva, no se escribe en el registro de la carpeta (ni una sola escritura del adaptador) y la carpeta queda idéntica. Y una prueba de que las aperturas normales y las adopciones legítimas siguen funcionando.
**Controles de mutación:** quitando la guarda (2) de `open`, la (3) o la (4) falla la prueba correspondiente (3 de 4 detectadas). **Quitar la guarda de `open` tras `queryWrite` no la detecta ninguna prueba**: queda cubierta por las de `verify` y solo evita lecturas inútiles con una operación invalidada; no se presenta como protección probada de forma independiente.
**Resultado:** sin regresiones en `folderBinding.test.ts` ni en el resto de la suite.

## I-2c — `isSameEntry` del handle persistido no responde (Chrome real): identidad «no comprobable» con decisión humana

**Qué pasó (tras I-2b, Chrome real):** la recuperación automática y «Reconectar» no obtenían respuesta (`queryPermission h1` y `requestPermission h1` sin respuesta; el aviso de I-2 salió bien). Al pulsar «Elegir otra carpeta» y elegir de nuevo la misma carpeta, la tarjeta quedaba en `working` sin botones. M-F3 siguió en **FAIL**.

**Diagnóstico (instrumentación temporal de solo lectura, ya retirada):** tras el selector se leen entradas y archivos con normalidad y se queda sin respuesta `isSameEntry h8 vs h3`. En el código, `sameEntry(a, b)` llama a `a.isSameEntry(b)` con `a = sameInstance.handle` (el handle **registrado**, leído de IndexedDB en ese momento) y `b = selected` (la carpeta `unifc/` recién elegida, derivada con `getDirectoryHandle` del selector: h2 = carpeta elegida, h3 = su `unifc/`). Por tanto **h8 es el handle persistido** (otra copia estructurada del mismo handle que h1: cada lectura del registro devuelve un objeto nuevo) y **h3 el seleccionado**. Esta identificación sale del orden de los argumentos en el código y del orden de numeración de la instrumentación; **la causa interna de Chrome sigue siendo desconocida y no se afirma**. `choose` no tiene vigilancia propia: en cuanto se cuelga la comparación, queda en `working` sin salida (reproducido de forma simulada).

**Corrección mínima (autorizada) — `bindingPolicy.ts` y `folderBinding.ts`:**
- `sameEntry` espera la respuesta de `isSameEntry` como máximo `SAME_ENTRY_TIMEOUT_MS` (5 s). Si no responde, devuelve `{ same: false, comparable: false }`: **«identidad no comprobable»**, distinta de «otra carpeta» (`comparable: true`). Nunca devuelve `same: true` por falta de respuesta, no prueba la otra dirección (esperaría otra vez lo mismo al mismo navegador) y una respuesta tardía (o un rechazo tardío) no cambia nada.
- Todas las comparaciones del recorrido usan la misma función acotada: `decideBinding`, la reevaluación de `adoptBinding` y `bindingHolds`. El primer plazo no traslada el bloqueo al siguiente paso.
- **Decisión humana:** `decideBinding` ya trata una comparación no comprobable como `duplicate-instance` con `comparable: false`: nunca «misma carpeta» por compartir proyecto, instancia, nombre o manifiesto; hace falta confirmar la adopción; y **no se hereda la línea base** (`lastSeen = null`). El controlador ahora informa `reason: 'identity-not-verifiable'` (antes, `duplicate-instance`) y la tarjeta lo dice aparte de «otra copia».
- **Reevaluación al adoptar:** la firma de la decisión incluye `comparable`. Si al adoptar la comparación contesta distinto que al decidir (o al revés, o una respuesta tardía dice «misma»), la decisión es obsoleta (`stale-decision`) y no se aplica.
- **`bindingHolds` sigue conservador:** un handle que no se puede comparar da `handle-not-comparable`; no autoriza escribir (guardado y `open` quedan bloqueados, sin escrituras).
- Tras adoptar: se verifican manifiesto, cadena y HEAD (`verify`); como la línea base no se hereda, el HEAD es nuevo para este vínculo y pide confirmación (`advanced-by-other`) antes de ofrecer guardar.
- Comparar no escribe archivos ni toca HEAD ni commits. El registro solo cambia tras la confirmación y las verificaciones exigidas (`adoptBinding` bajo cerrojo, una escritura).
- Las guardas `alive` de I-2b siguen vigentes: una operación obsoleta no modifica `record`, `dir`, `decision` ni la fase (probado también con la comparación colgada).

**Pruebas:**
- `binding.test.ts` (4 nuevas): comparación sin respuesta (sin otra dirección, respuesta y rechazo tardíos sin efecto, comparación normal igual); mismo proyecto/instancia/nombre/manifiesto no bastan y adoptar exige confirmar, sustituye el registro y no hereda `lastSeen`; cambios de respuesta entre decidir y adoptar → `stale-decision` sin tocar el registro; comparación normal → `already-bound` sin escribir.
- `folderBinding.test.ts` (5 nuevas): elegir otra vez la misma carpeta con el handle persistido sin respuesta → `needs-adoption` con `identity-not-verifiable`, sin escrituras ni cambios del registro, sin guardar, y tras confirmar: `lastSeen` nulo, HEAD y cadena verificados, `advanced-by-other`, no se puede guardar hasta confirmar el avance y entonces sí; respuesta tardía «misma» sin efecto; `bindingHolds` conservador (`blocked`/`handle-not-comparable`, ninguna escritura); operación invalidada mientras espera (sin decisión, sin registro, `stale`); comparación normal → `connected`.
- **Controles de mutación:** si el plazo no vence fallan 2; si el plazo devuelve «misma» fallan 6; si devuelve «comparable» (carpetas distintas) fallan 5; sin la comprobación `comparable` en `bindingHolds` falla la prueba de `bindingHolds`. **No detecta nada** quitar el paso del plazo a la reevaluación de `adoptBinding` (con el valor por defecto de 5 s el resultado es el mismo, solo más lento): no se presenta como protección probada.
- E2E (`versioned-folder.mjs`, escenario **S13**): `isSameEntry` que no responde (las dos siguientes llamadas) al elegir de nuevo la misma carpeta → «identidad no comprobable» con la tarjeta diciéndolo, sin «Guardar versión» y sin escribir; adoptar → `advanced-by-other` (nada heredado); confirmar el avance → recién entonces se ofrece guardar; HEAD sin cambios.

**Límites que permanecen:**
- Simulado: promesas que no se resuelven y manejadores OPFS; **no** es Chrome real ni el selector nativo. **M-F3 hay que repetirla en Chrome real.**
- En Chrome real, **tras elegir la carpeta quedan hasta ~5 s de espera por cada comparación** (decidir, y adoptar) además de las lecturas; no es una medición.
- Si el handle persistido sigue colgado, el registro conserva ese handle hasta que la persona confirme la adopción; sin confirmar, `open`/guardado siguen bloqueados.
- **No** se ha generalizado la liberación de `choose()` ante cualquier espera (selector, `queryPermission` del handle elegido, lecturas, escrituras de metadatos): solo se cubre el bloqueo identificado. Si `choose` se cuelga en otro punto sigue sin salida; ampliarlo exigiría distinguir si una escritura pudo empezar.
- Cambia el comportamiento de `sameEntry` para todo consumidor del módulo (solo cuando `isSameEntry` no responde en 5 s).
- Instrumentación temporal I-2c **retirada por completo** (`diag.ts` borrado, `controller.ts` sin cambios; sin recuadro).

## Otros comportamientos observados (no son fallos; quedan fijados por las pruebas)
- Una versión publicada cuya respuesta se perdió (`unknown` → `published`), una carpeta recién adoptada y una carpeta reabierta con un HEAD que este vínculo no ha visto piden **«Confirmar y continuar»** antes de guardar (§6.4 de P1-04e): conservador, por diseño.
- Tras cortar el acceso, la tarjeta queda en `denied` hasta «Reconectar».

---

## Adenda — cierre de la validación automática del §7.4 (SHA `6d010ad`)

Esta adenda se añade al final y **no sustituye ni corrige** nada de lo anterior; las secciones previas son la cronología histórica. Los datos son los de las ejecuciones de esta ronda, sobre `6d010ad1da48249f05f43cd6499095c7808b32d6`, con servidores locales propios. Los resultados de la sesión manual D30 están en `RESULTADOS-SESION-MANUAL.md` y no cambian aquí.

### 1. Batería automática sobre `6d010ad`

| Comprobación | Resultado |
|---|---|
| `npx tsc -b` | exit 0 |
| `npx oxlint` | 17 avisos, el mismo conjunto (archivo y regla) que el `regression/lint.txt` histórico; ninguno nuevo |
| `npm test` | 992 pruebas: 989 PASS, 0 FAIL, 3 `todo` históricos |
| `npm run build` y `npm run check:dist` | `dist is clean (no harness, none of 18 experimental markers)` |
| `versioned-folder.mjs` (17 escenarios, sin `--only`) | EN 17/17, DE 17/17, ES 17/17 |
| `folder-gate.mjs` en desarrollo y en producción (`--preview`), Chromium, Firefox y WebKit × DE/EN/ES | ok en las 9 combinaciones de cada una |
| F02/F14 en desarrollo (`save-bytes.mjs` + `compare-successive-f02.mjs`) | **intermitente** (ver §2); no se da por superado en desarrollo |

El escenario S14 se ajustó antes (commit `6d010ad`) para fijar `navigator.language` con el idioma de la ejecución: con `localStorage` bloqueado la app recurre al idioma del navegador, y sin ese ajuste S14 fallaba en DE y ES por el arnés, no por el producto.

### 2. F02/F14 en desarrollo: fallo intermitente y causa

- **Síntoma:** en una ejecución de la batería, el primer guardado salió con SHA-256 `04f74d19…` en lugar de `97ccf567…`, mismo tamaño (23.319 bytes), y `compare-successive-f02.mjs` informó que ya no coincidía con la referencia de f-1.
- **Comparación A/B** (dos copias aisladas con `git archive`, `npm ci` con el mismo lockfile —SHA-256 `ac7b32f4…44eed4`— y cachés de Vite independientes; Node 24.18.0, npm 11.16.0, Vite 8.3.5, Playwright 1.65.0, Chromium 158.0.8127.18; misma semilla `20261119`, `--lang en`, `--realistic-handles`):
  - A = `512736455839d8c1a0cdb132dce516166ba6aa40` y B = `6d010ad1da48249f05f43cd6499095c7808b32d6`.
  - El resultado `97ccf567…` o `04f74d19…` **varía entre ejecuciones del mismo SHA**, en A y en B, con caché fría y con caché caliente. No depende del SHA ni de la caché. Entre `5127364` y `6d010ad` solo cambia el escenario S14, que `save-bytes.mjs` no usa.
  - Con ejecuciones que daban `97ccf567…`, `compare-save-bytes.mjs` dio A y B idénticos (4 archivos, 10 estados de pantalla).
- **Causa identificada** (instrumentando `crypto.getRandomValues` solo en las copias aisladas): el arnés `save-bytes.mjs` sustituye `crypto.getRandomValues` por un único generador determinista para toda la página. `newIdentity`, del almacén de vínculos experimental (`bindingStore.ts`, `identity.ts`), saca 16 bytes de ese mismo generador de forma asíncrona. Según el momento en que ocurra respecto a la composición del IFC, el sorteo se cuela en medio de la generación (en la ejecución mala, en la posición 112, entre `addCatalogGroups` y `addStoreyText`: 265 sorteos frente a 264) y desplaza los GlobalIds posteriores.
- **Contenido:** al sustituir los GlobalIds por un marcador, los archivos «bueno» y «malo» son idénticos. Esa normalización fue **solo diagnóstica** y no se usa para declarar F02 superada.
- **Hipótesis no demostrada:** que el orden dependa de la velocidad relativa de la apertura de IndexedDB y de la composición. Una comprobación de si la secuencia mala era la buena con un sorteo menos, en el orden del archivo, dio negativa; no se afirma ese mecanismo exacto.
- **El arnés de desarrollo NO se ha corregido** y no se afirma que sea determinista.

### 3. F02/F14 en producción: validación

Configuración: `npm run build` sin `VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE`, `npm run check:dist` limpio (sin ningún marcador experimental ni `VersionedFolderCard` en `dist`) y servidor `vite preview` propio. Cinco ejecuciones consecutivas, cada una con su `--out`:
`node scripts/e2e/save-bytes.mjs --realistic-handles --lang en --seed 20261119 --url <preview> --out <dir>` y `node scripts/e2e/compare-successive-f02.mjs <dir>` contra la referencia histórica sin modificar.

| Ejecución | A-download = B-1 (byte a byte) | Coincide con la referencia | `compare-successive-f02` |
|---|---|---|---|
| 1 a 5 | sí, en las cinco | sí, en las cinco | exit 0 en las cinco |

Hashes (SHA-256 completos, idénticos en las cinco ejecuciones):

| Archivo | SHA-256 |
|---|---|
| `A-download.ifc` | `97ccf56779f7367fa050830c14fbd1daf6f47339ab14144878c55ba1f0b62442` |
| `B-1-first-save.ifc` | `97ccf56779f7367fa050830c14fbd1daf6f47339ab14144878c55ba1f0b62442` (referencia de f-1) |
| `B-2-overwrite.ifc` | `177f2c035234016377258b6a7790dbc729a7fabea25805353788c26dc5807354` |
| `B-3-save-as-renamed.ifc` | `be6a4d464a075770037fb28e2b16834d1d1d1893ea2de890ec64b5cef2127dd6` |

- **Cobertura del escenario:** en cada ejecución, 4 archivos y 10 estados de pantalla; tres escrituras (`Straße Ärzte Ñandú.ifc` dos veces y `Renamed Project.ifc`). Cada manifiesto registra un error en `errorsB`: es el fallo de escritura deliberado «disk full» del escenario, el mismo que en desarrollo. Los nombres de pasos y los estados de pantalla coinciden con los de una ejecución de desarrollo.
- **Oráculo de conservación de datos** (igual en las cinco; los guardados posteriores se juzgan por el oráculo y no por los hashes de f-1): B-2 conserva el catálogo (99 líneas, 122 `IFCGROUP`) y el ajuste de vista por defecto, que f-1 perdía; B-3 conserva además el conjunto de propiedades de unidades. La numeración de entidades (`#id`) posterior al primer guardado difiere de f-1: es una diferencia intencionada ya declarada.

### 4. Aceptación técnica de F02/F14

- **Aceptada solo para producción:** con el build de producción servido por `preview`, el primer guardado es idéntico byte a byte a la referencia histórica en 5 de 5 ejecuciones consecutivas. Cinco ejecuciones respaldan la estabilidad en esa configuración; no son una prueba de determinismo absoluto.
- **No aceptada para desarrollo:** el arnés de desarrollo sigue siendo intermitente por la interferencia descrita. No se ha cambiado ningún generador, arnés, referencia ni criterio.

### 5. Recomendación y reservas

- **§7.4 (criterios automáticos): GO técnico condicionado** a que la persona responsable acepte expresamente que F02/F14 se valida sobre producción y no sobre el arnés de desarrollo.
- **D30 (aceptación documental): sin cambios.** M-F3 y M-F6 **permanecen PARCIAL**: «Reconectar» y la recuperación automática del permiso no funcionaron en Chrome real (causa desconocida) y el límite L1 sigue abierto. Las condiciones y la evaluación están en `RESULTADOS-SESION-MANUAL.md`.
- **Autorización de fusión:** es una decisión aparte y no se concede en este documento.

> **Cierre formal y deuda técnica:** la decisión (D30 aceptado con 7 PASS y 2 PARCIAL; §7.4 aceptado con limitación documentada; cierre técnico de P1-04f-4 sin fusión ni despliegue) y las tres tareas abiertas **TD-F4-01**, **TD-F4-02** y **TD-F4-03** están en [`CIERRE-Y-DEUDA-TECNICA.md`](CIERRE-Y-DEUDA-TECNICA.md).

### Corrección a la adenda anterior (§2: comparación A/B y caché) — 2026-11-21

Al preparar P1-05a se descubrió que las comprobaciones de «servidor parado» de las rondas anteriores no funcionaban (la salida de `netstat` de este equipo está en alemán, «ABHÖREN», y el `grep LISTENING` nunca coincidía). Con `--strictPort`, los servidores que se creyó haber parado siguieron vivos y **los arranques posteriores en el mismo puerto fallaron sin que se notara**. Consecuencia para el §2:
- **Las «copias aisladas» A y B no se probaron cada una con su propio código.** Todas las ejecuciones del diagnóstico llegaron al mismo servidor de desarrollo, que servía el repositorio principal (`6d010ad`, con la zona experimental). Lo que **sí** vale: el resultado `97ccf567…` o `04f74d19…` varía **entre ejecuciones contra un mismo código servido**, y la instrumentación de `crypto.getRandomValues` (el sorteo de 16 bytes de `newIdentity` que a veces se cuela en medio de la composición del IFC, posición 112) explica la divergencia. Esa causa se mantiene.
- **No está demostrado** que el resultado no dependa del SHA entre las dos versiones ni de la caché de Vite (fría o caliente): esas comparaciones no se hicieron con servidores independientes. Entre `5127364` y `6d010ad` solo cambia el escenario S14, que `save-bytes.mjs` no usa, así que el SHA es muy improbable como causa, pero es una inferencia, no una medición.
- **La validación de producción (§3) no se ve afectada en lo esencial:** se hizo contra un `vite preview` de `dist` recién compilado del propio repositorio, y su resultado (5 de 5 ejecuciones idénticas a la referencia) se ha vuelto a observar en P1-05a con servidores verificados por la ruta del proceso. El §4 (aceptación de F02/F14 solo para producción) se mantiene.
