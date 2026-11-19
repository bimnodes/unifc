# P1-04e — Sesión manual real (D6): índice y estado

> **ESTADO: PENDIENTE. Ninguna de las pruebas manuales de este directorio ha sido ejecutada por una persona.**
> Los documentos de este directorio son el **procedimiento** y las **plantillas de evidencia** que prepara P1-04e-3. Los resultados de cada paso están en blanco a propósito. Nadie los ha rellenado, ni el agente que los preparó ni una automatización: el selector de carpetas real, el permiso tras reiniciar el navegador y la revocación real exigen un clic humano y un navegador real.

| Documento | Para qué |
|---|---|
| [manual-session-procedure.md](manual-session-procedure.md) | Preparación común: datos sintéticos, cómo arrancar el arnés, cómo registrar la evidencia, qué es un hallazgo bloqueante |
| [manual-session-chrome.md](manual-session-chrome.md) | Plantilla de M1-M11 para **Chrome** (Windows) — todo `PENDIENTE` |
| [manual-session-edge.md](manual-session-edge.md) | Plantilla de M1-M11 para **Edge** (Windows) — todo `PENDIENTE` |

## Qué cuenta como «ejecutada»
Un paso solo está ejecutado cuando una persona responsable lo ha hecho de verdad en el navegador y el equipo indicados **y** ha rellenado en su plantilla: navegador y versión, Windows, fecha, persona, resultado **observado** (no el esperado), evidencia adjunta (captura del estado del arnés y texto del registro) y los hallazgos. Un paso que no se pudo hacer se deja `PENDIENTE` o `NO EJECUTABLE` con el motivo; nunca se rellena por analogía con otro navegador ni con las pruebas automáticas.

## Condición de fusión (plan P1-04e v0.2, §10 y D6)
El PR de P1-04e-3 **no se fusiona** sin: (1) los documentos de Chrome y Edge completados por una persona, con M1-M11 ejecutadas (M12 es opcional y queda excluida); (2) ningún hallazgo bloqueante abierto; (3) si un resultado inesperado cambia el diseño del §6 del plan (por ejemplo, que el permiso no vuelva tras reiniciar), el diseño y las pruebas se corrigen **antes** de fusionar.

## Qué ya está comprobado sin una persona (y qué no)
Comprobado por pruebas automáticas, sobre carpetas y permisos **simulados**: toda la lógica del controlador (E06-E12, E19, E20) y, en Chromium y Firefox, que el arnés carga, que IndexedDB real guarda handles reales de OPFS y que sin selector se dice «unsupported». **No comprobado, y por eso la sesión manual:** el selector real, el permiso real de una carpeta elegida (si vuelve a `prompt` tras reiniciar), la revocación real, el cierre real de una pestaña a mitad de una migración, las carpetas de OneDrive y dos navegadores reales sobre la misma carpeta.

**M12 (apagado brusco del equipo): excluida.** Es opcional y requeriría autorización adicional expresa y una máquina de pruebas aislada; no se hace en un ordenador habitual.
