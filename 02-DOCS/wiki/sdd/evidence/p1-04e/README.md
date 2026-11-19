# P1-04e — Sesión manual real (D6): índice y estado

> **ESTADO (2026-11-19, tras la cuarta auditoría): la sesión manual M1-M11 se ha EJECUTADO en Chrome y en Edge; H1, H2 y H3 están CERRADOS como hallazgos bloqueantes (el plan v0.3 está aprobado). Las plantillas están firmadas documentalmente por la persona responsable (bimnodes, sin firma digital ni certificado), que también confirmó la revisión visual de las 51 capturas; la fusión NO está autorizada todavía.** La anonimización hacia delante de M11 está **aplicada** (ver «Registros derivados»). M12 queda excluida.
> Chrome: la persona responsable hizo los pasos con el selector real y su perfil habitual; Claude Code tomó capturas, listados de disco y hashes y, en algunos pasos, hizo las copias de carpetas y el cierre de procesos (cada plantilla dice quién hizo qué). Edge: **modo híbrido** (perfil de pruebas separado; Claude Code pulsó los botones del arnés por control remoto y la persona atendió los diálogos nativos): ver «Modo de ejecución» en [manual-session-edge.md](manual-session-edge.md). Nada se rellenó por analogía.

| Documento | Para qué |
|---|---|
| [manual-session-procedure.md](manual-session-procedure.md) | Preparación común: datos sintéticos, cómo arrancar el arnés, cómo registrar la evidencia, qué es un hallazgo bloqueante |
| [manual-session-chrome.md](manual-session-chrome.md) | M1-M11 en **Chrome** (Windows): resultados observados, hallazgos y límites. Evidencia en `manual/chrome/` |
| [revision-visual-capturas.md](revision-visual-capturas.md) | Lista de las capturas para la revisión visual de la persona responsable y guía de firma de las plantillas |
| [propuesta-anonimizacion.md](propuesta-anonimizacion.md) | Anonimización hacia delante de M11: **aplicada** con autorización de la persona responsable (resultado, verificaciones y registros derivados); el historial de Git no se reescribe |
| [manual-session-edge.md](manual-session-edge.md) | M1-M11 en **Edge** (Windows), modo híbrido: resultados observados, hallazgos y límites. Evidencia en `manual/edge/` |

## Hallazgos (clasificados por la auditoría de aceptación, SHA `65d40fd`, y cerrados por la cuarta auditoría, SHA `513cf34`)
- **H1** (M4, Chrome y Edge): tras «Nicht zulassen» el navegador devuelve `prompt`, no `denied`. **No bloqueante de código; cerrado.** Expectativa de M4 corregida (resultado permitido `prompt` o `denied`, sin confundirlos).
- **H2** (M5): **limitación del navegador, sin defecto de código demostrado.** Chrome permitió guardar porque el navegador todavía no había aplicado la revocación a la pestaña (avisó de recargar); tras recargar bloqueó. Edge (M5b) bloqueó de inmediato; su intento 1 fue no concluyente. Fue **bloqueante de aceptación documental** hasta que el plan P1-04e v0.3 recogió la diferencia (§6.1.1, §10.1, riesgos 9-11): **esa verificación documental se ha superado y H2 está cerrado.**
- **H3** (M6): **no bloqueante; cerrado.** La migración fue correcta y, con otro vínculo activo, la adopción debía exigir confirmación explícita. Expectativa de M6 corregida.

## Registros derivados (rutas redactadas)
Con la **autorización expresa de la persona responsable**, las evidencias de M11 y las menciones del OneDrive corporativo se anonimizaron **hacia delante** en un commit documental independiente (63 sustituciones: `{USUARIO}` y `{ORGANIZACION}`). Estos 7 archivos son **registros derivados con rutas redactadas**; sus hashes, fechas, tamaños, resultados observados y demás datos técnicos son los originales:
- `manual/chrome/M11.txt`, `manual/chrome/M11-files.txt`, `manual/chrome/M11-files-final.txt` (cada uno empieza con la línea «REGISTRO DERIVADO»)
- `manual/edge/M11.txt`, `manual/edge/M11-files-final.txt` (ídem)
- `manual-session-chrome.md` y `manual-session-edge.md` (nota de registro derivado al inicio)

