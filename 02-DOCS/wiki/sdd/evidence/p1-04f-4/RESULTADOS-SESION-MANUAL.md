# UniFC P1-04f-4 — Resultados de la sesión manual (D30)

**Estado: la sesión manual está EN CURSO (D30 pendiente).** Las filas solo se cambian cuando la persona que las ejecuta anota el resultado real; las que figuran como PASS/FAIL abajo son las que esa persona ha comunicado, no resultados de pruebas automáticas. Ninguna fila se rellena a partir de las pruebas automáticas: estas usan carpetas simuladas y no ejercitan el selector real, el permiso real ni el sistema de archivos real.

Guía de pasos: `GUIA-SESION-MANUAL.md` (misma carpeta).

> **Actualización posterior:** el texto de arriba y las tablas «Resultados», «Incidencias» y «Resumen» son la **cronología original** y se conservan sin cambios (reflejan el estado a mitad de la sesión). El estado final de M-F1…M-F9 y la evaluación de D30 están en la sección **«Actualización posterior — cierre de la sesión manual»** al final de este documento.

## Datos de la sesión (a completar por quien la ejecute; sin nombres ni rutas personales)

| Dato | Valor |
|---|---|
| Fecha | — |
| Windows (versión) | — |
| Chrome (`chrome://version`, solo el número) | — |
| Edge (`edge://version`, solo el número) | — |
| Rama / SHA probado | — |
| ¿Hay entorno seguro con carpeta sincronizada (OneDrive)? | — |

## Resultados

Valores permitidos: **PASS** · **FAIL** · **PARCIAL** · **NO EJECUTADO**.

| ID | Qué se prueba | F | Navegador | Resultado | Observaciones (qué pasó, qué faltó) | Evidencia (nombre de captura / salida de 0.8) |
|---|---|---|---|---|---|---|
| M-F1 | Selector nativo de carpeta + primera y segunda versión + «Guardar IFC» sin cambios | F03 F07 F12 | Chrome | PASS | Comunicado por la persona que ejecuta la sesión (sobre el SHA `556d96f`) | — |
| M-F2 | Selector nativo de carpeta + versión | F03 F12 | Edge | PASS | Comunicado por la persona que ejecuta la sesión (sobre el SHA `556d96f`) | — |
| M-F3 | Reiniciar el navegador: permiso y «Reconectar» con gesto real | F07 F21c | Chrome (y Edge opcional) | **FAIL** (1.ª ejecución, SHA `556d96f`); **a repetir** con la corrección | Tras guardar 2 versiones y cerrar Chrome del todo, al volver a abrir el mismo proyecto la tarjeta mostraba `idle` («Ordner wählen») en lugar de recuperar el vínculo (`connected` o `needs-permission`). Causa y corrección: incidencia I-1 | — |
| M-F4 | Revocación real del permiso (con la limitación de recarga de Chrome) | F07 | Chrome | NO EJECUTADO | | |
| M-F5 | Carpeta sincronizada (OneDrive), solo si hay entorno seguro | F12 | Chrome | NO EJECUTADO | | |
| M-F6 | Cierre real de la pestaña a mitad de un guardado (caso a / b / c / d de la guía; un intento basta) | F18 F20 | Chrome | NO EJECUTADO | | |
| M-F7 | Adopción de una copia física de la carpeta | F08 F19 | Chrome | NO EJECUTADO | | |
| M-F8 | Migración de una carpeta real de formato 1 | F08 F16 | Chrome | NO EJECUTADO | | |
| M-F9 | Tres idiomas leídos por una persona (A) e IndexedDB/almacenamiento bloqueado (B) | F13 F21 | Chrome | NO EJECUTADO | | |

## Incidencias encontradas durante la sesión

