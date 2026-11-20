---
title: "P1-04f-2 — Puerta y aislamiento de la carpeta con versiones"
status: shipped
created: 2026-11-20
author: bimnodes
branch: feat/p1-04f-2-gate
---

# P1-04f-2 — Puerta y aislamiento

## Intent
Dejar preparada, **sin que nadie la vea en producción**, la entrada de la interfaz del almacenamiento versionado: un puente en el Export que, solo en desarrollo o en una compilación de pruebas, sustituye la tarjeta de carpeta de P1-03 por la tarjeta experimental (inicial, sin botones), y las defensas que impiden que ese código llegue al paquete de producción. Es la segunda entrega del plan P1-04f (`02-DOCS/wiki/sdd/p1-04/UniFC_P1-04f_Plan_Interfaz_v0.1.md`, v0.3, §§4, 6, 7 y 9; decisiones D19, D25-D27 y D31). **Visible para el usuario: no en producción; en desarrollo, solo el mensaje de la tarjeta.**

PR: **#96** (`feat/p1-04f-2-gate`, desde `main` @ `d1cd9b6`, tras el merge del PR #94). El PR #95 (E4) es un experimento ajeno y **no** se incorpora.

## Plan y autorización
Implementación autorizada aparte, **exclusivamente** P1-04f-2. **No** se implementan los botones, el guardado de versiones, `versionSource` ni la sesión manual (P1-04f-3 y P1-04f-4). **D27 sigue abierta** (ver abajo). Fusionado con autorización expresa: PR #96, merge `788eda9` (2026-11-20); Cloudflare Pages publicó en producción.

## Scope
- `src/projectSetup/ExportView.tsx`: el puente. `const VersionedFolderCard = import.meta.env.DEV || import.meta.env.VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE === '1' ? lazy(() => import('../projectFolder/experimental/VersionedFolderCard')) : null`, **escrito en línea** (D25): en producción el empaquetador lo pliega a `null` y elimina la rama, el `import()` y el chunk. Con la tarjeta experimental no se monta la de P1-03 (una sola fuente de verdad por compilación, D19). Ni parámetro de URL, ni `localStorage`, ni nada activable por una persona.
- `src/projectFolder/experimental/` (zona nueva): `controller.ts` (una instancia de `createFolderBinding` con el registro resiliente y el selector real; crearla no toca nada), `useVersionedFolder.ts` (suscripción con `useSyncExternalStore`), `messages.ts` (modelo puro de la tarjeta), `locales/{de,en,es}.ts` (textos propios con prefijo `folderStore.`, D26: no están en `src/locales/*.json`), `VersionedFolderCard.tsx` (reutiliza las clases `ps-card ps-folder`: diseño sin cambios) y sus pruebas (`gate.test.ts`).
- `scripts/check-dist.mjs`: cuatro marcadores nuevos (`VersionedFolderCard`, `folderStore.`, `VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE`, `unifc-experimental-f2`) y rechaza cualquier archivo cuyo nombre contenga `VersionedFolderCard` (el chunk).
- `package.json`: `build` encadena `npm run check:dist`; nuevo `build:experimental` (`tsc -b && node scripts/build-experimental.mjs`, escribe en `dist-experimental/`, que está en `.gitignore`, y **no** encadena la comprobación). `scripts/build-experimental.mjs` (nuevo).
- `src/projectFolder/binding/noIntegration.test.ts`: adaptado (plan §7.2) y ampliado: F17, D27 y F15 con compilaciones reales.
- `scripts/e2e/folder-gate.mjs` (nuevo): qué tarjeta muestra el Export en la aplicación servida (parte de ejecución de F15).
- **Sin cambios** en `ProjectFolderCard.tsx`, `projectFolderStore.ts`, `folderAccess.ts`, `folderBinding.ts`, `migration.ts`, el almacén versionado, `IFCViewer.tsx`, `composeIfc.ts` ni ningún escritor IFC: el guardado y sus bytes no cambian.

## Non-Goals
Los botones, los flujos de guardado de versiones y `versionSource` (f-3); el E2E completo, la sesión manual en Chrome/Edge y el cierre (f-4); cambiar la configuración de Cloudflare o desplegar; el rendimiento (E4 y demás); el defecto preexistente de unidades compartidas.

## Tasks
- [x] Puente en `ExportView` con la condición en línea, `lazy`/`import()` dinámico y `Suspense`
- [x] Zona experimental: controlador, suscripción, modelo, textos DE/EN/ES y tarjeta inicial sin botones
- [x] `ProjectFolderCard` y el guardado IFC sin cambios
- [x] `check-dist`: marcadores nuevos y una prueba por marcador; `noIntegration` adaptado (F17)
- [x] `build` encadena `check:dist`; `build:experimental` aparte
- [x] F15 con compilaciones reales (prueba automática y evidencia), incluido el control positivo
- [x] F16 (formato 2 rechazado por P1-03; formato 1 abre la migración en la experimental sin escribir)
- [x] F17 y controles negativos de F17 por mutación; E2E de la puerta en Chromium, Firefox y WebKit (DE/EN/ES)
- [x] Regresión proporcionada (ver Resultados)
- [x] **D27 cerrada**: confirmación directa de la persona responsable en el panel de Cloudflare Pages (2026-11-20): comando `npm run build`, directorio de salida `dist`, sin variables en Production ni en Preview
- [x] Auditoría independiente (F15, F16 y F17 aceptadas) y fusión autorizada: merge `788eda9`; el paquete publicado (`index-BpgrW7mz.js`, `rolldown-runtime-pP25SEvz.js`) no contiene `VersionedFolderCard` ni marcadores experimentales

