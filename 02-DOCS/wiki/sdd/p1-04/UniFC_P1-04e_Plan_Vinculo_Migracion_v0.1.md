# UniFC P1-04e — Plan técnico: vínculo persistente, migración del manifiesto y concurrencia (v0.1, para aprobación)

Estado: **decisiones D11-D18 y desglose en tres entregas aprobados; v0.2 con las cuatro precisiones de la revisión del PR #87** (copias de carpetas, verificación obligatoria antes de guardar, respaldos y carreras en la migración, operaciones interrumpidas y sesión manual). Sin código en este documento. Parte de `main` en `b292ba2` (P1-04a..d entregadas). Aplica a P1-04e las decisiones D1-D6 del plan P1-04 (en particular **D5**: el guardado en carpeta sigue siendo experimental y sin conexión a la interfaz, y **D6**: sesión manual real obligatoria antes de fusionar) y las condiciones 4, 5 y 6 de su revisión. Complementa §4.6, §4.7, §4.8 y las pruebas T1-T4, T10-T12, T16, T18, T20 y T21 del plan P1-04. **v0.3 (2026-11-19): actualización tras la sesión manual M1-M11 (Chrome y Edge) y su auditoría de aceptación** — permiso concedido por la API frente a un cambio de configuración pendiente de aplicar (§6.1.1), resultados observados de M4 y M5 y expectativa corregida de M6 (§10.1), riesgos 9-11 (§13) e historial (§14). **v0.3 aprobado por la cuarta auditoría (2026-11-19, SHA `513cf34`); H1, H2 y H3 cerrados.** **Las decisiones D11-D18 y el texto de v0.2 no se modifican:** lo nuevo se añade y se marca «v0.3», y las expectativas corregidas conservan la original.

## 1. Alcance

**Sí:** identidad (`clientId`, `instanceId`), manifiesto formato 2, vínculo carpeta-proyecto guardado en IndexedDB, recuperación del handle y del permiso tras reiniciar, migración 1→2, comprobaciones al reabrir, testigos de operación y cerrojos, estrategia conservadora ante escritores independientes, un arnés de desarrollo para la sesión manual.

**No:** interfaz de UniFC (P1-04f), ningún botón, ninguna conexión con el guardado IFC actual, Cloudflare, proyectos reales de clientes, limpieza de huérfanos, resolución de bifurcaciones, commit v2, colaboración. **El mecanismo actual de abrir y guardar IFC no cambia y sigue siendo la vía segura**: todo lo nuevo vive en módulos nuevos, y el flujo de P1-03 (`projectFolderStore`, `folderAccess`) queda como está salvo la ampliación de nombres reservados de §4.7.

## 2. Qué hay y qué falta

**Hay (P1-03):** `unifc/unifc.json` (formato 1: `app`, `format`, `createdAt`), `prepareProjectFolder`, `saveInProjectFolder`, un estado por pestaña en memoria (`projectFolderStore`) que se pierde al recargar y que descarta la carpeta si cambia el proyecto. **(P1-04a..d):** adaptador v2 (OPFS y FSA), blobs, commits, HEAD, `recover` y `repair`; el commit v1 ya tiene `instanceId` y `clientId` (a `null`); `readOnly`.

**Falta (esta entrega):**
1. El vínculo no sobrevive a recargar ni se comprueba contra la carpeta: un `unifc/` de otro proyecto se aceptaría.
2. No hay identidad: dos carpetas del mismo proyecto, o dos copias del IFC, no se distinguen.
3. El permiso se pide en el momento de elegir; no hay camino de reconexión tras reiniciar ni de revocación a mitad.
4. Cambiar de proyecto mientras el selector o la preparación están en curso deja el estado «working» visible en otro proyecto (hoy sin corrupción, pero sin testigo).
5. No existe migración del manifiesto: un formato 2 sería «ajeno» para el código actual.

## 3. Identidad

| Dato | Qué identifica | Cómo se genera | Dónde vive |
|---|---|---|---|
| `projectId` | El proyecto: GlobalId de `IfcProject` (sobrevive a guardar y reabrir) | Del IFC abierto | Manifiesto 2, commits, hueco de HEAD |
| `instanceId` | **Esta carpeta** (una instancia de almacenamiento del proyecto) | 128 bits aleatorios (32 hexadecimales) al vincular una carpeta nueva o migrar | Manifiesto 2, registro de vínculo, commits |
| `clientId` | **Este navegador** (perfil y origen) como escritor | 128 bits aleatorios, una vez | IndexedDB (`meta`), commits |

