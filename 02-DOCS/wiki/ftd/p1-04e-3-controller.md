---
title: "P1-04e-3 — Controlador FolderBinding, arnés de desarrollo y sesión manual"
status: in-review
created: 2026-11-19
author: bimnodes
branch: feat/p1-04e-3-controller
---

# P1-04e-3 — Controlador `FolderBinding`, arnés de desarrollo y sesión manual

## Intent
Tercera y última entrega de P1-04e (plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04e_Plan_Vinculo_Migracion_v0.1.md` v0.2, §6, §7, §9, §10 y §11; D11-D18): el controlador que une las piezas ya entregadas (adaptador, `recover`, almacén de versiones, registro y política de vínculos, migración) en el flujo de reapertura, permisos, concurrencia y `advanced-by-other`; el arnés de desarrollo para la sesión manual; y el procedimiento y las plantillas de evidencia de esa sesión.

## Estado actual (2026-11-19, tras la cuarta auditoría independiente (2026-11-19, SHA `513cf3461226870835c82e396e70300c3f93991c`)): este PR NO se fusiona todavía
- **Código:** aprobado; **no se requiere modificar código funcional.** Esta sesión de cierre solo toca documentación y evidencias.
- **Sesión manual M1-M11:** ejecutada en Chrome y en Edge (Edge en **modo híbrido**: perfil de pruebas separado, botones pulsados por control remoto, diálogos nativos atendidos por la persona; no equivale a que una persona haga cada clic). M12 excluida.
- **Hallazgos H1, H2 y H3: CERRADOS** como hallazgos bloqueantes por la cuarta auditoría. H1 y H3 eran no bloqueantes; **H2** (limitación del navegador, sin defecto de código demostrado) quedó **bloqueante de aceptación documental hasta que el plan P1-04e v0.3 recogió la diferencia entre permiso concedido por la API y cambio pendiente de aplicar: esa verificación documental ya se ha superado** y el plan v0.3 está aprobado.
- **Límites que se mantienen documentados** (no se amplía el alcance de las pruebas): Edge en modo híbrido; M7 sin archivo vacío de escritura cortada; M10 sin escrituras realmente simultáneas; M11 sin otro dispositivo; falta la captura de pantalla de M11 en Chrome.
- **Pendiente antes de poder verificar la condición de fusión:** (1) **firma y persona responsable** de las plantillas de Chrome y Edge (las completa quien ejecutó la sesión; Claude Code no firma en su nombre); (2) **revisión visual de las capturas** por la persona responsable (pendiente de su confirmación personal). La **anonimización hacia delante de M11 está aplicada** con su autorización expresa (63 sustituciones, registros derivados identificados, sin reescribir el historial). Los 11 `build.txt` históricos quedan **fuera de este PR** (limpieza documental posterior).
- **No se fusiona todavía.** Tras la firma y la privacidad se devuelve el SHA final y el diff documental de cierre para verificar la condición de fusión.

### Historial de auditorías de este PR (decisiones conservadas; el estado actual es el de arriba)
| Auditoría | SHA | Resultado |
|---|---|---|
| 1.ª | `29c7a04` | Correcciones necesarias (4 defectos): corregidas en `053d59f` |
| 2.ª | `053d59f` | Una vía residual (adopción automática de `evaluate`): corregida en `1ac5ed6` |
| 3.ª | `1ac5ed6` | **Código aprobado para iniciar la sesión manual** (no para fusionar) |
| Aceptación | `65d40fd` | H1, H2 y H3 clasificados; fusión no autorizada; trabajo documental autorizado |
| 4.ª | `513cf34` | **Plan P1-04e v0.3 aprobado; H1, H2 y H3 cerrados como bloqueantes**; sin cambios de código |

## Primera auditoría independiente (PR #90, SHA `29c7a048833b34998e576f647478f641312fac4b`): CORRECCIONES NECESARIAS
Dictamen: **no fusionar**; cuatro defectos en los límites de seguridad del controlador. Se corrigen aquí sin ampliar el alcance (sin P1-04f, sin tocar la interfaz ni el guardado IFC de producción). **Segunda auditoría pendiente.** La sesión manual M1-M11 sigue **PENDIENTE**.

| # | Defecto verificado | Corrección | Pruebas |
|---|---|---|---|
| 1 | `verify()` leía el registro pero seguía con uno antiguo si fallaba la lectura, y no comprobaba que el vínculo siguiera activo ni que su handle fuese físicamente la carpeta usada | `bindingHolds()`: el registro **se lee sin error**, **existe**, está **activo** y su handle es **la misma entrada** (`isSameEntry`; si no se puede demostrar, **bloquea**). Códigos: `store-*`, `binding-removed`, `binding-replaced`, `handle-replaced`, `handle-not-comparable`. En `save`, **dentro del cerrojo `unifc:<instancia>:head`** se toma además el cerrojo del registro `unifc:project:<proyecto>:binding` **durante toda la escritura** y se vuelve a comprobar (mismo vínculo, mismo `boundAt`); la adopción toma el mismo cerrojo, así que espera al guardado. Tras un guardado verificado, `lastSeen` se escribe **bajo ese cerrojo y solo si el vínculo sigue vigente**; si `store.put` falla o el vínculo cambió, el resultado es `saved` con `code: registry-not-updated`, `data.lastSeenPersisted: false` y mensaje: no se presenta como persistido | A1, A2 (dos controladores con almacén y cerrojos compartidos: sustitución por otra instancia; copia física con el mismo `instanceId`), A3, A4 (la adopción espera a la escritura), A5 (`put` y `get` fallan) |
| 2 | `confirmAdoption()` ejecutaba `adoptBinding()` antes de verificar nada | Orden nuevo: confirmación → **relee el manifiesto físico** y lo compara con lo que la persona vio (proyecto e instancia incluidos; si cambió: `stale-decision`) → permiso y disponibilidad → **`recover(mode:'chain')`** completo y sin bloqueos (`chainBlockers`: bifurcación, HEAD dañado, incompleto, commit pendiente ajeno, datos de otro proyecto) → testigo vigente → manifiesto otra vez → **solo entonces**, bajo el cerrojo del registro, `adoptBinding` (que revalida la decisión frente al registro). Cualquier fallo deja el vínculo anterior activo y el registro intacto | B1 bifurcación, B2 HEAD dañado, B3 diagnóstico incompleto, B4 pendiente ajeno, B5 manifiesto cambiado entre `choose()` y `confirmAdoption()`, B6 época invalidada **en cada llamada** de la adopción, B7 |
| 3 | `choose()` creaba un manifiesto nuevo cuando faltaba o estaba vacío sin respaldos, aunque hubiera datos | `signsOfUse()`: antes de escribir una identidad, `unifc/` solo puede contener **nada**, un `unifc.json` **vacío** (creación interrumpida) o basura del sistema (`.DS_Store`, `desktop.ini`, `Thumbs.db`). Cualquier otra cosa (HEAD, commits, blobs, respaldos, archivos ajenos) o no poder listar → **no se escribe nada**: `blocked`, `existing-storage` / `storage-unverified`, con `blockers` y las entradas encontradas | C1 ausente con commits y HEAD, C2 vacío con versiones, C3 commits de otro proyecto, C4 carpeta nueva, C5 vacío solo vs. usada, C6 no inspeccionable |
| 4 | `migrate` no comprobaba la cancelación entre crear el diario y empezar el respaldo | `createPair` comprueba `signal` **entre** el diario verificado y el `.bak` (y antes de cada reintento de un nombre ocupado); el diario ya creado **se conserva**; resultado `aborted` | D1 (testigo invalidado tras verificar el diario: sin `.bak`, sin copia legible, manifiesto intacto, `aborted`), D2 (control sin cancelación) |

**E07 endurecida.** Antes aceptaba hasta 2 `createIfAbsent` tras el cambio de proyecto, lo que permitía justo el defecto 4. Ahora distingue **lo ya iniciado** (la llamada en curso cuando cambia el proyecto, y como mucho una escritura más **del mismo paso**: el blob que se está guardando, el diario que se está creando) de **una operación nueva** (cualquier escritura de otra clase: un respaldo tras el diario, un commit tras un blob, HEAD, el manifiesto), que **no puede empezar**. La única excepción es el registro del resultado (`result.<intento>.json`) de una migración cuya sustitución del manifiesto ya había empezado.

**Límites que se mantienen.** Los cerrojos son de **un mismo perfil** (Web Locks); entre perfiles, navegadores o equipos no hay exclusión y no se promete. La relectura del manifiesto de la adopción y su `adoptBinding` no son atómicas respecto a un cambio físico de la carpeta; lo detecta la verificación posterior, no un cerrojo.

## Segunda auditoría independiente (PR #90, SHA `053d59fc5c405e3a578c25c585fe30036db9a004`): una vía residual
Los cuatro defectos anteriores quedaron corregidos en sus rutas principales; la auditoría encontró una **vía automática** que aún adoptaba antes de verificar. _(Estado en aquel momento; la tercera auditoría aprobó después el código: ver el historial de auditorías.)_ La sesión manual M1-M11 sigue **PENDIENTE**.

| Punto | Defecto | Corrección |
|---|---|---|
| 1 | `evaluate()` llamaba a `adoptBinding()` en la adopción automática (`createdNow && unknown-instance`) **sin verificar la cadena** | `checkCandidate()` (compartido con `confirmAdoption`, así que **las dos rutas verifican igual y en el mismo orden**): el manifiesto físico es exactamente aquello de lo que se decidió (la identidad que creó esta operación), permiso, `recover(mode:'chain')` completo y verificado sin bloqueos (HEAD no oficial y commits pendientes ajenos incluidos), testigo, manifiesto otra vez. Si falla: `blocked`/`failed` con motivo y el registro **no se toca** |
| 2 | El callback del cerrojo `unifc:project:<proyecto>:binding` no comprobaba el testigo | `alive(token)` **dentro** del callback, antes de `adoptBinding`; si es obsoleto no se modifica IndexedDB y el resultado es `stale` (también en `confirmAdoption`) |
| 3 | `choose()` pasaba `createdNow \|\| createdFolder`: crear el directorio `unifc/` autorizaba adoptar un manifiesto ajeno | `evaluate` recibe ahora **el `instanceId` que esta operación escribió** (`choose`: el generado y verificado tras escribir; migración: el planificado) o `null`. Solo se adopta automáticamente si la decisión es `unknown-instance` **y** el manifiesto trae ese mismo `instanceId`. `createdFolder` ya no autoriza nada (solo se informa en `data`); un manifiesto de otro escritor sigue la política normal y pide confirmación |

**Pruebas de regresión.** R1 (HEAD dañado y commit ajeno aparecen durante la preparación: registro intacto, sin conexión anunciada, solo se escribió el propio manifiesto), R2 (la adopción espera el cerrojo, cambia el proyecto, se libera: no se registra, obsoleto), R3 (esta operación crea `unifc/`, otro escritor crea `unifc.json` formato 2: sin adopción automática, confirmación explícita), R4 (carpeta nueva y sana: preparación, adopción, guardado, reconexión), R5 (migración válida se vincula; si la carpeta se vuelve insegura justo después de migrar y antes de vincular, el registro no se toca y la migración se informa tal como fue). Contra el código anterior R1, R2, R3 y R5 fallan; R4 es de no regresión.

**Sin falsas garantías.** `checkCandidate` y el cerrojo del registro solo cubren pestañas del mismo perfil; entre navegadores, perfiles o equipos no hay atomicidad ni exclusión, y la relectura del manifiesto no impide un cambio físico posterior (lo detecta la verificación siguiente). Además se corrige la advertencia `no-unsafe-optional-chaining` de la prueba C: el lint vuelve a las 13 advertencias preexistentes, sin errores.

## Scope
Módulos nuevos más cambios aditivos; **la aplicación no usa nada de esto**: ningún botón, ninguna modificación de la interfaz, ninguna conexión con el abrir/guardar IFC actual (una prueba comprueba que ningún archivo del producto importa estos módulos). Cloudflare y el diseño no cambian. El código experimental y el arnés **no están en la compilación de producción** (`npm run check:dist`, prueba automatizada).
- `src/projectFolder/binding/folderBinding.ts` — `createFolderBinding(opciones)`: el controlador, independiente de React.
- `harness/p1-04e.html` y `harness/p1-04e.ts` — el arnés (solo servidor de desarrollo).
- `scripts/check-dist.mjs` (`npm run check:dist`) — demuestra que `dist/` no contiene el arnés ni el código experimental.
- `scripts/e2e/harness-smoke.mjs` — comprobación en navegadores reales de que el arnés carga y de que el controlador responde con IndexedDB real.
- `02-DOCS/wiki/sdd/evidence/p1-04e/` — procedimiento común y plantillas de Chrome y Edge.
- Cambios aditivos: `versionStore.ts` (`expectedHead` y `signal` en `save`), `migration.ts` (`signal` antes de cada paso que escribe, también entre el diario y el respaldo), `folderFakeFs.ts` (permisos con gesto, carpeta desaparecida; solo pruebas), `tsconfig.app.json` (incluye `harness/`), `package.json` (`check:dist`).
- No se duplica nada: cada decisión sale de `decideBinding`/`adoptBinding`, cada diagnóstico de `recover`, cada migración de `migrate`/`planMigration`, cada guardado de `createVersionStore`.

## Estados (`FolderState.phase`) y responsabilidades
| Fase | Significa | Quién la fija |
|---|---|---|
| `idle` | nada vinculado para este proyecto | `open` sin registro |
| `no-project` | el proyecto no tiene GlobalId válido: no se vincula (el guardado de siempre sigue) | `open`/`choose` |
| `unsupported` | este navegador no tiene selector de carpetas | `open`/`choose` |
| `working` | una operación **de este proyecto** está en curso (nunca se ve en otro) | cualquier operación |
| `needs-permission` / `denied` | el permiso vuelve a `prompt` / fue rechazado | `open`, `reconnect`, antes de escribir |
| `unavailable` | la carpeta no está (movida, borrada, desmontada) o no responde | verificación |
| `needs-adoption` | hay que confirmar: otra instancia, copia física (`duplicate-instance`), carpeta que este navegador no conoce, sustitución del vínculo activo | `choose`, `open` |
| `needs-migration` / `manifest-empty` | manifiesto formato 1 / vacío | verificación |
| `foreign-project`, `foreign`, `read-only` | manifiesto de otro proyecto / ajeno o ausente / de formato futuro o inválido | verificación |
| `observing` | HEAD observado en modo `head`; la cadena aún no está verificada: **no se escribe** | `open`, `reconnect` |
| `blocked` | diagnóstico incompleto, bifurcación, datos de otro proyecto, HEAD no oficial, commit pendiente de otro escritor | verificación |
| `advanced-by-other` | HEAD avanzó por otro escritor (o este navegador nunca lo vio): se puede leer; el primer guardado exige confirmación | verificación |
| `connected` | manifiesto, instancia y cadena completa verificados: se puede guardar | verificación |
| `failed` | un fallo con motivo (registro, selector, etc.) | cualquiera |

Cada operación devuelve `{ok, status, stale, code, message, data}`: `stale` dice que el testigo ya no valía al terminar (la pantalla no se tocó) y `status` sigue siendo la verdad.

## Permisos (§6.1)
- `queryPermission` **nunca abre un diálogo**; con `prompt` el estado es `needs-permission` y nada más.
- **`reconnect` pide `requestPermission` LO PRIMERO, en el mismo turno del gesto del usuario, sin ninguna espera antes** (la prueba marca el gesto solo durante la parte síncrona de la llamada: si el controlador esperase antes, el navegador simulado lo rechazaría). Sin gesto, no se concede.
- `denied`: **ningún reintento automático** y ninguna escritura; solo un nuevo gesto vuelve a preguntar.
- El permiso se **consulta de nuevo antes de cada operación que escribe** (guardar, migrar, preparar una carpeta).
- **`denied`** es un rechazo comprobado **antes** de empezar a escribir. **`unknown`** es que una escritura pudo empezar y no se puede determinar su resultado: nunca se declara fracaso definitivo si el archivo pudo publicarse. Tras `unknown` el estado pasa a `needs-permission`/`denied` y, al recuperar el permiso, la verificación ve lo que hubiera (y reintentar el mismo contenido da `unchanged`, sin duplicar).

## Validación antes de escribir (§6.2)
En el orden del plan: 1 el handle responde · 2 `unifc.json` existe y es legible · 3 formato válido · 4 `projectId` correcto · 5 `instanceId` correcto (o adopción explícita) · 6 **`recover` en modo `chain`, completo, verificado y sin `repairBlockers`** (más: HEAD oficial, y ningún commit pendiente de otro escritor) · 7 HEAD frente a `lastSeen`. El modo `head` solo observa. **`save` repite toda la verificación al guardar.** Un diagnóstico incompleto, una bifurcación, un HEAD dañado o una identidad discordante bloquean sin escribir ni adoptar nada.

## Concurrencia (§7)
- **Época global y testigo `(projectId, época)`** por operación; cambiar de proyecto, reiniciar o empezar otra operación incompatible lo invalida. Se comprueba tras las esperas relevantes y **antes de cada paso que escribe** (`AbortSignal` hasta `recover`, `migrate` —antes de las copias, de la copia legible y de sustituir el manifiesto— y `save` —antes del blob, del commit y de HEAD—).
- Un selector que termina tras cambiar de proyecto **se descarta y su carpeta ni siquiera se guarda**; «working» de un proyecto **no se ve nunca en otro**.
- **No se deshace ni se niega lo ya iniciado.** Una escritura en curso termina; un `saved` verificado se informa tal cual (con `stale: true`) y mueve `lastSeen`, que es lo verdadero de la carpeta; el resto lo asienta la siguiente verificación.
- **Una operación que cambia cosas por proyecto a la vez** (`busy`); entre pestañas del mismo perfil, los cerrojos Web Locks: **`unifc:<instancia>:head`** (el almacén de versiones, con `lockKey: unifc:<instancia>`), `unifc:<instancia>:blobs:<hash>` (los blobs) y **`unifc:project:<proyecto>:binding`** (el registro: las adopciones y el `lastSeen` posterior a un guardado; se toma **después** del de HEAD, nunca al revés) y **`unifc:project:<proyecto>:manifest`** (la migración: antes del manifiesto 2 no existe instancia, así que la clave es la del proyecto; desviación del plan documentada).
- **Comparación bajo el cerrojo:** `save` pasa `expectedHead` al almacén de versiones, que compara el HEAD oficial **bajo su propio cerrojo** y no escribe nada si cambió (`head-moved`): es un compare-and-swap dentro del perfil, no entre navegadores.
- **No hay exclusión entre navegadores, perfiles ni equipos, y no se promete.** Otros escritores se **detectan** (`advanced-by-other`, bifurcación atribuida por `clientId`), nunca se mantienen aparte.

## `advanced-by-other` (§6.4)
Si HEAD avanzó mediante otro `clientId` —o este navegador nunca vio la carpeta (`unseen`: una copia adoptada, una carpeta migrada con versiones, un vínculo nuevo)—, se permite leer y **el primer guardado exige confirmación explícita**, **ligada al `commitId` exacto observado** (con su generación, escritor e instancia). Antes de guardar se verifica de nuevo: si HEAD ya no es ese commit, **la confirmación se invalida y se detiene** (`needs-confirmation`); y si cambia entre esa verificación y la escritura, el almacén lo detecta bajo su cerrojo (`head-moved`) y no escribe. **`lastSeen` solo se actualiza tras `saved` o `unchanged` verificados** (con el escritor de ese commit en `unchanged`), leído de nuevo del registro; nunca al confirmar, ni al empezar a guardar, ni tras `conflict`, `unknown` o cualquier fallo. **Un commit pendiente de otro escritor nunca se continúa** (`blocked`/`foreign-pending`); uno propio (mismo `clientId`) se termina con el mismo contenido.

## Migración y vínculo desde el controlador
`choose` crea `unifc/` y, si no hay manifiesto (o está vacío y no hay respaldos) **y la carpeta no muestra ningún uso anterior** (ver la auditoría), escribe **directamente un manifiesto formato 2** con una identidad nueva, lo verifica, y lo vincula sin más **solo** si es una carpeta que acaba de crear con otra identidad y no hay otro vínculo activo (la elección de la carpeta es la confirmación); cualquier otro caso pide la adopción. Un formato 1 → `needs-migration`; `previewMigration` (solo lee) y `confirmMigration` (con el `migrationId` exacto; consulta el permiso antes y re-observa la carpeta después, sea cual sea el resultado). Tras migrar, la carpeta se vincula con la confirmación de la propia migración si nada lo impide.

## Pruebas
- `folderBinding.test.ts` — **63 pruebas** (38 de la primera entrega, E07 endurecida, 20 de regresión de la primera auditoría —A1-A5, B1-B7, C1-C6, D1-D2— y 5 de la segunda —R1-R5—): E06 (cambio de proyecto con el selector abierto; dos selectores), E07 (**cambio de proyecto en cada operación** de la preparación, la migración y el guardado: ninguna escritura que confirma empieza después; lo ya iniciado), E08 (doble clic; dos pestañas con cerrojo común y HEAD que cambia bajo el cerrojo; dos migraciones), E09 (consulta sin diálogos; gesto síncrono; denegado sin reintentos; sin carpeta cargada), E10 (revocación antes de escribir; **con escritura posiblemente en curso → `unknown`**; revocación en **cada operación** del guardado y de la migración), E11 (carpeta desaparecida y nueve cambios de manifiesto; otra instancia; **copia física**; migración formato 1; restauración con respaldos que coinciden y contradictorios), E12 (otro escritor; confirmación ligada al commit; HEAD que cambia antes y entre la verificación y la escritura; `lastSeen`; pendiente ajeno y propio; modo `head`; incompleto, bifurcación y datos ajenos; HEAD dañado; `unchanged` sobre HEAD ajeno), E19 (sin GlobalId, sin selector, selector cancelado/denegado), locks por instancia.
- `noIntegration.test.ts` — **E20**: ningún archivo del producto importa `storage/` ni `binding/`; la interfaz y el guardado IFC no importan nada del controlador; el arnés no es alcanzable desde `index.html`, `vite.config.ts`, `src/` ni el script de build; `check-dist` pasa en limpio y falla con el arnés o con cualquiera de las cadenas experimentales.
- `versionStore.test.ts` — `expectedHead` (compare-and-swap bajo el cerrojo) y `signal` (ningún paso nuevo tras cancelar; HEAD oficial intacto).
- `npm test`: 842 pruebas, 839 correctas, 3 `todo` (OBJETIVO P1-05, ya existentes), 0 fallos.
- Conformidad (V01-V18 y K01-K05): 53/53 en el simulador, el adaptador FSA, OPFS en Chromium y OPFS en Firefox; WebKit no disponible (OPFS falla bajo Playwright/Windows).
- Arnés (`harness-smoke.mjs`, Chromium y Firefox): carga sin errores, el controlador responde con **IndexedDB real**, se crea un `clientId` de 128 bits, Firefox (sin selector) lo dice, un proyecto sin GlobalId es `no-project`; y un build de producción (`vite preview`) no sirve el arnés.
- `tsc -b`, lint (0 errores, los 13 avisos que ya existían), build, `check:dist`, E2E del recorrido y de carpeta: correctos (ver evidencias).

## Sesión manual (D6): procedimiento, plantillas y ejecución
`02-DOCS/wiki/sdd/evidence/p1-04e/`: [README](../sdd/evidence/p1-04e/README.md), procedimiento común y plantillas de Chrome y Edge con M1-M11 (M9 dividida en M9a/b/c). **Ejecutada el 2026-11-19** (Chrome por la persona responsable; Edge en modo híbrido); resultados observados, Logs y capturas en `manual/chrome/` y `manual/edge/`. _(Historial: la primera entrega de este PR dejó las plantillas en blanco y `PENDIENTE`; esa era la situación entonces, no la actual.)_ Cubren: permiso tras reiniciar por completo el navegador, revocación, migración de una carpeta formato 1 creada con el flujo real de P1-03, cierre de una migración a mitad (con «slow writes» en el arnés), sustitución de manifiestos (otro proyecto / otra instancia, por separado), copias físicas, Chrome y Edge sobre una misma carpeta y OneDrive.

## Riesgos y límites
1. **Resuelto por la sesión manual** (riesgo original: «la sesión manual no está hecha y puede cambiar el diseño de §6»): el permiso **vuelve a `prompt`** tras reiniciar y la reconexión exige un gesto, tal como el diseño suponía. Lo que la sesión añadió (permiso concedido por la API frente a cambio pendiente de aplicar) está en el plan v0.3 §6.1.1.
2. **Sin exclusión entre navegadores, perfiles o equipos**; un guardado verificado puede ser contradicho después. `expectedHead` y los cerrojos son del perfil.
3. **`lastSeen` y el registro dependen de IndexedDB**, que puede borrarse: se pierde el vínculo y se regenera el `clientId`, no el contenido; una carpeta ya con versiones se verá como `unseen` y pedirá confirmar.
4. **`advanced-by-other` es una confirmación, no una garantía:** quien confirma puede dejar cambios ajenos fuera del «último» (el historial los conserva).
5. **La migración usa un cerrojo por proyecto** (no por instancia) porque antes del formato 2 no hay instancia.
6. **Cada guardado verifica la cadena completa** (lecturas de hasta 50 MiB por blob distinto): puede tardar en proyectos con muchas versiones.
7. **Un guardado cuyo proyecto cambia a mitad** termina y se informa con `stale: true`; la pantalla no lo ve, y la siguiente apertura lo asienta.
8. **Un `unknown` por permiso perdido** deja la carpeta en un estado que solo se aclara al recuperar el permiso y verificar.
9. **Sigue sin comprobarse** (el selector real, el permiso tras reiniciar, la revocación, el cierre de una pestaña, OneDrive y dos navegadores sí se probaron en Chrome y Edge): **dos escrituras realmente simultáneas entre navegadores** (no se ejercitó `head-moved` entre navegadores), edición desde otro dispositivo en OneDrive, un archivo vacío de una escritura cortada en M7, el perfil real de Edge (se usó un perfil de pruebas), macOS, Safari, WebKit, Firefox y fallos reales del sistema operativo.

## Non-Goals
P1-04f (interfaz, botones, textos, indicador de compilación), conexión con el guardado IFC actual, Cloudflare, proyectos reales, M12, limpieza de `recovery/`, resolución de bifurcaciones.

## Tasks
- [x] `FolderBinding`: estados, permisos, verificación en el orden de §6.2, testigos, cerrojos por instancia, `advanced-by-other`, migración y vínculo
- [x] `expectedHead` y `signal` en el almacén de versiones; `signal` en la migración
- [x] Arnés de desarrollo, excluido del build, con comprobación automatizada (`check:dist`, E20)
- [x] Pruebas E06-E12, E19 y E20; conformidad y batería existente
- [x] Procedimiento y plantillas de la sesión manual M1-M11 (Chrome y Edge)
- [x] `tsc -b`, lint, `npm test`, build, `check:dist`, E2E del recorrido y de carpeta, humo del arnés
- [x] Correcciones de la primera auditoría independiente (4 defectos) con pruebas de regresión
- [x] Correcciones de la segunda auditoría independiente (adopción automática de `evaluate`) con R1-R5
- [x] Tercera auditoría independiente del código: **aprobado** para iniciar la sesión manual (SHA `1ac5ed6`)
- [x] Sesión manual M1-M11 en Chrome (persona) y en Edge (modo híbrido), con evidencia real en `02-DOCS/wiki/sdd/evidence/p1-04e/manual/`; **plantillas sin firmar**
- [x] Hallazgos H1, H2 y H3 clasificados por la auditoría de aceptación (SHA `65d40fd`) y **cerrados por la cuarta auditoría** (SHA `513cf34`); **plan P1-04e v0.3 aprobado**
- [x] Cierre documental: estados y referencias obsoletas corregidos; límites de M7, M10, M11 y Edge híbrido mantenidos; anonimización de M11 **aplicada** (autorizada por la persona responsable; commit independiente; historial no reescrito); ayudas de revisión visual y de firma preparadas
- [ ] Firma y persona responsable de las plantillas (la completa quien ejecutó la sesión)
- [x] Anonimización hacia delante de M11 (`{USUARIO}`, `{ORGANIZACION}`): autorizada y aplicada; originales solo en el historial de Git (aceptado por la persona responsable)
- [ ] Revisión visual de las 51 capturas por la persona responsable (pendiente de su confirmación personal)
- [ ] Revisión y merge por la persona responsable

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04e-3-controller/`: `tsc`, `lint`, `test`, `build`, `check-dist`, `e2e-journey`, `e2e-project-folder`, `e2e-storage-conformance`, `harness-smoke` (todos `exit=0`) y `conformance.json`/`.md`. Evidencias regeneradas tras la auditoría (el procedimiento de reproducción no cambia). Reproducir: `npm test`; `npm run build && npm run check:dist`; con `npm run dev` en marcha, `node scripts/e2e/storage-conformance.mjs --url … --out …` y `node scripts/e2e/harness-smoke.mjs --url … --out …`.

## Resultados de la sesión manual (resumen; detalle en las plantillas)
- **Confirmado en navegador real:** tras reiniciar, el permiso vuelve a `prompt` (Chrome y Edge); `Open` nunca abre un diálogo; sin confirmar un avance de otro escritor no se escribe; las migraciones interrumpidas (temprana y tardía) dejan el manifiesto original y se pueden repetir, y el diario huérfano no bloquea; renombrar o borrar la carpeta da `unavailable` sin escribir; manifiesto de otro proyecto → `foreign-project`; otra instancia → `needs-adoption`; copia física → `duplicate-instance`; Chrome y Edge sobre la misma carpeta no produjeron bifurcación; OneDrive: sin archivos vacíos ni conflictos.
- **Hallazgos, clasificados por la auditoría de aceptación (SHA `65d40fd`) y CERRADOS por la cuarta auditoría (SHA `513cf34`):** **H1** (tras «Nicht zulassen» el navegador devuelve `prompt`, no `denied`): no bloqueante de código; expectativa de M4 corregida. **H2** (Chrome: Save guardó con la revocación aún sin aplicar a la pestaña y avisó de recargar; tras recargar bloqueó; Edge M5b bloqueó de inmediato; Edge intento 1 no concluyente): limitación del navegador, sin defecto de código demostrado, **fue bloqueante de aceptación documental hasta que el plan v0.3 (§6.1.1, §10.1, riesgos 9-11) lo recogió; verificado y aprobado por la cuarta auditoría**, donde se separa permiso concedido por la API de cambio pendiente de aplicar. **H3** (la expectativa de M6 no contaba con el vínculo previo): no bloqueante; expectativa corregida.
- **Límites (no se presentan como superados):** Edge en modo híbrido; M7 sin archivo vacío de escritura cortada; M10 **sin escrituras realmente simultáneas** (no se ejercitó la comparación de HEAD bajo el cerrojo entre navegadores); M11 sin otro dispositivo; en Chrome falta solo la captura de pantalla de M11 (`M1.png` y `M2.png` sí existen, las guardó la persona responsable); el panel Registry no muestra la ruta del handle.
- **Plan:** `UniFC_P1-04e_Plan_Vinculo_Migracion_v0.1.md` actualizado a **v0.3** (documental; no cambia D11-D18 ni el texto de v0.2; ver su §14).
- **Privacidad:** anonimización hacia delante **aplicada** (ver [propuesta-anonimizacion.md](../sdd/evidence/p1-04e/propuesta-anonimizacion.md)); sin reescribir el historial; los 11 `build.txt` históricos quedan fuera del PR.

## Next step
Que la persona responsable (1) **firme** las plantillas de Chrome y Edge, (2) **revise visualmente las capturas** (ver [revision-visual-capturas.md](../sdd/evidence/p1-04e/revision-visual-capturas.md)). Con eso, se devuelve el SHA final y el diff documental de cierre para verificar la condición de fusión. Después, P1-04f (interfaz mínima), solo con autorización expresa.