## Resultados (evidencia en `evidence/p1-04f-2/`)
- **F15 (compilaciones reales):** `npm run build` de producción en limpio → `check:dist` verde (18 marcadores, ninguno encontrado), sin ningún chunk `VersionedFolderCard`. **Comparación con el build de `main`:** mismos 20 archivos, con los mismos nombres **con hash incluido**, y **todos los `.js` y `.css` idénticos byte a byte**; solo `index.html` e `icons.svg` difieren por los finales de línea CRLF de este árbol de trabajo de Windows (normalizados, idénticos). El build de producción **es idéntico al de `main`**. **Control positivo:** `npm run build:experimental` **sí** contiene el chunk `VersionedFolderCard-<hash>.js` y los marcadores, y `check:dist` lo rechaza (salida 1, lista de hallazgos). Sin parámetro de URL ni almacenamiento que lo active: comprobado en ejecución (abajo).
- **F16:** una carpeta formato 2 (la crea el controlador) es rechazada por la tarjeta de P1-03 con `foreign-manifest` sin cambiar nada; una carpeta formato 1 creada por P1-03 lleva en la experimental a `needs-migration` sin escribir hasta confirmar el plan.
- **F17:** ninguna importación estática de la zona experimental fuera de ella; exactamente un `import()` dinámico, en `ExportView.tsx`; `IFCViewer`, `main`, `App` y `PropertiesDock` no la mencionan. **Controles negativos:** cuatro mutaciones (import estático en `PropertiesDock`, un segundo `import()`, el indicador leído de `localStorage`, la expresión en línea sustituida) hacen fallar F17; sin mutación pasa.
- **E2E de la puerta (`folder-gate.mjs`):** desarrollo → la tarjeta experimental sustituye a la de P1-03 (nunca las dos, sin botones, su propio chunk, textos en DE/EN/ES, los cinco formatos de exportación intactos): Chromium (fase `idle`), Firefox y WebKit (`unsupported`), 9 combinaciones en verde. Producción (vista previa del build) → solo la tarjeta de P1-03, **también con parámetros de URL y entradas de `localStorage`/`sessionStorage`**, y nunca se pide un chunk de la tarjeta: 9 combinaciones en verde. **Control negativo:** la compilación experimental comprobada como «producción» falla.
- **Regresión:** `tsc -b` limpio; `npm test` 921 pruebas, 918 pasan, 0 fallan, 3 `todo` históricos; `lint`: las mismas 17 advertencias que `main`, ninguna nueva; `project-folder.mjs` (tarjeta de P1-03) sobre el build de producción: los 6 casos en verde (Chromium DE/EN/ES, sin selector, Firefox, WebKit); el recorrido en inglés y la comparación de bytes del guardado (F02: primer guardado idéntico a `97ccf567…`) sobre el servidor de desarrollo, ver `evidence/p1-04f-2/regression/`.
- **Limitaciones declaradas:** `vite preview` no sirve el `.wasm` de web-ifc desde la ruta que pide la aplicación (conocido desde D37): las pruebas sobre una vista previa lo ignoran de forma explícita (`--preview`) y la regresión de P1-03 usa una copia del build con el `.wasm` correcto; `project-folder.mjs` sobre un build minificado señala el error conocido del proyecto nuevo vacío porque su filtro solo reconoce los nombres sin minificar (preexistente, el bundle es el mismo que el de `main`). No se probó el selector nativo.

## D27 (CERRADA el 2026-11-20): confirmación recibida
Confirmado por la persona responsable en el panel de Cloudflare Pages: comando de compilación `npm run build`, directorio de salida `dist`, sin variables definidas en Production ni en Preview. Lo que sigue es el análisis previo a esa confirmación, conservado como historial.

**Lo que se ha implementado y verificado en la rama:** `npm run build` encadena `check:dist`, de modo que **si el despliegue ejecuta `npm run build`, no puede publicar código experimental** (el comando falla); el producto de ese build es idéntico al de `main`; `build:experimental` es aparte y nunca escribe en `dist/`.
**Lo que no se ha podido ni se ha intentado verificar (no se leyó ni se tocó la configuración de Cloudflare):** el **comando de compilación** y el **directorio de salida** reales del proyecto Cloudflare Pages. Referencias indirectas: la FTD `fix-cloudflare-build-three-types` dice que `npm clean-install` + `npm run build` son los mismos comandos que Cloudflare (2026-11, no es una comprobación actual); y el sitio de producción sirve exactamente el resultado de compilar cada commit de `main` (comprobado al publicar el PR #94).
**Confirmación que hace falta, por escrito, en el panel de Cloudflare Pages (solo lectura) antes de aprobar la fusión:**
1. **Comando de compilación** = `npm run build` (si fuera otro, p. ej. `vite build`, el encadenado **no** protege el despliegue; la defensa quedaría en D25 —la condición en línea, comprobada— y en la ejecución de `check:dist` de la evidencia de cada PR, y habría que decidir si se cambia el comando, lo que haría la persona responsable).
2. **Directorio de salida** = `dist` (el que comprueba `check:dist`).
3. Que la variable **`VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE` no está definida** (ni en Producción ni en Vista previa): con `npm run build` el despliegue **fallaría** en `check:dist`; con otro comando publicaría código experimental.
D27 **no se da por cerrada** hasta esa confirmación (criterio de cierre del plan, §6 y §7.4-7). No hay ningún otro bloqueo real.

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04f-2/` (`README.md`, `builds/`, `e2e/`, `regression/`, `negative-controls.txt`).

## Next step
Entregada (merge `788eda9`). Siguiente: P1-04f-3 (tarjeta y guardado de versiones), que sigue sin empezar.