- Los tres son opacos y aleatorios (el `projectId` es el del propio IFC); **ni el registro de vínculo ni el handle salen del equipo**, pero `instanceId` y `clientId` **sí viajan dentro de la carpeta** (manifiesto y commits) cuando esta se copia, se sincroniza o se comparte (ver abajo). Si IndexedDB se borra, el `clientId` se regenera: el navegador aparece como un escritor nuevo (inofensivo) y los vínculos hay que recrearlos (nunca se pierde contenido de la carpeta).
- **Un proyecto sin GlobalId, o un IFC mayor que el límite del almacén, no se vincula** (T16): mensaje claro y guardado de siempre.
- **Copiar una carpeta que ya tiene un manifiesto formato 2 conserva su `instanceId`** (y su `projectId`): una copia del sistema operativo, de un sincronizador o de una persona es **byte a byte el mismo manifiesto**. **Solo con ese identificador no se puede distinguir globalmente una copia del original**, ni ahora ni nunca: el `instanceId` identifica un contenido de manifiesto, no un lugar físico. Lo único que distingue dos carpetas físicas es el handle que este navegador registró (`isSameEntry`), y eso solo vale dentro de este navegador.
- **Comportamiento conservador ante dos carpetas físicas con el mismo `projectId` e `instanceId`:** si el navegador ya tiene un vínculo para esa pareja y la carpeta elegida **no es la misma entrada** que el handle registrado (o no se puede comparar: sin `isSameEntry`), el estado es `duplicate-instance`: **solo lectura, ninguna escritura**; el vínculo existente no se toca. La única salida es la **adopción explícita** («esta carpeta es otra copia de la instancia X: usarla como vínculo activo de este proyecto»), con confirmación que muestra la última generación, el `clientId` del último commit y la relación del IFC (§6.3). Adoptar **sustituye el handle registrado de esa pareja y no cambia ningún identificador** ni escribe nada en las carpetas: los identificadores nunca se reescriben automáticamente para «deshacer» la copia. Si las dos copias divergen, la bifurcación se detecta por generación y padre (D7), y los commits de cada una llevan el `clientId` de quien los escribió.
- **`clientId` puede viajar con los commits:** si la carpeta se sincroniza o se comparte, los commits (con su `clientId` y su `instanceId`) llegan a otros equipos y personas. Es un identificador **aleatorio y sin relación con la persona o el equipo**, pero deja de ser «solo local»: quien tenga la carpeta puede ver que commits distintos vinieron de navegadores distintos, y puede correlacionar los commits de un mismo navegador. No es un secreto ni se usa para autenticar; se documenta como identificador pseudónimo. (El registro de IndexedDB, el handle y `folderName` sí permanecen en el equipo.)
- **El IFC no lleva el `instanceId`** (sus bytes se conservan exactos; el escritor que preserva GlobalId es P1-05). La relación entre el IFC abierto y una carpeta se establece por `projectId`, por la elección de la persona y, como evidencia adicional, por el hash (§6.3).
- **Commits:** `instanceId` y `clientId` ya forman parte del commit v1 (hasta ahora `null`). `save` pasa a recibirlos (cambio aditivo en `versionStore`); el formato **no cambia**. Un commit sin identidad (anterior a esta entrega) sigue siendo válido.

## 4. Manifiesto formato 2

`unifc/unifc.json`, JSON canónico (los mismos bytes en cualquier navegador; se verifica por bytes exactos):

```
{"app":"UniFC","createdAt":"<el del formato 1>","format":2,"instanceId":"<32 hex>","projectId":"<GlobalId>"}
```

- **Estricto:** exactamente esos campos. Otro conjunto de campos, un formato mayor que 2, otro `app` o JSON ilegible ⇒ **solo lectura** y se informa (`future-format`, `foreign-manifest`, `invalid`).
- **El formato 1 sigue legible**: se reconoce, se lee y puede migrarse; mientras tanto no se vincula ni se escribe nada de versiones.
- **Compatibilidad hacia atrás verificada:** el código de P1-03 acepta formatos `1..MANIFEST_FORMAT (1)`, así que un `unifc.json` formato 2 le resulta ajeno (`foreign-manifest`) y **no lo toca** (seguro, aunque con un mensaje poco exacto; se corrige en P1-04f). Una prueba lo fija.
- **Carpetas nuevas** creadas por el código nuevo se escriben directamente en formato 2 (con `projectId` e `instanceId`); el flujo de P1-03 sigue creando formato 1 hasta P1-04f.

## 5. Vínculo persistente: registro en IndexedDB

Base `unifc-folder-bindings`, versión 1, dos almacenes:
- `bindings`, clave `${projectId}:${instanceId}`, índice por `projectId`: `{projectId, instanceId, handle, folderName, boundAt, lastSeen: {generation, commitId, clientId} | null}`. El `handle` es el `FileSystemDirectoryHandle` de la carpeta `unifc/` (clonable estructuradamente en Chromium y Edge).
- `meta`: `clientId`.

- **Varios registros por proyecto están permitidos**, pero **solo uno está activo** en una pestaña para un proyecto; cambiar de carpeta para un mismo `projectId` pide confirmación explícita y **sustituye el vínculo activo, no fusiona nada**.
- **`isSameEntry`** distingue «la misma carpeta elegida otra vez» de «otra carpeta con el mismo `instanceId`» (una copia del sistema operativo) y de «otra instancia».
- **Sin IndexedDB** (modo privado, bloqueado, cuota, desalojo): el vínculo vale solo para la sesión, se avisa, y nada se rompe. Todo acceso a IndexedDB está dentro de `try/catch` y la funcionalidad se degrada a «elegir de nuevo».
- Una abstracción `BindingStore` con implementaciones en memoria (pruebas) e IndexedDB.
- Firefox y Safari no tienen selector de carpetas: siguen sin carpeta (T14); la entrega no añade nada ahí.

## 6. Reapertura y reconexión

### 6.1 Permiso (con gesto del usuario)
1. Al abrir un proyecto con GlobalId se leen sus registros (sin pedir permiso).
2. `queryPermission({mode: 'readwrite'})`: **`granted`** ⇒ se verifica la carpeta (§6.2); **`prompt`** ⇒ estado «necesita permiso», **sin ningún diálogo**; **`denied`** ⇒ «sin permiso», sin bucles de reintento.
3. `requestPermission` solo se llama **dentro de un manejador de clic** («Reconectar carpeta»), lo primero que hace el manejador (la activación del usuario caduca; el registro ya está en memoria).
4. **Revocación a mitad:** cada operación de escritura vuelve a consultar el permiso; si ya no es `granted`, devuelve `denied` estructurado, no cambia el estado oficial y el estado pasa a «necesita permiso». Una lectura (`recover`) solo necesita permiso de lectura.
5. **Hipótesis sin probar** (plan P1-04): con una carpeta elegida por la persona, ¿vuelve el permiso a `prompt` tras reiniciar? Chrome 122+ ofrece «Permitir en cada visita». Esto lo mide la sesión manual (§10), no se asume.
6. **(v0.3) Resuelta por la sesión manual** (2026-11-19, Chrome 157 y Edge 157, Windows 11): tras cerrar el navegador por completo, el permiso de una carpeta elegida **vuelve a `prompt`**; `Open` no abre ningún diálogo y la reconexión exige un gesto. El punto 5 queda como historial de la hipótesis. Ver §6.1.1 para lo que el controlador puede y no puede saber del permiso.