| # | Prueba | Descripción | Gravedad (bloquea / molesta / texto) |
|---|---|---|---|
| I-1 | M-F3 | La tarjeta no recuperaba el vínculo registrado al reabrir un proyecto (nada llamaba a `binding.open()` al montar). Corregido en el PR #98 (ver `README.md`, «Incidencia I-1»); **pendiente de repetir M-F3 en Chrome** | bloquea |
| I-2 | M-F3 (repetición, SHA `dc99c86`) | En Chrome real, tras reabrir el proyecto, la tarjeta quedaba en `working` sin fin: el diagnóstico (3 comprobaciones manuales) localizó el bloqueo en `dir.queryPermission({mode:'readwrite'})` sobre el handle persistido, que **no responde** (ni recién abierto Chrome, ni tras clic y foco, ni con DevTools cerrado). **La causa interna de Chrome es desconocida y no se afirma.** Corregido solo en la zona experimental con una salida segura (ver `README.md`, «Incidencia I-2»); **pendiente de repetir M-F3 en Chrome real** | bloquea |
| I-2c | M-F3 (repetición, SHA `99bdc71`) | En Chrome real, `queryPermission` y `requestPermission` del handle persistido siguen sin responder (aviso de I-2 correcto) y, al elegir de nuevo `carpeta-A`, `isSameEntry` (handle registrado vs. seleccionado) tampoco responde: la tarjeta quedaba en `working` sin botones. Corregido con un plazo para la comparación: «identidad no comprobable» exige decisión humana, no hereda la línea base y verifica antes de guardar (ver `README.md`, «Incidencia I-2c»). **Causa interna de Chrome desconocida. Pendiente de repetir M-F3 en Chrome real** | bloquea |

## Resumen

- PASS: 2 · FAIL: 1 (M-F3, corregido, a repetir) · PARCIAL: 0 · NO EJECUTADO: 6
- **P1-04f-4 NO está validada** mientras haya filas en NO EJECUTADO que el plan exija (D30), o filas en FAIL sin resolver.
- Cada FAIL o PARCIAL debe describirse con el paso exacto y lo que se vio, sin datos personales.

---

## Actualización posterior — cierre de la sesión manual

Esta sección se añade después de la cronología anterior y **no la sustituye**. Todo lo que figura como PASS o PARCIAL lo ha comunicado la persona que ejecutó la sesión en Windows con Chrome y Edge reales; ninguna fila procede de las pruebas automáticas. Lo que viene de simulaciones automáticas se indica aparte (apartado «Simulado frente a manual»).

### Datos de la sesión (lo que consta)

| Dato | Valor |
|---|---|
| Fecha(s) de ejecución | no registrado |
| Windows (versión) | no registrado |
| Chrome (versión) | no registrado |
| Edge (versión) | no registrado |
| Entorno con carpeta sincronizada (OneDrive) | sí (usado en M-F5) |
| SHA probado | **no hay un único SHA**: la sesión se hizo de forma progresiva sobre varios commits (ver «SHA por tramo») |

### SHA por tramo (solo los que constan)

| Tramo | SHA | Origen del dato |
|---|---|---|
| M-F1 y M-F2 | `556d96f` | cronología original (comunicado en la sesión) |
| M-F3, 1.ª repetición | `dc99c86` | incidencia I-2 |
| M-F3, 2.ª repetición | `99bdc71` | incidencia I-2c |
| Corrección de «Elegir otra carpeta» en `advanced-by-other` (I-3) | `d54c512` | commit del PR #98 |
| Corrección de `localStorage` (I-4) y M-F9 B tras ella | `13afb64` | commit del PR #98 |
| M-F4, M-F5, M-F6, M-F7, M-F8 | no registrado | no consta el SHA exacto de cada ejecución |

### Resultados finales por prueba

