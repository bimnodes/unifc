# UniFC · P1-04 — Plan técnico v0.1 (PROPUESTA, sin implementar)

Estado: **propuesta para revisión**. No hay código ni PR de implementación. Parte de `main` en `0193713` (P1-01..P1-03 fusionados).
Referencias: informe P0 v0.2 (§4 navegadores, ADR-01, ADR-02, §8 plan P1, §9 riesgos) y FTD de P1-03.

## 1. Punto de partida

**Lo que ya hay (P1-03):** `unifc/` con `unifc.json` (formato 1: `app`, `format`, `createdAt`); `saveInProjectFolder` (sin borrar, sin tocar el manifiesto, sobrescribir solo con confirmación); estado de carpeta vinculado al GlobalId del proyecto **solo en memoria de la pestaña**; abrir y guardar IFC intactos.

**Lo que P0 demostró y condiciona el diseño:**
- La escritura es atómica **por archivo** (el contenido nuevo se publica en `close()`; `abort()` conserva el anterior).
- **No hay atomicidad multiarchivo** y ningún navegador ofrece `fsync` de directorio.
- Un handle de carpeta se guarda en IndexedDB y se recupera en Chromium, Edge y Firefox (probado con OPFS, que siempre devuelve `granted`).
- **Hipótesis sin probar:** con una carpeta elegida por la persona, el permiso vuelve a `prompt` tras reiniciar y exige un gesto del usuario.
- Firefox y Safari no tienen selector de carpetas; WebKit falló con OPFS en Playwright/Windows.

**Huecos conocidos de P1-03 que P1-04 debe cerrar:**
1. El vínculo carpeta↔proyecto se pierde al recargar y no se comprueba contra la carpeta (un `unifc/` de otro proyecto se aceptaría).
2. Si se cambia de proyecto mientras el selector o la preparación están en curso, el estado «working» se ve en el otro proyecto y la preparación termina sin saber que ya no corresponde. Hoy no se corrompe nada (el resultado queda atado al id original), pero no está probado ni evitado.
3. No hay recuperación: un corte durante la preparación puede dejar `unifc.json` vacío (se reescribe) pero no hay diagnóstico.

## 2. Principios (no negociables)

1. **El mecanismo actual de abrir y guardar IFC no cambia y sigue siendo la vía segura.** El guardado en carpeta es **adicional, opt-in y detrás de un indicador (flag) apagado por defecto** hasta cerrar P1-04f.
2. **Nunca se borra ni se sobrescribe contenido.** Todo objeto nuevo se crea en exclusiva; lo único mutable son los dos huecos del puntero (§3).
3. **«Guardado» solo tras releer y verificar** el punto de confirmación (coherente con ADR-01 y con lo que ya hace `IFCViewer`).
4. Ante cualquier duda, **solo lectura y diagnóstico**, nunca reparación destructiva.
5. Todo formato lleva versión; una versión desconocida pasa a solo lectura.

## 3. Diseño propuesto

```
<carpeta elegida>/unifc/
  unifc.json                  manifiesto de carpeta, formato 2 (vínculo): app, format, projectId, instanceId, createdAt
  blobs/<aa>/<sha256>.bin     contenido inmutable direccionado por hash (se crea una vez)
  commits/<generación>-<hash>.json   objeto commit inmutable
  HEAD.a.json  HEAD.b.json    puntero transaccional con dos huecos alternos
  lost+found/                 reservado: lo que la recuperación no sabe clasificar (solo se lee)
```

**Blob.** Bytes + SHA-256 (`crypto.subtle`). Se crea en exclusiva; si ya existe se **verifica** (hash) y se reutiliza; si no coincide, se rechaza y se informa. Tras escribir se relee y se verifica.

**Commit.** JSON canónico (claves ordenadas, sin espacios variables): `format`, `projectId`, `generation`, `parent` (hash del commit anterior o `null`), `ifc: { blob, size }`, `appVersion`. Su hash forma una cadena. No guarda fechas como orden: el orden es la `generation` (el reloj del equipo no es fiable).

**Puntero (HEAD).** Dos archivos `HEAD.a/b` con `{generation, commit, checksum}`. Cada commit escribe el hueco **no vigente**, de modo que el vigente nunca se toca. Quien lee elige el hueco válido de mayor generación. Un solo archivo ya sería atómico en el navegador; los dos huecos protegen frente a sincronizadores y unidades de red que publican a medias (riesgo SMB sin medir, P0).

**Protocolo de guardado (el punto de confirmación es el paso 6):**

| Paso | Operación | Si se corta aquí |
|---|---|---|
| 1 | Crear blob del IFC (exclusivo) | Blob huérfano inocuo |
| 2 | Releer y verificar el blob | idem |
| 3 | Crear commit (exclusivo) | Commit sin puntero: no es oficial |
| 4 | Releer y verificar el commit | idem |
| 5 | Escribir el hueco inactivo de HEAD | Hueco inválido/ausente: el anterior sigue vigente |
| 6 | **Releer y verificar HEAD** → recién entonces «guardado» | Si falla la verificación, se informa y el estado anterior sigue vigente |

