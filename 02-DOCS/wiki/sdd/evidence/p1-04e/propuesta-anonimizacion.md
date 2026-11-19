# P1-04e — Propuesta de anonimización de rutas personales y referencias corporativas

> **ESTADO: PROPUESTA. No se ha aplicado ningún cambio de anonimización, no se ha reescrito el historial de Git y no se ha hecho ningún force-push.** Todo lo de este documento necesita la aceptación expresa de la persona responsable (ver «Decisiones que necesitan aceptación»).
> Hecho por Claude Code a petición de la auditoría de aceptación del 2026-11-19 (PR #90, SHA `65d40fd9161640060b7fb0fa937483736142e95b`). El repositorio es **privado** (`bimnodes/unifc`).

## 1. Qué hay (medido el 2026-11-19 con `grep` sobre `02-DOCS/wiki`)
| Dato | Dónde | Cuánto |
|---|---|---|
| Nombre de usuario de Windows en rutas (`C:\Users\alejandre\…`) | Listados y textos de **M11** (Chrome y Edge): `manual/chrome/M11.txt`, `M11-files.txt`, `M11-files-final.txt`, `manual/edge/M11.txt`, `M11-files-final.txt` | 5 archivos, 59 apariciones de `alejandre` (rutas completas) |
| Nombre del OneDrive corporativo (`OneDrive - IBV-HD`) y «IBV-HD» | Los mismos 5 archivos más `manual-session-chrome.md` y `manual-session-edge.md`; en las plantillas aparece como «OneDrive corporativo de IBV-HD» | 7 archivos, 63 apariciones de `IBV-HD` |
| Ruta de usuario en salidas de compilación (`c:/Users/alejandre/Desktop/dev/unifc/node_modules/…`) | `build.txt` de **entregas anteriores** (`p1-01`, `p1-02`, `p1-03`, `p1-04a`, `p1-04b`, `p1-04c`, `p1-04d-1`, `p1-04d-2`, `p1-04e-1`, `p1-04e-2`, `p1-04e-3`) | 11 archivos, 1 aparición cada uno. **No son de esta sesión**: ya estaban en el historial desde antes (p. ej. `p1-01`, 2026-11-18). |
| Correos o cuentas | Ninguna aparición de `@ibv-hd`, `ibv-hd.de`, `@gmail` ni `@outlook` en la evidencia | 0 |
| Iniciales del perfil de navegador («DA») y datos de la barra del navegador | Capturas **de ventana** (no solo de página): ver §3 | ver §3 |

Otras referencias que **no** son personales y no se tocarían: el nombre de la organización propietaria del repositorio (`bimnodes`), el nombre del proyecto (UniFC) y las rutas sintéticas (`C:\unifc-manual\…`, `C:\unifc-manual-edge\…`).

## 2. Propuesta para textos
Sustituciones (solo en la evidencia de la sesión, sin tocar el significado):
| Original | Propuesta |
|---|---|
| `C:\Users\alejandre\OneDrive - IBV-HD\unifc-manual-sync` | `C:\Users\<usuario>\OneDrive - <organización>\unifc-manual-sync` |
| `C:\Users\alejandre\OneDrive - IBV-HD\unifc-manual-sync-edge` | `C:\Users\<usuario>\OneDrive - <organización>\unifc-manual-sync-edge` |
| «OneDrive corporativo de IBV-HD» | «OneDrive corporativo de la organización» |
| `c:/Users/alejandre/Desktop/dev/unifc/…` (en `build.txt`) | `c:/Users/<usuario>/…/unifc/…` |

Reglas: sustitución literal y reproducible; **no cambia ningún resultado observado, hash, SHA ni marca de tiempo**; se conserva una tabla de equivalencias fuera del repositorio (en poder de la persona responsable) por si hace falta reconstruir la ruta real. Los hashes de los listados de M11 no dependen de la ruta, así que no cambian.

Cómo se aplicaría (no ejecutado): un script de una sola pasada con `sed` o Python sobre los archivos de la tabla de §1, con una comprobación posterior de que `grep -rIF alejandre 02-DOCS/wiki` y `grep -rIF IBV-HD 02-DOCS/wiki` dan 0 y de que los `.md` siguen siendo coherentes.

## 3. Propuesta para capturas (51 en total: Chrome 26, Edge 25)
- **Capturas solo de página** (las de Edge sacadas por el control remoto y `M1.png`/`M2.png` de Chrome): muestran únicamente el arnés (proyecto sintético, carpetas sintéticas). No contienen barra del navegador ni pestañas.
- **Capturas de ventana** (las de Chrome tomadas con la pantalla, recortadas a la ventana del navegador, y las de Edge hechas a mano: `M4-dialogo2.png`, `M5-panel-permisos.png`): pueden mostrar **iniciales del perfil** («DA») o el icono de la cuenta, la barra de direcciones y la pestaña del arnés. Las que mostraban pestañas ajenas ya se recortaron o descartaron en su día.
- **Propuesta:** (1) una **revisión visual manual** de las 51 capturas por la persona responsable, porque Claude Code no puede garantizar con certeza que ninguna muestre un dato ajeno al arnés; (2) en las de ventana, **recortar la barra de herramientas y del perfil** o **difuminar** las iniciales; (3) sustituir cada archivo por la versión recortada **con el mismo nombre**, conservando el original fuera del repositorio.
- **Lo que esto no arregla:** las versiones originales de las capturas ya están en el historial (§4).

## 4. Historial de Git (lo importante)
**Un commit posterior que cambie las rutas NO elimina las originales del historial**: los commits anteriores (`29c7a04`, `65d40fd` y los de esta sesión) las conservan y siguen siendo recuperables con `git show` o desde GitHub mientras existan esas referencias.

| Opción | Efecto | Coste / riesgo |
|---|---|---|
| **A. Dejarlo como está** | El repositorio es privado | Quien tenga acceso ve rutas y nombre del OneDrive |
| **B. Anonimizar solo hacia delante** (commit posterior con §2 y §3) | La rama final queda limpia; el historial conserva los originales | No elimina nada del historial; los SHA auditados se mantienen |
| **C. Reescribir el historial** (`git filter-repo` y `push --force`) | Elimina los originales de la rama | **Cambia todos los SHA posteriores, incluido el auditado `65d40fd`**, invalida la trazabilidad de la auditoría y las referencias al PR; hay que coordinar con quien tenga clones; GitHub conserva referencias de PR y cachés durante un tiempo. **Requiere autorización expresa y no se hace sin ella.** |
| **D. Fusión con *squash*** | El commit en `main` solo tiene el contenido final | Las ramas y `refs/pull/90/*` conservan los commits intermedios hasta que se borren y GitHub los recoja; no elimina por sí solo lo ya publicado |

**Recomendación de Claude Code (no una decisión):** B (o B + D al fusionar), tras la revisión visual de §3; C solo si hay una razón de confidencialidad que lo justifique, porque rompe la trazabilidad de la auditoría.

## 5. Decisiones que necesitan aceptación expresa de la persona responsable
1. ¿Se aplica la sustitución de textos de §2 (opción B)? ¿Con qué marcadores (`<usuario>`, `<organización>`)?
2. ¿Quién hace la revisión visual de las 51 capturas y se recortan o difuminan las de ventana (§3)?
3. ¿Se acepta que el historial conserve los originales (A/B/D) o se autoriza reescribirlo y hacer `force-push` (C), con la pérdida de trazabilidad del SHA auditado?
4. ¿Se incluyen en la anonimización los `build.txt` de entregas anteriores (11 archivos, ya en el historial desde antes de esta sesión)?
5. ¿Se aceptan las rutas sintéticas (`C:\unifc-manual…`) como no personales?
