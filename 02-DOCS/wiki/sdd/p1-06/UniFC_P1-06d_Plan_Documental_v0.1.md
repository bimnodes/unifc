# UniFC P1-06d — Plan documental: evaluación E2E real, sesión manual y medición de límites (v0.1)

Estado: **propuesta, sin autorización de implementación.** Este documento no ejecuta nada. P1-06d solo empieza cuando el propietario lo autorice expresamente en el issue #100. Origen: dictamen del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079548454)), que fija el alcance y el orden. Relacionado con: plan P1-06c v0.1, FTD `p1-06c-integracion-experimental.md`, ADR-P1-06-01…04.

## 1. Alcance y no-alcance
**Es:** evaluar, en navegadores y carpetas reales, lo que P1-06a/b/b′/c dejaron comprobado solo con pruebas automáticas y una comprobación de dibujo; hacer una sesión manual guiada; medir memoria y tiempo con datos reales y decidir con ellos si los límites se mantienen o se reducen.

**No es (explícito):** ninguna corrección de producción, ninguna migración (ni D-C1, ni formato 3 de `unifc.json`, ni formato físico), nada de P1-07 ni P2, ninguna activación de la interfaz experimental en el paquete de producción. Si una prueba descubre un defecto, **se abre como deuda o bloqueo con evidencia; no se corrige dentro de P1-06d** ni se marca PASS. (Una corrección es otra entrega con su propia autorización.) Solo se admiten en P1-06d los cambios en `scripts/e2e/`, fixtures sintéticos y documentación.