**Invariantes (cada una con prueba):**
- I1: tras cualquier corte, la lectura devuelve el último commit **completo y verificado**, o el anterior; nunca uno a medias.
- I2: «guardado» nunca se muestra antes del paso 6.
- I3: ningún archivo existente cambia de contenido salvo los dos huecos de HEAD (y solo el inactivo).
- I4: la recuperación no borra ni mueve nada.
- I5: un commit cuyo blob falta o no verifica **no se usa**; se cae al commit anterior válido y se avisa.

**Recuperación (`recover`, solo lectura salvo la reescritura de un hueco de HEAD inválido, que no contiene información que perder):** clasifica `limpia` · `blobs huérfanos` (se listan, no se borran) · `hueco HEAD inválido` · `commit con blob ausente/corrupto` · `cadena rota` · `formato futuro` (solo lectura) · `bifurcación` (dos commits con la misma generación y padre: se conservan ambos y se pide decidir). Devuelve un informe que la tarjeta muestra con textos DE/EN/ES.

**Vínculo persistente.**
- `unifc.json` formato 2 añade `projectId` (GlobalId del proyecto) e `instanceId` (aleatorio, identifica esta carpeta). El paso 1→2 es una **migración explícita con confirmación**, que conserva el archivo original como `unifc.json.v1` (nuevo archivo; el manifiesto sigue sin poder sobrescribirse por el guardado genérico).
- El handle se guarda en IndexedDB con clave `projectId`. Al reabrir el proyecto hay que **reconectar con un gesto** (botón «Reconectar carpeta») porque el permiso puede estar en `prompt`; nunca se escribe sin permiso concedido en ese momento.
- Al reconectar se compara `manifest.projectId` con el del proyecto abierto: si no coincide, estado «carpeta de otro proyecto» y **no se escribe nada**.

**Concurrencia local.** Cada operación (elegir, preparar, guardar) lleva un **testigo** `(projectId, época)`. Si el proyecto cambia o empieza otra operación, la que estaba en curso **no escribe más y descarta su resultado**. Dentro del navegador, `navigator.locks` por `projectId` evita dos guardados a la vez desde pestañas distintas. Entre navegadores o personas **no hay bloqueo** (colaboración, fase posterior): se detecta con la bifurcación de arriba, no se evita.

## 4. Entregas verificables (PR pequeños, cada uno desde `main`, con su FTD y evidencias)

| Entrega | Contenido | Aceptación | Rollback |
|---|---|---|---|
| **P1-04a** Contratos y banco de pruebas | Interfaz `StorageAdapter` (leer, crear exclusivo, escribir atómico, listar; **sin borrar**); JSON canónico y SHA-256; sistema de archivos simulado con **inyección de fallo en la operación N** y «corte» tras N operaciones; suite de conformidad ejecutable también sobre OPFS en el navegador | Vectores de hash y JSON canónico; la suite pasa en simulado y en OPFS; sin cambios visibles | revert; sin efecto en producto |
| **P1-04b** Almacén de blobs inmutable | Crear en exclusivo, verificar al escribir y al leer, idempotencia, rechazo de colisión con otro contenido | Escritura repetida = mismo resultado; corrupción detectada; fallo de escritura no deja blob «válido» | revert |
| **P1-04c** Commit y puntero transaccional | Protocolo de 6 pasos, dos huecos de HEAD, cadena de commits, `save` y `readHead`; aún sin interfaz | I1-I3 con un corte y con un fallo en cada paso; «guardado» solo en el paso 6 | revert |
| **P1-04d** Recuperación | `recover` con las siete clasificaciones e informe; sin borrar | Cada clasificación con un caso inyectado; I4 e I5 | revert |
| **P1-04e** Vínculo persistente y concurrencia | Manifiesto formato 2 con migración confirmada; handle en IndexedDB; reconexión con gesto; comprobación de `projectId`; testigos de operación y `navigator.locks` | Pruebas de cambio de proyecto en curso, permisos revocados y reinicio (§5) | revert; el formato 1 sigue legible |
| **P1-04f** Interfaz mínima y E2E | Botón «Guardar en la carpeta» y estado de la carpeta en la tarjeta existente, flag apagado por defecto, textos DE/EN/ES, diseño sin cambios; documentación de limitaciones | E2E Chromium (de/en/es), Chromium sin selector, Firefox y WebKit; recorrido completo sin cambios; abrir/guardar IFC idénticos | apagar el flag o revert |

Orden fijo a→f. Cada entrega se revisa y fusiona antes de empezar la siguiente.

## 5. Matriz de pruebas exigida

