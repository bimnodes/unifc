# P1-04e — Sesión manual real (D6): índice y estado

> **ESTADO (2026-11-19): la sesión manual M1-M11 se ha EJECUTADO en Chrome y en Edge; los hallazgos H1, H2 y H3 están POR CLASIFICAR por la auditoría y las plantillas NO están firmadas por la persona responsable. M12 queda excluida.**
> Chrome: la persona responsable hizo los pasos con el selector real y su perfil habitual; Claude Code tomó capturas, listados de disco y hashes y, en algunos pasos, hizo las copias de carpetas y el cierre de procesos (cada plantilla dice quién hizo qué). Edge: **modo híbrido** (perfil de pruebas separado; Claude Code pulsó los botones del arnés por control remoto y la persona atendió los diálogos nativos): ver «Modo de ejecución» en [manual-session-edge.md](manual-session-edge.md). Nada se rellenó por analogía.

| Documento | Para qué |
|---|---|
| [manual-session-procedure.md](manual-session-procedure.md) | Preparación común: datos sintéticos, cómo arrancar el arnés, cómo registrar la evidencia, qué es un hallazgo bloqueante |
| [manual-session-chrome.md](manual-session-chrome.md) | M1-M11 en **Chrome** (Windows): resultados observados, hallazgos y límites. Evidencia en `manual/chrome/` |
| [manual-session-edge.md](manual-session-edge.md) | M1-M11 en **Edge** (Windows), modo híbrido: resultados observados, hallazgos y límites. Evidencia en `manual/edge/` |

## Hallazgos abiertos (no calificados por quien los registró)
- **H1** (Chrome M4, Edge M4): tras «Nicht zulassen» el navegador devuelve `prompt`, no `denied`.
- **H2** (Chrome M5): con el permiso revocado y la pestaña sin recargar, Save guardó. En Edge no es concluyente (el panel no permite revocar la carpeta concreta; con el interruptor apagado se rechazó de inmediato).
- **H3** (M6, ambos): la expectativa `connected` no contaba con el vínculo previo; el controlador pide adoptar.
Límites declarados: M7 solo cubrió interrupción temprana y tardía (no un archivo vacío); M10 no ejercitó la comparación de HEAD bajo el cerrojo con escrituras simultáneas; M11 sin otro dispositivo; faltan capturas M1/M2 de Chrome.

## Qué cuenta como «ejecutada»
Un paso solo está ejecutado cuando una persona responsable lo ha hecho de verdad en el navegador y el equipo indicados **y** ha rellenado en su plantilla: navegador y versión, Windows, fecha, persona, resultado **observado** (no el esperado), evidencia adjunta (captura del estado del arnés y texto del registro) y los hallazgos. Un paso que no se pudo hacer se deja `PENDIENTE` o `NO EJECUTABLE` con el motivo; nunca se rellena por analogía con otro navegador ni con las pruebas automáticas.

## Condición de fusión (plan P1-04e v0.2, §10 y D6) — NO AUTORIZADA TODAVÍA
El PR de P1-04e-3 **no se fusiona** sin: (1) los documentos de Chrome y Edge completados por una persona, con M1-M11 ejecutadas (M12 es opcional y queda excluida); (2) ningún hallazgo bloqueante abierto; (3) si un resultado inesperado cambia el diseño del §6 del plan (por ejemplo, que el permiso no vuelva tras reiniciar), el diseño y las pruebas se corrigen **antes** de fusionar.

## Qué ya está comprobado sin una persona (y qué no)
Comprobado por pruebas automáticas, sobre carpetas y permisos **simulados**: toda la lógica del controlador (E06-E12, E19, E20) y, en Chromium y Firefox, que el arnés carga, que IndexedDB real guarda handles reales de OPFS y que sin selector se dice «unsupported». **No comprobado, y por eso la sesión manual:** el selector real, el permiso real de una carpeta elegida (si vuelve a `prompt` tras reiniciar), la revocación real, el cierre real de una pestaña a mitad de una migración, las carpetas de OneDrive y dos navegadores reales sobre la misma carpeta.

**M12 (apagado brusco del equipo): excluida.** Es opcional y requeriría autorización adicional expresa y una máquina de pruebas aislada; no se hace en un ordenador habitual.
