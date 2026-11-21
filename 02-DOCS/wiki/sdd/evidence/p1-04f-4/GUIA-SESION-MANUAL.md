# UniFC P1-04f-4 — Guía de la sesión manual (M-F1 … M-F9)

**Para quién:** una persona sin conocimientos de programación. Todo lo que hay que escribir está en cuadros de texto para copiar y pegar.
**Qué se prueba:** la tarjeta «Carpeta del proyecto con versiones (experimental)» con el **selector de carpetas real** de Chrome y Edge, que ningún script puede manejar (plan D30, §7.3).
**Duración estimada:** 90–120 minutos con todas las pruebas.
**Regla de oro:** si un paso no se hace, se anota **NO EJECUTADO**. Nunca se marca PASS por suposición.

> Esta tarjeta **solo existe en la versión de pruebas**. La versión publicada de UniFC no la tiene y no se toca nada de ella en esta sesión.

---

## 0. Antes de empezar

### 0.1 Qué necesita
- Windows con **Google Chrome** y **Microsoft Edge** (ambos actualizados).
- El proyecto UniFC en su ordenador y **Node.js** ya instalado (si `npm run dev` ya le funciona alguna vez, está listo).
- Unos 200 MB libres en disco.

### 0.2 Cómo evitar tocar carpetas o proyectos reales
- Use **solo** la carpeta de pruebas `C:\UniFC-prueba` que se crea abajo. **No** elija nunca una carpeta de un proyecto real, ni `Escritorio`, ni `Documentos`, ni `Descargas` (Chrome las rechaza, y no queremos mezclar nada).
- Use **solo** el archivo IFC desechable que se crea en 0.4 (un proyecto nuevo llamado `PRUEBA-DESECHABLE`). **No** abra ningún IFC real.
- Si algo parece raro, **cierre el navegador** y borre `C:\UniFC-prueba`: no pasa nada con la versión publicada.

### 0.3 Crear la carpeta de pruebas
Abra **PowerShell** (menú Inicio → escriba «PowerShell» → Enter) y pegue:

```powershell
New-Item -ItemType Directory -Force C:\UniFC-prueba\carpeta-A, C:\UniFC-prueba\evidencias | Out-Null
Get-ChildItem C:\UniFC-prueba
```

Debe ver `carpeta-A` y `evidencias`. Las carpetas `carpeta-B`, `carpeta-F1` y las demás se crean en cada prueba cuando se piden.

### 0.4 Arrancar la versión de pruebas
En PowerShell, vaya a la carpeta del proyecto UniFC y arranque (cambie la ruta por la suya):

```powershell
cd RUTA\DEL\PROYECTO\unifc
npm run dev
```

Aparecerá una línea parecida a `Local: http://localhost:5173/`. **Deje esa ventana abierta** durante toda la sesión. Para terminar al final: en esa ventana pulse `Ctrl + C`.

> Si el puerto fuera otro (por ejemplo 5174), use ese número en lugar de 5173 en todo el documento.

### 0.5 Crear el archivo IFC desechable
1. Abra **Chrome** y vaya a `http://localhost:5173`.
2. Pulse la tarjeta de **proyecto nuevo** y rellene solo el nombre: `PRUEBA-DESECHABLE`.
3. Pulse «Siguiente»/«Omitir» hasta el resumen y termine el asistente.
4. En el editor, abra la sección **Exportar** (icono del lateral). Verá la tarjeta **«Carpeta del proyecto con versiones (experimental)»**.
5. Pulse el botón **«Guardar IFC»** y guárdelo como `C:\UniFC-prueba\PRUEBA-DESECHABLE.ifc`.

Este archivo se usa en las pruebas que piden «abrir de nuevo el proyecto»: en la pantalla de inicio de UniFC, abra ese archivo.

### 0.6 Cómo se anota cada prueba
Use el archivo **`RESULTADOS-SESION-MANUAL.md`** (misma carpeta). Para cada prueba anote:

| Resultado | Cuándo |
|---|---|
| **PASS** | Se hizo todo y pasó exactamente lo esperado |
| **FAIL** | Se hizo y pasó algo distinto de lo esperado (describa qué) |
| **PARCIAL** | Se hizo una parte y la otra no se pudo (diga cuál) |
| **NO EJECUTADO** | No se hizo (diga el motivo) |

