# UniFC P1-04f — Plan de la interfaz mínima del almacenamiento versionado v0.3

> **Estado: v0.3, PROPUESTA tras la segunda auditoría independiente (PR #91, SHA `2309faf`: correcciones A–D aprobadas, D19–D26 y D28–D35 aceptadas, D27 abierta; precisiones finales 1-4 aplicadas aquí). Solo documentación: no se ha implementado nada.** Base: `main` @ `110d83e3f00ede332efeaf2e0d892e502c960beb` (tras el PR #90). Pendiente de nueva auditoría y de la aprobación de las decisiones D19–D35 (§6) antes de escribir código.
> Plan técnico padre: `UniFC_P1-04_Plan_Tecnico_v0.1.md` (D1–D6, §4.9 y la fila P1-04f de §5). Plan de la entrega anterior: `UniFC_P1-04e_Plan_Vinculo_Migracion_v0.1.md` (v0.3, D11–D18).

## 0. Resumen

P1-04f conecta **lo ya aprobado** (el controlador `FolderBinding` de P1-04e) con **lo que ya existe** (la tarjeta de carpeta del Export y el guardado IFC), detrás del indicador experimental de D5. No inventa arquitectura:

1. Se **extrae** la composición de los bytes del guardado IFC a una función compartida, **sin cambiar su comportamiento**, para que «Guardar IFC» y «Guardar versión» partan del mismo código (§3, D20).
2. En desarrollo o en una compilación de pruebas, la tarjeta del Export **sustituye** a la de P1-03 por otra que usa `FolderBinding` (una sola fuente de verdad por compilación, D19). En producción no cambia nada.
3. Todo el código y los textos nuevos viven en una **zona experimental cargada con `import()` dinámico** detrás de una constante de compilación; la compilación de producción no los contiene y se comprueba (§6 D25–D27, §7).
4. Se entrega en **cuatro PR pequeños** (§9), con una sesión manual real antes de dar por buena la interfaz (D30).

**Hallazgo que condiciona el diseño (verificado leyendo el código):** el guardado IFC actual **no es determinista**. `writeSetupText` reemplaza el conjunto de propiedades del proyecto y genera GlobalIds nuevos (`newGuid`) en cada composición (`src/projectSetup/ifcSetup.ts:257-310`, `ifcProjectPset.ts:104-132`). Dos guardados seguidos del mismo contenido producen bytes distintos. Por tanto «repetir el mismo contenido» **no producirá `unchanged`** salvo que la composición use el mismo `newGuid` o no haya valores que escribir. Esto se trata explícitamente en D21, en el protocolo de intentos de §5.6 (D34) y en la matriz.

**Segundo hallazgo (verificado en `folderBinding.ts:305-319`):** si tras un `unknown` el guardado sí se publicó, el controlador **no lo señala**: `assessAdvance` devuelve `null` cuando los únicos commits posteriores a `lastSeen` son de este mismo navegador («nada que confirmar»), de modo que la fase vuelve a `connected` con `lastSeen` desactualizado. HEAD válido **no prueba** que el intento se guardara ni que no: por eso el plan exige un protocolo propio (§5.6).

**Tercer hallazgo (verificado en `bindingStore.ts:280-311`):** `createResilientBindingStore` **cae a memoria** si IndexedDB no existe o falla, sin dejar de «funcionar». El plan lo trata como un modo degradado con política propia (§5.7, D35), no como un error.

## 1. Estado real del código y dependencias

| Pieza | Hechos verificados |
|---|---|
| `src/IFCViewer.tsx` (1880 líneas) | Compone y guarda el IFC en `saveIfc(mode)` (líneas 361-432): `writeProject(ifcBytes, values, newGuid)` → `writeCatalog` si `catalogChanged` → `writePlanPlacements` si `planDirty` → `writeUnits` si `unitsChanged` → `writeViews` si `viewsChanged`. Después escribe (`download` o `writeToHandle`) y **solo entonces** actualiza `savedSetup/savedCatalog/savedUnits/savedViewsKey/planDirty/structureDirty`. «Guardar como» cambia `projectName` antes de componer. `hasUnsaved` (líneas 331-336) alimenta el aviso `beforeunload` y `goBack`. `hugeFile` impide guardar (`downloadIfc`, línea 570): `ifcBytes` de un archivo enorme es solo lo que leen los paneles. `projectId = readProjectId(ifcBytes)` (línea 184; `''` si `hugeFile`). |
| `src/projectSetup/PropertiesDock.tsx` → `ExportView.tsx` | `ExportView({ ifcBytes })` calcula `projectId` con `readProjectId` y monta `ProjectFolderCard`. Hoy recibe los **bytes de origen**, no los compuestos, y ninguna acción pendiente. |
| `src/projectFolder/ProjectFolderCard.tsx` + `projectFolderStore.ts` + `folderAccess.ts` (P1-03, **producción**) | La tarjeta deja elegir carpeta, crea `unifc/` y un `unifc.json` **formato 1** y guarda el handle **solo en memoria de la pestaña** (`held`). **No escribe IFC.** `isOurManifest` acepta formato ≤ 1 (`folderAccess.ts:100`), así que una carpeta formato 2 la rechaza con `foreign-manifest` sin escribir. Ningún archivo de producción importa el controlador (E20). |
| `src/projectFolder/binding/folderBinding.ts` (P1-04e, aprobado, fusionado) | `createFolderBinding({ store, pickFolder, canPick, … })`. Operaciones: `open`, `choose`, `reconnect` (primer `await` = `requestPermission`; **debe llamarse desde el gesto**), `confirmAdoption`, `previewMigration`/`confirmMigration`, `confirmAdvance`, `diagnose`, `save(projectId, bytes)`, `switchProject`. Estados: `Phase` de 17 valores (`idle`, `no-project`, `unsupported`, `working`, `needs-permission`, `denied`, `unavailable`, `needs-adoption`, `needs-migration`, `manifest-empty`, `foreign-project`, `foreign`, `read-only`, `observing`, `blocked`, `advanced-by-other`, `connected`, `failed`). Resultados de `save`: `saved`, `unchanged`, `unknown`, `conflict`, `head-moved`, `needs-confirmation`, `needs-permission`, `denied`, `blocked`, `not-ready`, `too-large`, `aborted`, `stale`, `busy`, `not-saved`, `failed`; `ok` con `code: 'registry-not-updated'`. Registro en IndexedDB `unifc-folder-bindings` (`createResilientBindingStore`). Solo lo usa el arnés `harness/p1-04e.ts` (dev). |
| `src/projectFolder/storage/blobStore.ts` | `DEFAULT_MAX_BLOB_BYTES = 50 MiB` (D2: límite provisional). `validProjectId` acepta 1–128 caracteres sin control. |
| `src/projectFolder/binding/noIntegration.test.ts` (E20) | Prohíbe que cualquier archivo fuera de `binding/` y `storage/` importe esos módulos; prohíbe `binding/`, `folderBinding` y `projectFolder/storage` en `IFCViewer.tsx`, `main.tsx`, `App.tsx` y las tres piezas de P1-03; exige que el arnés no sea alcanzable y que `check-dist` detecte lo experimental. **Habrá que adaptarlo** (§4). |
| `scripts/check-dist.mjs` | Falla si `dist/` contiene archivos `harness`/`p1-04e` o alguno de 14 marcadores (`createFolderBinding`, `FolderBinding`, `unifc-folder-bindings`, `manifest-migration-plan`, …). `npm run build` = `tsc -b && vite build`; `check:dist` es un script aparte. |
| Textos | `src/locales/{de,en,es}.json` (se importan estáticamente: viajan en producción). `keys.test.ts` exige las mismas claves en los tres idiomas y lista las de la tarjeta de carpeta. |
| E2E | `scripts/e2e/*.mjs` con Playwright (Chromium, Firefox, WebKit) contra `npm run dev`. `project-folder.mjs` simula el selector con OPFS (handles de directorio reales con el mismo contrato). |
| CI | No hay flujos de GitHub Actions; la única comprobación del PR es el despliegue de vista previa de Cloudflare Pages. Los resultados de pruebas se reproducen en local y quedan como evidencia. |

**Dependencias de otras fases:** P1-04a–e fusionadas. El plan padre (`UniFC_P1-04_Plan_Tecnico_v0.1.md`, línea 189) reserva **P1-05** para el writer del catálogo IFC que preserva GlobalIds (no es prerrequisito: el almacén guarda los bytes exactos; **tampoco resuelve** el no determinismo de D21 en este plan), **P1-06** para la reapertura con verificación de integridad y la exportación portable, y **P1-07** para la interfaz más allá del botón y el estado. P1-05, P1-06 y P1-07 **no** se tocan en P1-04f.

## 2. Alcance y exclusiones

**Dentro:** elegir carpeta, reconectar, confirmar adopción, confirmar migración 1→2, confirmar `advanced-by-other`, **guardar versión** y ver el estado (carpeta, permisos, última versión verificada, aviso de versión pendiente); textos DE/EN/ES; aislamiento de la producción; pruebas.

**Fuera (no se implementa aquí ni en las entregas f-1…f-4):**
- Lista o explorador de versiones, abrir/restaurar una versión, comparar, borrar, limpieza: son alcance de **P1-06** (reapertura con verificación) y **P1-07** (interfaz más allá del botón y el estado) o de fases posteriores sin asignar (recolección de basura de blobs); no de P1-05.
- Guardado automático o «una versión por cada guardado normal»: **solo guardado explícito**.
- Cambiar «Abrir», «Guardar», «Guardar como» y «Descargar» ni su comportamiento; cambiar el diseño visual; resolver bifurcaciones; commit v2; Cloudflare, despliegue; proyectos reales de clientes.
- Afirmar que se ha probado concurrencia simultánea entre navegadores (no se ejecutará salvo autorización expresa; ver §7.3).

## 3. Flujo exacto, de la interfaz al almacenamiento

```
IFCViewer (estado del editor: ifcBytes, setup, catalog, units, viewConfig, planChanges, …)
   │  composeIfcBytes(entrada)  ← MISMA función que usa saveIfc  (D20)
   │      writeProject → writeCatalog? → writePlanPlacements? → writeUnits? → writeViews?   (igual que hoy)
   ▼
Snapshot { data: Uint8Array, native: boolean, edition: number }       ← una sola composición por pulsación
   ▼
VersionedFolderCard (zona experimental, chunk dinámico)
   │  comprobaciones previas (sin escribir): hugeFile · GlobalId válido · bytes ≤ 50 MiB · fase = connected | advanced-by-other
   ▼
binding.save(projectId, snapshot.data)          ← el controlador repite TODAS sus verificaciones (permiso, manifiesto, instancia,
   ▼                                              recover en modo chain, testigo, HEAD esperado, cerrojos) sin atajos
OpResult { ok, status, code, data }
   ▼
Tabla de resultados (§5.2) → mensaje + ¿se actualiza la «línea base de versión»?
```

Reglas del flujo:
1. **Una composición por pulsación.** El snapshot se toma de forma síncrona en el clic (el editor expone una función que lee los valores más recientes mediante una referencia, no una clausura vieja) y el controlador recibe exactamente esos bytes. Lo que la persona edite mientras se guarda **no** entra en el snapshot ni marca nada como guardado.
2. **Gestos.** `choose` y `reconnect` se invocan **directamente** desde el `onClick`, sin `await` previo (ni carga dinámica, ni composición). El controlador se crea al cargar el chunk, **antes** del primer clic; el chunk se precarga al montar la pestaña Export.
3. **Proyecto y sesión del editor.** La tarjeta llama a `binding.switchProject(projectId)` **solo cuando monta con un `projectId` distinto del que el controlador tiene como actual**; **no** lo llama al desmontarse ni al cambiar de sección. Ninguna operación diferida reactiva un proyecto abandonado: se revalida antes de llamar al controlador (§5.6 paso 1 bis). Los resultados cuyo testigo ya no vale (`result.stale === true`) **no** se pintan ni mueven ninguna línea base (§5.5, regla S). El estado de las operaciones, de las líneas base y de los intentos vive en un almacén de módulo de la zona experimental, **no en el componente**; cada montaje del editor (`IFCViewer`) tiene un `sessionId` y nada de una sesión anterior se reutiliza.
4. **Cambio de sección durante un guardado.** `PropertiesDock` mantiene montado el contenido de todas las secciones y solo lo oculta con `hidden` (`PropertiesDock.tsx:303-305`), de modo que cambiar de sección **no** desmonta la tarjeta ni afecta a la operación. Aun así el diseño **no depende** de ello: como el estado vive fuera del componente, un desmontaje y remontaje (por ejemplo al reabrir el archivo tras «Guardar como») recupera el estado y el intento en curso por `projectId` + `sessionId`. Salir del editor (`onBack`) no cancela la escritura ya iniciada: el controlador informa de lo que sabe y, como el `sessionId` ya no existe, el resultado **no** se aplica a ninguna línea base (queda como intento sin resolver, §5.6).
5. **Sin atajos de escritura:** la UI no toca el sistema de archivos, el registro ni el manifiesto; solo llama al controlador. «Guardar versión» está deshabilitado salvo en `connected` o `advanced-by-other` confirmado, pero **el controlador decide**: la UI no es una garantía.

## 4. Propuesta de cambios por archivo

| Archivo | Cambio | Entrega |
|---|---|---|
| `src/projectSetup/composeIfc.ts` (nuevo, producción) | `composeIfcBytes({ ifcBytes, values, catalog?, plans?, units?, views?, newGuid })` → `{ data, native }`. Es el cuerpo de las líneas 384-393 de `IFCViewer.tsx`, sin cambios de lógica. | f-1 |
| `src/projectSetup/composeIfc.test.ts` (nuevo) | **Prueba de caracterización escrita antes del refactor** contra la cadena actual (todas las combinaciones de `catalogChanged/planDirty/unitsChanged/viewsChanged`, con `newGuid` determinista): los bytes de la función nueva son idénticos a los de la cadena original. | f-1 |
| `src/IFCViewer.tsx` | `saveIfc` llama a `composeIfcBytes` (mismo resultado). Añade una **referencia a las entradas actuales** y un contador `edition` (sube cuando cambia cualquier entrada de la composición) y pasa a `PropertiesDock` una prop opcional `versionSource` (`{ sessionId, projectId, canCompose, edition, compose(): Snapshot | null }`; `sessionId` aleatorio por montaje del editor). **No** importa nada experimental ni cambia `hasUnsaved` (D22). | f-1 (refactor), f-3 (prop) |
| `src/projectSetup/PropertiesDock.tsx`, `ExportView.tsx` | Reenvía `versionSource`. `ExportView` es el **único puente** y, para la tarjeta experimental, toma el `projectId` **solo** de `versionSource.projectId` (hoy calcula `readProjectId(ifcBytes)` sobre los bytes condensados de un archivo enorme, que puede diferir del `''` de `IFCViewer.tsx:184`; la tarjeta de P1-03 de producción conserva su cálculo actual): `import.meta.env.DEV \|\| import.meta.env.VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE === '1' ? <VersionedFolderCard/> (React.lazy + import()) : <ProjectFolderCard/>`. La expresión va **escrita en línea** en ese archivo (no importada de otro módulo) para que Vite la sustituya por `false` en producción y elimine la rama y el chunk. | f-2 |
| `src/projectFolder/experimental/` (zona nueva) | `controller.ts` (instancia única de `createFolderBinding` con `createResilientBindingStore` y `pickProjectFolder`), `useVersionedFolder.ts` (suscripción con `useSyncExternalStore`), `VersionedFolderCard.tsx` (la tarjeta; reutiliza las clases CSS `ps-card ps-folder`: **diseño sin cambios**), `messages.ts` (resultado → clave de texto), `locales/{de,en,es}.ts` (textos propios, D26) y sus pruebas. | f-2 (esqueleto sin botones), f-3 (completo) |
| `src/projectFolder/ProjectFolderCard.tsx`, `projectFolderStore.ts`, `folderAccess.ts` | **Sin cambios.** P1-03 sigue siendo la tarjeta de producción. | — |
| `src/projectFolder/binding/noIntegration.test.ts` | Adaptación (ver §7.2): la zona `projectFolder/experimental/` pasa a ser «experimental»; fuera de ella solo se permite **un** `import()` dinámico, en `ExportView.tsx`, y ninguna importación estática; `IFCViewer.tsx`, `main.tsx`, `App.tsx` y `PropertiesDock.tsx` siguen sin referencias; las pruebas sobre el arnés no cambian. | f-2 |
| `scripts/check-dist.mjs` (+ prueba) | Nuevos marcadores: `VersionedFolderCard`, un prefijo de claves de texto exclusivo (`folderStore.`), `VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE` y el nombre del chunk. Un caso de prueba por marcador. | f-2 |
| `package.json` | `build:experimental` (con la variable) para compilaciones de prueba; y, si D27 se aprueba, `build` encadena `check:dist`. | f-2 |
| `scripts/e2e/versioned-folder.mjs` (nuevo) | E2E sobre `npm run dev` con OPFS y selector simulado, como `project-folder.mjs`. | f-4 |
| `scripts/e2e/*.mjs` existentes | Regresión del guardado IFC y de la tarjeta de P1-03 (sin cambios de código). | f-4 |
| `harness/` | Sin cambios (sigue siendo la herramienta de la sesión manual). | — |
| Documentación | FTD de cada entrega; este plan; `ftd/README.md` (fila del plan y estado de P1-04e-3 → *Shipped*). | todas |

## 5. Contratos de datos, errores y estados

### 5.1 Tipos nuevos (solo en la zona experimental salvo `Snapshot`/`VersionSource`)

```ts
// Producción (src/projectSetup): lo único que el editor entrega; no sabe nada de carpetas
interface Snapshot { data: Uint8Array; native: boolean; edition: number }
interface VersionSource {
  sessionId: string               // aleatorio por montaje del editor: ninguna línea base ni intento cruza sesiones
  projectId: string               // ÚNICA fuente del identificador de la tarjeta experimental: '' si no hay GlobalId válido o si es un archivo enorme
  canCompose: boolean             // false si hugeFile
  edition: number                 // cambia con cualquier entrada de la composición
  compose: () => Snapshot | null  // null si no se puede (nunca una vista condensada)
}

// Experimental. El «vínculo efectivo» es lo que el controlador tiene en vigor para el proyecto; NO es un identificador único de carpeta
interface EffectiveBinding { projectId: string; instanceId: string; boundAt: string }   // de binding.inspect(projectId).record
interface VersionBaseline {                                    // solo tras `saved`/`unchanged` verificados y NO obsoletos
  sessionId: string; edition: number                           // qué estado del editor contiene
  binding: EffectiveBinding                                    // en qué vínculo se verificó
  generation: number; commitId: string                         // la versión oficial verificada
}
interface Attempt {                                            // un guardado iniciado; vive en memoria y solo mientras esté sin resolver o recién resuelto
  attemptId: string; sessionId: string; projectId: string
  binding: EffectiveBinding
  expectedHeadCommitId: string | null                          // HEAD oficial que la tarjeta vio al empezar
  snapshotHash: string; snapshotSize: number                   // SHA-256 y tamaño de los bytes enviados al controlador
  bytes: Uint8Array | null                                     // los bytes exactos, retenidos solo mientras no se resuelva (≤ 50 MiB)
  edition: number                                              // edición del editor que esos bytes representan
  state: 'running' | 'saved' | 'unchanged' | 'unresolved' | 'published' | 'not-published' | 'discarded'
}
```

### 5.2 Resultado de `save` → lo que ve la persona (y qué ocurre con el aviso de versión pendiente)

«Línea base de versión» = la `VersionBaseline` de la última versión **verificada y no obsoleta**, ligada a la sesión, al vínculo efectivo y al HEAD verificado (§5.5). «Versión pendiente» = **no hay línea base válida** (cambió la edición, el vínculo, la sesión o HEAD).

| Resultado del controlador | Mensaje (clave) | ¿Éxito? | ¿Mueve la línea base? | Nota |
|---|---|---|---|---|
| `ok` + `saved` | `saved` — «Versión guardada y verificada (generación N)» | Sí | **Sí**, a la `edition` del snapshot | Solo con `ok === true` del controlador |
| `ok` + `unchanged` | `unchanged` — «Esta versión ya estaba guardada» | Sí (verificado) | Sí | Rara en la práctica (D21) |
| `ok` + `registry-not-updated` | `savedRegistry` — guardada, pero este navegador no pudo anotarla | Sí, **con aviso** | Sí | La versión está verificada en la carpeta; el siguiente `open` volverá a comparar HEAD |
| `unknown` | `unknown` — «No se pudo confirmar. No la dé por guardada» | **No** | **No** | El intento queda **`unresolved`** con sus bytes retenidos; aviso persistente; protocolo de §5.6 (comprobar → reintentar los **mismos** bytes o crear una versión **nueva**, nunca confundirlas) |
| `conflict`, `head-moved`, `needs-confirmation` | `advancedByOther` | No | No | La confirmación queda anulada; se muestra la confirmación de nuevo |
| `denied`, `needs-permission` | `permission*` | No | No | Aparece «Reconectar» (gesto) |
| `blocked`, `not-ready` | `blocked` + causa | No | No | Diagnóstico bloqueado: no se escribe; ver motivos |
| `too-large` | `tooLarge` | No | No | Se avisa **antes** de componer si ya se sabe |
| `aborted`, `not-saved`, `failed`, `store-unavailable` | `failed` | No | No | «No se guardó nada» solo si el controlador lo asegura; si no, texto prudente |
| `busy` | `busy` | No | No | Sin cambio de estado |
| *cualquiera* con `result.stale === true` | *(nada que mostrar)* | — | **No**, ni siquiera con `ok`, `saved` o `unchanged` | **Prioridad absoluta** (§5.5, regla S): un resultado obsoleto no modifica la línea base del editor actual. Si el proyecto y el vínculo en pantalla siguen siendo los del intento, éste pasa a `unresolved` (se comprobará, §5.6); si no, el intento se descarta y se liberan sus bytes |
| `cancelled` (selector) | *(nada)* | — | No | Cerrar el diálogo no es un error |

Invariante: **ningún resultado distinto de `ok === true` y no obsoleto (`stale === false`) quita el aviso, mueve la línea base ni usa palabras de éxito.** Un `ok` solo se acepta si el controlador lo declara; la UI no infiere éxito de la ausencia de error ni de que HEAD sea válido.

### 5.3 Fases del controlador → controles visibles (interfaz mínima)

| Fase | Mensaje | Botones |
|---|---|---|
| `unsupported` (Firefox, Safari) | Este navegador no abre carpetas; todo sigue como antes | ninguno |
| `no-project` | Sin identificador de proyecto estable (p. ej. archivo muy grande): se usa el guardado de siempre | ninguno |
| `idle` | Elegir la carpeta del proyecto | **Elegir carpeta** |
| `working` | Trabajando… | todos deshabilitados |
| `needs-permission` | El navegador pide permiso de nuevo | **Reconectar** (gesto directo) |
| `denied` | Permiso rechazado | **Elegir otra carpeta**; **Reconectar** solo por pulsación expresa |
| `unavailable` | Carpeta no disponible (movida, borrada, desmontada) | **Comprobar de nuevo**, **Elegir otra carpeta** |
| `needs-adoption` | Explica el motivo (`reason`: otra instancia, copia física `duplicate-instance`, carpeta que este navegador no conoce, sustitución del vínculo activo) | **Adoptar esta carpeta** (confirmación), **Cancelar** |
| `needs-migration`, `manifest-empty` | Carpeta de formato anterior o manifiesto vacío | **Ver plan de migración** → muestra el plan y su identificador → **Confirmar migración** (el identificador mostrado debe coincidir) |
| `foreign-project`, `foreign` | La carpeta es de otro proyecto/aplicación: no se toca | **Elegir otra carpeta** |
| `read-only`, `observing` | Solo lectura / comprobando | — (sin guardar) |
| `blocked` | Diagnóstico bloqueado (lista de motivos legible) | **Comprobar de nuevo**, **Elegir otra carpeta**; **nunca** «reparar» desde aquí |
| `advanced-by-other` | Otro escritor avanzó (o este navegador nunca la vio): se puede leer; el primer guardado necesita confirmación ligada al commit mostrado | **Confirmar y continuar**, luego **Guardar versión** |
| `connected` | Carpeta, última versión verificada (generación, commit abreviado), indicador de versión pendiente | **Guardar versión**, **Elegir otra carpeta** |
| `failed` | Error (código) | **Comprobar de nuevo** |
| *cualquiera* con un intento `unresolved` (§5.6) | «El último guardado no está confirmado» | **Comprobar si se guardó**; tras `not-published`: **Reintentar con los mismos datos** y **Guardar una versión nueva** (rotuladas aparte) |
| `registry-not-durable` (pseudofase de la tarjeta, §5.7) | El navegador no permite guardar el vínculo: modalidad desactivada, use Guardar IFC | ninguno |

Se muestra además, siempre, la nota del límite de Chrome (§5.4). No hay lista de versiones.

### 5.4 Permisos y la limitación de Chrome
Se conserva lo documentado en el plan P1-04e v0.3 §6.1.1: la API puede seguir diciendo `granted` mientras un cambio de permiso hecho en la configuración del sitio está **pendiente de aplicar a la pestaña** (Chrome pide recargar), de modo que **no se promete detectar** esa revocación. Texto de ayuda en los tres idiomas; `queryPermission` antes de cada escritura (ya lo hace el controlador). La sesión manual **no** volverá a presentarlo como un defecto del código.

### 5.5 Línea base de versión y vínculo efectivo (corrección A; D21, D22, D33)

**Qué identifica el vínculo.** La línea base se asocia al **vínculo efectivo** que el controlador tiene en vigor: `binding.inspect(projectId).record` → `{ projectId, instanceId, boundAt }`. Verificado en el código: `boundAt` se conserva solo si el vínculo sigue siendo **la misma carpeta** (`bindingPolicy.ts:203`: `sameFolder ? current.record.boundAt : clock()`) y el controlador ya lo usa como testigo de «este vínculo sigue siendo el vigente» (`folderBinding.ts:926`, `binding-replaced`). **`instanceId` por sí solo no basta:** las copias físicas pueden conservar el mismo (D11, `duplicate-instance`); por eso el plan **no inventa** ningún identificador de carpeta y **no afirma** que `{instanceId, boundAt}` sea único en el mundo: solo dice «es el vínculo que este navegador tenía en vigor cuando se verificó».

**Cuándo vale una línea base.** Es válida solo si se cumplen **las cuatro** (se evalúan en cada render y antes de cada guardado):
1. mismo `sessionId` del editor;
2. mismo vínculo efectivo (`instanceId` y `boundAt`) que el actual, y ese vínculo `active`;
3. el **último HEAD oficial verificado** que la tarjeta conoce (ver la precisión siguiente) tiene el mismo `commitId` que la línea base (si ese HEAD cambió, por otro escritor o por otro motivo, la línea base queda **invalidada**, no actualizada);
4. `edition` igual a la actual (si el editor cambió, hay versión pendiente).

**Precisión sobre HEAD: último verificado ≠ verificación fresca.** La tarjeta solo conoce el HEAD de la **última verificación** que el controlador hizo (`open`, `reconnect`, `diagnose`, el final de un `save`), o sea el que muestra `state.head`. Ese dato **puede estar desactualizado** en cuanto otra pestaña, otro navegador u otro equipo escriba en la carpeta, y **la tarjeta no se entera hasta que se hace una lectura nueva**: el plan **no promete detección instantánea** de cambios externos (no hay observador de archivos ni sondeo continuo; un sondeo periódico queda fuera de alcance). Por eso: (a) «versión pendiente» y «versión guardada» se muestran como *«según la última verificación»*, con la hora o el contador de esa verificación cuando se muestre HEAD; (b) la UI **no usa** ese dato para decidir nada de seguridad: **todas** las verificaciones obligatorias del controlador se repiten antes de cada escritura, sin atajos y sin fiarse de lo que la tarjeta crea (permiso, manifiesto, instancia, `recover` en modo `chain`, testigo, vínculo en vigor y comparación de HEAD esperado bajo el cerrojo); (c) la acción «Comprobar carpeta» (`open`) hace una **lectura fresca** a petición; (d) si la verificación obligatoria previa a la escritura encuentra un HEAD distinto del esperado, el controlador no escribe (`head-moved`/`needs-confirmation`) y la UI lo muestra, sin considerarlo un error de la tarjeta.

Si falla alguna, **no hay línea base válida** ⇒ «versión pendiente» (conservador). Se guarda **a lo sumo una** línea base por proyecto y sesión; se sustituye al verificar una nueva.

**Regla S (obsolescencia).** Si `result.stale === true`, el resultado **no** mueve ninguna línea base, tenga el `status` que tenga, y no se pinta. Lo que realmente ocurrió en la carpeta se averigua con el protocolo de §5.6, nunca por inferencia.

| Caso | Comportamiento |
|---|---|
| **Primera versión (sin línea base)** | «Guardar versión» disponible desde `connected` (o `advanced-by-other` confirmado). Tras `saved` verificado y no obsoleto se crea la línea base con el vínculo efectivo **leído tras el guardado** (no el de antes) y `edition` del snapshot. Un `unchanged` verificado la crea igual. |
| **Carpeta A → B sin cambios en el editor** | Al cambiar el vínculo efectivo (`choose`/`adopt` de otra carpeta ⇒ otro `boundAt` o `instanceId`), la regla 2 invalida la línea base: **versión pendiente en B** aunque el editor no haya cambiado, porque B no contiene lo que está en pantalla. Volver a A solo recupera la línea base de A si el vínculo efectivo es el mismo **y** HEAD sigue siendo el commit verificado (reglas 2 y 3); en caso contrario, pendiente. Nunca se trasladan líneas base entre carpetas. |
| **Cambio de proyecto mientras se guarda** | El testigo del controlador se invalida (`switchProject`); el resultado llega con `stale: true`: **no** se pinta ni mueve nada (regla S). El intento se **descarta** y sus bytes se liberan (el proyecto en pantalla ya no es el suyo); lo que la carpeta del proyecto anterior contenga se averiguará, si se vuelve a abrir, como en «Recarga» (sin snapshot, §5.6 punto 5). |
| **Cambios en el editor durante una escritura** | El snapshot ya está fijado: la línea base resultante lleva la `edition` **del snapshot**, no la actual; si el editor cambió entretanto, `edition` actual ≠ línea base ⇒ sigue «versión pendiente». Nunca se marca como guardado lo editado después. |
| **Recarga del navegador o remontaje de la tarjeta** | *Remontaje* (mismo editor, mismo `sessionId`): el estado vive en el almacén de módulo; se conserva línea base e intento. *Recarga de la página o nuevo editor* (`sessionId` nuevo): se pierden editor, línea base y bytes; **no hay línea base** ⇒ pendiente. No se intenta recuperar nada «de memoria». |
| **HEAD actualizado por otro escritor** | Regla 3: línea base invalidada. Si el controlador detecta el avance (`advanced-by-other`), se aplica su confirmación ligada al `commitId`. **Excepción verificada y peligrosa:** los commits **propios** posteriores a `lastSeen` no se señalan (`assessAdvance` devuelve `null`); por eso la UI **nunca** deduce «guardado» de que HEAD sea de este navegador (§5.6). |
| **Adopción de copia física / sustitución del vínculo** | Cambia `boundAt` (o el vínculo): regla 2 invalida la línea base. La adopción no cambia identificadores (`instanceId`), por eso la comparación incluye siempre `boundAt` y HEAD. |

### 5.6 Intentos de guardado, `unknown` e idempotencia (corrección B; D21, D23, D34)

**Principio.** Con GlobalIds no deterministas, **una composición nueva nunca equivale a reintentar** un guardado: produce otros bytes. Solo es un *reintento* guardar **los mismos bytes**. El almacén lo hace idempotente por construcción: si HEAD ya referencia ese hash, `versionStore.save` devuelve `unchanged` sin crear otra versión (`versionStore.ts:285`). El plan **no modifica** la generación de GlobalIds ni el guardado tradicional.

**Protocolo.**
1. **Identificar el intento.** Antes de llamar a `binding.save`, la tarjeta calcula `snapshotHash = SHA-256(bytes)` y `snapshotSize` (el almacén usa la misma huella como `ifc.hash`: se confirma en f-3 contra `blobStore`/`sha256.ts`), registra el `Attempt` con el vínculo efectivo, `expectedHeadCommitId` y los bytes **retenidos** (≤ 50 MiB, liberados al resolverse).
   **1 bis. Revalidar justo antes de `binding.save()` (obligatorio).** `crypto.subtle.digest` es **asíncrono**: entre el clic y la llamada pueden cambiar la sesión, el proyecto o el vínculo, y `binding.save(projectId, …)` **activa** el proyecto que recibe (`begin()` llama a `activate(projectId)`, `folderBinding.ts:237-238`): una operación antigua no debe reactivar un proyecto abandonado. Por tanto, **después** del cálculo del hash y **inmediatamente antes** de llamar a `binding.save()` (sin ningún `await` entre la última comprobación y la llamada) se comprueba otra vez, con lectura síncrona del estado actual: (i) el `sessionId` sigue siendo el vigente; (ii) el `projectId` abierto en pantalla es el del intento; (iii) el vínculo efectivo (`instanceId`, `boundAt`) sigue activo y es el del intento; (iv) el intento no fue cancelado ni sustituido por otro (`attemptId` vigente y estado `running`). Si **cualquiera** falla, el intento pasa a `discarded`, se liberan sus bytes, **no se llama a `binding.save()`** y no se muestra nada (equivale a `stale`). El mismo patrón de «comprobar sin `await` y llamar» se aplica a `choose`, `reconnect` y `confirm*`: ninguna operación diferida llama al controlador sin revalidar. Esta comprobación **no sustituye** las del controlador: las precede para no activar ni escribir donde la persona ya no está.
2. **Resultado.** `ok`+`saved`/`unchanged` y no obsoleto ⇒ intento `saved`/`unchanged`, línea base creada, bytes liberados. `unknown`, o cualquier resultado **obsoleto** en el mismo proyecto y vínculo ⇒ `unresolved`. Cualquier otro fallo de antes del paso de HEAD (`not-saved`, `denied`, `blocked`…) ⇒ el controlador asegura que no se publicó nada: `discarded`.
3. **Comprobar si el intento llegó a publicarse** (acción explícita «Comprobar si se guardó», sin escribir): `binding.open(projectId)` (re-verifica) y `binding.diagnose(projectId, { mode: 'chain' })` (solo lectura). El intento es **`published`** solo si **todas** se cumplen sobre la cadena oficial verificada del informe: existe un commit oficial con `ifc.hash === snapshotHash` y `ifc.size === snapshotSize`; su `generation` es **posterior** a la de `expectedHeadCommitId`; su `clientId` es el de este navegador y su `instanceId` es el del vínculo efectivo. Es **`not-published`** si la cadena está verificada, ningún commit oficial lo cumple y HEAD no tiene commits pendientes de este navegador. En cualquier otra situación (diagnóstico incompleto, `unknown`, `blocked`, commit pendiente) sigue **`unresolved`**: no se afirma nada. *Qué campos del informe `RecoverReport` permiten distinguir «cadena oficial» y «commit pendiente» se confirma en f-3 leyendo el tipo; si no bastasen, se detiene y se pide ampliarlo (esa ampliación no entra en P1-04f).*
4. **Distinguir recuperar de crear.**
   - `published` ⇒ la versión **ya existe**: se crea la línea base con la `edition` del intento (no la actual) y el commit encontrado, se libera el intento y se explica «la versión se guardó». **No se guarda nada más.** Si el controlador mostrara `advanced-by-other` por otro motivo, se aplica su confirmación habitual.
   - `not-published` ⇒ dos acciones **separadas y rotuladas**: **«Reintentar con los mismos datos»** (`binding.save(projectId, attempt.bytes)`: idempotente; si resultara `unchanged`, es que sí se había publicado) y **«Guardar una versión nueva con lo que hay ahora en el editor»** (composición nueva; es otra versión, no un reintento; se avisa). La UI **no** ofrece nunca la segunda con el texto de la primera.
   - `unresolved` ⇒ solo «Comprobar de nuevo» y, si el controlador lo permite, «Guardar una versión nueva» **con el aviso de que el intento anterior sigue sin confirmar** (puede quedar una versión duplicada en el historial: el historial es inmutable y no se borra).
5. **Pérdida del snapshot** (recarga, cierre de pestaña, otro `sessionId`): los bytes y el `Attempt` se pierden y **no se reconstruyen** (no hay forma de regenerar los mismos GlobalIds). Al reabrir, el controlador puede mostrar `connected` con un HEAD propio posterior a `lastSeen` sin avisar (§5.5). Consecuencias: (a) **no se afirma** que el contenido del editor esté o no en la carpeta; (b) la primera acción de guardado es siempre una **versión nueva**, nunca un «reintento»; (c) la tarjeta muestra, si HEAD es posterior a `lastSeen` y de este navegador, el texto neutro «La carpeta contiene una versión más reciente escrita por este navegador (posible guardado interrumpido). Se guardará como una versión nueva». Sin línea base válida, «versión pendiente» sigue activa.

**Lo que el plan no promete:** que dos guardados con el mismo contenido de editor produzcan una sola versión (solo los mismos *bytes* lo hacen), ni detectar una publicación posterior de un escritor ajeno con bytes idénticos (improbable por los GlobalIds, pero no imposible en un archivo sin conjunto de propiedades).

### 5.7 Registro del vínculo no persistente (corrección C; D35)

`createResilientBindingStore` (`bindingStore.ts:280-311`) usa IndexedDB y, **sin avisar al controlador**, pasa a un almacén en **memoria** si IndexedDB no existe (`reason: 'no-indexeddb'`) o falla (`reason: 'unavailable'`, tras el primer fallo y ya para siempre en esa pestaña); `status()` lo expone (`durable`, `degraded`, `reason`). El controlador sigue «funcionando», así que el riesgo no es un error visible sino un **vínculo que se pierde sin que nadie lo note**. Con la memoria, además: (a) cada pestaña tiene su propio registro: el cerrojo de vínculo no ve sustituciones hechas en otra pestaña; (b) `clientId` se regenera en cada carga: los commits propios de la sesión anterior parecen de **otro escritor** (`advanced-by-other` en cada recarga) y la propia comprobación «solo hay commits míos» deja de ser fiable; (c) `lastSeen` no sobrevive: todo se ve como `unseen`; (d) si IndexedDB falla a mitad de sesión, los registros ya persistidos dejan de verse.

**Política elegida (D35): bloquear la modalidad experimental cuando el registro no es duradero.** Justificación: las garantías que P1-04e ofrece (detección de avance ajeno, continuidad de identidad, sustitución de vínculo entre pestañas) **dependen de un registro duradero**; permitir escribir con un registro volátil las anularía sin que la persona pueda razonarlo, y el valor del modo experimental no compensa ese riesgo. En concreto:
1. Al montar la tarjeta (y antes de **cada** `choose`, `reconnect`, `confirm*` y `save`) se consulta `store.status()`; si `durable === false`, la tarjeta muestra el estado `registry-not-durable` («El navegador no permite guardar el vínculo de la carpeta (modo privado o almacenamiento bloqueado). El guardado en carpeta experimental está desactivado. Use Guardar IFC.») y **no llama** al controlador. La sonda inicial toca de verdad IndexedDB (`getClientId()`), porque `status()` solo pasa a degradado tras un fallo real.
2. Si IndexedDB falla **a mitad de sesión**: una escritura **ya iniciada** no se interrumpe ni se da por cancelada (el controlador informa de lo que sabe y esa respuesta se registra tal cual, incluido un `unknown`, que sigue el protocolo de §5.6); **todas las operaciones posteriores** quedan bloqueadas y se muestra el estado. Si ya estaba degradado **antes** de empezar, no se llama al controlador.
3. **No** se ofrece «guardar con advertencia»: queda descartado y documentado como alternativa.
4. Recuperación: con IndexedDB disponible tras recargar, el vínculo persistido se recupera, el permiso vuelve a `prompt` (documentado en P1-04e) y la tarjeta ofrece **Reconectar** (gesto directo); el modo en memoria no «se promociona» a duradero dentro de la misma pestaña.

## 6. Decisiones técnicas pendientes de aprobación

Numeración correlativa a D11–D18. Cada una trae mi recomendación.

| ID | Decisión | Recomendación | Alternativa descartada y por qué |
|---|---|---|---|
| **D19** | **Una única fuente de verdad del vínculo.** | **Por compilación:** en producción, la tarjeta de P1-03 sin cambios; en desarrollo/pruebas, la tarjeta del controlador **sustituye** a la de P1-03 (nunca se montan las dos). Así no hay dos handles ni dos estados para el mismo proyecto. Una carpeta creada por P1-03 (formato 1) se abre en experimental por el camino de **migración explícita** (D4); una carpeta formato 2 la **rechaza P1-03** con `foreign-manifest` sin escribir (verificado, `folderAccess.ts:100`; se fija con una prueba en f-2). | Convivencia de ambas tarjetas: dos handles y dos registros del mismo proyecto; riesgo de vínculos cruzados. |
| **D20** | **Reutilizar la composición de bytes.** | Extraer `composeIfcBytes` (§4), con **prueba de caracterización previa** y E2E de regresión del guardado. El guardado tradicional y el versionado llaman a la misma función. | Duplicar la cadena o usar el generador sintético del arnés: pueden divergir. |
| **D21** | **No determinismo de GlobalIds y `unchanged`.** | Aceptarlo: cada composición con valores de proyecto produce bytes nuevos (nuevos GlobalIds del Pset), así que **cada «Guardar versión» desde el editor crea una versión** (no `unchanged`). Solo **los mismos bytes** son idempotentes (`versionStore.ts:285`): de ahí el protocolo de intentos (§5.6, D34). Para no inflar el historial sin sentido, **«Guardar versión» se deshabilita si no hay línea base válida distinta de la edición actual** (§5.5). `unchanged` se prueba en integración con `newGuid` determinista y con el reintento de los mismos bytes. | GlobalIds derivados del contenido: cambiaría los bytes del guardado tradicional (prohibido). Normalizar antes del hash: la versión guardada dejaría de ser «los bytes exactos del guardado normal». |
| **D22** | **Cuándo cambia «cambios pendientes».** | **Dos líneas base separadas.** `hasUnsaved` (aviso `beforeunload`, `goBack`) **no se toca**: sigue siendo «el archivo IFC no tiene estos cambios». La tarjeta lleva su propio «versión pendiente», definido por la línea base **ligada al vínculo efectivo, al HEAD verificado y a la sesión** (§5.5, D33). Un guardado versionado verificado y no obsoleto **no** quita el aviso del archivo (la persona puede seguir queriendo descargar/guardar el IFC). Cero cambios en el comportamiento actual. | Que la versión verificada quite `hasUnsaved`: cambia producción y puede dar falsa seguridad respecto al archivo abierto. **Abierta a discusión del auditor.** |
| **D23** | **Resultado `unknown`.** | Nunca éxito; la línea base no se mueve; el intento queda `unresolved` con sus bytes retenidos y aviso persistente (`role="alert"`). Se sale de ese estado **solo** con el protocolo de §5.6 (comprobar → `published` / `not-published` / sigue sin resolver); un reintento solo con **los mismos bytes**; una composición nueva es «versión nueva», no reintento. | Reintento automático o recomposición como reintento: pueden duplicar o contradecir una escritura que sí se hizo. |
| **D24** | **`native === false`** (no se pudieron escribir los campos IFC estándar; el Pset propio lleva todo). | Se guarda la versión (son **los mismos bytes** que descargaría «Guardar IFC», que hoy se guardan con aviso) y se muestra el mismo aviso (`downloadPartial`) junto al mensaje. | Bloquear el guardado versionado: divergiría de «Guardar IFC». |
| **D25** | **Indicador experimental.** | `import.meta.env.DEV \|\| import.meta.env.VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE === '1'`, **escrito en línea en `ExportView.tsx`**, con `import()` dinámico y chunk propio. **Ni parámetro de URL, ni `localStorage`, ni nada activable por una persona en producción** (D5). Bajo `node --test`, `import.meta.env` no existe: las pruebas no dependen del indicador. | Constante exportada desde otro módulo: Rollup podría no plegarla y dejar el chunk (se comprobará en f-2, pero la forma en línea es la más segura). |
| **D26** | **Textos experimentales.** | Diccionarios **propios** en `projectFolder/experimental/locales/`, cargados con el chunk; `src/locales/*.json` **no** se amplían, así los textos no viajan en producción. Prueba propia de claves iguales en DE/EN/ES y sin vacíos (como `keys.test.ts`). | Claves en los JSON globales con prefijo: textos inocuos pero presentes en el paquete de producción (mitigable con un marcador en `check-dist`). |
| **D27** | **Que el build de producción no pueda llevar lo experimental sin que falle.** | **ABIERTA hasta verificar el comando real.** Propuesta: encadenar `check:dist` en `npm run build` y crear `build:experimental` (sin la comprobación) para pruebas; cambia solo `package.json`, **no la configuración de Cloudflare**. **Estado de la verificación:** no se ha podido leer la configuración de Cloudflare Pages (el panel requiere sesión; el repositorio no la contiene). La única referencia es indirecta: `ftd/fix-cloudflare-build-three-types.md` dice que `npm clean-install` + `npm run build` son «los mismos comandos que Cloudflare» (2026-11), lo que **no es una comprobación actual**. **Hace falta que la persona responsable confirme** el comando y el directorio de salida en el panel (solo lectura) antes de cerrar D27; si no es `npm run build`, el encadenado no protegería el despliegue y la defensa quedaría en D25 + la ejecución de `check:dist` en la evidencia de cada PR. **Criterio de cierre (obligatorio antes de aprobar P1-04f-2; D27 no se da por cerrada sin él):** (1) la persona responsable confirma por escrito el **comando de compilación y el directorio de salida reales** de Cloudflare Pages (solo lectura en el panel; no se modifica nada); (2) se muestran **compilaciones reales**, no supuestas: build de producción sin chunk ni marcadores (`check:dist` en verde), comparación con el build de `main`, y control positivo con la variable activada que `check:dist` rechaza (F15); (3) si el comando real no ejecuta `check:dist`, se documenta la protección alternativa (D25 + `check:dist` en la evidencia de cada PR) y se decide expresamente si basta. Mientras tanto D27 permanece **abierta**. | Dejar `check:dist` solo como paso manual: el fallo se descubriría tarde. |
| **D28** | **Límite de tamaño y proyectos sin GlobalId.** | Mantener 50 MiB (D2). Comprobación previa con `ifcBytes.length` (no se compone si ya lo supera) y definitiva con `snapshot.data.length`; el controlador repite la comprobación (`too-large`). Sin GlobalId (`readProjectId === ''` o `validProjectId` falso) o `hugeFile` → fase `no-project`, sin botón de guardar versión. **Nunca** se pasa `decodeForReading`/`condenseForReading` ni `ifcBytes` de un archivo enorme: `compose()` devuelve `null` si `hugeFile`. | — |
| **D29** | **Desglose en entregas.** | Cuatro PR (§9). | Un solo PR: toca el guardado de producción y la interfaz a la vez; difícil de auditar. |
| **D30** | **Sesión manual real de P1-04f** (Chrome y Edge en Windows) antes de fusionar f-4. | Sí, con el mismo criterio que D6: lista M-F1…M-F9 (§7.3), evidencia real, límites declarados, sin afirmar lo no ejecutado. | Solo pruebas automáticas: no ejercitan el selector real, el permiso tras reiniciar ni el gesto real. |
| **D31** | **Gesto y carga diferida.** | El controlador se instancia al cargar el chunk; el chunk se precarga al montar la pestaña Export; `choose`/`reconnect` se llaman sin `await` previo en el `onClick`. Prueba E2E con un selector que exige activación transitoria. | Crear el controlador en el clic: pierde el gesto tras el `await import()`. |
| **D32** | **Proyecto distinto durante una operación, cambio de sección y «Guardar como».** | `switchProject` solo al montar con otro `projectId` (nunca al desmontar ni al cambiar de sección: `PropertiesDock` mantiene todas las secciones montadas y las oculta con `hidden`); estado, líneas base e intentos en un almacén de módulo con `sessionId` (§3 reglas 3-4); los resultados `stale` no se pintan ni mueven líneas base (regla S). «Guardar como» conserva el GlobalId del proyecto (mismo `projectId`): la tarjeta no se reinicia. | — |
| **D33** | **Línea base ligada al vínculo efectivo.** | `{ sessionId, edition, binding{instanceId, boundAt}, generation, commitId }`; válida solo con sesión, vínculo y HEAD verificado iguales y `edition` igual (§5.5). **No** se introduce un «id de carpeta»: las copias físicas pueden compartir `instanceId`. `result.stale === true` tiene prioridad sobre `ok`/`saved`/`unchanged`. | Línea base solo con `{projectId, edition, commitId, generation}`: no distingue carpetas físicas del mismo proyecto ni sustituciones de vínculo (hallazgo A de la auditoría). |
| **D34** | **Protocolo de intentos para `unknown` y reintentos.** | Intento identificado por SHA-256 y tamaño de los bytes enviados, bytes retenidos hasta resolverse, comprobación contra la cadena oficial verificada (`diagnose`, solo lectura), reintento idempotente solo con los mismos bytes, versión nueva rotulada aparte, pérdida del snapshot sin reconstrucción (§5.6). No cambia `folderBinding.ts`, el almacén ni los GlobalIds. | Comprobar solo que HEAD es válido (no prueba nada: el controlador no avisa de commits propios posteriores a `lastSeen`); regenerar la composición como reintento (otros bytes). |
| **D35** | **Registro del vínculo no persistente (IndexedDB caído).** | **Bloquear** la modalidad experimental mientras `status().durable === false` (§5.7), con estado visible y sin llamar al controlador; sonda real de IndexedDB al montar y comprobación antes de cada operación. | «Permitir con advertencia visible»: anula las garantías de P1-04e (registro por pestaña, `clientId` que cambia, `lastSeen` perdido) sin que la persona pueda valorarlo. |

## 7. Matriz de pruebas y criterios de aceptación

### 7.1 Matriz (F = P1-04f)

Niveles: **U** unitaria · **I** integración (React + controlador con carpeta y permisos **simulados**) · **E** E2E automatizado (Playwright; carpetas reales del navegador en OPFS, selector simulado) · **M** manual con persona.

| ID | Qué se comprueba | Nivel | Entrega |
|---|---|---|---|
| F01 | `composeIfcBytes` = cadena original, byte a byte, en todas las combinaciones de cambios (con `newGuid` determinista) | U | f-1 |
| F02 | «Guardar IFC» (descarga, `overwrite` y `saveAs`) produce **los mismos bytes** que antes del refactor. **Prueba principal, byte a byte:** el mismo escenario se ejecuta contra el build de `main` y el de la rama con `crypto.getRandomValues` sustituido por una secuencia determinista (`addInitScript`), y los archivos descargados/escritos se comparan **byte a byte**. La normalización de GlobalIds queda solo como comprobación secundaria; nunca como única prueba de equivalencia. `hasUnsaved` y el aviso no cambian | E | f-1 |
| F03 | IFC real creado en el recorrido y abierto desde archivo: «Guardar versión» guarda **exactamente** los bytes de `composeIfcBytes` (hash de lo leído de la carpeta = hash del snapshot) | I + E | f-3/f-4 |
| F04 | Guardado con modificaciones pendientes (datos del proyecto, catálogo, estructura, planos, unidades, vistas): todas están en la versión guardada | I + E | f-3 |
| F05 | Repetición: con `newGuid` determinista → `unchanged`; con el real → botón deshabilitado sin línea base distinta de la edición (D21) y versión nueva si hay cambios; **reintentar los mismos bytes tras `unknown` nunca crea una versión duplicada** (`unchanged` si ya estaba) | I | f-3 |
| F06 | Cambio de proyecto durante la operación: el resultado no se pinta, no se mueve la línea base, no hay vínculos cruzados | I | f-3. **Revalidación (§5.6 paso 1 bis):** con el cálculo SHA-256 **retrasado artificialmente**, se cambia de proyecto (y, en otra variante, de sesión y de vínculo) antes de que termine: no se llama a `binding.save()`, no se activa el proyecto abandonado (estado del proyecto antiguo sin cambios), **ninguna escritura posterior** llega a la carpeta (se comprueba el contenido del almacén simulado) y el intento queda `discarded` con los bytes liberados |
| F07 | Permisos: `needs-permission` → **Reconectar** conserva el gesto (sin `await` previo); `denied` no se vuelve a pedir solo; permiso revocado antes de escribir → `denied` | I + E | f-3 |
| F08 | Adopción y migración **explícitas**: sin confirmación no se escribe; la migración exige el identificador del plan | I + E | f-3 |
| F09 | `advanced-by-other`: confirmación ligada al commit; si HEAD cambia, la confirmación queda anulada y no se escribe | I | f-3 |
| F10 | `unknown`, `conflict`, `blocked`, `failed`, `busy`, `too-large` **y cualquier resultado con `stale: true`** (también si trae `ok`/`saved`/`unchanged`): ninguno muestra éxito ni mueve la línea base ni quita el aviso | I (tabla §5.2 completa) | f-3 |
| F11 | IFC > 50 MiB y proyecto sin GlobalId: sin botón; `compose()` nunca entrega una vista condensada; archivo enorme (`hugeFile`) excluido | U + I + E | f-3 |
| F12 | Chrome (con selector) y navegadores sin selector (Firefox, WebKit): tarjeta de producción/experimental con el mensaje correcto, todo lo demás igual | E | f-4 |
| F13 | Tres idiomas: mismas claves, sin vacíos, cada estado de §5.3 y cada fila de §5.2 con texto en DE/EN/ES; recorrido E2E en los tres | U + E | f-3/f-4 |
| F14 | Regresión: abrir, guardar, guardar como y descargar IFC siguen funcionando; la tarjeta de P1-03 (producción) conserva sus pruebas y E2E | E | f-1…f-4 |
| F15 | **Aislamiento y eliminación del chunk (verificación real, no supuesta):** (1) `npm run build` de producción en un directorio limpio; (2) listado de `dist/assets` y `grep` de todos los marcadores (`check:dist`); (3) **comparación con el build de `main`**: mismo conjunto de chunks salvo cambios de hash, ninguno nuevo; (4) **control positivo:** el build con `VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE=1` **sí** contiene el chunk y los marcadores, y `check:dist` lo detecta; (5) sin parámetro de URL ni `localStorage` que lo active. La salida de cada paso se adjunta como evidencia del PR f-2; **hasta que exista, la eliminación del chunk es una hipótesis, no un hecho** | U + script | f-2 |
| F16 | Una carpeta formato 2 es rechazada por la tarjeta de P1-03 (`foreign-manifest`) sin escribir; una formato 1 abre el camino de migración en experimental | I | f-2 |
| F17 | `noIntegration.test.ts` adaptado: ninguna importación estática de la zona experimental fuera de ella; un único `import()` en `ExportView.tsx`; `IFCViewer/main/App/PropertiesDock` sin referencias | U | f-2 |
| F18 | Interrupción a mitad de un guardado (cierre de pestaña): al reabrir se verifica y el estado es verdadero (no se asume éxito) | **M** (y I con corte simulado) | f-4 |
| F19 | **Línea base y vínculo efectivo (§5.5):** primera versión; A→B sin cambios del editor (pendiente en B); volver a A (solo si vínculo y HEAD coinciden); cambio de proyecto durante el guardado (`stale` descarta); cambios del editor durante la escritura (línea base con la `edition` del snapshot); remontaje de la tarjeta (se conserva) y nueva sesión (se pierde); HEAD movido por otro escritor (invalida); **dos carpetas físicas con el mismo `instanceId`** (adopción de copia: otro `boundAt`, línea base invalidada) | I | f-3 |
| F20 | **Protocolo de intentos (§5.6):** `unknown` con publicación posterior simulada → `published` (sin guardar nada más); `unknown` sin publicación → `not-published` → reintento idempotente / versión nueva rotulados aparte; `unknown` con diagnóstico incompleto → sigue `unresolved`; HEAD de este navegador posterior a `lastSeen` **sin** snapshot → texto neutro y solo «versión nueva»; la composición nueva **nunca** se presenta como reintento; bytes liberados al resolverse o descartarse | I (con cortes y publicación simulados en el almacén) | f-3 |
| F21 | **Registro no persistente (§5.7, D35):** (a) **IndexedDB ya degradado antes de empezar** (no existe o la sonda falla): no se llama al controlador y no se escribe en la carpeta; (b) **IndexedDB que falla durante una escritura ya iniciada**: la escritura **no se da por cancelada** ni por hecha: se registra el resultado **real** que devuelva el controlador (`saved`, `unknown`, etc.), el intento se trata según §5.6 y **las operaciones posteriores quedan bloqueadas** con el estado `registry-not-durable`; (c) reapertura con IndexedDB disponible (vínculo recuperado, permiso `prompt`, **Reconectar** con gesto). Ningún caso afirma que una escritura en curso fue abortada por el fallo del registro | I + E (IndexedDB desactivado con `addInitScript`; en (b), fallo inyectado en el almacén a mitad de `save`) | f-3/f-4 |
| F22 | **Cambio de sección y ciclo de vida:** cambiar de sección durante un guardado no desmonta ni invalida; desmontar y remontar la tarjeta recupera estado e intento; salir del editor deja un intento sin resolver que ninguna sesión posterior aplica a una línea base | I + E | f-3/f-4 |
| F23 | **Identificador de la tarjeta:** el `projectId` de la tarjeta experimental procede **solo** de `VersionSource.projectId`; con un archivo enorme es `''` aunque `readProjectId(ifcBytes)` (calculado hoy por `ExportView` sobre los bytes condensados) devolviera algo; un archivo sin GlobalId válido igual. Nunca dos identificadores distintos para el mismo proyecto | U + I | f-3 |

### 7.2 Adaptación de las pruebas de aislamiento
La prueba E20 actual impide cualquier importación de `binding/` y `storage/` fuera de esas carpetas. P1-04f necesita que **una** pieza de producción (`ExportView.tsx`) pueda nombrar la zona experimental, pero **solo mediante `import()` dinámico detrás del indicador** y que **ninguna** pieza estática de producción la importe. Cambios: la lista de rutas experimentales incorpora `projectFolder/experimental/`; se añade una prueba que recorre `src/` buscando `import … from '…/experimental/…'` estáticos (cero permitidos) y cuenta los `import('…/experimental/…')` (exactamente uno, en `ExportView.tsx`); las comprobaciones sobre `IFCViewer.tsx`, `main.tsx`, `App.tsx` se mantienen y se extienden a `PropertiesDock.tsx`; las de P1-03 no cambian. El **marcador del bundle** (`check-dist`) es la defensa real; las pruebas de fuentes son la red de seguridad.

### 7.3 Qué se puede probar solo y qué necesita a una persona (sin afirmar lo no ejecutado)
- **Automático:** lógica de composición, fases y resultados, mensajes, idiomas, aislamiento del bundle, regresión del guardado, flujo completo con carpetas de OPFS (mismo contrato de handle) y selector simulado.
- **Necesita a una persona (M-F1…M-F9):** selector real de carpeta en Chrome y Edge; permiso tras reiniciar el navegador; reconexión con gesto real; revocación real (con la limitación de recarga de Chrome); carpeta sincronizada (OneDrive); cierre real de la pestaña a mitad de un guardado; adopción de una carpeta real; migración de una carpeta real formato 1; lectura de los tres idiomas por una persona; sesión con IndexedDB bloqueado (ventana privada o almacenamiento desactivado) para ver el estado `registry-not-durable`; un `unknown` real es difícil de provocar a mano, así que el protocolo de §5.6 se prueba con cortes simulados y la sesión manual solo verifica la comprobación tras cerrar la pestaña a mitad de un guardado.
- **No se probará ni se afirmará:** escrituras **realmente simultáneas** desde dos navegadores o dos equipos. P1-04e ya lo documentó como límite; P1-04f no lo amplía. Solo se ejecutaría con autorización expresa y un procedimiento propio.

### 7.4 Criterios de aceptación (por entrega)
1. Batería completa en verde: `tsc -b`, `oxlint` (sin advertencias nuevas), `npm test`, `npm run build`, `check:dist` sobre el build de producción, E2E existentes más los nuevos.
2. Ningún byte de «Guardar IFC» cambia respecto a `main` (F01/F02).
3. La compilación de producción **no** contiene ningún marcador experimental ni el chunk; se adjunta la salida de `check:dist`.
4. Ningún estado, ningún texto y ningún resultado puede presentar como guardado verificado algo que no sea `ok` del controlador (§5.2).
5. Cero cambios en `folderBinding.ts`, `migration.ts` y el almacén; si una prueba demuestra que hay que tocarlos, se detiene el trabajo, se documenta y se pide aprobación.
6. Sesión manual real (D30) con evidencia y límites antes de fusionar f-4.
7. **Antes de aprobar f-2:** evidencia de F15 completa (build de producción sin chunk, comparación con `main`, control positivo). **Antes de cerrar D27:** se cumple su criterio de cierre (§6): confirmación escrita del comando y el directorio de salida de Cloudflare Pages (solo lectura) y compilaciones reales (F15).

## 8. Riesgos, alternativas y estrategia de rollback

| # | Riesgo | Mitigación |
|---|---|---|
| 1 | El guardado IFC no es determinista (D21): versiones «nuevas» sin cambios reales | Botón deshabilitado sin cambios (`edition`); `unchanged` probado con GUID fijo; documentado en la UI |
| 2 | El refactor de `saveIfc` altera el guardado de producción | f-1 aislada, prueba de caracterización previa, E2E de regresión, revert trivial |
| 3 | Rollup deja el chunk experimental en producción | Expresión en línea, `check:dist` con marcadores nuevos, encadenado en el build (D27), prueba en el PR f-2 con el build real |
| 4 | La activación del indicador por Cloudflare (variable de entorno) | La variable no existe en producción; `check:dist` falla el build; **no se toca la configuración de Cloudflare** |
| 5 | Pérdida del gesto en `reconnect`/`choose` por la carga dinámica | D31; prueba E2E con activación transitoria; M real |
| 6 | Cierre sobre estado viejo al componer (se guarda lo que ya no es lo editado) | Referencia a entradas actuales + `edition`; el snapshot se toma de forma síncrona; prueba F06/F04 |
| 7 | Confusión entre «archivo guardado» y «versión guardada» | Textos distintos y dos indicadores (D22); no se mezclan en un solo aviso |
| 8 | Limitación de Chrome con permisos pendientes de aplicar | Nota visible y documentada; sin promesa de detección |
| 9 | IndexedDB no disponible o que falla: `createResilientBindingStore` **cae a memoria** y el controlador sigue funcionando sin vínculo persistente | **Bloqueo explícito** de la modalidad experimental con estado `registry-not-durable` (§5.7, D35); sonda real al montar; sin «guardar con advertencia»; prueba F21 |
| 10 | Memoria: snapshot hasta 50 MiB más la copia del controlador | Precomprobación del tamaño; se libera el snapshot tras el resultado; sin cachés |
| 11 | Dos pestañas del mismo perfil | Cerrojos del controlador (ya probados); entre navegadores/equipos no hay exclusión: no se afirma |
| 12 | Se retienen hasta 50 MiB de bytes por intento sin resolver | Un solo intento por proyecto y sesión; se liberan al resolverse, descartarse o cambiar de sesión; nunca se guardan en disco ni en `localStorage` |
| 13 | Se da por cierto el comando de compilación de Cloudflare sin comprobarlo | D27 abierta; evidencia solo indirecta; confirmación de la persona responsable; la protección principal (D25 + `check:dist` en la evidencia) no depende de ese comando |
| 14 | `unknown` seguido de una versión nueva deja un duplicado en el historial inmutable | Se avisa antes; el historial no se borra; la comprobación de §5.6 reduce la probabilidad |

**Rollback:** cada entrega se revierte con `git revert` sin migración de datos (no cambia ningún formato). Apagado funcional: quitar `VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE` y no usar `npm run dev` (la tarjeta de P1-03 es la de siempre). Las carpetas creadas por el código experimental (formato 2) siguen legibles; P1-03 las rechaza sin tocarlas.

## 9. Desglose en entregas pequeñas (cada PR desde `main`, con FTD y evidencia, fusión solo con autorización)

| Entrega | Contenido | Aceptación | Visible para el usuario |
|---|---|---|---|
| **P1-04f-1** Composición compartida | `composeIfc.ts`, `saveIfc` la usa, prueba de caracterización, E2E de regresión del guardado | F01, F02, F14; bytes idénticos | **No** |
| **P1-04f-2** Puerta y aislamiento | Constante de compilación en línea, puente en `ExportView`, controlador y tarjeta **vacía** en el chunk, adaptación de `noIntegration`, `check-dist`, `package.json` | F15, F16, F17; el build de producción es idéntico en contenido salvo cambios de hash | **No** en producción; en dev solo el mensaje de la tarjeta |
| **P1-04f-3** Tarjeta y guardado | Todas las fases de §5.3, resultados de §5.2, textos DE/EN/ES, `versionSource` desde el editor | F03–F11, F13 | Solo en desarrollo/pruebas |
| **P1-04f-4** E2E, sesión manual y cierre | `versioned-folder.mjs`, regresión completa, M-F1…M-F9 en Chrome y Edge, documentos de evidencia | F12, F14, F18 + sesión manual | Solo en desarrollo/pruebas |

El orden es fijo f-1→f-4 y cada PR se revisa y se fusiona antes de empezar el siguiente.

## 10. Historial
- **v0.1 (2026-11-19):** primera versión, a partir del código de `main` @ `110d83e` (PR #91, SHA `f0f5319`).
- **v0.2 (2026-11-19):** (el nombre del archivo se mantiene como `…_v0.1.md` para conservar la ruta del PR) correcciones de la primera auditoría independiente. **A:** línea base ligada al vínculo efectivo, HEAD verificado y sesión, con los seis casos y la prioridad de `stale` (§5.5, D33). **B:** protocolo de intentos para `unknown` e idempotencia por mismos bytes (§5.6, D34). **C:** política de IndexedDB no persistente: bloquear (§5.7, D35). **D:** P1-05 corregida según el plan padre; F02 con comparación byte a byte; `projectId` solo desde `VersionSource` (F23); cambio de sección y ciclo de vida (D32, F22); D27 abierta con la verificación pendiente de la persona responsable; verificación real de la eliminación del chunk (F15, criterio 7); FTD padre actualizado. Pendiente de nueva auditoría y de la aprobación de D19–D35.
- **v0.3 (2026-11-19):** precisiones de la segunda auditoría independiente (SHA `2309faf`): **(1)** revalidación de sesión, proyecto, vínculo e intento después del SHA-256 y antes de `binding.save()` (porque `save` activa el proyecto; §5.6 paso 1 bis, F06 ampliada); **(2)** distinción entre último HEAD verificado y verificación fresca, sin promesa de detección instantánea (§5.5); **(3)** F21 y §5.7 precisan IndexedDB degradado antes de empezar frente a fallo durante una escritura iniciada (no se afirma cancelación); **(4)** D27 abierta con criterio de cierre previo a la aprobación de f-2. No cambian D19–D26 ni D28–D35.