#### 6.1.1 Permiso concedido por la API frente a cambio pendiente de aplicar (v0.3)
La sesión manual mostró que **lo que la API devuelve a la pestaña y lo que la persona ve en la configuración del navegador pueden no coincidir durante un tiempo**. Se distinguen tres cosas:

| Concepto | Qué es | Quién lo conoce |
|---|---|---|
| **Permiso efectivo** | Lo que `queryPermission({mode:'readwrite'})` devuelve a esta pestaña **ahora** (`granted`, `prompt` o `denied`) | El controlador: es la **única** fuente que consulta |
| **Cambio pendiente de aplicar** | La persona cambió los ajustes del sitio y el navegador **todavía no los ha aplicado a la pestaña abierta** (Chrome 157 lo avisa con «Aktualisiere diese Seite, um die neuen Einstellungen auf dieser Website zu übernehmen») | Solo el navegador y la persona; **la página no puede detectarlo** |
| **Cambio ya aplicado** | El navegador ya devuelve `prompt` o `denied` a la pestaña | El controlador, en su siguiente consulta |

Reglas (v0.3):
1. **Se mantiene la obligación** de consultar el permiso antes de **cada** operación que escribe (guardar, migrar, preparar una carpeta). Una consulta que no devuelve `granted` detiene la operación **antes** de escribir.
2. **No se promete detectar una revocación que el navegador todavía no haya aplicado a la pestaña.** El controlador no la infiere ni la intenta adivinar. Una escritura que la API permitió en ese estado **no es un defecto del controlador**: se informa tal cual (`saved`) y la verificación posterior establece la verdad.
3. **Los cambios de permisos pueden requerir recargar la página** para tener efecto. Observado en Chrome 157: tras recargar, el permiso estaba revocado y se bloqueó correctamente. En Edge 157 el interruptor del sitio se aplicó **de inmediato** (sin recargar). No se generaliza a otros navegadores o versiones.
4. **`prompt` y `denied` son estados distintos y no se confunden.** `prompt` = hay que pedir el permiso con un gesto (estado `needs-permission`); `denied` = el navegador comunica un rechazo como tal (estado `denied`). **Tras rechazar el diálogo con «Nicht zulassen», Chrome 157 y Edge 157 devolvieron `prompt`, no `denied`;** `denied` solo se observó en las pruebas automatizadas con permisos simulados, **no en ningún paso real** de la sesión.
5. Nota para P1-04f (**no adoptada ni implementada aquí**): una interfaz podría avisar de que, tras cambiar permisos del sitio, puede hacer falta recargar la página.

### 6.2 Qué se comprueba antes de permitir guardar (carpeta ya concedida)
En este orden, y cada paso con el testigo de §7; el primero que falla fija el estado y **no se escribe nada**:

| # | Comprobación | Si falla |
|---|---|---|
| 1 | El handle responde (la carpeta existe: no fue movida, borrada o desmontada) | `unavailable`: el registro se conserva; se puede elegir la carpeta de nuevo |
| 2 | `unifc.json` existe y es legible | formato 1 ⇒ `needs-migration`; vacío ⇒ `manifest-empty` (restaurable, §8); ausente o ajeno ⇒ `foreign` |
| 3 | Formato conocido y estricto | futuro o inválido ⇒ `read-only` |
| 4 | `projectId` del manifiesto = el del proyecto abierto | otro ⇒ `foreign-project` («carpeta de otro proyecto»), sin escribir |
| 5 | `instanceId` del manifiesto = el del registro | distinto ⇒ `foreign-instance`: la carpeta ya no es la que este navegador vinculó (reemplazada o copiada); **no se vincula en silencio**, hace falta confirmación explícita para adoptarla |
| 6 | **`recover` en modo `chain`: diagnóstico completo y sin `repairBlockers`** (obligatorio para escribir) | `repairBlockers` (bifurcación, formato futuro, proyecto ajeno, incompleto) o diagnóstico incompleto ⇒ `blocked`: solo lectura, con el informe |
| 7 | HEAD frente a `lastSeen` | ver §6.4 |

**Qué habilita una escritura experimental (guardar, migrar, reparar, adoptar):** únicamente la conjunción de los pasos 1-6, es decir: permiso de escritura concedido, manifiesto formato 2 válido del mismo proyecto, instancia coincidente con el registro (o adoptada explícitamente), y **`recover()` en modo `chain` con diagnóstico completo, cadena verificada y sin `repairBlockers`**. El modo `head` es **solo una observación rápida** (mostrar «conectando…», la generación probable, avisos tempranos): **nunca habilita por sí mismo una escritura**, igual que `planRepair` no admite un informe de modo `head`. Mientras el modo `chain` no haya terminado el estado es `observing` y todo guardado se rechaza. La verificación se repite (con el coste de §13) tras cualquier cambio observado de la carpeta, y `save` y `repair` la vuelven a hacer bajo el cerrojo.

Todas las respuestas son estados con motivo; nunca una excepción.

### 6.3 Relación del IFC abierto con la carpeta (evidencia, no decisión)
Cuando la persona pide vincular o adoptar, se calcula el SHA-256 del IFC abierto (hasta 50 MiB: 0,1-0,3 s) y se compara con las versiones de la carpeta: **«es la versión g»** (el hash está en la cadena), **«es anterior a HEAD»** (está en la cadena pero no es la última), **«no consta en la carpeta»** (otra copia, divergida o ajena). Se muestra en la confirmación y no se usa para decidir sola. Solo se calcula en acciones explícitas, nunca en segundo plano.

