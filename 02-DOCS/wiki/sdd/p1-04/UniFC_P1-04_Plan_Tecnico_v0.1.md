# UniFC · P1-04 — Plan técnico v0.1 (arquitectura aprobada con ajustes)

Estado: **arquitectura aprobada con ajustes (2026-11-18).** Este documento recoge las decisiones D1-D6 y las siete condiciones de la revisión. Parte de `main` en `0193713` (P1-01..P1-03 fusionados). **Solo P1-04a está autorizada**; P1-04b..f requieren su propia autorización.
Referencias: informe P0 v0.2 (§4 navegadores, ADR-01, ADR-02, §8 plan P1, §9 riesgos) y FTD de P1-03.

## 1. Punto de partida

**Lo que ya hay (P1-03):** `unifc/` con `unifc.json` (formato 1: `app`, `format`, `createdAt`); `saveInProjectFolder` (sin borrar, sin tocar el manifiesto, sobrescribir solo con confirmación); estado de carpeta vinculado al GlobalId del proyecto **solo en memoria de la pestaña**; abrir y guardar IFC intactos.

**Lo que P0 demostró y condiciona el diseño:**
- La escritura es atómica **por archivo** (el contenido nuevo se publica en `close()`; `abort()` conserva el anterior).
- **No hay atomicidad multiarchivo** y ningún navegador ofrece `fsync` de archivo ni de directorio.
- Un handle de carpeta se guarda en IndexedDB y se recupera en Chromium, Edge y Firefox (probado con OPFS, que siempre devuelve `granted`).
- **Hipótesis sin probar:** con una carpeta elegida por la persona, el permiso vuelve a `prompt` tras reiniciar y exige un gesto del usuario.
- Firefox y Safari no tienen selector de carpetas; WebKit falló con OPFS en Playwright/Windows.

**Huecos conocidos de P1-03 que P1-04 debe cerrar:**
1. El vínculo carpeta↔proyecto se pierde al recargar y no se comprueba contra la carpeta (un `unifc/` de otro proyecto se aceptaría).
2. Si se cambia de proyecto mientras el selector o la preparación están en curso, el estado «working» se ve en el otro proyecto y la preparación termina sin saber que ya no corresponde. Hoy no se corrompe nada (el resultado queda atado al id original), pero no está probado ni evitado.
3. No hay recuperación: un corte durante la preparación puede dejar `unifc.json` vacío (se reescribe) pero no hay diagnóstico.

## 2. Decisiones registradas

| Id | Decisión (aprobada) |
|---|---|
| D1 | Se guardan **versiones IFC completas**, **sin limpieza automática** durante P1-04. El crecimiento de espacio se **mide con fixtures sintéticos**; **ningún proyecto real sin autorización expresa**. |
| D2 | Los **IFC grandes se excluyen inicialmente** (siguen con el guardado de siempre). El límite no se fija a ojo: se **determina con mediciones de memoria y rendimiento** (hash y escritura) sobre fixtures sintéticos de tamaño creciente. Hasta entonces, un límite provisional configurable. |
| D3 | **Dos punteros alternos** `HEAD.a` y `HEAD.b`. **No se promete durabilidad absoluta en unidades de red** (§4.2). |
| D4 | La migración de `unifc.json` 1→2 es una **excepción controlada**: confirmación explícita, **respaldo verificado** y **recuperación documentada** (§4.8). |
| D5 | El guardado en carpeta es un **indicador experimental, desactivado en producción**. Solo se activa en desarrollo y en entornos de prueba mediante **constante de compilación**; **no** mediante parámetro de URL ni almacenamiento persistente que cualquier persona pueda habilitar en producción (§4.9). |
| D6 | **Pruebas manuales reales antes de fusionar P1-04e** (selector real, permiso tras reiniciar, revocación real, carpeta de disco; Chrome/Edge Windows y macOS, Safari). |

## 3. Principios (no negociables)

