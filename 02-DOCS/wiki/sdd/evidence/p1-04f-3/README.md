# P1-04f-3 — Tarjeta y guardado de versiones: evidencias

Rama `feat/p1-04f-3-versioned-save`, desde `main` @ `98a2ecd`. FTD: `02-DOCS/wiki/ftd/p1-04f-3-tarjeta-y-guardado-de-versiones.md`. Plan: `UniFC_P1-04f_Plan_Interfaz_v0.1.md` (v0.3). **No cambia «Guardar IFC», `folderBinding.ts`, `migration.ts`, el almacén ni los escritores; la tarjeta solo existe en desarrollo/compilación de pruebas.**

## Qué prueba cada cosa

| Prueba | Nivel | Estado |
|---|---|---|
| F03 (los bytes guardados son los del editor; hash de la carpeta = hash del snapshot; una composición por clic) · F04 (valores actuales al clic; lo editado durante la escritura no queda guardado) · F05 (botón deshabilitado sin cambios; `unchanged` con mismos bytes; reintento tras `unknown` no duplica) · F06 (hash retrasado + cambio de proyecto / sesión / vínculo: no se llama a `binding.save()`, nada llega a la carpeta, bytes liberados; `stale` no pinta ni mueve) · F07 (Reconectar con gesto sin `await`; `denied` no se repite solo; permiso revocado → `denied` sin escribir) · F08 (migración con el identificador mostrado; adopción explícita; sin confirmar no se escribe) · F09 (`advanced-by-other`: confirmación ligada al commit y anulada si HEAD cambia) · F10 (tabla §5.2: ningún no-éxito pinta éxito; `unknown`; `registry-not-updated`) · F11 (origen > 50 MiB rechazado ANTES de componer: ni `compose()` ni `save()`; snapshot > 50 MiB con origen permitido rechazado después; sin GlobalId, archivo enorme) · F19 (línea base: cuatro condiciones, A→B→A, HEAD movido) · F20 (protocolo de intentos, `judgeAttempt` con informes incompletos, HEAD propio posterior a `lastSeen`) · F21 (a, b, c: registro no duradero) · F22 (remontaje, otra sesión; un resultado asíncrono de la sesión A no toca la entrada de la sesión B del mismo proyecto) · F23 (`projectId` solo de `versionSource`) | I (controlador **real** sobre carpeta simulada), `src/projectFolder/experimental/versions.test.ts` | Realizadas, 34 pruebas en verde (con `gate.test.ts`) |
| F13 | U | Realizada: cada fase de §5.3, cada fila de §5.2 y cada botón tienen texto en DE/EN/ES (`versions.test.ts`, `gate.test.ts`); el recorrido E2E del flujo se ejecuta en los tres idiomas |
| Flujo «vincular carpeta → editar → guardar versión → comprobar», navegador real (Chromium, OPFS como carpeta, selector simulado): `e2e/versioned-save-dev.txt` | E | Realizada, en/de/es: vincula, 1.ª versión (generación 1), edita, 2.ª versión (generación 2), la 1.ª intacta y sin la edición, «Descargar IFC» sin cambios |
| `e2e/folder-gate-dev-experimental.txt` | E | Realizada: tarjeta experimental en dev, Chromium (idle, con «Elegir carpeta») y Firefox/WebKit (unsupported, sin botones) × DE/EN/ES |
| `e2e/folder-gate-production.txt` | E | Realizada: producción (vista previa del build) solo muestra la tarjeta de P1-03, también con parámetros de URL y `localStorage`, y nunca pide un chunk de la tarjeta |
| F02 / F14 (`regression/save-bytes.txt`, `compare-successive-f02.*`, `f02/manifest.json`) | E | Realizada: el primer guardado tradicional es idéntico a la referencia (`97ccf567…`); los guardados posteriores conservan todos los grupos. Se ejecutó con `--realistic-handles`, como en f-1b (sin esa opción el escenario pide manejadores no conformes y falla también sobre `main`) |
| `builds/` | script | Producción: `npm run build` (encadena `check:dist`) limpio, ninguna cadena de la tarjeta en `dist`. Experimental: `build:experimental` contiene `VersionedFolderCard-<hash>.js` y `check:dist` lo rechaza (salida 1) |
| `regression/tsc.txt`, `lint.txt`, `test.txt` | — | `tsc -b` limpio; lint: las 17 advertencias de `main`, ninguna nueva; `npm test` 950 pruebas, 947 pasan, 0 fallan, 3 `todo` históricos |
| Control negativo de F17 | U | Un `import` estático de la zona experimental en `PropertiesDock.tsx` hace fallar `noIntegration.test.ts` (3 fallos); sin la mutación pasa |

## Parcial o pendiente (f-4)
- **Selector nativo real de Chrome/Edge, permiso tras reiniciar, revocación real, carpeta sincronizada, cierre de pestaña a mitad de guardado (F18), IndexedDB bloqueado en ventana privada real (M-F1…M-F9):** no realizados; f-4. Todo lo anterior usa carpetas simuladas o OPFS.
- **F12 completo y E2E `versioned-folder.mjs`** (migración, adopción, `advanced-by-other`, `unknown` en el navegador): f-4. En f-3 esos casos están a nivel de integración con el controlador real.
- **F21 (b)/(c) en el navegador** (fallo inyectado de IndexedDB a mitad de `save`; recarga): solo a nivel de integración.
- **F13 por una persona** (lectura de los tres idiomas): pendiente.
- No se midió rendimiento ni se probaron archivos de 50/100/200 MiB.