### 6.4 Carpeta que cambió desde la última vez
`lastSeen` es la última generación y el `clientId` que este navegador vio o escribió. Al reconectar:
- HEAD igual a `lastSeen` o descendiente **nuestro** ⇒ normal.
- HEAD **avanzó por otro `clientId`** (otro navegador, otro equipo) ⇒ estado `advanced-by-other`: se permite leer y se muestra «la carpeta tiene versiones de otro navegador (generación N)»; **el primer guardado tras este cambio exige confirmación explícita** y muestra la relación del §6.3, porque guardar el IFC en memoria como última versión puede dejar fuera esos cambios del «último» (el historial los conserva).
  - **La confirmación queda asociada al `commitId` exacto del HEAD observado** (`{commitId, generation, clientId, instanceId}`). Al guardar, bajo el cerrojo, se relee HEAD: **si el `commitId` oficial ya no es ese, la confirmación se invalida y el guardado se detiene** sin escribir (la persona vuelve a ver el estado nuevo y decide otra vez). No hay reintento automático ni confirmación «para lo que venga».
  - **`lastSeen` no se actualiza por adelantado:** ni al confirmar, ni al empezar a guardar, ni como si el guardado ya hubiera ocurrido. Solo se actualiza **después** de un guardado cuyo resultado sea `saved` (HEAD, commit, blob y cadena verificados) o `unchanged` verificado. Con `conflict`, `unknown`, `not-saved` o cualquier fallo, **`lastSeen` queda como estaba**: así el siguiente intento vuelve a detectar el avance.
- Bifurcación o `repairBlockers` ⇒ `blocked`.
- Un commit **pendiente de otro `clientId`** nunca se publica con `repair` desde aquí (podría estar en curso en otro navegador); se informa. Uno **nuestro** (mismo `clientId` e `instanceId`) se puede continuar como hoy (el mismo contenido termina la publicación).

## 7. Concurrencia

### 7.1 Testigo de operación (T1-T3)
Un controlador sin React (`FolderBinding`) con una **época** global y un **testigo** `(projectId, época)` por operación (elegir, preparar, reconectar, migrar, guardar):
- Cambiar de proyecto, reiniciar o empezar otra operación incrementa la época; **antes de cada `await` con efecto** (tras el selector, antes de cada escritura, antes de fijar el estado) se comprueba el testigo: si ya no vale, la operación **no escribe más y descarta su resultado**. Lo ya creado queda y se informa.
- **El selector del navegador no se puede cancelar:** su resultado, si llega tras cambiar de proyecto, se descarta sin guardar el handle (T1). El estado «working» pertenece al proyecto que lo inició, no se ve en otro (cierra el hueco 4 de §2).
- **El testigo impide pasos posteriores; no deshace escrituras ya iniciadas.** Una escritura que ya empezó (un `writeAtomic` en curso, un archivo creado) puede terminar y publicarse aunque el proyecto haya cambiado; lo que el testigo garantiza es que **no se inicia el paso siguiente** y que el resultado no se muestra en otro proyecto. Lo escrito se informa y, si procede, se verifica después (§7.1.1).
- Una sola operación mutante a la vez por proyecto: la segunda espera o se rechaza (T3).

#### 7.1.1 Revocación del permiso: antes de escribir y durante la escritura
- **Revocación detectada antes de iniciar la escritura** (la consulta del permiso o el primer acceso falla y nada se ha escrito): **`denied`**, definitivo, sin cambio del estado oficial.
- **Revocación cuando una escritura puede estar en curso** (el fallo llega durante o después de `createWritable`/`write`/`close` de un archivo cuyo resultado no se conoce): **no es `denied` ni fracaso, es `unknown` hasta una nueva verificación**, porque el contenido pudo publicarse. La verificación necesita volver a leer, es decir, permiso (de lectura al menos); mientras no se pueda leer, el estado sigue siendo `unknown`, nunca éxito ni fracaso.
- Es la misma regla que `save` y `repair` ya aplican a un error tras escribir HEAD; el controlador no la relaja.

### 7.2 Cerrojos
`bestLocks()` con clave `unifc:${instanceId}:head`, la misma que usan `save` y `repair` (el `lockKey` del almacén de versiones pasa a ser por instancia, no por proyecto): serializa **pestañas del mismo perfil** sobre la misma carpeta; carpetas distintas no se bloquean entre sí. Otra clave `unifc:${instanceId}:manifest` para la migración. Fuera de Web Locks (sin soporte) se usa el respaldo en memoria, que solo cubre una pestaña.

### 7.3 Escritores independientes: estrategia conservadora, sin prometer exclusión
**No hay exclusión entre navegadores ni equipos, ni la habrá con este adaptador (sin compare-and-swap).** Web Locks y el `fingerprint` no la dan. No se implementa ningún «candado en archivo» o «lease» (daría una falsa sensación de exclusión que el adaptador no puede cumplir). En su lugar, **detectar y detenerse**:
1. Identidad en cada commit (`clientId`, `instanceId`) ⇒ las ramas divergentes se atribuyen.
2. Antes de cada guardado se relee HEAD (ya lo hace `save`) y se compara con `lastSeen` (§6.4).
3. Un guardado que resulta `conflict`, `unknown` o una bifurcación detiene los guardados siguientes hasta diagnosticar (`recover`) y, si procede, reparar (P1-04d).
4. Las bifurcaciones solo se diagnostican (D7); no se resuelven.
5. La documentación y los textos futuros dicen «guardado y verificado», nunca «seguro frente a otros».

### 7.4 Nombres reservados (cambio mínimo y aditivo en P1-03)
`saveInProjectFolder` solo protege `unifc.json`. Se añaden a los nombres protegidos, sin distinguir mayúsculas: `unifc.json.v1`, `HEAD.a.json`, `HEAD.b.json`, `blobs`, `commits`, `recovery`, `lost+found`, para que un guardado genérico no pueda pisarlos. Es la única modificación del código de P1-03.

## 8. Migración del manifiesto 1→2

El manifiesto 1→2 es la **única escritura sobre un archivo existente que no es un hueco de HEAD** (D4); por eso tiene su propio protocolo y su propia confirmación. Mismo patrón que `repair`: plan puro, vista previa estructurada, confirmación igual al identificador, respaldo verificado, una escritura, verificación final.