1. **El mecanismo actual de abrir y guardar IFC no cambia y sigue siendo la vía segura.** El guardado en carpeta es **adicional y experimental** (D5).
2. **Nunca se borra contenido.** Los objetos nuevos se crean «si no existen» (semántica real en §4.1, **no** exclusividad entre procesos). Las únicas escrituras sobre archivos existentes son: el puntero inactivo `HEAD.a/b` y la migración controlada del manifiesto (§4.8).
3. **«Guardado» es una confirmación lógica, no durabilidad física** (§4.2): se muestra solo tras releer y verificar, con el texto «guardado y verificado», nunca «a salvo de un corte de luz».
4. **La recuperación es de solo lectura.** Toda reparación es una operación distinta, explícita, con vista previa, confirmación y copia (§4.5).
5. Todo formato lleva versión; una versión desconocida pasa a solo lectura.
6. **Un resultado desconocido no es ni éxito ni fallo:** se verifica antes de afirmar nada (§4.3).

## 4. Diseño

```
<carpeta elegida>/unifc/
  unifc.json                  manifiesto de carpeta, formato 2 (vínculo): app, format, projectId, instanceId, createdAt
  unifc.json.v1               copia verificada del manifiesto anterior (solo tras migrar)
  blobs/<aa>/<sha256>/<intento>.bin   contenido direccionado por hash, un archivo por intento (nunca se modifica; ver P1-04b)
  commits/<generación>-<hash>.json   objeto commit (nunca se modifica)
  HEAD.a.json  HEAD.b.json    puntero transaccional con dos huecos alternos
  lost+found/                 reservado; la recuperación solo lo lee
```

**Blob.** Bytes + SHA-256 (`crypto.subtle`). **Ajuste de P1-04b (conflicto de rutas resuelto):** con `blobs/<aa>/<sha256>.bin` un corte dejaba un archivo vacío en la ruta final y reintentar obligaba a pisarlo. Ahora cada intento escribe un archivo **nuevo** (`<intento>` = 32 hex aleatorios = 128 bits) bajo la carpeta del hash; el blob existe cuando algún intento **verifica** (longitud y SHA-256). Los intentos vacíos, corruptos o ajenos se ignoran y se informan, **nunca se pisan, borran ni reparan**. Tras escribir se relee y se verifica. Detalle y límites en el FTD de P1-04b.

**Commit.** JSON canónico (claves ordenadas, sin espacios variables): `format`, `projectId`, `generation`, `parent` (id del commit anterior o `null`), `ifc: { hash, size }`, `appVersion`, y `instanceId` y `clientId` **definidos desde v1 y a `null`** hasta P1-04e. Se guarda en `commits/<generación de 10 dígitos>-<id>/<intento>.json` con el mismo diseño no destructivo que los blobs (ajuste de P1-04c). Su hash forma una cadena. El orden lo da la `generation`, no el reloj del equipo.

**Puntero (HEAD).** Dos archivos `HEAD.a/b` con `{generation, commit, checksum}`. Cada guardado escribe el hueco **no vigente**; el vigente no se toca. Quien lee elige el hueco válido de mayor generación. Protege frente a un hueco escrito a medias o ilegible por sincronizadores y unidades de red; **no promete durabilidad absoluta en unidades de red** (SMB, OneDrive…), cuyo comportamiento no está medido (D3).

### 4.1 Semántica real del adaptador (condición 2)

La File System Access API **no ofrece creación exclusiva** (`getFileHandle({create: true})` no falla si el archivo existe; no hay `O_EXCL`) ni compare-and-swap, y entre procesos independientes (otra pestaña sin cerrojo, otro navegador, un sincronizador, otra persona) **no hay ninguna garantía de aislamiento**. Por eso el contrato del adaptador define, y las pruebas fijan, estas operaciones con su semántica **honesta**:

| Operación | Garantía | Límite |
|---|---|---|
| `writeAtomic(ruta, bytes)` | Por archivo: el contenido nuevo se publica en `close()`; si falla o se aborta, queda el anterior (probado en P0) | Sin `fsync`; sin atomicidad entre archivos |
| `createIfAbsent(ruta, bytes)` | «Comprobar → crear → releer». Dentro de **este proceso** es exclusiva si el llamador mantiene el cerrojo por proyecto (`navigator.locks`). Si ya existía, devuelve `exists` sin escribir | **Entre procesos hay una ventana** (comprobar y crear no son atómicos): dos escritores pueden crear el mismo nombre y el segundo puede reemplazar al primero |
| `read`, `list`, `exists` | Lectura | Una lista no es una instantánea: puede cambiar mientras se recorre |
| *(no existe `delete`)* | — | — |

