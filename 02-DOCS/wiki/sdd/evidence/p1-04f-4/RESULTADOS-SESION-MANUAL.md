# UniFC P1-04f-4 — Resultados de la sesión manual (D30)

**Estado: la sesión manual está EN CURSO (D30 pendiente).** Las filas solo se cambian cuando la persona que las ejecuta anota el resultado real; las que figuran como PASS/FAIL abajo son las que esa persona ha comunicado, no resultados de pruebas automáticas. Ninguna fila se rellena a partir de las pruebas automáticas: estas usan carpetas simuladas y no ejercitan el selector real, el permiso real ni el sistema de archivos real.

Guía de pasos: `GUIA-SESION-MANUAL.md` (misma carpeta).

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
