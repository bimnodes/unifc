# P1-04e — Anonimización hacia delante de la evidencia M11 (preparada, NO aplicada)

> **ESTADO: PREPARADA, NO APLICADA.** Falta la **autorización expresa de la persona responsable** (ver «Decisiones»). Hasta entonces no se ha cambiado ninguna ruta de la evidencia, no se ha reescrito el historial de Git y no se ha hecho ningún `force-push`. El repositorio es **privado** (`bimnodes/unifc`).
> Origen: tercera tarea de cierre de la cuarta auditoría (SHA `513cf3461226870835c82e396e70300c3f93991c`), que pide anonimizar **hacia delante** las evidencias M11 con `{USUARIO}` y `{ORGANIZACION}`, mantener hashes y datos técnicos y **identificar los registros derivados**, y mantener fuera de este PR los 11 `build.txt` históricos.

## 1. Alcance
| | Qué | Estado |
|---|---|---|
| **Dentro** | Las 5 evidencias de texto de **M11** (`manual/chrome/M11.txt`, `M11-files.txt`, `M11-files-final.txt`, `manual/edge/M11.txt`, `M11-files-final.txt`) y la mención de «OneDrive corporativo de IBV-HD» en `manual-session-chrome.md` y `manual-session-edge.md` | Preparado (dry-run hecho) |
| **Fuera** | Los **11 `build.txt` históricos** (`p1-01`, `p1-02`, `p1-03`, `p1-04a`, `p1-04b`, `p1-04c`, `p1-04d-1`, `p1-04d-2`, `p1-04e-1`, `p1-04e-2`, `p1-04e-3`): llevan la ruta del equipo (`c:/Users/…/node_modules/…`) desde antes de esta sesión | **Fuera de este PR**, para una limpieza documental posterior |
| **Aparte** | Las 51 capturas (Chrome 26, Edge 25) | Revisión visual por la persona responsable: ver [revision-visual-capturas.md](revision-visual-capturas.md) |
| **No se toca** | Rutas sintéticas (`C:\unifc-manual\…`, `C:\unifc-manual-edge\…`), hashes, SHA, fechas, tamaños, nombres de archivos del proyecto, resultados observados | — |

## 2. Reglas de sustitución (literales, en este orden)
| Orden | Original | Sustituto |
|---|---|---|
| 1 | `C:\Users\alejandre\OneDrive - IBV-HD` | `C:\Users\{USUARIO}\OneDrive - {ORGANIZACION}` |
| 2 | `alejandre` (cualquier resto) | `{USUARIO}` |
| 3 | `IBV-HD` (cualquier resto, p. ej. «OneDrive corporativo de IBV-HD») | `{ORGANIZACION}` |

La tabla de equivalencias (`{USUARIO}` y `{ORGANIZACION}` reales) **la conserva la persona responsable fuera del repositorio**.

## 3. Resultado del dry-run (solo lectura, 2026-11-19)
| Archivo | Ruta completa (regla 1) | `alejandre` suelto (regla 2) | `IBV-HD` suelto (regla 3) |
|---|---|---|---|
| `manual/chrome/M11.txt` | 1 | 0 | 1 |
| `manual/chrome/M11-files.txt` | 3 | 0 | 0 |
| `manual/chrome/M11-files-final.txt` | 22 | 0 | 0 |
| `manual/edge/M11.txt` | 1 | 0 | 1 |
| `manual/edge/M11-files-final.txt` | 32 | 0 | 0 |
| `manual-session-chrome.md` | 0 | 0 | 1 |
| `manual-session-edge.md` | 0 | 0 | 1 |
| **Total** | **59** | **0** | **4** |

**63 sustituciones en 7 archivos.**

Datos técnicos que **no** deben cambiar y se comprobarán: los 64-hexadecimales (hashes) por archivo: `M11-files-final.txt` de Chrome 12, `M11.txt` de Edge 61, `M11-files-final.txt` de Edge 20 y `manual-session-chrome.md` 1; el resto 0.