El adaptador **declara sus capacidades** (`exclusiveCreate: 'none'`, `atomicWrite: 'per-file'`, `durability: 'none'`; refinado en P1-04a: el adaptador por sí solo **nunca** promete exclusividad, y la exclusión dentro de una pestaña o de un perfil de navegador viene del cerrojo —`memoryLocks` / `navigator.locks`—, no del adaptador) y el resto del sistema las consulta en vez de suponerlas. Consecuencias: (a) los blobs son direccionados por contenido, así que una colisión de nombre con el mismo hash es **benigna** y con distinto hash es **detectable** al verificar; (b) los commits llevan generación y hash en el nombre y las bifurcaciones se **detectan** a posteriori, no se evitan; (c) quien necesite exclusión real entre procesos (colaboración) tendrá que usar un servicio, no el sistema de archivos.

### 4.2 Confirmación lógica frente a durabilidad física (condición 3)

| Nivel | Significa | Se puede conseguir |
|---|---|---|
| L0 *escrito* | `close()` terminó sin error | Sí |
| L1 *verificado* | Se releyó por la misma API y el hash y el puntero coinciden | Sí: es lo que la app llama «guardado y verificado» |
| L2 *durable* | Sobrevive a un corte de corriente o a un fallo del sistema operativo | **No**: no hay `fsync` de archivo ni de directorio en los navegadores |

La interfaz y la documentación hablan de L1. Tras un fallo del sistema operativo, datos recién escritos pueden perderse aunque se hayan verificado; la recuperación lo ve como un estado anterior válido, nunca como un estado a medias (I1).

### 4.3 Protocolo de guardado y resultado desconocido (condición 1)

El punto de confirmación es el paso 6. **Entre el paso 5 y el 6 el resultado es *desconocido*:** el hueco pudo publicarse o no.

| Paso | Operación | Si se corta o falla aquí |
|---|---|---|
| 1 | Escribir el blob (si no existe) | Blob huérfano inocuo |
| 2 | Releer y verificar el blob | idem |
| 3 | Crear el commit (si no existe) | Commit sin puntero: no oficial |
| 4 | Releer y verificar el commit | idem |
| 5 | Escribir el hueco inactivo de HEAD | **Desconocido**: el hueco puede estar publicado |
| 6 | Releer y verificar HEAD → **L1, «guardado y verificado»** | Si la relectura falla o no se llega: **desconocido** |

Reglas: la aplicación **no afirma éxito ni fracaso** ante un resultado desconocido y lo muestra como «guardado sin verificar»; el IFC sigue en memoria y se puede guardar por el método de siempre. **Antes de decidir qué versión es oficial se ejecuta `recover` en modo lectura:** lee ambos huecos, valida el checksum, comprueba que el commit y su blob existen y verifican, y solo entonces declara oficial el de mayor generación válida. Un guardado **reintentado** tras un resultado desconocido no duplica trabajo: reutiliza blob y commit (misma identidad por contenido) y repite solo lo que falte.

### 4.4 Invariantes (cada una con prueba)
- I1: tras cualquier corte, la lectura devuelve el último commit **completo y verificado**, o el anterior; nunca uno a medias.
- I2: «guardado y verificado» nunca se muestra antes del paso 6; un resultado desconocido nunca se muestra como éxito ni como fallo definitivo.
- I3: ningún archivo existente cambia de contenido salvo el hueco inactivo de HEAD y la migración controlada (§4.8).
- I4: la recuperación **no escribe nada**.
- I5: un commit cuyo blob falta o no verifica no se usa; se cae al commit anterior válido y se avisa.
- I6: dos escritores concurrentes nunca producen un estado que la lectura declare válido y a la vez incoherente: o se elige el de mayor generación válida, o se declara bifurcación.

### 4.5 Recuperación: solo lectura por defecto (condición 4)