### 8.1 Plan (puro)
`planMigration(estado, {projectId})` solo se genera si: formato 1 válido de UniFC; permiso de escritura; `recover` completo y **sin `repairBlockers`**; el `projectId` del proyecto abierto existe; y **si la carpeta ya tiene commits, todos son de ese `projectId`** (si no, `foreign-project`). Contiene: digest y tamaño del manifiesto actual, los bytes exactos del formato 2 (con el `instanceId` aleatorio generado **al planificar**, de modo que la confirmación lo cubre), el nombre de la copia y una vista previa («esta carpeta quedará vinculada al proyecto X con la identidad Y; se conserva una copia exacta del manifiesto actual»). `migrationId` = SHA-256 del plan canónico.

### 8.2 Ejecución
1. Confirmación = `migrationId` (si no, ni se lee).
2. Bajo `unifc:${instanceId}:manifest`: se relee `unifc.json`; su digest debe ser el del plan (si no, `stale-plan`, sin escribir). Un `unifc.json` ya formato 2 con los bytes del plan ⇒ `already-applied` (se comprueba por bytes, no por huella).
3. **Copias, dos y con propósito distinto:**
   - **Copia legible `unifc.json.v1`** (a la vista de la persona): `createIfAbsent` con los bytes exactos del original; se relee y se compara por hash. Si **ya existe y es igual**, se sigue (idempotencia); si **existe y difiere**, se aborta sin tocar nada (`backup-conflict`).
   - **Respaldo inmutable por intento** bajo `recovery/manifest/<migrationId>/manifest-v1.<intento>.bak` y el diario `plan.<intento>.json` (con el digest y el tamaño del original, el `instanceId` previsto y el `projectId`): **un archivo nuevo por intento**, con nombre de 128 bits aleatorios, releído y comparado por hash. **No depende de la exclusividad de `createIfAbsent`** (que el adaptador no da): dos escritores simultáneos escriben archivos de distinto nombre y ninguno pisa al otro; si por azar el nombre existiera, se toma otro. Nunca se modifica ni se borra un respaldo. Sin respaldo verificado en `recovery/`, **no se escribe el manifiesto 2**.
4. **Escritura:** `unifc.json` formato 2 con `writeAtomic`.
5. **Verificación final:** se relee el manifiesto (bytes exactos del plan) y la copia (bytes exactos del original) y se comprueba que `recover` sigue sin bloqueos; solo entonces `migrated`. Si no se puede comprobar: `unknown`.

### 8.2.1 Recuperar un manifiesto vacío: localizar y verificar las copias compatibles
Un `unifc.json` vacío (el corte durante `close()` del manifiesto nuevo) se recupera **solo con confirmación** y así:
1. **Localizar** todas las copias: `unifc.json.v1` y todos los `recovery/manifest/*/manifest-v1.*.bak`, junto con sus diarios.
2. **Verificar cada una:** debe ser un manifiesto formato 1 de UniFC válido, de tamaño plausible, y su digest debe coincidir con el que registra algún diario del mismo plan cuando lo haya.
3. **Compatibles** = pasan la verificación. Si **todas las compatibles tienen exactamente los mismos bytes**, hay un único original y se planifica la restauración con él (con vista previa y confirmación, mismo patrón).
4. **Si existen copias incompatibles** (no verifican, no son formato 1, no coinciden con su diario) **o varias copias compatibles con bytes distintos**, **no se escoge ninguna automáticamente**: el estado es `ambiguous-backups`, se listan con su digest, su origen y su fecha, y se queda en solo lectura. Nada se borra, nada se «repara» solo.

### 8.3 Estados tras un corte (todos con prueba, T21)
| Estado | Cómo se llega | Qué hace el sistema |
|---|---|---|
| Solo v1 | corte antes de la copia | el mismo plan se puede repetir |
| v1 + copia | corte tras la copia | el mismo plan se repite (copia igual ⇒ sigue) |
| v2 + copia | migración completa | `already-applied` |
| **v2 vacío + copia** | corte durante `close()` del manifiesto nuevo | `manifest-empty`: restaurable; se planifica de nuevo usando **la copia** como original (con confirmación) |
| v2 sin copia | imposible por el orden de los pasos (solo si un tercero borra la copia) | se lee el v2; sin recuperación desde la copia |

**Dos migradores simultáneos (dos navegadores o equipos, sin cerrojo común):** cada uno genera su propio `instanceId` y el último en escribir gana. **No se garantiza que uno de los dos detecte siempre la carrera**: si el perdedor verifica **antes** de que el ganador escriba, ambos verifican con éxito su propio manifiesto, y **una verificación exitosa puede ser contradicha por una escritura posterior** (el manifiesto cambia después y el vínculo de uno deja de coincidir; se verá como `foreign-instance` en la siguiente reapertura). Si el perdedor verifica después, lee bytes distintos y devuelve `conflict` sin vincular. Lo que sí se garantiza es que ninguna copia de seguridad se pierde (cada intento tiene su archivo) y que ningún estado intermedio se presenta como éxito sin haberse verificado.

## 9. Matriz de pruebas automatizadas

Sobre el simulador determinista, el adaptador FSA con **manejadores simulados ampliados** (permiso con guion `granted`/`prompt`/`denied`, activación del usuario requerida para `requestPermission`, `isSameEntry`, carpeta movida o borrada) y, en navegador real automatizado, **IndexedDB real con handles de OPFS** en Chromium y Firefox (guardar y recuperar el handle, `isSameEntry`). El selector real y los permisos reales no se pueden automatizar: van en §10.