### 0.7 Cómo recoger evidencias sin datos personales
- Haga capturas **solo de la ventana del navegador** (`Windows + Mayús + S` → «Ventana»), nunca de pantalla completa: se vería su nombre de usuario en la barra de tareas o en rutas.
- Guárdelas en `C:\UniFC-prueba\evidencias` con el nombre de la prueba: `M-F1-chrome-1.png`.
- La barra de direcciones debe mostrar solo `localhost`. Si aparece su nombre en alguna ruta (por ejemplo en el selector), recorte la imagen o no la haga.
- Para anotar lo que hay en el disco, use el **comando de comprobación** de abajo y copie el **resultado**, no capturas del Explorador de archivos.
- No anote nombres de personas, correos, nombres de empresas ni rutas de su perfil de Windows. Use siempre `C:\UniFC-prueba\…`.
- Anote la versión del navegador: Chrome → `chrome://version`, Edge → `edge://version` (solo el número, p. ej. `130.0.xxxx`).

### 0.8 Comando de comprobación del disco (se usa en casi todas las pruebas)
Cambie `carpeta-A` por la carpeta que se pida en cada prueba:

```powershell
$p = 'C:\UniFC-prueba\carpeta-A\unifc'
"Manifiesto:"; Get-Content "$p\unifc.json"
"Versiones publicadas (HEAD):"; Get-ChildItem $p -Filter 'HEAD.*.json' | ForEach-Object { "$($_.Name): " + (Get-Content $_.FullName -Raw) }
"Commits (uno por versión):"; (Get-ChildItem "$p\commits" -Directory -ErrorAction SilentlyContinue).Name
"Cada versión es un IFC (debe empezar por ISO-10303-21):"
Get-ChildItem "$p\blobs" -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name): " + (Get-Content $_.FullName -TotalCount 1) }
```

**Cómo leerlo:** dentro de `unifc\` verá `unifc.json` (formato 2), `HEAD.a.json`/`HEAD.b.json` (la versión vigente), la carpeta `commits` (una subcarpeta por versión: `0000000001-…`, `0000000002-…`) y `blobs` (los IFC). El número de subcarpetas de `commits` es el número de versiones guardadas. **Las versiones guardadas nunca se modifican ni se borran.**

---

## Pruebas

En todas: abra el editor con el proyecto `PRUEBA-DESECHABLE`, sección **Exportar**. La tarjeta muestra un mensaje de estado, botones y, debajo, notas.

### M-F1 — Selector real de carpeta en **Chrome** y primera versión
*Cubre: F03, F07 (parte real), F12.*

1. En **Chrome** (`http://localhost:5173`), abra `PRUEBA-DESECHABLE.ifc` (pantalla de inicio) y vaya a **Exportar**.
2. Debe ver el mensaje «Elija la carpeta de este proyecto para guardar en ella versiones del archivo IFC.» y el botón **«Elegir carpeta»**. **No** debe haber botón «Guardar versión» todavía.
3. Pulse **«Elegir carpeta»**. Se abre el **selector de Windows**. Elija `C:\UniFC-prueba\carpeta-A` y pulse «Seleccionar carpeta».
4. Chrome pregunta si permite **ver y editar archivos**: pulse **«Editar archivos»** (o «Permitir»).
5. **Esperado:** la tarjeta dice «Carpeta vinculada: unifc.» y aparece **«Guardar versión»**; indica «Versión pendiente…».
6. Pulse **«Guardar versión»**. **Esperado:** aviso de versión guardada (generación 1) y el botón queda **desactivado** (no hay nada nuevo).
7. En PowerShell ejecute el comando de **0.8** con `carpeta-A`. **Esperado:** `unifc.json` en formato 2; **1** subcarpeta en `commits`; un IFC que empieza por `ISO-10303-21`.
8. Vaya a la sección **Información de Proyecto**, cambie el **Número de proyecto** (por ejemplo `P-001`), vuelva a **Exportar**: debe decir «Versión pendiente» y «Guardar versión» activo. Guárdela: **2** subcarpetas en `commits`, y la primera sigue igual.
9. Pulse **«Guardar IFC»** (el guardado de siempre): debe seguir funcionando igual.

PASS si todo coincide. Anote la versión de Chrome. Captura sugerida: la tarjeta tras el paso 6.