`recover(carpeta)` **no escribe nunca**. Devuelve un informe: `limpia` · `blobs huérfanos` · `hueco HEAD inválido` · `commit con blob ausente/corrupto` · `cadena rota` · `formato futuro` (solo lectura) · `bifurcación` · `resultado desconocido resuelto`. Cualquier arreglo es otra operación, `repair(plan)`, que: (1) recibe un plan generado por `recover` y mostrado a la persona (vista previa), (2) exige confirmación explícita, (3) copia antes lo que vaya a cambiar a un archivo nuevo verificado, (4) **nunca borra**, (5) deja constancia en el propio plan. Las reparaciones previstas en P1-04 (detalle en `UniFC_P1-04d_Plan_Recuperacion_v0.1.md`) son **solo escrituras de un hueco de HEAD**: R1 reescribir un hueco vacío o dañado, R2 publicar un commit `pending` en el hueco inactivo (puede **reemplazar el HEAD anterior válido**, por eso exige respaldo verificado), R3 escribir el primer hueco; todas con confirmación explícita, respaldo verificado de los bytes originales antes de cualquier reemplazo, y **ningún plan ejecutable** si el diagnóstico es incompleto, hay bifurcación, formato futuro, proyecto ajeno o ambigüedad (las bifurcaciones solo se diagnostican en P1-04d).

### 4.6 Vínculo persistente y copias del mismo proyecto (condición 6)

- El manifiesto 2 añade `projectId` (GlobalId del proyecto) e `instanceId` (aleatorio, identifica **esta carpeta**). Cada navegador tiene un `clientId` aleatorio (IndexedDB) que va en los commits.
- El handle se guarda en IndexedDB junto a `{projectId, instanceId}`.
- **Reconexión silenciosa solo si** el navegador ya tiene un vínculo guardado para ese `projectId` **y** ese `instanceId`.
- Si el `projectId` coincide pero este navegador **no** conoce el `instanceId` (copia del IFC, otro navegador u otra persona), **no se vincula en silencio**: se muestra «esta carpeta ya está vinculada a este proyecto desde otra copia o navegador», con el `instanceId` abreviado y la última generación, y hace falta confirmación explícita para adoptarla. El commit siguiente registra el `clientId`, de modo que las copias que divergen **se detectan como bifurcación**, no se mezclan.
- Si el `projectId` no coincide: «carpeta de otro proyecto», sin escribir.
- Una copia del IFC («Guardar como») comparte `projectId`; nunca comparte `instanceId` salvo adopción explícita.

### 4.7 Concurrencia local
Cada operación (elegir, preparar, guardar) lleva un **testigo** `(projectId, época)`: si el proyecto cambia o empieza otra operación, la que estaba en curso **no escribe más y descarta su resultado**. Dentro del navegador, `navigator.locks` por `projectId` impide dos guardados a la vez desde pestañas distintas. Entre navegadores o personas **no hay bloqueo** (§4.1): se detecta con la bifurcación.

### 4.8 Migración del manifiesto: excepción controlada (condiciones 4 y 5, D4)

El manifiesto 1→2 es la **única escritura sobre un archivo existente que no es HEAD**, y por eso tiene su propio protocolo:
1. Detectar formato 1, mostrar qué cambiará y pedir confirmación explícita.
2. Crear `unifc.json.v1` con el contenido exacto del original y **verificarlo por hash** antes de seguir (si ya existe y difiere, abortar sin tocar nada).
3. Escribir `unifc.json` formato 2 con `writeAtomic` y releerlo.
4. Si algo falla: el original sigue intacto (escritura atómica); si el archivo quedó vacío o ilegible, `recover` lo detecta y `repair` (con confirmación) lo restaura desde `unifc.json.v1`.

Estados posibles tras un corte, todos con prueba: solo v1 · v1 + copia · v2 + copia · v2 vacío con copia (restaurable). «v2 sin copia» es imposible por el orden de los pasos. El guardado genérico sigue sin poder tocar `unifc.json` (P1-03).

### 4.9 Indicador experimental (D5)

El guardado en carpeta existe solo si una **constante de compilación** lo activa: `import.meta.env.DEV` (servidor de desarrollo) o una variable de compilación para entornos de prueba (`VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE=1`). En la compilación de producción vale `false` y el código queda fuera del paquete. **No hay parámetro de URL, ni `localStorage`, ni ninguna activación que pueda hacer una persona en producción.** Una prueba comprueba que la compilación de producción no contiene el código experimental ni el botón. (El indicador llega con P1-04f; P1-04a no añade ninguna superficie visible.)

