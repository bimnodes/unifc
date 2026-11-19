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

## Estado honesto: este PR NO se puede fusionar todavía
**La sesión manual M1-M11 (Chrome y Edge en Windows) NO se ha ejecutado.** Las plantillas de `02-DOCS/wiki/sdd/evidence/p1-04e/` están en blanco y marcadas `PENDIENTE`: nadie —ni el agente que las preparó ni una automatización— ha hecho esas pruebas. Hacen falta un clic humano y un navegador real (selector de carpetas, permiso tras reiniciar, revocación, cierre real de una pestaña, OneDrive, dos navegadores). M12 (apagado brusco) queda excluida de la autorización. **El PR se fusiona solo con la evidencia real completa y sin hallazgos bloqueantes abiertos.**

## Scope
Módulos nuevos más cambios aditivos; **la aplicación no usa nada de esto**: ningún botón, ninguna modificación de la interfaz, ninguna conexión con el abrir/guardar IFC actual (una prueba comprueba que ningún archivo del producto importa estos módulos). Cloudflare y el diseño no cambian. El código experimental y el arnés **no están en la compilación de producción** (`npm run check:dist`, prueba automatizada).
- `src/projectFolder/binding/folderBinding.ts` — `createFolderBinding(opciones)`: el controlador, independiente de React.
- `harness/p1-04e.html` y `harness/p1-04e.ts` — el arnés (solo servidor de desarrollo).
- `scripts/check-dist.mjs` (`npm run check:dist`) — demuestra que `dist/` no contiene el arnés ni el código experimental.
- `scripts/e2e/harness-smoke.mjs` — comprobación en navegadores reales de que el arnés carga y de que el controlador responde con IndexedDB real.
- `02-DOCS/wiki/sdd/evidence/p1-04e/` — procedimiento común y plantillas de Chrome y Edge.
- Cambios aditivos: `versionStore.ts` (`expectedHead` y `signal` en `save`), `migration.ts` (`signal` antes de cada paso que escribe), `folderFakeFs.ts` (permisos con gesto, carpeta desaparecida; solo pruebas), `tsconfig.app.json` (incluye `harness/`), `package.json` (`check:dist`).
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
- **Una operación que cambia cosas por proyecto a la vez** (`busy`); entre pestañas del mismo perfil, los cerrojos Web Locks: **`unifc:<instancia>:head`** (el almacén de versiones, con `lockKey: unifc:<instancia>`), `unifc:<instancia>:blobs:<hash>` (los blobs) y **`unifc:project:<proyecto>:manifest`** (la migración: antes del manifiesto 2 no existe instancia, así que la clave es la del proyecto; desviación del plan documentada).
- **Comparación bajo el cerrojo:** `save` pasa `expectedHead` al almacén de versiones, que compara el HEAD oficial **bajo su propio cerrojo** y no escribe nada si cambió (`head-moved`): es un compare-and-swap dentro del perfil, no entre navegadores.
- **No hay exclusión entre navegadores, perfiles ni equipos, y no se promete.** Otros escritores se **detectan** (`advanced-by-other`, bifurcación atribuida por `clientId`), nunca se mantienen aparte.

## `advanced-by-other` (§6.4)
Si HEAD avanzó mediante otro `clientId` —o este navegador nunca vio la carpeta (`unseen`: una copia adoptada, una carpeta migrada con versiones, un vínculo nuevo)—, se permite leer y **el primer guardado exige confirmación explícita**, **ligada al `commitId` exacto observado** (con su generación, escritor e instancia). Antes de guardar se verifica de nuevo: si HEAD ya no es ese commit, **la confirmación se invalida y se detiene** (`needs-confirmation`); y si cambia entre esa verificación y la escritura, el almacén lo detecta bajo su cerrojo (`head-moved`) y no escribe. **`lastSeen` solo se actualiza tras `saved` o `unchanged` verificados** (con el escritor de ese commit en `unchanged`), leído de nuevo del registro; nunca al confirmar, ni al empezar a guardar, ni tras `conflict`, `unknown` o cualquier fallo. **Un commit pendiente de otro escritor nunca se continúa** (`blocked`/`foreign-pending`); uno propio (mismo `clientId`) se termina con el mismo contenido.