### M-F2 — Selector real de carpeta en **Edge**
*Cubre: F03, F12.* Igual que M-F1, pero en **Microsoft Edge** y con otra carpeta:

```powershell
New-Item -ItemType Directory -Force C:\UniFC-prueba\carpeta-F2 | Out-Null
```

Elija `C:\UniFC-prueba\carpeta-F2`. En el paso 7 use `carpeta-F2`. Anote la versión de Edge.

### M-F3 — Reiniciar el navegador: permiso y «Reconectar» con gesto real
*Cubre: F07, F21 (c). Navegador: Chrome (repítala en Edge si hay tiempo).*

1. Con la carpeta de M-F1 vinculada y 2 versiones guardadas, **cierre Chrome por completo** (todas las ventanas).
2. Abra Chrome de nuevo, vaya a `http://localhost:5173`, abra `PRUEBA-DESECHABLE.ifc` y entre en **Exportar**.
3. **Esperado:** la tarjeta **recupera sola el vínculo** al entrar en **Exportar**, sin que usted pulse nada: **nunca** debe volver a mostrar «Elegir carpeta» como si el proyecto no tuviera carpeta (eso fue el fallo I-1, ya corregido; si lo ve, es **FAIL**). **No** abre el selector ni pide permiso sola. Puede mostrar «El navegador vuelve a pedir permiso para la carpeta.» con un botón **«Reconectar»**, o estar ya conectada («Carpeta vinculada» y la última versión verificada) si Chrome conservó el permiso. Anote cuál de las dos pasó. **Tercera posibilidad (I-2):** si pasados unos 8 segundos la tarjeta dice que «la consulta de permisos del navegador no responde», anótelo (es un resultado válido de esta prueba, no un fallo de la tarjeta: el navegador no contestó), haga una captura y pulse **«Reconectar»** (con el permiso habitual del navegador); si no funciona, **«Elegir otra carpeta»**. En ese estado no se puede guardar nada. Anote qué botón usó y cómo terminó.
4. Si hay **«Reconectar»**, púlselo. **Esperado:** Chrome pregunta; elija «Permitir en cada visita» o «Editar archivos»; la tarjeta pasa a «Carpeta vinculada».
5. **Esperado (importante):** la tarjeta indica que hay una versión «que este navegador no ha visto» solo si la hay; si pide **«Confirmar y continuar»**, anótelo (no es un fallo: es la seguridad pedida por el diseño).
6. Compruebe con **0.8** que no se creó ninguna versión nueva por reconectar.

### M-F4 — Revocación real del permiso
*Cubre: F07. Navegador: Chrome.*

1. Con la carpeta conectada, haga clic en el **candado** (a la izquierda de la dirección) → **Configuración del sitio** → en «Editar archivos» (o «Archivos») elija **Bloquear/Restablecer**.
2. Vuelva a la pestaña. **Atención, limitación conocida de Chrome:** puede que Chrome diga que sigue concedido hasta recargar; la tarjeta lo explica en la nota de abajo («Chrome y Edge pueden seguir indicando…»). **Esto no es un fallo.**
3. **Recargue** la página (F5), abra otra vez `PRUEBA-DESECHABLE.ifc` y entre en **Exportar**. Pulse **«Guardar versión»** si está disponible, o **«Reconectar»** si lo pide.
4. **Esperado:** nunca aparece «guardada» sin que se haya escrito; con el permiso denegado, aparece un aviso de permiso y las opciones **«Elegir otra carpeta»** / **«Reconectar»**. Tras denegar, la tarjeta **no vuelve a preguntar sola**.
5. Con **0.8** compruebe que **no** hay versión nueva creada durante el rechazo.
6. Al terminar, devuelva el permiso: candado → «Permitir».

### M-F5 — Carpeta sincronizada (OneDrive) — *solo si hay un entorno seguro*
*Cubre: F12 (disco sincronizado). Si no hay OneDrive o no quiere usarlo, anote **NO EJECUTADO** con el motivo.*