## 5. Entregas verificables (PR pequeños, cada uno desde `main`, con su FTD y evidencias)

| Entrega | Contenido | Aceptación | Rollback |
|---|---|---|---|
| **P1-04a** Contratos y banco de pruebas | Contrato **versionado** del adaptador con sus **capacidades declaradas** (§4.1); JSON canónico y SHA-256; sistema de archivos simulado con **inyección determinista de fallos** y **simulación de interrupciones en cada frontera de escritura**; suite de **conformidad** sobre el adaptador simulado y sobre OPFS; casos de concurrencia e idempotencia; evidencia reproducible. **Sin blobs de producción, commits, HEAD, recuperación, migración ni botones** | Vectores SHA-256 y JSON canónico; la suite pasa en simulado y en OPFS con la misma batería; las diferencias entre ambos están documentadas; sin cambios visibles | revert; sin efecto en producto |
| **P1-04b** Almacén de blobs | Escribir si no existe, verificar al escribir y al leer, idempotencia, rechazo de colisión con otro contenido; mediciones de memoria y rendimiento (D2) | Escritura repetida = mismo resultado; corrupción detectada; un fallo no deja un blob «válido» | revert |
| **P1-04c** Commit y puntero | Protocolo de 6 pasos, dos huecos de HEAD, cadena de commits, `save` y `readHead`, resultado desconocido (§4.3); sin interfaz | I1-I3 con un corte y con un fallo en cada paso; «guardado y verificado» solo en el paso 6 | revert |
| **P1-04d** Recuperación | `recover` (solo lectura) y `repair` (con plan, confirmación y copia); las clasificaciones de §4.5 | Cada clasificación con un caso inyectado; I4 e I5 | revert |
| **P1-04e** Vínculo, migración y concurrencia | Manifiesto 2 con migración controlada (§4.8); `projectId`/`instanceId`/`clientId` (§4.6); handle en IndexedDB; reconexión con gesto; testigos y `navigator.locks` | Pruebas de §6; **sesión manual real (D6) antes de fusionar** | revert; el formato 1 sigue legible |
| **P1-04f** Interfaz mínima y E2E | Botón «Guardar en la carpeta» y estado en la tarjeta existente, tras el indicador de compilación (§4.9), textos DE/EN/ES, diseño sin cambios | E2E Chromium (de/en/es), sin selector, Firefox y WebKit; recorrido completo igual; abrir/guardar IFC idénticos; la compilación de producción no contiene el código | revert o apagar el indicador |

Orden fijo a→f; cada entrega se revisa y fusiona antes de empezar la siguiente.

## 6. Matriz de pruebas exigida