## Migración y vínculo desde el controlador
`choose` crea `unifc/` y, si no hay manifiesto (o está vacío y no hay respaldos), escribe **directamente un manifiesto formato 2** con una identidad nueva, lo verifica, y lo vincula sin más **solo** si es una carpeta que acaba de crear con otra identidad y no hay otro vínculo activo (la elección de la carpeta es la confirmación); cualquier otro caso pide la adopción. Un formato 1 → `needs-migration`; `previewMigration` (solo lee) y `confirmMigration` (con el `migrationId` exacto; consulta el permiso antes y re-observa la carpeta después, sea cual sea el resultado). Tras migrar, la carpeta se vincula con la confirmación de la propia migración si nada lo impide.

## Pruebas
- `folderBinding.test.ts` — **38 pruebas**: E06 (cambio de proyecto con el selector abierto; dos selectores), E07 (**cambio de proyecto en cada operación** de la preparación, la migración y el guardado: ninguna escritura que confirma empieza después; lo ya iniciado), E08 (doble clic; dos pestañas con cerrojo común y HEAD que cambia bajo el cerrojo; dos migraciones), E09 (consulta sin diálogos; gesto síncrono; denegado sin reintentos; sin carpeta cargada), E10 (revocación antes de escribir; **con escritura posiblemente en curso → `unknown`**; revocación en **cada operación** del guardado y de la migración), E11 (carpeta desaparecida y nueve cambios de manifiesto; otra instancia; **copia física**; migración formato 1; restauración con respaldos que coinciden y contradictorios), E12 (otro escritor; confirmación ligada al commit; HEAD que cambia antes y entre la verificación y la escritura; `lastSeen`; pendiente ajeno y propio; modo `head`; incompleto, bifurcación y datos ajenos; HEAD dañado; `unchanged` sobre HEAD ajeno), E19 (sin GlobalId, sin selector, selector cancelado/denegado), locks por instancia.
- `noIntegration.test.ts` — **E20**: ningún archivo del producto importa `storage/` ni `binding/`; la interfaz y el guardado IFC no importan nada del controlador; el arnés no es alcanzable desde `index.html`, `vite.config.ts`, `src/` ni el script de build; `check-dist` pasa en limpio y falla con el arnés o con cualquiera de las cadenas experimentales.
- `versionStore.test.ts` — `expectedHead` (compare-and-swap bajo el cerrojo) y `signal` (ningún paso nuevo tras cancelar; HEAD oficial intacto).
- `npm test`: 817 pruebas, 814 correctas, 3 `todo` (OBJETIVO P1-05, ya existentes), 0 fallos.
- Conformidad (V01-V18 y K01-K05): 53/53 en el simulador, el adaptador FSA, OPFS en Chromium y OPFS en Firefox; WebKit no disponible (OPFS falla bajo Playwright/Windows).
- Arnés (`harness-smoke.mjs`, Chromium y Firefox): carga sin errores, el controlador responde con **IndexedDB real**, se crea un `clientId` de 128 bits, Firefox (sin selector) lo dice, un proyecto sin GlobalId es `no-project`; y un build de producción (`vite preview`) no sirve el arnés.
- `tsc -b`, lint (0 errores, los 13 avisos que ya existían), build, `check:dist`, E2E del recorrido y de carpeta: correctos (ver evidencias).