| ID | Navegador | Resultado | Qué consta (manual real) | Evidencia |
|---|---|---|---|---|
| M-F1 | Chrome | **PASS** | Selector nativo, generaciones 1 y 2, blobs IFC físicos y guardado tradicional. | no registrado |
| M-F2 | Edge | **PASS** | Selector nativo y generación 1. | no registrado |
| M-F3 | Chrome | **PARCIAL** | La recuperación automática del vínculo quedó corregida (I-1), pero en Chrome real las consultas y peticiones de permiso del handle persistido **se bloquearon** (I-2, I-2c; causa interna de Chrome desconocida, no se afirma). La interfaz mostró el aviso seguro. La recuperación alternativa por selector, adopción y confirmación permitió continuar hasta la generación 2. **La recuperación automática completa y «Reconectar» no funcionaron en Chrome real.** | no registrado |
| M-F4 | Chrome | **PASS** (escenario probado) | Permiso revocado, guardado bloqueado, reconexión con autorización, ninguna versión adicional; permiso restaurado. | no registrado |
| M-F5 | Chrome | **PASS** | OneDrive, carpeta independiente, generación 1; sincronización completa de blobs, commits, HEAD y manifiesto. | no registrado |
| M-F6 | Chrome | **PARCIAL** (caso c real) | Cierre de la pestaña durante el guardado: quedó un commit físico y un blob de 2.460 bytes **sin HEAD publicado**. UniFC no afirmó éxito. Persiste el límite L1 (sin recuperación tras cerrar la pestaña); **no se ha demostrado una reparación posterior**. El commit **no se manipuló**. | no registrado |
| M-F7 | Chrome | **PASS** | Copia física `carpeta-B` de `carpeta-A`: detección `duplicate-instance`, adopción explícita, confirmación de HEAD y guardado de la generación 3. PowerShell: A = 2 commits, 2 blobs, 2 archivos HEAD; B = 3 commits, 3 blobs, 2 archivos HEAD. **La integridad criptográfica de A no se comparó de nuevo.** Hubo una incidencia previa (I-3). | salida de PowerShell comunicada; captura no registrada |
| M-F8 | Chrome | **PASS** | Carpeta real de formato 1 creada con la versión de producción local; plan revisado sin escrituras previas; migración confirmada: `unifc.json` pasó a formato 2 y `unifc.json.v1` conservó el formato 1 y `createdAt`; adopción posterior correcta y guardado habilitado. No se creó ninguna versión IFC adicional. | no registrado |
| M-F9 | Chrome | **PASS** (A y B; B tras corregir I-4) | A: DE/EN/ES comprobados visualmente. B: el primer intento produjo «Die Anwendung konnte nicht geladen werden» (I-4). Con `13afb64`, Chrome real arrancó, abrió un IFC existente, mostró `registry-not-durable` sin botones de versión y permitió el guardado IFC tradicional; PowerShell confirmó la descripción «Prueba M-F9 almacenamiento bloqueado» en `PRUEBA-MF9-guardar.ifc` (`True`). Configuración original de Chrome restaurada y confirmada por la persona que ejecutó la prueba. | salida de PowerShell comunicada; captura no registrada |

### Incidencias añadidas tras la cronología original

| # | Prueba | Descripción | Estado |
|---|---|---|---|
| I-3 | M-F7 | Tras reconectar la carpeta original y pulsar «Confirmar y continuar», la tarjeta quedaba en `advanced-by-other` confirmado y solo ofrecía «Guardar versión»: faltaba «Elegir otra carpeta» (`messages.ts` lo añadía en `connected`, no en `advanced-by-other`). Corregida en `d54c512` (el botón se ofrece antes y después de confirmar, con las mismas reglas de ocupado e intento pendiente); regresión automática añadida. | Corregida; M-F7 continuó y dio PASS |
| I-4 | M-F9 B | Con «No permitir que los sitios guarden datos» Chrome mostró «Die Anwendung konnte nicht geladen werden». Había tres accesos a `localStorage` sin proteger (dos en `PropertiesDock.tsx`, uno en `IFCViewer.tsx`). **La causa exacta del error observado no se demostró con la consola de Chrome**: era una hipótesis fundada. Corregida en `13afb64` con `readStored`/`writeStored`; tras la corrección, Chrome real arrancó y M-F9 B dio PASS. | Corregida; verificada en Chrome real por la persona que ejecutó la prueba |

### Simulado frente a manual

- **Manual en Chrome/Edge reales (esta sesión):** selector nativo, generaciones, blobs físicos, OneDrive, revocación y restauración de permiso, cierre real de pestaña, copia física de carpeta, migración de una carpeta real, almacenamiento bloqueado en Chrome, lectura de los tres idiomas.
- **Simulación automática (no sustituye a lo anterior):** la E2E `versioned-folder.mjs` usa carpetas OPFS, un selector simulado y una capa de control. Su escenario S14 (localStorage con `SecurityError` e IndexedDB no definido; el editor abre, la tarjeta bloquea y «Guardar IFC» descarga un IFC real) falla en Chromium de Playwright **sin** la corrección de I-4 y pasa **con** ella; no es Chrome real con la opción de datos de sitio bloqueados.
- **No probado:** escrituras realmente simultáneas desde dos navegadores o equipos (límite heredado); Safari; macOS; Edge en M-F3 a M-F9 (solo consta Edge en M-F2); reparación de una carpeta con commit pendiente tras cerrar la pestaña (L1); «Reconectar» y recuperación automática completa en Chrome real (M-F3).

### Evaluación de aceptación de D30 (solo documental; la decisión es de la persona responsable)

Fundamento: D30 del plan P1-04f («evidencia real, límites declarados, sin afirmar lo no ejecutado»), §7.3, §7.4 punto 6 («sesión manual real con evidencia y límites antes de fusionar f-4») y la guía de la sesión.