| Id | Escenario | Entrega | Resultado esperado |
|---|---|---|---|
| T1 | Cambiar de proyecto **durante el selector** abierto | e | El resultado se descarta; el otro proyecto no ve «working» ni carpeta; no se escribe nada |
| T2 | Cambiar de proyecto **durante la preparación** | e | La operación se detiene en el siguiente paso; lo creado queda y se informa; ningún estado cruza de proyecto |
| T3 | Dos operaciones solapadas sobre el mismo proyecto (doble clic, dos pestañas) | e | Una sola escribe; la otra espera o se rechaza |
| T4 | Permiso revocado **antes de elegir**, **entre pasos** y **en mitad del guardado** | c, e | `denied` sin excepción; nada oficial a medias; el estado anterior sigue vigente |
| T5 | Fallo de escritura (disco lleno, solo lectura) en cada uno de los 6 pasos | c | I1 e I2; el IFC en memoria no se pierde y se puede guardar como siempre |
| T6 | Relectura distinta de lo escrito | b, c | No se confirma; se informa |
| T7 | Corte tras cada paso 1-6 (simulado) | a, c, d | Recuperación a un estado válido; I1 |
| T8 | HEAD con un hueco corrupto, vacío o ausente | c, d | Se usa el otro hueco; se informa |
| T9 | Blob ausente o con hash incorrecto | b, d | Commit descartado; se cae al anterior (I5) |
| T10 | `unifc.json` formato 1, 2, futuro y ajeno | e | Migración con confirmación; futuro y ajeno en solo lectura |
| T11 | Carpeta de **otro proyecto** (otro `projectId`) | e | «Carpeta de otro proyecto», sin escribir |
| T12 | **Reinicio del navegador** con perfil persistente: reabrir y reconectar | e, f | El vínculo se recupera; con el permiso en `prompt` se pide con un gesto; sin permiso, no se escribe |
| T13 | Bifurcación (dos commits con la misma generación) | d | Se conservan ambos; se pide decidir |
| T14 | Navegador sin carpetas y sin el indicador | f | Todo como hoy; sin botones muertos |
| T15 | Abrir y guardar IFC (E2E existente, `save-in-place`, descarga) | f | Resultados idénticos a `main` |
| T16 | Archivo grande o proyecto sin GlobalId | b, e, f | Sin vínculo ni guardado en carpeta; mensaje claro; guardado de siempre disponible |
| **T17** | **Dos escritores concurrentes** sobre la misma carpeta (mismo proceso con cerrojo, y simulando dos procesos sin cerrojo) | a, c | Con cerrojo: serializados. Sin cerrojo: ninguno ve un estado incoherente; el resultado es el de mayor generación válida o una bifurcación declarada (I6) |
| **T18** | **Bifurcaciones**: dos copias del proyecto (mismo `projectId`, distinto `clientId`) guardan sobre la misma carpeta | c, d, e | Detectadas por generación/padre; se conservan ambas ramas; nada se pierde |
| **T19** | **Resultado desconocido**: corte tras escribir HEAD y antes de verificarlo, y relectura fallida | c, d | La app no afirma éxito ni fallo; `recover` en lectura determina la versión oficial antes de nada; reintentar no duplica trabajo |
| **T20** | **Copias con el mismo GlobalId** apuntando a una carpeta ya vinculada desde otra instancia | e | Nunca se vincula en silencio; pide confirmación explícita |
| **T21** | **Migración 1→2** cortada en cada paso | e | Los cuatro estados de §4.8; restauración desde `unifc.json.v1` con confirmación |
| **T22** | **Confirmación lógica**: tras un fallo simulado del sistema operativo (pérdida de lo no persistido) | a, c | La recuperación devuelve un estado anterior válido; la documentación no promete L2 |

**Límite honesto de las pruebas automáticas.** El selector real y el permiso real tras reiniciar exigen un clic humano. T4 (revocación real), T12 y la comprobación sobre carpetas reales de disco, SMB, macOS y Safari quedan como **sesión manual guiada** (D6, antes de fusionar P1-04e). Los E2E usan OPFS, que tiene el mismo contrato de handles pero siempre `granted` y **no puede simular un fallo del sistema operativo**; la revocación, el estado `prompt` y los cortes se simulan sobre el handle o sobre el sistema de archivos simulado. Hasta la sesión manual, la hipótesis de permisos tras reiniciar sigue **sin confirmar**.

## 7. Riesgos residuales

- **Espacio (D1):** cada guardado almacena el IFC completo y no hay limpieza; se mide con fixtures sintéticos y se decide la retención en una fase posterior.
- **Memoria (D2):** `crypto.subtle.digest` necesita el archivo entero en memoria; el límite se fijará con mediciones.
- **Durabilidad (D3, §4.2):** sin `fsync`, una pérdida de corriente puede perder lo último escrito aunque estuviera verificado; las unidades de red y los sincronizadores no están medidos.
- **Sin exclusión entre procesos (§4.1):** solo detección de bifurcación; colaboración real requerirá un servicio.
- **Copias del IFC (§4.6):** se distinguen por `instanceId` y nunca se vinculan en silencio, pero dos personas pueden adoptar la misma carpeta con confirmación y bifurcar; queda visible.
- **Soporte:** sin macOS ni Safari reales, fuera de Chromium sigue siendo «sin carpeta».

## 8. Fuera de alcance de P1-04

Historial de eventos y snapshots del dominio, colaboración y Hub, Cloudflare, writer del catálogo preservador de GlobalId (P1-05; no es prerrequisito: el almacén guarda los bytes exactos), reapertura con verificación de integridad y exportación portable (P1-06), interfaz más allá del botón y el estado (P1-07), recolección de basura de blobs.