| Id | Escenario | Resultado esperado |
|---|---|---|
| E01 | Manifiesto 2: ida y vuelta, JSON canónico, campo extra, formato futuro, `app` ajeno, ilegible, vacío | Clasificación exacta; futuro y ajeno en solo lectura; formato 1 reconocido |
| E02 | Código de P1-03 frente a un manifiesto 2 | `foreign-manifest`, no escribe |
| E03 | `clientId`: se crea una vez, persiste, se regenera si IndexedDB se borra; sin IndexedDB funciona en memoria | Sin excepciones |
| E04 | Registro de vínculo: guardar, recuperar el handle, varios por proyecto, uno activo, `isSameEntry` | El handle recuperado es la misma carpeta |
| E05 | **Mismo `projectId`, distinto `instanceId`** (dos carpetas, o copia del IFC) **y mismo `projectId` con el mismo `instanceId` en dos carpetas físicas distintas** (copia del sistema operativo de una carpeta formato 2) | Distinto `instanceId`: nunca se vincula en silencio, confirmación explícita, sustituir no fusiona. **Mismo `instanceId`, otro handle (`isSameEntry` falso, o sin `isSameEntry`): `duplicate-instance`, solo lectura, sin escribir; solo la adopción explícita sustituye el handle registrado; ningún identificador cambia ni se escribe en la carpeta**; el commit siguiente lleva el `clientId` |
| E06 | **Cambio de proyecto durante el selector** abierto | Resultado descartado, handle no guardado, sin «working» ni carpeta en el otro proyecto, nada escrito |
| E07 | **Cambio de proyecto durante la preparación, la migración o el guardado** (en cada `await` con efecto) | La operación **no inicia el paso siguiente**; **no deshace** lo ya iniciado (la escritura en curso puede publicarse y se verifica después); lo creado queda y se informa; ningún estado cruza de proyecto |
| E08 | Dos operaciones mutantes solapadas (doble clic, dos pestañas con cerrojo) | Una escribe; la otra espera o se rechaza |
| E09 | Permiso `granted`/`prompt`/`denied` al reconectar; `requestPermission` solo con gesto | `prompt` ⇒ sin diálogo; sin gesto, no se pide; `denied` ⇒ sin bucle |
| E10 | Permiso revocado **antes de escribir** y **con una escritura posiblemente en curso**, en guardar, migrar y reparar | Antes de escribir: `denied`, definitivo, estado oficial intacto. Con escritura posiblemente en curso: **`unknown` hasta volver a verificar** (nunca `denied` ni éxito); estado «necesita permiso» |
| E11 | Reapertura: carpeta movida o borrada; manifiesto cambiado, vacío, de otro proyecto, de otra instancia | Un estado con motivo por caso; no se escribe nada |
| E12 | HEAD avanzó por otro `clientId` desde `lastSeen`; bifurcación; commit pendiente propio y ajeno; **escritura con `recover` en modo `head`, incompleto o con `repairBlockers`; confirmación `advanced-by-other` ligada al `commitId`; HEAD que cambia antes de guardar; `lastSeen` tras un guardado fallido o desconocido** | `advanced-by-other` con confirmación; `blocked`; el pendiente ajeno nunca se publica; el propio se continúa. **Sin `chain` completo y sin bloqueos no se escribe (el modo `head` nunca lo habilita). La confirmación solo vale para el `commitId` exacto observado: si HEAD cambia antes de guardar, se invalida y se detiene sin escribir. `lastSeen` solo avanza tras un `saved`/`unchanged` verificado, nunca por adelantado ni tras `conflict`, `unknown` o fallo** |
| E13 | Relación IFC-carpeta por hash (en la cadena, anterior a HEAD, desconocido, mayor que el límite) | La etiqueta correcta; sin cálculo en segundo plano |
| E14 | Migración: plan puro, confirmación, copia legible que falla o difiere, **respaldo inmutable por intento que falla o no verifica (no se escribe el manifiesto 2)**, original que cambia, ya aplicada | `not-confirmed`, `backup-failed`, `backup-conflict`, `stale-plan`, `already-applied`; sin escribir antes de tiempo; un archivo nuevo por intento, sin depender de `createIfAbsent` exclusivo |
| E15 | **Migración cortada en cada frontera**, permisos revocados en cada operación, pérdida de energía; **recuperar un manifiesto vacío con copias compatibles, incompatibles y contradictorias** | Los estados de §8.3; nunca un estado a medias; v2 vacío restaurable con confirmación **solo si todas las copias compatibles son idénticas**; con copias incompatibles o distintas, `ambiguous-backups`, sin escoger ni borrar |
| E16 | Dos migraciones concurrentes: con cerrojo común, y **sin él con una carrera determinista en la que ambos verifican antes de que ninguno escriba** | Con cerrojo, una. Sin cerrojo, **no se garantiza que uno detecte la carrera**: ambas verificaciones pueden tener éxito y una queda contradicha por la escritura posterior (visible como `foreign-instance` al reabrir); si el perdedor verifica tras la escritura, `conflict`; ningún respaldo se pierde; nunca éxito sin verificar |
| E17 | Nombres reservados en el guardado genérico (sin distinguir mayúsculas) | `protected`, sin escribir |
| E18 | `save` con identidad: los commits llevan `instanceId` y `clientId`; commits antiguos sin identidad siguen válidos; `recover` los atribuye | El formato v1 no cambia |
| E19 | Proyecto sin GlobalId, IFC mayor que el límite, navegador sin selector | Sin vínculo, mensaje claro, guardado de siempre disponible; sin botones muertos |
| E20 | Abrir y guardar IFC (E2E existentes) y la compilación de producción | Idénticos a `main`; el arnés y el código experimental no están en `dist/` |
| E21 | Manifiesto vacío con copia legible y respaldos `.bak` que no coinciden entre sí, o no son formato 1, o su diario no concuerda | `ambiguous-backups`, listadas con digest y origen, solo lectura, sin elegir ni borrar |

## 10. Sesión manual real (obligatoria antes de fusionar P1-04e)

**Dónde:** Chrome y Edge actuales en Windows (perfil real, con reinicio del navegador entre pasos), sobre **datos sintéticos** (un IFC de prueba, no de clientes). macOS y Safari quedan fuera de esta sesión y se documentan como no comprobados (D6 los preveía; esta autorización exige Windows con Chrome/Edge).

M1-M11 son obligatorias; **M12 es opcional** (ver su fila).

**Cómo, sin conectar la interfaz de UniFC:** un **arnés de desarrollo** (`harness/p1-04e.html`, servido solo por el servidor de desarrollo; no entra en la compilación: una prueba lo comprueba) con botones que llaman al controlador: elegir carpeta, reconectar, migrar, guardar una versión de prueba, `recover`, mostrar el registro de IndexedDB y el estado. Sin textos finales ni diseño.