El texto sin redactar **solo existe en el historial de Git** (commits anteriores): no se reescribió el historial ni se hizo `force-push`, y la persona responsable lo acepta. Los 11 `build.txt` históricos quedan **fuera de este PR**. Detalle y verificaciones en [propuesta-anonimizacion.md](propuesta-anonimizacion.md).

## Limitaciones reales de la evidencia (no se presentan como superadas)
- **Edge en modo híbrido:** perfil de pruebas separado, botones pulsados por control remoto por Claude Code y diálogos nativos atendidos por la persona; no equivale a que una persona haga cada clic.
- **M7:** sin interrupción con un archivo vacío de una escritura cortada. **M10:** la simultaneidad real entre navegadores **no se ejercitó** (ningún Save de Chrome llegó a escribir durante las rondas; en Edge, Chrome empezó 11 s tarde); no se probó la comparación de HEAD bajo el cerrojo entre navegadores. **M11:** sin otro dispositivo ni conflicto forzado.
- **Capturas:** en Chrome falta únicamente la captura de pantalla de **M11** (las tomadas incluían ventanas ajenas y se descartaron). Las capturas `M1.png` y `M2.png` de Chrome **sí existen** (las guardó la persona responsable); una versión anterior de la plantilla las daba por pendientes por error.
- **Privacidad:** las rutas con el usuario y el OneDrive corporativo de M11 están **redactadas** (`{USUARIO}`, `{ORGANIZACION}`); ver «Registros derivados». Los 11 `build.txt` históricos quedan fuera de este PR. Las 51 capturas fueron revisadas visualmente por la persona responsable (2026-11-19).

## Qué cuenta como «ejecutada»
Un paso solo está ejecutado cuando una persona responsable lo ha hecho de verdad en el navegador y el equipo indicados **y** ha rellenado en su plantilla: navegador y versión, Windows, fecha, persona, resultado **observado** (no el esperado), evidencia adjunta (captura del estado del arnés y texto del registro) y los hallazgos. Un paso que no se pudo hacer se deja `PENDIENTE` o `NO EJECUTABLE` con el motivo; nunca se rellena por analogía con otro navegador ni con las pruebas automáticas.

## Condición de fusión (plan P1-04e, §10 y D6) — NO AUTORIZADA TODAVÍA (firma, privacidad y revisión visual resueltas; la decisión de fusionar es de la persona responsable)
El PR de P1-04e-3 **no se fusiona** sin: (1) los documentos de Chrome y Edge completados por una persona, con M1-M11 ejecutadas (M12 es opcional y queda excluida); (2) ningún hallazgo bloqueante abierto; (3) si un resultado inesperado cambia el diseño del §6 del plan (por ejemplo, que el permiso no vuelva tras reiniciar), el diseño y las pruebas se corrigen **antes** de fusionar.

## Qué ya está comprobado sin una persona (y qué no)
Comprobado por pruebas automáticas, sobre carpetas y permisos **simulados**: toda la lógica del controlador (E06-E12, E19, E20) y, en Chromium y Firefox, que el arnés carga, que IndexedDB real guarda handles reales de OPFS y que sin selector se dice «unsupported». **No comprobado, y por eso la sesión manual:** el selector real, el permiso real de una carpeta elegida (si vuelve a `prompt` tras reiniciar), la revocación real, el cierre real de una pestaña a mitad de una migración, las carpetas de OneDrive y dos navegadores reales sobre la misma carpeta.

**M12 (apagado brusco del equipo): excluida.** Es opcional y requeriría autorización adicional expresa y una máquina de pruebas aislada; no se hace en un ordenador habitual.