**1. M-F3 — ¿es aceptable el bloqueo de las API de permisos con salida segura y recuperación manual comprobada?**
- A favor: el plan pide declarar límites, no que Chrome responda. Los requisitos de seguridad se cumplieron en Chrome real: la interfaz no afirmó nada falso, no escribió, mostró el aviso, y la salida «Elegir otra carpeta» con adopción y confirmación llegó hasta la generación 2. Eso cierra además la reserva que el README dejaba abierta («no se ha probado en Chrome real que esa salida funcione»).
- En contra: la guía esperaba que la tarjeta recuperase sola el vínculo y que «Reconectar» funcionara, y §7.3 enumera «reconexión con gesto real» como objetivo de la sesión manual. Eso **no se cumplió** en Chrome real, y F21(c) (reapertura con permiso `prompt` y «Reconectar» con gesto) **no queda demostrado manualmente**. La causa en Chrome sigue sin conocerse.
- Valoración: el criterio de **seguridad** está cumplido; el de **funcionalidad esperada** no. Es aceptable **solo como PARCIAL declarado**, y aceptarlo es decisión de la persona responsable, porque es una desviación respecto al resultado esperado de la guía. No debe presentarse como PASS ni afirmarse que «Reconectar» funciona en Chrome.

**2. M-F6 — ¿satisface el caso C el objetivo de integridad F18/F20 con L1 fuera de alcance?**
- La guía define el caso c (commit sin HEAD que lo apunte) como **uno de los tres resultados correctos**; lo incorrecto es el caso d (la tarjeta afirma guardado y el disco no lo tiene). Aquí UniFC no afirmó éxito y no se manipuló el commit: el objetivo de F18 («el estado es verdadero, no se asume éxito») queda observado en Chrome real. F20 sigue cubierto por sus pruebas automáticas con cortes simulados.
- Lo que **no consta**: que tras el cierre un «Guardar versión» nuevo fuera rechazado sin escribir (la guía lo esperaba en el caso c); figura como **no registrado**. Tampoco hay reparación posterior (L1), que el plan y el README declaran fuera de alcance (la reparación de P1-04d no está integrada).
- Valoración: la integridad queda satisfecha para lo observado; el PARCIAL refleja el límite L1, no un fallo. Es aceptable con L1 explícito, sin cambiar PARCIAL por PASS.

**3. ¿Puede aprobarse D30 con ambos PARCIAL?**
- D30 exige evidencia real, límites declarados y no afirmar lo no ejecutado. Con las nueve pruebas ejecutadas, ninguna en FAIL ni NO EJECUTADO, y los límites escritos aquí y en el README, esas condiciones están cumplidas.
- Condiciones **no** cumplidas por completo: (a) el resultado esperado de M-F3 (recuperación automática y «Reconectar» en Chrome real); (b) la comprobación posterior al cierre en M-F6 (no registrada); (c) §7.4 punto 1 pide la batería completa en verde sobre la entrega final: tras `d54c512` y `13afb64` solo se ejecutaron las pruebas afectadas, tipos, compilación y `check:dist`; la batería completa sobre el SHA final **no consta** y debe ejecutarse antes de fusionar.

### Recomendación

**GO condicionado** para aceptar D30 con M-F3 y M-F6 como PARCIAL y sus límites declarados, **si** la persona responsable acepta expresamente que:
1. «Reconectar» y la recuperación automática del permiso quedan como limitación conocida de Chrome real (no resuelta, causa desconocida), con «Elegir otra carpeta» como salida comprobada;
2. L1 permanece abierto (sin reparación tras cerrar la pestaña) y la ausencia del dato de rechazo posterior en M-F6 queda registrada como «no registrado»;
3. antes de fusionar se ejecuta la batería completa del §7.4 sobre el SHA final.

Si no se aceptan las condiciones 1 o 2, la recomendación pasa a **NO-GO** hasta repetir M-F3 con «Reconectar» funcionando o hasta registrar los datos que faltan.

### Resumen actualizado

- PASS: 7 (M-F1, M-F2, M-F4, M-F5, M-F7, M-F8, M-F9) · PARCIAL: 2 (M-F3, M-F6) · FAIL: 0 · NO EJECUTADO: 0.
- Ninguna fila se ha cambiado de PARCIAL a PASS por interpretación.
- Este documento no autoriza ni realiza ninguna fusión.