## 2. Reglas de honestidad de la evidencia
- Cada escenario se clasifica en uno de tres estados y nunca se mezclan: **AUTO** (script reproducible en CI/local, sin intervención), **MANUAL** (lo hace una persona con un navegador y carpeta reales, con acta), **BLOQUEADO** (no se puede ejecutar en este entorno; se dice por qué y qué falta).
- No se finge un navegador, sistema o dispositivo que no esté disponible. Se registra la versión exacta de cada navegador y sistema usados.
- Una prueba fallida es **FAIL** con su hallazgo (deuda `TD-P1-06d-NN`); no se reintenta hasta que pase sin documentar el primer fallo.
- **Sin datos reales privados en el repositorio.** Solo fixtures sintéticos generados (IFC mínimos, PDF/DXF generados, paquetes construidos por el propio motor). Los IFC reales usados para medir viven fuera del repositorio; en la evidencia solo entran tamaño, huella SHA-256 y cifras.
- **Sin cifras inventadas:** toda cifra de memoria o tiempo sale de una medición registrada con el procedimiento de §5; lo no medido se escribe «no medido».
- Cada resultado lleva el SHA de `main` evaluado y se publica en GitHub (FTD + comentario en #100).

## 3. Plataformas
Declaradas por lo que hay en el entorno de desarrollo; se confirman al inicio (acta de entorno):

| Plataforma | Estado previsto | Notas |
|---|---|---|
| Chromium (Playwright) en Windows 11 | **AUTO** | única vía con `showDirectoryPicker` real automatizable; la selección de carpeta exige un gesto y un diálogo del sistema, por lo que la parte con carpeta real es **MANUAL** y la automática usa el adaptador de carpeta privada del origen (OPFS) donde el motor lo admita |
| Chrome / Edge de escritorio (Windows) | **MANUAL** | permisos de carpeta reales, recarga, cierre del navegador |
| Chrome en macOS | **MANUAL / BLOQUEADO si no hay equipo** | el proyecto se usa en macOS y Windows; si no hay Mac durante la fase, queda BLOQUEADO y declarado |
| Firefox y WebKit (Playwright) | **AUTO limitado** | no implementan `showDirectoryPicker`: se evalúa que la carpeta versionada **degrade con un mensaje** y la sección experimental no rompa; no se afirma soporte |
| Móvil/tableta | **BLOQUEADO** | fuera de alcance de esta fase salvo disponibilidad real; se declara |

## 4. Matriz de escenarios
Prefijos: A = automático, M = manual. «Aceptación» es el criterio de PASS; cualquier otra cosa es FAIL.

### 4.1 Rutas de paquete
| Id | Tipo | Escenario | Aceptación |
|---|---|---|---|
| V-01 | A+M | Exportar `versions` de una carpeta con ≥3 versiones y reimportar en carpeta nueva | los commits conservan su identidad original; la cadena se verifica; HEAD coincide; el IFC abierto es byte a byte el de origen |
| V-02 | A+M | Exportar `project` con planos vinculados y guardados; reimportar y restaurar | los archivos restaurados coinciden por SHA-256; nada sobrescrito; los ausentes quedan listados con causa |
| V-03 | A | `project` con recursos faltantes (`with-missing-resources`) | se importa y muestra «con recursos pendientes», nunca «completo» |
| V-04 | A+M | Paquete recibido con alcance `chain-to-head` y versiones fuera de la cadena (`outsideChain`) | la interfaz lo muestra como declarado por la fuente; no ofrece abrirlas |
| V-05 | A+M | `recovery-partial`: abrir y comprobar que es **solo lectura** | no existe botón de importar ni de guardar; la API (`importPackage`) lo rechaza al intentarlo desde un guion; nada se escribe en ninguna carpeta |
| V-06 | A | Paquete corrupto: un byte alterado en cada región (cabecera, commit, IFC, recurso, directorio central), truncado, ZIP no canónico | rechazo con causa, sin escritura, sin estado intermedio |
| V-07 | A | Paquete de formato 1 y de formato desconocido | formato 1 se lee con `outsideChain` «desconocido»; formato futuro se rechaza |

### 4.2 Adopción, permisos y recarga (carpeta real)
| Id | Tipo | Escenario | Aceptación |
|---|---|---|---|
| F-01 | M | Elegir carpeta vacía → importar → `advanced-by-other` → primer guardado | pide la confirmación existente; sin ella cero escrituras; con ella el commit nuevo cuelga de la historia importada |
| F-02 | M | Cerrar y reabrir el navegador tras importar | la carpeta vuelve a pedir permiso; sin permiso no hay lectura ni escritura; con permiso, el estado se reconstruye de la carpeta, no de la sesión |
| F-03 | M | Revocar el permiso del sitio durante una importación | la carpeta queda `blocked` sin HEAD; reintentar completa solo si todos los commits son del mismo paquete |
| F-04 | M | Cortar la importación (cerrar la pestaña) en mitad | sin HEAD, la carpeta es recuperable y no parece un proyecto completo |
| F-05 | M | Carpeta no vacía o con otro `projectId` elegida como destino | rechazo con causa, sin escribir |
| F-06 | M | Descargar una versión leída y compararla con su commit | la huella coincide; si se altera el archivo en disco antes de leerlo, se detecta |

### 4.3 Colisiones y copias divergentes
| Id | Tipo | Escenario | Aceptación |
|---|---|---|---|
| C-01 | A+M | Dos `Grundriss.pdf` de plantas distintas y bytes distintos en un paquete `project`; restaurar | no se escribe ninguno sin elección expresa; con elección se guarda uno y el otro sigue bloqueado y en el paquete; recarga e importación repetida no cambian nada |
| C-02 | A | Almacén ya con otro archivo bajo la misma clave | `store-has-different-file`, nunca sobrescribe |
| C-03 | A | Escritura concurrente de dos pestañas sobre la misma clave | una gana con «poner si no existe»; la otra informa; ningún byte pisado |
| **C-04** | A+M | **Dos copias A/B del mismo proyecto (mismo `projectId`, misma `Identification`) con archivos vinculados distintos, en el mismo navegador** (requisito del arquitecto) | cada copia ve su archivo; ninguna contamina a la otra; la restauración de A no escribe sobre lo que B ya tenía |
| C-05 | M | Revinculación con archivo correcto, con archivo distinto (mismatch), vacío, y con nombre compartido | veredictos `verified` / `mismatch` / `unverifiable` correctos; sin huella nunca «verificado»; el IFC no se escribe |
| C-06 | A+M | Copias de carpeta divergentes (A y B partieron del mismo HEAD) | bifurcación detectada; guardado bloqueado hasta resolver |

### 4.4 Identificación de proyecto y robustez de la interfaz
| Id | Tipo | Escenario | Aceptación |
|---|---|---|---|
| U-01 | A | Nombres hostiles dentro del paquete (`@constructor`, `__proto__`, nombres muy largos, sustitutos sueltos, `|`) | la tarjeta no se rompe; ningún texto se suplanta |
| U-02 | A | Interfaz en DE/EN/ES de cada estado | textos presentes, sin marcadores sin rellenar; capturas archivadas |
| U-03 | A | Producción: build sin ninguna cadena experimental y `check:dist` limpio; experimental las contiene y `check:dist` la rechaza | las dos compilaciones reales cumplen (control positivo) |
| U-04 | A | Regresión: F02/F14 de producción idénticos a la referencia de P1-05b′ | sin diferencias |

### 4.5 Navegadores sin carpeta
| Id | Tipo | Escenario | Aceptación |
|---|---|---|---|
| N-01 | A | Firefox y WebKit: abrir el editor y la sección experimental | no hay error de página; la carpeta versionada dice que no está disponible; nada falsamente «soportado» |

## 5. Medición de memoria, tamaño y tiempo
**Pregunta que se contesta:** ¿mantiene el motor de paquetes en memoria (techo por defecto 128 MiB, techo de formato 256 MiB, perfil ZIP STORED con 1 024 entradas y 50 MiB por entrada) un margen real con proyectos de tamaño real, o hay que reducir los límites antes de activar?

**Procedimiento (sin cifras previas):**
1. **Corpus.** Fixtures sintéticos de tamaño creciente (IFC generados y rellenados de forma determinista; recursos PDF/DXF) para fijar la curva, más **N modelos reales aportados por el propietario fuera del repositorio** (si no se aportan, la medición con datos reales es BLOQUEADA y se declara; la curva sintética no la sustituye).
2. **Qué se mide**, por tamaño de proyecto: (a) exportar `versions`, (b) exportar `project`, (c) `verifyPackage`, (d) `importPackage` a carpeta, (e) `openVerified` con `verifyChain`, (f) restaurar recursos. Para cada operación: tiempo de reloj, **pico de memoria del JS** y memoria del proceso del navegador.
3. **Cómo se mide.** Chromium con Playwright: `performance.measureUserAgentSpecificMemory()` cuando el origen esté aislado entre orígenes, y `performance.memory` y CDP `Performance.getMetrics`/`HeapProfiler` como contraste; muestreo del proceso del navegador por el sistema (Administrador de tareas / `Get-Process`) durante la operación. Se registra qué instrumento dio cada cifra y su resolución. Cada punto se repite **≥5 veces** y se informa la mediana y el máximo, no un único valor.
4. **Tamaños.** Se parte del tamaño de los modelos reales del propietario y se escala por pasos hasta el fallo o hasta el techo de formato; se registra **dónde se rompe y cómo** (error limpio por `maxBytes` frente a caída de pestaña).
5. **Presupuesto.** Se calcula cuántas copias del contenido coexisten en memoria durante cada operación (bytes de entrada, vistas, IFC decodificado, bytes del commit) y se compara con lo medido: una discrepancia grande es un hallazgo.
6. **Decisión.** Con la evidencia, una propuesta de límites con su justificación. **Regla de salida:** si el pico medido con proyectos reales deja menos de un margen acordado con el arquitecto frente al techo de 128 MiB (margen que se fija **antes** de medir, no después), se **reduce** el límite antes de activar y se documenta en un ADR. Si la memoria de la pestaña se agota antes de alcanzar el techo, el techo no protege y se baja.

## 6. Sesión manual real
Guion en `scripts/e2e/manual/` (documento, sin datos reales): preparación del entorno, ejecución de F-01…F-06, C-04, C-05 y V-01/V-02/V-05 con carpeta y navegador reales, y acta por escenario: fecha, navegador y versión, sistema, SHA evaluado, resultado (PASS/FAIL/BLOQUEADO), observaciones y evidencia (capturas sin datos privados, huellas). La persona que ejecuta firma el acta con su nombre; Claude no la rellena por ella.

## 7. Criterios de aceptación de la fase
1. Todos los escenarios AUTO ejecutados en el SHA evaluado con resultado registrado; ninguno omitido en silencio; si un escenario no puede automatizarse, se pasa a MANUAL o BLOQUEADO con motivo.
2. Todos los escenarios MANUAL ejecutados en al menos Chrome o Edge en Windows, con acta; macOS en acta o BLOQUEADO declarado.
3. C-04 (copias A/B en el mismo navegador) ejecutado con resultado; su resultado alimenta la ADR-P1-06-03 corregida.
4. Medición de §5 completa con datos reales, o declarada BLOQUEADA por falta de modelos; en ambos casos con propuesta de límites o con la razón de no proponerla.
5. Cualquier FAIL abre un `TD-P1-06d-NN` o un bloqueo con evidencia; **P1-06d se cierra con «resultados» aunque haya FAIL**, pero no se declara apta para activar mientras exista un FAIL sin deuda decidida.
6. Informe final en #100 con SHA, resultados por escenario, mediciones, límites propuestos, deudas y decisiones pendientes. Sin cambios de producción, spec, `ifcopenshell.txt`, PR #95 ni evidencias históricas.

## 8. Entregables y orden
d.0 acta de entorno y corpus (sin código de producción) · d.1 scripts AUTO de la matriz (`scripts/e2e/p1-06d-*.mjs`) · d.2 medición (scripts + resultados en `02-DOCS/wiki/sdd/evidence/p1-06d/`) · d.3 guion y actas manuales · d.4 informe y FTD. Cada subentrega en su PR y con auditoría independiente de lectura.

## 9. Decisiones que necesito del propietario antes de empezar
1. Autorización expresa de P1-06d.
2. Modelos IFC reales para medir (fuera del repositorio) o declarar la medición real BLOQUEADA.
3. Disponibilidad de un Mac y, si se quiere, de un dispositivo móvil; de lo contrario quedan BLOQUEADOS.
4. Con el arquitecto: el margen de memoria que se considera aceptable (se fija antes de medir).