## 4. Registros derivados (cómo se identifican)
Los archivos cambiados dejan de ser el original literal: son **registros derivados con rutas redactadas**. Se marcan así:
1. **Primera línea de cada uno de los 5 archivos M11** (nueva, antes del texto actual): `REGISTRO DERIVADO — rutas redactadas: {USUARIO} y {ORGANIZACION} sustituyen el nombre de usuario de Windows y el nombre de la organización del OneDrive corporativo. Hashes, fechas, tamaños y demás datos técnicos son los originales. El texto sin redactar solo existe en el historial de Git (commits anteriores a la anonimización).`
2. **En `README.md` de esta carpeta**, una sección «Registros derivados» con la lista de los 7 archivos cambiados y el SHA del commit de anonimización.
3. **Mensaje de commit** dedicado («anonimización hacia delante de M11; no cambia resultados»), separado de cualquier otro cambio.

## 5. Procedimiento (solo tras la autorización; no ejecutado)
```python
# Ejecutar desde la raíz del repositorio, en una rama de trabajo, tras la autorización expresa.
import re
BASE='02-DOCS/wiki/sdd/evidence/p1-04e/'
FILES=['manual/chrome/M11.txt','manual/chrome/M11-files.txt','manual/chrome/M11-files-final.txt',
       'manual/edge/M11.txt','manual/edge/M11-files-final.txt','manual-session-chrome.md','manual-session-edge.md']
NOTE=('REGISTRO DERIVADO — rutas redactadas: {USUARIO} y {ORGANIZACION} sustituyen el nombre de usuario de Windows y el nombre '
      'de la organización del OneDrive corporativo. Hashes, fechas, tamaños y demás datos técnicos son los originales. '
      'El texto sin redactar solo existe en el historial de Git.\n\n')
hex64=lambda s: sorted(re.findall(r'\b[0-9a-fA-F]{64}\b', s))
for f in FILES:
    s=open(BASE+f,encoding='utf8',newline='').read()
    t=s.replace(r'C:\Users\alejandre\OneDrive - IBV-HD', r'C:\Users\{USUARIO}\OneDrive - {ORGANIZACION}')
    t=t.replace('alejandre','{USUARIO}').replace('IBV-HD','{ORGANIZACION}')
    assert hex64(s)==hex64(t), f           # los hashes no cambian
    assert 'alejandre' not in t and 'IBV-HD' not in t, f
    if f.startswith('manual/'): t=NOTE+t   # marca de registro derivado
    open(BASE+f,'w',encoding='utf8',newline='').write(t)
```
Comprobaciones posteriores: `grep -rIF alejandre 02-DOCS/wiki/sdd/evidence/p1-04e` y `grep -rIF IBV-HD 02-DOCS/wiki/sdd/evidence/p1-04e` deben dar 0 (salvo este documento, que cita los originales a propósito y se ajustará); `git diff` solo con líneas que contienen los marcadores o la marca de registro derivado.

## 6. Historial de Git (sin cambios, salvo autorización expresa)
**Un commit posterior no elimina las rutas originales del historial:** los commits anteriores (`29c7a04`, `65d40fd`, `513cf34` y el de cierre) las conservan.
| Opción | Efecto | Coste / riesgo |
|---|---|---|
| **A. Dejarlo como está** | El repositorio es privado | Quien tenga acceso ve las rutas |
| **B. Hacia delante (esta propuesta)** | La rama final queda redactada; el historial conserva los originales; los SHA auditados se mantienen | No elimina nada del historial |
| **C. Reescribir el historial** (`git filter-repo` y `push --force`) | Elimina los originales de la rama | **Cambia los SHA posteriores, incluidos los auditados**; rompe la trazabilidad de la auditoría; **requiere autorización expresa y no se hace sin ella** |
| **D. Fusión con *squash*** | `main` solo recibe el contenido final | Las ramas y `refs/pull/90/*` conservan los commits intermedios hasta que se borren |

**Recomendación de Claude Code (no una decisión):** B, con D al fusionar si se desea.

## 7. Decisiones que necesitan la autorización expresa de la persona responsable
1. ¿**Se autoriza aplicar** la anonimización hacia delante de §2-§5 (63 sustituciones en 7 archivos, con los registros derivados marcados)?
2. ¿Se mantiene la tabla de equivalencias (`{USUARIO}`, `{ORGANIZACION}`) fuera del repositorio, en poder de la persona responsable?
3. ¿Se acepta que el historial conserve los originales (A, B o D) o **se autoriza** reescribirlo y hacer `force-push` (C)?
4. Las capturas: ¿se revisan y, si procede, se recortan o difuminan? (ver [revision-visual-capturas.md](revision-visual-capturas.md)).
Los 11 `build.txt` históricos **no** forman parte de este PR.