**Carpetas:** una en disco local (NTFS), una dentro de una carpeta sincronizada (OneDrive) para observar el comportamiento del sincronizador, y, si hay una, una unidad de red (sin promesa).

| Id | Paso | Qué se registra |
|---|---|---|
| M1 | Elegir una carpeta con el selector real; vincular; guardar 2 versiones | Permiso concedido; estructura en disco; `recover` limpio |
| M2 | **Cerrar y reiniciar el navegador por completo**; reabrir el arnés | **Estado del permiso** (`granted` o `prompt`) en Chrome y en Edge; si persiste con «Permitir en cada visita» |
| M3 | Con `prompt`: pulsar «Reconectar» (gesto) | `requestPermission` funciona con el gesto; sin gesto no se pide |
| M4 | Denegar el permiso en el diálogo; reintentar | `denied` sin bucle; mensaje claro **[v0.3: resultado permitido `prompt` o `denied`, sin confundirlos; en ambos, sin escritura ni reintento automático. Observado: `prompt` en Chrome 157 y Edge 157; `denied` no observado (ver §10.1).]** |
| M5 | **Revocar el permiso desde la configuración del sitio** con la pestaña abierta; intentar guardar | `denied` estructurado; nada se escribe; estado «necesita permiso» **[v0.3: dos casos válidos: (a) el cambio ya está aplicado a la pestaña → Save rechazado antes de escribir; (b) el cambio está pendiente de aplicar → Save puede escribir hasta recargar y, tras recargar, debe bloquearse (ver §6.1.1 y §10.1).]** |
| M6 | Migrar una carpeta formato 1 real creada con el flujo actual de P1-03 | Vista previa, confirmación, `unifc.json.v1` idéntico (comparar por hash fuera del navegador), manifiesto 2 **[v0.3: si el navegador ya tiene otro vínculo activo para el proyecto, tras migrar el estado es `needs-adoption` (`replaces-active`) y se llega a `connected` solo con la confirmación explícita de la adopción.]** |
| M7 | Matar la pestaña durante la migración (Administrador de tareas) y reabrir | Uno de los estados de §8.3; se restaura |
| M8 | Mover, renombrar y borrar la carpeta elegida y reabrir | `unavailable`; sin excepciones |
| M9a | **Solo otro proyecto:** sustituir `unifc.json` por el de una carpeta de **otro `projectId`** (la `instanceId` da igual) y reabrir | `foreign-project`; no se escribe |
| M9b | **Solo otra instancia:** sustituir `unifc.json` por uno con **el mismo `projectId`** y **otro `instanceId`** y reabrir | `foreign-instance`; adopción solo con confirmación; no se escribe. **Se respeta el orden de §6.2: el primer error detectado determina el estado; un manifiesto que difiere en las dos cosas es `foreign-project`.** |
| M9c | **Carpeta copiada con el mismo `instanceId`:** copiar la carpeta con el explorador, elegir la copia | `duplicate-instance`; solo lectura; adopción explícita; los identificadores no cambian |
| M10 | **Dos perfiles o navegadores (Chrome y Edge) sobre la misma carpeta**, guardando alternativamente | `advanced-by-other` con confirmación; si divergen, bifurcación detectada y atribuida; **se anota que no hubo exclusión** |
| M11 | Carpeta en OneDrive: guardar y observar el sincronizador | Archivos vacíos o conflictos transitorios; qué ve `recover` |
| M12 | **Opcional.** Apagado brusco del equipo | Qué se perdió; L2 no prometido. **Solo en una máquina de pruebas aislada y con autorización adicional expresa; nunca en un ordenador habitual o de trabajo.** Si no se hace, se documenta como no comprobado. |

La sesión la ejecuta una persona responsable; el resultado (navegador y versión, Windows, fecha, cada paso con su resultado, capturas, hallazgos y desviaciones) se guarda en `02-DOCS/wiki/sdd/evidence/p1-04e/manual-session-<navegador>.md`. **El PR de cierre de P1-04e no se fusiona sin ese documento y sin ningún hallazgo bloqueante abierto.** Un resultado inesperado (por ejemplo, el permiso que no vuelve) cambia el diseño del §6 antes de fusionar.

### 10.1 Resultados observados (v0.3, 2026-11-19)
Resumen de lo **observado** (no de lo esperado); el detalle, los Logs y las capturas están en `02-DOCS/wiki/sdd/evidence/p1-04e/manual-session-chrome.md` y `manual-session-edge.md`. **Edge se ejecutó en modo híbrido** (perfil de pruebas separado, botones pulsados por control remoto, diálogos nativos atendidos por la persona), no con el perfil real: ver sus límites en la plantilla.

| Paso | Chrome 157 | Edge 157 |
|---|---|---|
| **M2** | Tras cerrar por completo: `needs-permission` (`prompt`), sin diálogo | Igual |
| **M3** | Reconnect con gesto → diálogo → `connected`; `Open` no abre diálogos | Igual |
| **M4** | Tras «Nicht zulassen»: **`prompt`** (`needs-permission`), no `denied`, dos veces; Save → `not-ready`; nada escrito; ningún reintento automático | Igual; **`denied` no se observó** |
| **M5** | Cambio de configuración **pendiente de aplicar** (aviso de recargar): **Save guardó** (gen. 3) porque la API seguía diciendo `granted`; **tras recargar**: `needs-permission`, bloqueado | Intento 1 **no concluyente** (el panel de Edge no ofrece revocar la carpeta concreta; Save guardó con el interruptor en su valor por defecto). **M5b** (interruptor apagado): **rechazo inmediato** (`needs-permission`, `prompt`) sin recargar, 0 escrituras; tras recargar, bloqueado |
| **M6** | Migración correcta (hashes idénticos); estado `needs-adoption` por otro vínculo activo; `connected` tras confirmar | Igual |

**Los métodos de revocación de Chrome y de Edge no son equivalentes**, así que la diferencia entre sus resultados de M5 **no** se atribuye al navegador con certeza.