1. Cree una carpeta **de pruebas** dentro de OneDrive que no contenga nada real, por ejemplo `OneDrive\UniFC-prueba-sync` (si la carpeta de OneDrive está en su perfil, no copie la ruta completa en las evidencias).
2. Repita M-F1 (pasos 3 a 7) eligiendo esa carpeta.
3. **Esperado:** se guardan versiones sin avisos de error; durante unos segundos OneDrive muestra el estado «Sincronizando». No debe aparecer ningún mensaje de «carpeta bloqueada» ni «guardado interrumpido».
4. Cuando OneDrive termine, compruebe con **0.8** (cambiando la ruta) que las versiones siguen ahí.
5. Al terminar, **borre** esa carpeta de pruebas de OneDrive.

### M-F6 — Cerrar la pestaña **a mitad** de un guardado (una comprobación real, no una estadística)
*Cubre: F18, F20. Navegador: Chrome.*
Los casos de interrupción (con los datos aún en la pestaña, y con la pestaña ya cerrada) **ya están probados de forma determinista** en los escenarios automáticos S06, S07, S07b y S08. Aquí **solo** se comprueba que un cierre **real** de Chrome no deja un estado falso. **No hace falta repetirlo muchas veces:** un guardado real dura menos de un segundo y es muy difícil acertar a mitad; con **un intento honesto** (o dos o tres si le resulta fácil) basta. Si no consigue interrumpirlo, anote **PARCIAL** («no se logró cortar a mitad»), no FAIL.

1. Cree `C:\UniFC-prueba\carpeta-F6` y vincúlela (como en M-F1, pasos 1–5).
2. Pulse **«Guardar versión»** e **inmediatamente** cierre la pestaña con la **X de la pestaña** (o `Ctrl + W`).
3. Abra de nuevo `http://localhost:5173`, abra `PRUEBA-DESECHABLE.ifc`, entre en **Exportar** (si pide **«Reconectar»**, púlselo).
4. Mire el disco con el comando de **0.8** y la tarjeta. **Esperado (cualquiera de estos tres casos es correcto; lo incorrecto es el cuarto):**
   - **a)** No hay versión nueva en `commits` y la tarjeta **no** dice que esté guardada (el cierre llegó antes de escribir nada).
   - **b)** Sí hay versión nueva y la tarjeta pide **«Confirmar y continuar»** o avisa de «posible guardado interrumpido»; **no** dice que lo que hay en el editor esté guardado.
   - **c)** Hay una subcarpeta en `commits` **sin** que `HEAD` la apunte (un guardado a medias). **Es un estado reconocido y documentado:** como la pestaña se cerró, los datos exactos ya no existen, así que la versión experimental **no** puede terminarlo ni lo reconstruye. Un «Guardar versión» nuevo debe **fallar o ser rechazado sin escribir nada** y la tarjeta **no** debe decir que está guardado. **No borre ni edite nada a mano** y anote que ocurrió (límite L1 de la evidencia de H1).
   - **d) ✗ Incorrecto:** la tarjeta afirma «guardado como versión» pero el disco no tiene esa versión publicada (o al revés).
5. Anote qué caso (a, b, c o d) ocurrió.

> **Qué hace la versión experimental cuando la interrupción ocurre SIN cerrar la pestaña** (los datos siguen en memoria): tras recuperar el acceso, «Comprobar si se guardó» muestra «Se encontró un guardado a medias de este navegador…» y un botón **«Terminar el guardado interrumpido con los mismos datos»**, que publica **el mismo** commit (sin componer nada nuevo). Eso está probado de forma automática y no se repite a mano.

### M-F7 — Adopción de una carpeta real (copia física)
*Cubre: F08, F19. Navegador: Chrome.*

1. Con `carpeta-A` vinculada y versiones guardadas (M-F1), copie la carpeta entera:

```powershell
Copy-Item C:\UniFC-prueba\carpeta-A C:\UniFC-prueba\carpeta-B -Recurse
```

2. En la tarjeta pulse **«Elegir otra carpeta»** y elija `C:\UniFC-prueba\carpeta-B`.
3. **Esperado:** la tarjeta dice «Esta carpeta pertenece a este proyecto pero este navegador aún no la ha vinculado…» con **«Adoptar esta carpeta»**. **No** hay «Guardar versión». Compruebe con **0.8** (`carpeta-B`) que **no cambió nada** en el disco.
4. Pulse **«Adoptar esta carpeta»**. **Esperado:** pasa a un estado que pide **«Confirmar y continuar»** (la versión de esa copia no la ha visto este navegador). Púlselo.
5. **Esperado:** «Versión pendiente» aunque no haya cambiado el editor (no se hereda lo guardado en A). Guarde una versión: **`carpeta-B` tiene una versión más que `carpeta-A`**, y `carpeta-A` **no cambió**.