| Id | Escenario | Entrega | Resultado esperado |
|---|---|---|---|
| T1 | Cambiar de proyecto **durante el selector** abierto | e | El resultado se descarta; el otro proyecto no ve «working» ni carpeta; no se escribe nada |
| T2 | Cambiar de proyecto **durante la preparación** (entre listar, crear `unifc/` y escribir el manifiesto) | e | La operación se detiene en el siguiente paso; lo ya creado queda y se informa; ningún estado cruza de proyecto |
| T3 | Dos operaciones solapadas sobre el mismo proyecto (doble clic, dos pestañas) | e | Una sola escribe; la otra espera o se rechaza; sin interferencia |
| T4 | Permiso revocado **antes de elegir**, **entre pasos** y **en mitad del guardado** | c, e | `denied` sin excepción; nada oficial a medias; el estado anterior sigue vigente |
| T5 | Fallo de escritura (disco lleno, solo lectura) en cada uno de los 6 pasos | c | I1 e I2; informe claro; el IFC en memoria no se pierde y se puede guardar con el método de siempre |
| T6 | Relectura distinta de lo escrito (verificación falla) | b, c | No se confirma; se informa |
| T7 | Corte tras cada paso 1-6 (simulado) | c, d | Recuperación a un estado válido; I1 |
| T8 | HEAD con un hueco corrupto, vacío o ausente | c, d | Se usa el otro hueco; se informa |
| T9 | Blob ausente o con hash incorrecto | b, d | Commit descartado; se cae al anterior (I5) |
| T10 | `unifc.json` formato 1, formato 2, futuro y ajeno | e | Migración con confirmación; futuro y ajeno en solo lectura, sin tocar |
| T11 | Carpeta de **otro proyecto** (otro `projectId`) | e | «Carpeta de otro proyecto», sin escribir |
| T12 | **Reinicio del navegador** con perfil persistente: reabrir y reconectar | e, f | El vínculo se recupera; con el permiso en `prompt` se pide con un gesto; sin permiso, no se escribe |
| T13 | Bifurcación (dos commits con la misma generación) | d | Se conservan ambos; se pide decidir |
| T14 | Navegador sin carpetas y flag apagado | f | Todo como hoy; sin botones muertos |
| T15 | Abrir y guardar IFC (recorrido E2E existente, `save-in-place`, descarga) | f | Resultados idénticos a `main` |
| T16 | Archivo grande o proyecto sin GlobalId | e, f | Sin vínculo; mensaje claro; guardado de siempre disponible |

**Límite honesto de las pruebas automáticas.** El selector real y el permiso real tras reiniciar exigen un clic humano. T4 (revocación real), T12 y la comprobación sobre carpetas reales de disco, SMB, macOS y Safari quedan como **sesión manual guiada** (lista a redactar en P1-04f). Los E2E usan OPFS, que tiene el mismo contrato de handles pero siempre `granted`; la revocación y el estado `prompt` se simulan sobre el handle. Hasta esa sesión manual la hipótesis de permisos tras reiniciar sigue **sin confirmar**.

## 6. Riesgos y preguntas abiertas (decisiones que necesito antes de P1-04a)

| Id | Decisión | Propuesta |
|---|---|---|
| D1 | **Crecimiento de espacio:** cada guardado almacena el IFC completo; la deduplicación solo ayuda con contenido idéntico. Sin recolección de basura, la carpeta crece. | Aceptar en P1-04 y medir con proyectos reales (con tu autorización); retención y GC manual en una fase posterior |
| D2 | **IFC grandes:** `crypto.subtle.digest` necesita el archivo entero en memoria (los archivos «huge» ya no tienen GlobalId). | Excluirlos de P1-04 (siguen con el guardado de siempre) y diseñar hash por bloques después |
| D3 | **Dos huecos de HEAD frente a uno:** el segundo protege de sincronizadores y SMB, que no se han medido. | Dos huecos (coste pequeño, reversible) |
| D4 | **Migración de `unifc.json` 1→2:** pide confirmación y conserva `unifc.json.v1`. | Sí, con confirmación visible |
| D5 | **Dónde vive el flag:** `localStorage` + parámetro de URL, o constante de compilación. | Parámetro de URL persistido en `localStorage`; se retira al cerrar P1-04f |
| D6 | **Sesión manual** de 15 minutos (Chrome/Edge en Windows y macOS, Safari) para T12 y T4 reales. | Programarla antes de fusionar P1-04e |

**Riesgos residuales:** copias del IFC con el mismo GlobalId (Guardar como) comparten vínculo dentro de la pestaña y se distinguen solo por `instanceId` al reconectar; el ruido de antivirus y sincronizadores (OneDrive, Dropbox) sobre la carpeta no está medido; bloqueo entre personas o equipos **no existe** (solo detección de bifurcación); sin macOS/Safari reales el soporte fuera de Chromium sigue siendo «sin carpeta».

## 7. Fuera de alcance de P1-04

Historial de eventos y snapshots del dominio, colaboración y Hub, Cloudflare, writer del catálogo preservador de GlobalId (P1-05; no es prerrequisito: el almacén guarda los bytes exactos, también los de hoy), reapertura con verificación de integridad y exportación portable (P1-06), UI más allá del botón y el estado (P1-07), recolección de basura de blobs.

## 8. Primera entrega propuesta

**P1-04a** es la de menor riesgo y mayor valor: no cambia nada visible y entrega el banco de pruebas con inyección de fallos sobre el que se apoyan todas las demás.