## 11. Entregas

Un PR por parte, cada uno desde `main`, con su FTD y evidencias, sin fusión automática. Orden fijo.

| Entrega | Contenido | Aceptación |
|---|---|---|
| **P1-04e-1** Identidad y vínculo | `clientId`, `instanceId`, manifiesto 2 (formato, clasificación pura), `BindingStore` (memoria e IndexedDB), nombres reservados, `save` con identidad, `recover` que atribuye | E01-E05, E13, E17, E18 |
| **P1-04e-2** Migración | `planMigration`, `migrate`, estados de §8.3, restauración | E14-E16 |
| **P1-04e-3** Conexión, testigos y arnés | `FolderBinding` (testigos, permisos, reapertura, `advanced-by-other`), cerrojos por instancia, arnés de desarrollo | E06-E12, E19, E20 y **la sesión manual M1-M12** |

**P1-04e no se considera entregado** hasta que P1-04e-3 se fusione con la sesión manual documentada. Rollback: cada PR se revierte por separado; el formato 1 sigue legible y el flujo de P1-03 no cambia.

## 12. Decisiones (D11-D18 aprobadas en la revisión del PR #87)
- **D11 — `instanceId` aleatorio** frente a derivado del manifiesto: derivado haría que dos copias del sistema operativo de una carpeta formato 1 compartan identidad y anularía su función.
- **D12 — Varios vínculos por proyecto, uno activo**, y sustituir con confirmación frente a un único vínculo por proyecto.
- **D13 — Confirmación de `advanced-by-other`** en el primer guardado tras cada avance de otro cliente frente a no pedirla y solo avisar.
- **D14 — Arnés de desarrollo** para la sesión manual frente a esperar a la interfaz de P1-04f.
- **D15 — Tres PR** (e-1, e-2, e-3; la sesión manual condiciona e-3) frente a uno solo.
- **D16 — Carpetas nuevas del código nuevo escritas ya en formato 2**, con el flujo de P1-03 intacto hasta P1-04f.
- **D17 — Relación IFC-carpeta por hash** solo en acciones explícitas.
- **D18 — Ampliación de los nombres reservados** del guardado genérico (§7.4) como única modificación de P1-03.

## 13. Riesgos residuales previstos
1. **Sin exclusión entre navegadores o equipos**: solo detección y parada; un guardado «verificado» puede ser contradicho después.
   - **Una copia de una carpeta formato 2 es indistinguible del original por su manifiesto** (mismo `instanceId`): solo el handle registrado, y solo en este navegador, las distingue.
   - **`clientId` e `instanceId` viajan con la carpeta** cuando se sincroniza o se comparte (pseudónimos, no secretos).
   - **El modo `chain` antes de escribir tiene coste** (lecturas de hasta 50 MiB por blob distinto, ver P1-04b y P1-04d) y puede tardar en proyectos con muchas versiones.
2. **Dependencia del permiso del navegador**: si Chrome o Edge no devuelven el permiso tras reiniciar, la reconexión siempre exigirá un gesto; la sesión manual lo mide.
3. **IndexedDB no es fiable como única memoria**: puede borrarse; se pierde el vínculo, no el contenido, y se reconstruye eligiendo la carpeta y adoptándola con confirmación.
4. **`advanced-by-other` es una barrera de confirmación, no una garantía**: la persona puede confirmar y dejar fuera cambios de otro del «último» (el historial los conserva).
5. **Sincronizadores y unidades de red**: comportamiento sin medir hasta M11.
6. **Migración concurrente desde dos navegadores**: el perdedor lo detecta al verificar, sin garantía de hacerlo a tiempo.
7. **Versión mezclada**: una pestaña con código de P1-03 frente a un manifiesto 2 lo rechaza (seguro, mensaje poco exacto hasta P1-04f).
8. **No comprobado:** macOS, Safari, WebKit, Firefox (sin selector), carpetas de clientes y fallos reales del sistema operativo.
9. **(v0.3) Revocación de permisos pendiente de aplicar:** hasta que el navegador la aplica a la pestaña (Chrome 157 exige recargar), la API sigue diciendo `granted` y las escrituras se permiten; no es detectable desde la página (§6.1.1).
10. **(v0.3) Diferencias entre navegadores en los ajustes de permisos:** Chrome 157 y Edge 157 se comportaron distinto en M5 con métodos de revocación distintos; no se generaliza a otras versiones ni navegadores.
11. **(v0.3) Alcance real de la evidencia de la sesión manual:** Edge en modo híbrido (no perfil real); M7 sin interrupción con un archivo vacío de una escritura cortada; M10 **sin escrituras realmente simultáneas** (no se ejercitó `head-moved` ni la comparación de HEAD bajo el cerrojo entre navegadores); M11 sin otro dispositivo ni conflicto forzado.

## 14. Historial de revisiones (trazabilidad)
| Versión | Fecha | Qué cambió |
|---|---|---|
| v0.1 | (aprobación D11-D18) | Plan inicial: vínculo persistente, migración del manifiesto y concurrencia; D11-D18 y desglose en tres entregas. |
| v0.2 | revisión del PR #87 | Cuatro precisiones: copias de carpetas, verificación obligatoria antes de guardar, respaldos y carreras en la migración, operaciones interrumpidas y sesión manual. |
| v0.3 | 2026-11-19 | Tras la sesión manual M1-M11 y su auditoría de aceptación (PR #90, SHA `65d40fd`): §6.1.1 permiso efectivo frente a cambio pendiente de aplicar; §6.1 punto 6; notas «v0.3» en M4, M5 y M6; §10.1 resultados observados; riesgos 9-11. **No cambia ninguna decisión D11-D18 ni el texto de v0.2.** Documental: no modifica código. |
| v0.3 (aprobada) | 2026-11-19 | Aprobada por la cuarta auditoría (SHA `513cf34`): H1, H2 y H3 cerrados como bloqueantes; no se requiere modificar código. Sin cambios de contenido respecto a v0.3. |