### M-F8 — Migración de una carpeta real de formato 1
*Cubre: F08, F16. Navegador: Chrome.* Una carpeta de formato 1 es la que crea la tarjeta **de producción** (P1-03). Para obtener una, use la versión de producción local:

1. En PowerShell (cierre antes `npm run dev` con `Ctrl + C`, o use otra ventana):

```powershell
cd RUTA\DEL\PROYECTO\unifc
npm run build
npm run preview
```

   Verá `http://localhost:4173/`. (Nota: esa versión **no** tiene la tarjeta experimental: eso es lo correcto.)
2. Abra `http://localhost:4173`, abra `PRUEBA-DESECHABLE.ifc`, sección **Exportar**; la tarjeta de siempre («carpeta del proyecto») permite elegir carpeta. Elija `C:\UniFC-prueba\carpeta-M` (créela antes: `New-Item -ItemType Directory C:\UniFC-prueba\carpeta-M`). Eso crea `unifc\unifc.json` en **formato 1**.
3. Compruebe: `Get-Content C:\UniFC-prueba\carpeta-M\unifc\unifc.json` debe mostrar `"format": 1`.
4. Cierre la versión de producción (`Ctrl + C`) y vuelva a arrancar `npm run dev`. Abra `http://localhost:5173`, el proyecto, **Exportar**, **«Elegir carpeta»** → `carpeta-M`.
5. **Esperado:** «Esta carpeta tiene un formato anterior. Revise primero el plan de migración: no se escribe nada antes de confirmarlo.» y **«Ver plan de migración»**. Compruebe que `unifc.json` sigue en formato 1 (no se escribió nada).
6. Pulse **«Ver plan de migración»**: debe mostrar un identificador y la lista de escrituras. Pulse **«Confirmar migración»**.
7. **Esperado:** aviso de migración hecha; `unifc.json` pasa a **formato 2**; se puede **guardar una versión**.

### M-F9 — Idiomas leídos por una persona e IndexedDB bloqueado
*Cubre: F13, F21. Navegador: Chrome.*

**Parte A — Los tres idiomas (lectura humana).** Con la carpeta de M-F1 conectada:
1. Cambie el idioma de UniFC a **Deutsch**, **English** y **Español** (selector de idioma de la aplicación).
2. En cada idioma lea la tarjeta: título, mensaje de estado, botones y notas. **Esperado:** todo en el idioma elegido, **sin claves técnicas** (como `folderStore.…`), sin texto cortado y sin mezclas. Anote cualquier frase confusa o con faltas, aunque el resto vaya bien.

**Parte B — Almacenamiento bloqueado.**
1. En Chrome vaya a `chrome://settings/content/siteData` y elija **«No permitir que los sitios guarden datos»** (o la opción «Bloquear cookies de terceros y datos» más estricta que vea). *Apunte qué opción tenía antes para devolverla.*
2. Cargue `http://localhost:5173`, abra `PRUEBA-DESECHABLE.ifc`, **Exportar**.
3. **Esperado:** la tarjeta dice «Este navegador no permite conservar el vínculo de la carpeta (modo privado o almacenamiento bloqueado). El guardado en la carpeta experimental está desactivado. Use Guardar IFC.» y **no hay botones** de carpeta. **«Guardar IFC»** sigue funcionando.
4. **Devuelva la opción original** del paso 1 y recargue: la tarjeta vuelve a ofrecer «Elegir carpeta».

---

## Al terminar
1. Pare el servidor (`Ctrl + C`).
2. Complete `RESULTADOS-SESION-MANUAL.md` (cada fila: PASS / FAIL / PARCIAL / NO EJECUTADO, con observaciones).
3. Copie los resultados de PowerShell y las capturas de `C:\UniFC-prueba\evidencias` a quien revise (sin rutas de perfil ni nombres).
4. **Borre `C:\UniFC-prueba`** si ya no la necesita.

**No se da P1-04f-4 por validada hasta que esta sesión esté completa** y cada fila tenga un resultado honesto (D30).
