# P1-04e — Anonimización hacia delante de la evidencia M11 (APLICADA)

> **ESTADO: APLICADA** hacia delante en un commit documental independiente, con la **autorización expresa de la persona responsable**. **No se reescribió el historial ni se hizo `force-push`:** la persona responsable acepta que los commits anteriores sigan conteniendo las rutas originales en el repositorio privado (`bimnodes/unifc`). Este documento **ya no reproduce los identificadores reales**: los describe con `{USUARIO}` y `{ORGANIZACION}`.
> Origen: tercera tarea de cierre de la cuarta auditoría (SHA `513cf3461226870835c82e396e70300c3f93991c`), más la autorización de la persona responsable (condiciones 1-8, resumidas en §7).

## 1. Alcance aplicado
| | Qué | Estado |
|---|---|---|
| **Dentro** | Las 5 evidencias de texto de **M11** (`manual/chrome/M11.txt`, `M11-files.txt`, `M11-files-final.txt`, `manual/edge/M11.txt`, `M11-files-final.txt`) y la mención del OneDrive corporativo en `manual-session-chrome.md` y `manual-session-edge.md` | **Aplicado:** 63 sustituciones en 7 archivos |
| **Este documento** | Los identificadores reales que citaba la propuesta anterior | **Redactado** (§2 y §3 describen los datos sin reproducirlos) |
| **Fuera** | Los **11 `build.txt` históricos** (`p1-01`, `p1-02`, `p1-03`, `p1-04a`, `p1-04b`, `p1-04c`, `p1-04d-1`, `p1-04d-2`, `p1-04e-1`, `p1-04e-2`, `p1-04e-3`): llevan la ruta del equipo desde antes de esta sesión | **Fuera de este PR**, para una limpieza documental posterior |
| **Aparte** | Las 51 capturas (Chrome 26, Edge 25) | **Revisión visual confirmada por la persona responsable** (2026-11-19; [revision-visual-capturas.md](revision-visual-capturas.md)); no se modificó ninguna captura |
| **No se tocó** | Rutas sintéticas (`C:\unifc-manual\…`, `C:\unifc-manual-edge\…`), hashes, SHA, fechas, tamaños, resultados observados | — |

## 2. Reglas aplicadas (literales, en este orden)
| Orden | Original (no reproducido aquí) | Sustituto |
|---|---|---|
| 1 | La ruta completa del OneDrive corporativo (carpeta de usuario de Windows + nombre del OneDrive con el nombre de la organización) | `C:\Users\{USUARIO}\OneDrive - {ORGANIZACION}` |
| 2 | El nombre de usuario de Windows, donde aparecía suelto | `{USUARIO}` |
| 3 | El nombre de la organización, donde aparecía suelto (p. ej. «OneDrive corporativo de …») | `{ORGANIZACION}` |

La tabla de equivalencias (`{USUARIO}` y `{ORGANIZACION}` reales) **la conserva la persona responsable fuera del repositorio**.

## 3. Resultado de la aplicación (2026-11-19)
| Archivo | Ruta completa (regla 1) | Usuario suelto (regla 2) | Organización suelta (regla 3) | Total |
|---|---|---|---|---|
| `manual/chrome/M11.txt` | 1 | 0 | 1 | 2 |
| `manual/chrome/M11-files.txt` | 3 | 0 | 0 | 3 |
| `manual/chrome/M11-files-final.txt` | 22 | 0 | 0 | 22 |
| `manual/edge/M11.txt` | 1 | 0 | 1 | 2 |
| `manual/edge/M11-files-final.txt` | 32 | 0 | 0 | 32 |
| `manual-session-chrome.md` | 0 | 0 | 1 | 1 |
| `manual-session-edge.md` | 0 | 0 | 1 | 1 |
| **Total** | **59** | **0** | **4** | **63** |

**Verificaciones hechas antes de escribir cada archivo** (el procedimiento abortaba si fallaba alguna): (a) la lista de valores de 64 hexadecimales (hashes) del archivo es **idéntica** antes y después; (b) el número de líneas es el mismo; (c) **solo cambian líneas que contienen un marcador** (`{USUARIO}` o `{ORGANIZACION}`); (d) tras sustituir no queda ningún identificador original en el archivo; (e) el total es exactamente **63**.

## 4. Registros derivados (cómo se identifican)
Los 7 archivos cambiados dejan de ser el original literal: son **registros derivados con rutas redactadas**.
1. **Cada uno de los 5 archivos M11** empieza con la línea «REGISTRO DERIVADO — rutas redactadas: {USUARIO} y {ORGANIZACION} sustituyen el nombre de usuario de Windows y el nombre de la organización del OneDrive corporativo. Hashes, fechas, tamaños, resultados observados y demás datos técnicos son los originales. El texto sin redactar solo existe en el historial de Git…».
2. **Las dos plantillas** (`manual-session-chrome.md`, `manual-session-edge.md`) llevan una nota de registro derivado al inicio, además del marcador en la fila de M11.
3. **El README de esta carpeta** tiene la sección «Registros derivados» con la lista de los 7 archivos.
4. **El commit** que los introduce es independiente de cualquier otro cambio y se identifica por su mensaje («anonimización hacia delante de M11…»).
Nota de formato: en los listados `M11-files*.txt` las columnas de las tablas pueden quedar menos alineadas al ser más cortas las rutas redactadas; los datos no cambian.

## 5. Procedimiento (para referencia; ya ejecutado)
Un procedimiento de una sola pasada, fuera del repositorio, que (i) construye las dos cadenas reales a partir de datos privados de la persona responsable, (ii) calcula la lista de hashes de cada archivo antes y después y aborta si difiere, (iii) comprueba que solo cambian líneas con marcador, (iv) exige exactamente 63 sustituciones y (v) antepone la marca de registro derivado a los 5 archivos M11. No se guarda en el repositorio porque habría que escribir en él los identificadores reales.

## 6. Historial de Git (sin cambios, por decisión de la persona responsable)
**Un commit posterior no elimina las rutas originales del historial:** los commits anteriores (`29c7a04`, `65d40fd`, `513cf34`, `f76fceb` y los de la sesión) las conservan. La persona responsable **acepta** esa situación (opción A/B/D de la propuesta anterior) y **no autoriza** reescribir el historial ni hacer `force-push` (opción C). Recomendación mantenida: fusión con *squash* si se desea que `main` solo reciba el contenido final.

## 7. Autorización de la persona responsable (resumen de las condiciones)
1. Aplicar las 63 sustituciones en las siete evidencias y plantillas de M11 con `{USUARIO}` y `{ORGANIZACION}`.
2. Anonimizar también los identificadores reales que aparecían en este documento.
3. Conservar hashes, fechas, tamaños, resultados observados y registros técnicos; identificar los registros derivados.
4. Comprobar que los identificadores originales no aparecen en el árbol documental final dentro del alcance autorizado.
5. Commit documental independiente subido a la rama existente del PR #90.
6. **No reescribir el historial ni hacer `force-push`.**
7. Mantener fuera del PR los 11 `build.txt` históricos.
8. No modificar código funcional, interfaz, guardado IFC ni Cloudflare; no desplegar ni fusionar.
La **revisión visual de las 51 capturas** y las **firmas de Chrome y Edge** estaban pendientes de la confirmación personal de la persona responsable; **ya las ha confirmado** (2026-11-19) en un commit documental posterior.
