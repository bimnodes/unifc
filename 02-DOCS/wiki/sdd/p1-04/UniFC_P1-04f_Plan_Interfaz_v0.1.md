# UniFC P1-04f — Plan de la interfaz mínima del almacenamiento versionado v0.1

> **Estado: PROPUESTA para auditoría. Solo documentación: no se ha implementado nada.** Base: `main` @ `110d83e3f00ede332efeaf2e0d892e502c960beb` (tras el PR #90). Pendiente de la auditoría independiente y de la aprobación de las decisiones D19–D32 (§6) antes de escribir código.
> Plan técnico padre: `UniFC_P1-04_Plan_Tecnico_v0.1.md` (D1–D6, §4.9 y la fila P1-04f de §5). Plan de la entrega anterior: `UniFC_P1-04e_Plan_Vinculo_Migracion_v0.1.md` (v0.3, D11–D18).

## 0. Resumen

P1-04f conecta **lo ya aprobado** (el controlador `FolderBinding` de P1-04e) con **lo que ya existe** (la tarjeta de carpeta del Export y el guardado IFC), detrás del indicador experimental de D5. No inventa arquitectura:

1. Se **extrae** la composición de los bytes del guardado IFC a una función compartida, **sin cambiar su comportamiento**, para que «Guardar IFC» y «Guardar versión» partan del mismo código (§3, D20).
2. En desarrollo o en una compilación de pruebas, la tarjeta del Export **sustituye** a la de P1-03 por otra que usa `FolderBinding` (una sola fuente de verdad por compilación, D19). En producción no cambia nada.
3. Todo el código y los textos nuevos viven en una **zona experimental cargada con `import()` dinámico** detrás de una constante de compilación; la compilación de producción no los contiene y se comprueba (§6 D25–D27, §7).
4. Se entrega en **cuatro PR pequeños** (§9), con una sesión manual real antes de dar por buena la interfaz (D30).

**Hallazgo que condiciona el diseño (verificado leyendo el código):** el guardado IFC actual **no es determinista**. `writeSetupText` reemplaza el conjunto de propiedades del proyecto y genera GlobalIds nuevos (`newGuid`) en cada composición (`src/projectSetup/ifcSetup.ts:257-310`, `ifcProjectPset.ts:104-132`). Dos guardados seguidos del mismo contenido producen bytes distintos. Por tanto «repetir el mismo contenido» **no producirá `unchanged`** salvo que la composición use el mismo `newGuid` o no haya valores que escribir. Esto se trata explícitamente en D21 y en la matriz.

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

**Dependencias de otras fases:** P1-04a–e fusionadas. P1-05 (listar/abrir versiones), P1-06 y P1-07 **no** se tocan.

## 2. Alcance y exclusiones

**Dentro:** elegir carpeta, reconectar, confirmar adopción, confirmar migración 1→2, confirmar `advanced-by-other`, **guardar versión** y ver el estado (carpeta, permisos, última versión verificada, aviso de versión pendiente); textos DE/EN/ES; aislamiento de la producción; pruebas.

**Fuera (no se implementa aquí ni en las entregas f-1…f-4):**
- Lista o explorador de versiones, abrir/restaurar una versión, comparar, borrar, limpieza (P1-05 y posteriores).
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
3. **Cambio de proyecto.** La tarjeta llama a `binding.switchProject(projectId)` al montar/cambiar y con `null` al desmontar. Los resultados de una operación cuyo testigo ya no vale (`stale`) **no** se muestran ni actualizan nada; la UI solo pinta el estado del proyecto en pantalla (`getState(projectId)`).
4. **Sin atajos de escritura:** la UI no toca el sistema de archivos, el registro ni el manifiesto; solo llama al controlador. «Guardar versión» está deshabilitado salvo en `connected` o `advanced-by-other` confirmado, pero **el controlador decide**: la UI no es una garantía.

## 4. Propuesta de cambios por archivo

| Archivo | Cambio | Entrega |
|---|---|---|
| `src/projectSetup/composeIfc.ts` (nuevo, producción) | `composeIfcBytes({ ifcBytes, values, catalog?, plans?, units?, views?, newGuid })` → `{ data, native }`. Es el cuerpo de las líneas 384-393 de `IFCViewer.tsx`, sin cambios de lógica. | f-1 |
| `src/projectSetup/composeIfc.test.ts` (nuevo) | **Prueba de caracterización escrita antes del refactor** contra la cadena actual (todas las combinaciones de `catalogChanged/planDirty/unitsChanged/viewsChanged`, con `newGuid` determinista): los bytes de la función nueva son idénticos a los de la cadena original. | f-1 |
| `src/IFCViewer.tsx` | `saveIfc` llama a `composeIfcBytes` (mismo resultado). Añade una **referencia a las entradas actuales** y un contador `edition` (sube cuando cambia cualquier entrada de la composición) y pasa a `PropertiesDock` una prop opcional `versionSource` (`{ projectId, canCompose, compose(): Snapshot | null }`). **No** importa nada experimental ni cambia `hasUnsaved` (D22). | f-1 (refactor), f-3 (prop) |
| `src/projectSetup/PropertiesDock.tsx`, `ExportView.tsx` | Reenvía `versionSource`. `ExportView` es el **único puente**: `import.meta.env.DEV \|\| import.meta.env.VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE === '1' ? <VersionedFolderCard/> (React.lazy + import()) : <ProjectFolderCard/>`. La expresión va **escrita en línea** en ese archivo (no importada de otro módulo) para que Vite la sustituya por `false` en producción y elimine la rama y el chunk. | f-2 |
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
  projectId: string               // '' si no hay GlobalId válido o si es un archivo enorme
  canCompose: boolean             // false si hugeFile
  edition: number                 // cambia con cualquier entrada de la composición
  compose: () => Snapshot | null  // null si no se puede (nunca una vista condensada)
}
// Experimental: lo que la tarjeta recuerda
interface VersionBaseline { projectId: string; edition: number; commitId: string; generation: number }  // solo tras saved/unchanged verificados
```

### 5.2 Resultado de `save` → lo que ve la persona (y qué ocurre con el aviso de versión pendiente)

«Línea base de versión» = la `edition` de la última versión **verificada**. «Versión pendiente» = `edition actual ≠ línea base`.

| Resultado del controlador | Mensaje (clave) | ¿Éxito? | ¿Mueve la línea base? | Nota |
|---|---|---|---|---|
| `ok` + `saved` | `saved` — «Versión guardada y verificada (generación N)» | Sí | **Sí**, a la `edition` del snapshot | Solo con `ok === true` del controlador |
| `ok` + `unchanged` | `unchanged` — «Esta versión ya estaba guardada» | Sí (verificado) | Sí | Rara en la práctica (D21) |
| `ok` + `registry-not-updated` | `savedRegistry` — guardada, pero este navegador no pudo anotarla | Sí, **con aviso** | Sí | La versión está verificada en la carpeta; el siguiente `open` volverá a comparar HEAD |
| `unknown` | `unknown` — «No se pudo confirmar. No la dé por guardada» | **No** | **No** | Aviso persistente hasta verificar; botón «Comprobar carpeta» (`open`) |
| `conflict`, `head-moved`, `needs-confirmation` | `advancedByOther` | No | No | La confirmación queda anulada; se muestra la confirmación de nuevo |
| `denied`, `needs-permission` | `permission*` | No | No | Aparece «Reconectar» (gesto) |
| `blocked`, `not-ready` | `blocked` + causa | No | No | Diagnóstico bloqueado: no se escribe; ver motivos |
| `too-large` | `tooLarge` | No | No | Se avisa **antes** de componer si ya se sabe |
| `aborted`, `not-saved`, `failed`, `store-unavailable` | `failed` | No | No | «No se guardó nada» solo si el controlador lo asegura; si no, texto prudente |
| `busy` | `busy` | No | No | Sin cambio de estado |
| `stale` | *(nada)* | — | No | Cambió el proyecto: el resultado no se pinta; ver §3 regla 3 |
| `cancelled` (selector) | *(nada)* | — | No | Cerrar el diálogo no es un error |

Invariante: **ningún resultado distinto de `ok === true` quita el aviso, mueve la línea base ni usa palabras de éxito.** Un `ok` solo se acepta si el controlador lo declara; la UI no infiere éxito de la ausencia de error.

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

Se muestra además, siempre, la nota del límite de Chrome (§5.4). No hay lista de versiones.

### 5.4 Permisos y la limitación de Chrome
Se conserva lo documentado en el plan P1-04e v0.3 §6.1.1: la API puede seguir diciendo `granted` mientras un cambio de permiso hecho en la configuración del sitio está **pendiente de aplicar a la pestaña** (Chrome pide recargar), de modo que **no se promete detectar** esa revocación. Texto de ayuda en los tres idiomas; `queryPermission` antes de cada escritura (ya lo hace el controlador). La sesión manual **no** volverá a presentarlo como un defecto del código.

## 6. Decisiones técnicas pendientes de aprobación

Numeración correlativa a D11–D18. Cada una trae mi recomendación.

| ID | Decisión | Recomendación | Alternativa descartada y por qué |
|---|---|---|---|
| **D19** | **Una única fuente de verdad del vínculo.** | **Por compilación:** en producción, la tarjeta de P1-03 sin cambios; en desarrollo/pruebas, la tarjeta del controlador **sustituye** a la de P1-03 (nunca se montan las dos). Así no hay dos handles ni dos estados para el mismo proyecto. Una carpeta creada por P1-03 (formato 1) se abre en experimental por el camino de **migración explícita** (D4); una carpeta formato 2 la **rechaza P1-03** con `foreign-manifest` sin escribir (verificado, `folderAccess.ts:100`; se fija con una prueba en f-2). | Convivencia de ambas tarjetas: dos handles y dos registros del mismo proyecto; riesgo de vínculos cruzados. |
| **D20** | **Reutilizar la composición de bytes.** | Extraer `composeIfcBytes` (§4), con **prueba de caracterización previa** y E2E de regresión del guardado. El guardado tradicional y el versionado llaman a la misma función. | Duplicar la cadena o usar el generador sintético del arnés: pueden divergir. |
| **D21** | **No determinismo de GlobalIds y `unchanged`.** | Aceptarlo: cada composición con valores de proyecto produce bytes nuevos (nuevos GlobalIds del Pset), así que **cada «Guardar versión» crea una versión** (no `unchanged`). Para no inflar el historial sin sentido, **«Guardar versión» se deshabilita si `edition` = línea base** (no hay cambios desde la última versión verificada). `unchanged` se prueba en integración con `newGuid` determinista. | GlobalIds derivados del contenido: cambiaría los bytes del guardado tradicional (prohibido). Normalizar antes del hash: la versión guardada dejaría de ser «los bytes exactos del guardado normal». |
| **D22** | **Cuándo cambia «cambios pendientes».** | **Dos líneas base separadas.** `hasUnsaved` (aviso `beforeunload`, `goBack`) **no se toca**: sigue siendo «el archivo IFC no tiene estos cambios». La tarjeta lleva su propio «versión pendiente». Un guardado versionado verificado **no** quita el aviso del archivo (la persona puede seguir queriendo descargar/guardar el IFC). Cero cambios en el comportamiento actual. | Que la versión verificada quite `hasUnsaved`: cambia producción y puede dar falsa seguridad respecto al archivo abierto. **Abierta a discusión del auditor.** |
| **D23** | **Resultado `unknown`.** | Nunca éxito; la línea base no se mueve; aviso persistente (rojo/ámbar, `role="alert"`); se permite reintentar solo tras «Comprobar carpeta» (el controlador ya vuelve a verificar y deja el estado verdadero). | Reintento automático: puede duplicar una escritura que sí se hizo. |
| **D24** | **`native === false`** (no se pudieron escribir los campos IFC estándar; el Pset propio lleva todo). | Se guarda la versión (son **los mismos bytes** que descargaría «Guardar IFC», que hoy se guardan con aviso) y se muestra el mismo aviso (`downloadPartial`) junto al mensaje. | Bloquear el guardado versionado: divergiría de «Guardar IFC». |
| **D25** | **Indicador experimental.** | `import.meta.env.DEV \|\| import.meta.env.VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE === '1'`, **escrito en línea en `ExportView.tsx`**, con `import()` dinámico y chunk propio. **Ni parámetro de URL, ni `localStorage`, ni nada activable por una persona en producción** (D5). Bajo `node --test`, `import.meta.env` no existe: las pruebas no dependen del indicador. | Constante exportada desde otro módulo: Rollup podría no plegarla y dejar el chunk (se comprobará en f-2, pero la forma en línea es la más segura). |
| **D26** | **Textos experimentales.** | Diccionarios **propios** en `projectFolder/experimental/locales/`, cargados con el chunk; `src/locales/*.json` **no** se amplían, así los textos no viajan en producción. Prueba propia de claves iguales en DE/EN/ES y sin vacíos (como `keys.test.ts`). | Claves en los JSON globales con prefijo: textos inocuos pero presentes en el paquete de producción (mitigable con un marcador en `check-dist`). |
| **D27** | **Que el build de producción no pueda llevar lo experimental sin que falle.** | Encadenar `check:dist` en `npm run build` y crear `build:experimental` (sin la comprobación) para pruebas. Cambia solo `package.json`, **no la configuración de Cloudflare**. **A confirmar:** qué comando ejecuta Cloudflare Pages (no se modificará; si no es `npm run build`, el indicador sigue protegido por D25 y `check:dist` se ejecuta en la evidencia de cada PR). | Dejar `check:dist` solo como paso manual: el fallo se descubriría tarde. |
| **D28** | **Límite de tamaño y proyectos sin GlobalId.** | Mantener 50 MiB (D2). Comprobación previa con `ifcBytes.length` (no se compone si ya lo supera) y definitiva con `snapshot.data.length`; el controlador repite la comprobación (`too-large`). Sin GlobalId (`readProjectId === ''` o `validProjectId` falso) o `hugeFile` → fase `no-project`, sin botón de guardar versión. **Nunca** se pasa `decodeForReading`/`condenseForReading` ni `ifcBytes` de un archivo enorme: `compose()` devuelve `null` si `hugeFile`. | — |
| **D29** | **Desglose en entregas.** | Cuatro PR (§9). | Un solo PR: toca el guardado de producción y la interfaz a la vez; difícil de auditar. |
| **D30** | **Sesión manual real de P1-04f** (Chrome y Edge en Windows) antes de fusionar f-4. | Sí, con el mismo criterio que D6: lista M-F1…M-F9 (§7.3), evidencia real, límites declarados, sin afirmar lo no ejecutado. | Solo pruebas automáticas: no ejercitan el selector real, el permiso tras reiniciar ni el gesto real. |
| **D31** | **Gesto y carga diferida.** | El controlador se instancia al cargar el chunk; el chunk se precarga al montar la pestaña Export; `choose`/`reconnect` se llaman sin `await` previo en el `onClick`. Prueba E2E con un selector que exige activación transitoria. | Crear el controlador en el clic: pierde el gesto tras el `await import()`. |
| **D32** | **Proyecto distinto durante una operación y «Guardar como».** | `switchProject` al cambiar `projectId` o desmontar; los resultados `stale` no se pintan. «Guardar como» conserva el GlobalId del proyecto (mismo `projectId`): la tarjeta no se reinicia. | — |

## 7. Matriz de pruebas y criterios de aceptación

### 7.1 Matriz (F = P1-04f)

Niveles: **U** unitaria · **I** integración (React + controlador con carpeta y permisos **simulados**) · **E** E2E automatizado (Playwright; carpetas reales del navegador en OPFS, selector simulado) · **M** manual con persona.

| ID | Qué se comprueba | Nivel | Entrega |
|---|---|---|---|
| F01 | `composeIfcBytes` = cadena original, byte a byte, en todas las combinaciones de cambios (con `newGuid` determinista) | U | f-1 |
| F02 | «Guardar IFC» (descarga y `overwrite`/`saveAs`) produce el mismo IFC que antes del refactor (comparando tras normalizar GlobalIds); `hasUnsaved` y el aviso no cambian | E | f-1 |
| F03 | IFC real creado en el recorrido y abierto desde archivo: «Guardar versión» guarda **exactamente** los bytes de `composeIfcBytes` (hash de lo leído de la carpeta = hash del snapshot) | I + E | f-3/f-4 |
| F04 | Guardado con modificaciones pendientes (datos del proyecto, catálogo, estructura, planos, unidades, vistas): todas están en la versión guardada | I + E | f-3 |
| F05 | Repetición: con `newGuid` determinista → `unchanged`; con el real → botón deshabilitado sin cambios (D21) y versión nueva si hay cambios | I | f-3 |
| F06 | Cambio de proyecto durante la operación: el resultado no se pinta, no se mueve la línea base, no hay vínculos cruzados | I | f-3 |
| F07 | Permisos: `needs-permission` → **Reconectar** conserva el gesto (sin `await` previo); `denied` no se vuelve a pedir solo; permiso revocado antes de escribir → `denied` | I + E | f-3 |
| F08 | Adopción y migración **explícitas**: sin confirmación no se escribe; la migración exige el identificador del plan | I + E | f-3 |
| F09 | `advanced-by-other`: confirmación ligada al commit; si HEAD cambia, la confirmación queda anulada y no se escribe | I | f-3 |
| F10 | `unknown`, `conflict`, `blocked`, `failed`, `busy`, `too-large`: ninguno muestra éxito ni mueve la línea base ni quita el aviso | I (tabla §5.2 completa) | f-3 |
| F11 | IFC > 50 MiB y proyecto sin GlobalId: sin botón; `compose()` nunca entrega una vista condensada; archivo enorme (`hugeFile`) excluido | U + I + E | f-3 |
| F12 | Chrome (con selector) y navegadores sin selector (Firefox, WebKit): tarjeta de producción/experimental con el mensaje correcto, todo lo demás igual | E | f-4 |
| F13 | Tres idiomas: mismas claves, sin vacíos, cada estado de §5.3 y cada fila de §5.2 con texto en DE/EN/ES; recorrido E2E en los tres | U + E | f-3/f-4 |
| F14 | Regresión: abrir, guardar, guardar como y descargar IFC siguen funcionando; la tarjeta de P1-03 (producción) conserva sus pruebas y E2E | E | f-1…f-4 |
| F15 | **Aislamiento**: `npm run build` (producción) no contiene el chunk, la tarjeta, los textos ni el controlador; `check:dist` falla si aparecen; el build con la variable sí los tiene; sin parámetro de URL ni `localStorage` que lo active | U + script | f-2 |
| F16 | Una carpeta formato 2 es rechazada por la tarjeta de P1-03 (`foreign-manifest`) sin escribir; una formato 1 abre el camino de migración en experimental | I | f-2 |
| F17 | `noIntegration.test.ts` adaptado: ninguna importación estática de la zona experimental fuera de ella; un único `import()` en `ExportView.tsx`; `IFCViewer/main/App/PropertiesDock` sin referencias | U | f-2 |
| F18 | Interrupción a mitad de un guardado (cierre de pestaña): al reabrir se verifica y el estado es verdadero (no se asume éxito) | **M** (y I con corte simulado) | f-4 |

### 7.2 Adaptación de las pruebas de aislamiento
La prueba E20 actual impide cualquier importación de `binding/` y `storage/` fuera de esas carpetas. P1-04f necesita que **una** pieza de producción (`ExportView.tsx`) pueda nombrar la zona experimental, pero **solo mediante `import()` dinámico detrás del indicador** y que **ninguna** pieza estática de producción la importe. Cambios: la lista de rutas experimentales incorpora `projectFolder/experimental/`; se añade una prueba que recorre `src/` buscando `import … from '…/experimental/…'` estáticos (cero permitidos) y cuenta los `import('…/experimental/…')` (exactamente uno, en `ExportView.tsx`); las comprobaciones sobre `IFCViewer.tsx`, `main.tsx`, `App.tsx` se mantienen y se extienden a `PropertiesDock.tsx`; las de P1-03 no cambian. El **marcador del bundle** (`check-dist`) es la defensa real; las pruebas de fuentes son la red de seguridad.

### 7.3 Qué se puede probar solo y qué necesita a una persona (sin afirmar lo no ejecutado)
- **Automático:** lógica de composición, fases y resultados, mensajes, idiomas, aislamiento del bundle, regresión del guardado, flujo completo con carpetas de OPFS (mismo contrato de handle) y selector simulado.
- **Necesita a una persona (M-F1…M-F9):** selector real de carpeta en Chrome y Edge; permiso tras reiniciar el navegador; reconexión con gesto real; revocación real (con la limitación de recarga de Chrome); carpeta sincronizada (OneDrive); cierre real de la pestaña a mitad de un guardado; adopción de una carpeta real; migración de una carpeta real formato 1; lectura de los tres idiomas por una persona.
- **No se probará ni se afirmará:** escrituras **realmente simultáneas** desde dos navegadores o dos equipos. P1-04e ya lo documentó como límite; P1-04f no lo amplía. Solo se ejecutaría con autorización expresa y un procedimiento propio.

### 7.4 Criterios de aceptación (por entrega)
1. Batería completa en verde: `tsc -b`, `oxlint` (sin advertencias nuevas), `npm test`, `npm run build`, `check:dist` sobre el build de producción, E2E existentes más los nuevos.
2. Ningún byte de «Guardar IFC» cambia respecto a `main` (F01/F02).
3. La compilación de producción **no** contiene ningún marcador experimental ni el chunk; se adjunta la salida de `check:dist`.
4. Ningún estado, ningún texto y ningún resultado puede presentar como guardado verificado algo que no sea `ok` del controlador (§5.2).
5. Cero cambios en `folderBinding.ts`, `migration.ts` y el almacén; si una prueba demuestra que hay que tocarlos, se detiene el trabajo, se documenta y se pide aprobación.
6. Sesión manual real (D30) con evidencia y límites antes de fusionar f-4.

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
| 9 | IndexedDB no disponible/bloqueado | `createResilientBindingStore` + resultado `store-unavailable` mostrado como fallo, sin escribir |
| 10 | Memoria: snapshot hasta 50 MiB más la copia del controlador | Precomprobación del tamaño; se libera el snapshot tras el resultado; sin cachés |
| 11 | Dos pestañas del mismo perfil | Cerrojos del controlador (ya probados); entre navegadores/equipos no hay exclusión: no se afirma |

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
- **v0.1 (2026-11-19):** primera versión, a partir del código de `main` @ `110d83e`. Pendiente de auditoría y de la aprobación de D19–D32.
