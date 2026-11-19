# Sesión manual de P1-04e — procedimiento común

Plan de referencia: `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04e_Plan_Vinculo_Migracion_v0.1.md` (v0.2), §10. Estado de ejecución: **PENDIENTE** (ver [README.md](README.md)).

## Reglas
- **Solo datos sintéticos.** Carpetas nuevas y desechables, un proyecto sintético (el del arnés). **Nunca** un proyecto, un IFC o una carpeta de clientes.
- **Navegadores:** Chrome y Edge actuales en Windows, perfil real, con reinicio **completo** del navegador entre pasos donde se indique (cerrar todas las ventanas y comprobar en el Administrador de tareas que no queda ningún proceso del navegador; desactivar «continuar ejecutando aplicaciones en segundo plano»).
- **No se toca nada de UniFC:** la sesión usa el arnés de desarrollo, que solo sirve el servidor de desarrollo. No hay ninguna interfaz de producto.
- **No se ejecuta M12** (apagado brusco).
- Anota lo que **observas**, no lo que se espera. Si algo no se puede hacer, deja el paso `NO EJECUTABLE` con el motivo.

## Preparación (una vez por navegador)
1. En el repositorio, sobre la rama del PR de P1-04e-3: `npm install` (si hace falta) y `npm run dev`. Anota el puerto (p. ej. `http://localhost:5173`).
2. Abre `http://localhost:<puerto>/harness/p1-04e.html`. La página tiene un aviso amarillo y controles de prueba; si no carga, no sigas (el arnés solo existe en desarrollo).
3. Crea las carpetas sintéticas (Explorador o PowerShell), por ejemplo:
   ```powershell
   $base = 'C:\unifc-manual'
   'A','B','legacy','legacy2','A-copy' | ForEach-Object { New-Item -ItemType Directory -Force "$base\$_" }
   New-Item -ItemType Directory -Force "$env:OneDrive\unifc-manual-sync"   # solo para M11
   ```
4. Anota en la plantilla: navegador y versión (`chrome://version` o `edge://version`), versión de Windows (`winver`), fecha, tu nombre.
5. Proyecto sintético: el del campo «Project» del arnés (`0HarnessSyntheticPr01`) y el otro (`3HarnessSyntheticPr02`). No los cambies salvo que el paso lo diga.

## Cómo usar el arnés
| Botón | Qué hace |
|---|---|
| Open (after reload or restart) | Lee el registro de IndexedDB y **solo consulta** el permiso (nunca abre un diálogo) |
| Choose folder (real picker) | Abre el selector real y prepara `unifc/` |
| Reconnect | Pide el permiso **dentro del clic** (es lo primero que hace) |
| Confirm adoption / Confirm advance | Las confirmaciones explícitas |
| Prepare a legacy FORMAT 1 folder | El flujo de P1-03 (manifiesto formato 1) en una carpeta que elijas |
| Preview migration / Confirm migration | Plan con vista previa y confirmación con el id del plan mostrado |
| Save a synthetic version / Save the SAME bytes | Guarda una versión sintética / el mismo contenido (espera `unchanged`) |
| Recover (chain) / (head) | Diagnóstico completo / observación de HEAD |
| Forget the active binding | Borra el registro de este navegador (no toca la carpeta) |
| Apply delay | Pausa cada escritura N ms y lo anota en el registro: es el momento de interrumpir (M7) |

El panel **Controller state** muestra el estado (`phase`), el plan y la confirmación; **Registry** muestra el registro de IndexedDB; **Log** muestra cada acción y su resultado.

## Cómo registrar la evidencia
Por cada paso, en `02-DOCS/wiki/sdd/evidence/p1-04e/manual/<chrome|edge>/`:
- una **captura** de la página del arnés con el estado final (`M<n>.png`),
- el **texto del registro** copiado a `M<n>.txt`,
- si el paso toca archivos, la lista de la carpeta antes y después (`Get-ChildItem -Recurse <carpeta> | Select FullName,Length,LastWriteTime`) en `M<n>-files.txt`,
- para M6, los hashes (`Get-FileHash`) del manifiesto original y de `unifc.json.v1`.
Rellena la tabla de la plantilla con el resultado **observado** y enlaza los archivos.

## Hallazgos
- **Bloqueante:** el sistema escribe sin permiso, declara éxito sin verificar, pierde un respaldo, vincula una carpeta en silencio, cambia un identificador, muestra «working» de un proyecto en otro, o el comportamiento real contradice el plan (p. ej. el permiso no vuelve como se supone). **El PR no se fusiona con ninguno abierto.**
- **No bloqueante:** texto confuso, un estado poco claro, una limitación del navegador que el plan ya documenta.
Cada hallazgo lleva: paso, navegador, qué pasó, evidencia, severidad y qué se hizo.