## Sesión manual (D6): procedimiento y plantillas, **pendiente**
`02-DOCS/wiki/sdd/evidence/p1-04e/`: [README](../sdd/evidence/p1-04e/README.md), procedimiento común y plantillas de Chrome y Edge con M1-M11 (M9 dividida en M9a/b/c), todas `PENDIENTE`. Cubren: permiso tras reiniciar por completo el navegador, revocación, migración de una carpeta formato 1 creada con el flujo real de P1-03, cierre de pestaña a mitad de una migración (con «slow writes» en el arnés), sustitución de manifiestos (otro proyecto / otra instancia, probados por separado), copias físicas, Chrome y Edge sobre una misma carpeta y OneDrive.

## Riesgos y límites
1. **La sesión manual no está hecha** y puede cambiar el diseño de §6 (si el permiso no vuelve como se supone, la reconexión siempre exigirá un gesto).
2. **Sin exclusión entre navegadores, perfiles o equipos**; un guardado verificado puede ser contradicho después. `expectedHead` y los cerrojos son del perfil.
3. **`lastSeen` y el registro dependen de IndexedDB**, que puede borrarse: se pierde el vínculo y se regenera el `clientId`, no el contenido; una carpeta ya con versiones se verá como `unseen` y pedirá confirmar.
4. **`advanced-by-other` es una confirmación, no una garantía:** quien confirma puede dejar cambios ajenos fuera del «último» (el historial los conserva).
5. **La migración usa un cerrojo por proyecto** (no por instancia) porque antes del formato 2 no hay instancia.
6. **Cada guardado verifica la cadena completa** (lecturas de hasta 50 MiB por blob distinto): puede tardar en proyectos con muchas versiones.
7. **Un guardado cuyo proyecto cambia a mitad** termina y se informa con `stale: true`; la pantalla no lo ve, y la siguiente apertura lo asienta.
8. **Un `unknown` por permiso perdido** deja la carpeta en un estado que solo se aclara al recuperar el permiso y verificar.
9. **No comprobado:** el selector real, el permiso real tras reiniciar, la revocación real, el cierre real de una pestaña, OneDrive, dos navegadores reales, macOS, Safari, WebKit y fallos reales del sistema operativo.

## Non-Goals
P1-04f (interfaz, botones, textos, indicador de compilación), conexión con el guardado IFC actual, Cloudflare, proyectos reales, M12, limpieza de `recovery/`, resolución de bifurcaciones.

## Tasks
- [x] `FolderBinding`: estados, permisos, verificación en el orden de §6.2, testigos, cerrojos por instancia, `advanced-by-other`, migración y vínculo
- [x] `expectedHead` y `signal` en el almacén de versiones; `signal` en la migración
- [x] Arnés de desarrollo, excluido del build, con comprobación automatizada (`check:dist`, E20)
- [x] Pruebas E06-E12, E19 y E20; conformidad y batería existente
- [x] Procedimiento y plantillas de la sesión manual M1-M11 (Chrome y Edge)
- [x] `tsc -b`, lint, `npm test`, build, `check:dist`, E2E del recorrido y de carpeta, humo del arnés
- [ ] **Sesión manual M1-M11 en Chrome y en Edge, ejecutada por una persona** (evidencia real en `02-DOCS/wiki/sdd/evidence/p1-04e/`)
- [ ] Hallazgos bloqueantes resueltos
- [ ] Revisión y merge por la persona responsable

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04e-3-controller/`: `tsc`, `lint`, `test`, `build`, `check-dist`, `e2e-journey`, `e2e-project-folder`, `e2e-storage-conformance`, `harness-smoke` (todos `exit=0`) y `conformance.json`/`.md`. Reproducir: `npm test`; `npm run build && npm run check:dist`; con `npm run dev` en marcha, `node scripts/e2e/storage-conformance.mjs --url … --out …` y `node scripts/e2e/harness-smoke.mjs --url … --out …`.

## Next step
Que una persona ejecute M1-M11 con el procedimiento y rellene las plantillas; con eso y sin hallazgos bloqueantes, auditoría y fusión. Después, P1-04f (interfaz mínima), solo con autorización expresa.
