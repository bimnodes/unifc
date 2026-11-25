# P1-06 — Criterios de memoria del arquitecto y pruebas pendientes

Estado: **registro documental**. Los criterios son del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7085645011)); este documento los transcribe y enumera lo que falta medir, sin añadir cifras ni resultados. **No es una autorización de producción** ni de P1-07.

## 1. Decisión del arquitecto (criterio provisional)
- El presupuesto de paquete de **128 MiB** se mantiene **solo como límite operativo provisional del entorno experimental de escritorio**.
- El techo de formato de **256 MiB no es presupuesto de importación**, y una verificación a 225 MiB **no valida** importar ni exportar a ese tamaño.
- Para tamaños superiores y dispositivos no ensayados: **ningún incremento de límites**. El umbral de 128 MiB **no se activa automáticamente** en todos los dispositivos.
- Si aparecen fallos o picos por encima de la puerta: proponer un presupuesto menor o una arquitectura en streaming **antes de P1-07**.
- **TD-P1-06d-05** (comprobar `file.size` antes de `arrayBuffer()`) es **prerequisito mínimo** (ver `UniFC_P1-06e_Propuesta_Correcciones_v0.1.md` §2).

## 2. Puerta provisional para decidir una futura activación
Entorno de referencia: **desktop equivalente al medido** (Windows/Chromium, 32 GiB). Para **cada** operación de importación o exportación con paquete de hasta 128 MiB:

| Criterio | Umbral |
|---|---|
| Fiabilidad | sin caída de pestaña, sin corrupción (re-exportado idéntico byte a byte) |
| Repetición | **≥3 ejecuciones por carga representativa** |
| Memoria incremental de la operación | preferentemente **≤ 3,5 × tamaño del paquete** |
| Pico del proceso en el ensayo de ≈121 MiB | **≤ 1 GiB** |
| Se informa **por separado** | conjunto de procesos, montón de JS, memoria no cubierta por el instrumento |

Son **criterios de evaluación**, no una garantía universal.

## 3. Mediciones obligatorias que aún faltan
1. Paquetes **`project` con recursos reales o representativos** (P1-06d no los midió, ni con muchas entradas).
2. **Ciclo completo** acumulado: inspección → importación → re-exportación **sin reiniciar a mitad**.
3. **Al menos un desktop con RAM moderada (p. ej. 8 GiB)** si se pretende soportarlo.
4. **IFC reales o representativos** (compresión y fragmentación distintas de un relleno sintético).
5. Repetición ≥3 por carga (P1-06d hizo una ejecución por caso).
6. Instrumento: la memoria de compromiso (`PeakPagefileUsage`) devolvió 0 y **no se midió**; el muestreo corre en el hilo principal y da cotas inferiores; no cuenta Blob/File ni OPFS. Mejorar o declarar el hueco.

Si no hay hardware o archivos disponibles: **BLOCKED**, sin afirmar generalización.

## 4. Lo medido en P1-06d, contra la puerta (sin reinterpretarlo)
Datos de `measurements-*.json`, **una ejecución por caso, IFC sintéticos, una máquina de 32 GiB**:
| Dato | Valor medido | Criterio | Lectura |
|---|---|---|---|
| Extra al importar (35×3, 121,2 MiB) | +243 MiB = ×2,0 | ≤ ×3,5 | dentro, **con una sola ejecución** |
| Extra al re-exportar (35×3) | +283 MiB = ×2,34 | ≤ ×3,5 | dentro, una ejecución |
| Peor factor medido (42×1, una versión grande) | ×3,0 al importar y al re-exportar | ≤ ×3,5 | dentro; **no se buscó el peor caso** |
| Pico de proceso (35×3) | 889 MiB (línea base ≈360) | ≤ 1 GiB | dentro, una ejecución, sin `project` |
| Repetición ≥3 | **no hecha** | ≥3 | **pendiente** |
| `project`, ciclo completo, RAM moderada, IFC reales | **no medidos** | obligatorios | **BLOCKED / pendiente** |

Conclusión: **la puerta no está superada ni suspendida**; faltan las mediciones de §3. Lo medido no contradice el criterio, pero tampoco lo cumple del todo.

## 5. Plan de pruebas pendientes (ejecuta una persona con el material)
| Id | Prueba | Necesita | Estado |
|---|---|---|---|
| MEM-1 | Escalera 1×3…35×3, **3 repeticiones**, mismo arnés | máquina de referencia (ya disponible) | pendiente de autorización de ejecución |
| MEM-2 | Paquetes `project` con recursos representativos (varios PDF/planos, algunos grandes) hasta 128 MiB | archivos de ensayo | pendiente |
| MEM-3 | Ciclo completo inspección→importación→re-exportación sin reiniciar, 3 ejecuciones | MEM-2 | pendiente |
| MEM-4 | IFC reales/representativos (varios tamaños y tipos), **fuera del repositorio**, con permiso de su dueño | modelos del propietario | **BLOCKED** hasta que se aporten |
| MEM-5 | Desktop de RAM moderada (8 GiB) con el mismo protocolo | equipo | **BLOCKED** hasta que exista |
| MEM-6 | Safari/macOS y móvil: solo para registrar comportamiento; **no** para ampliar límites | equipos | **BLOCKED** |
| MEM-7 | Tras TD-P1-06d-05: verificar que rechazar un paquete grande ya no cuesta montón | corrección autorizada | pendiente |

Cada resultado se publica con su JSON, instrumento, entorno y los fallos, sin sustituir las evidencias de P1-06d.

## 6. Estado por escenario — actualización del 2026-11-25

Las secciones anteriores conservan los resultados originales y la puerta de evaluación. Los resultados siguientes se limitan a las cargas y entornos publicados. GC significa recolección de basura. Las métricas de memoria usada por el motor de JavaScript y sus búferes, memoria de trabajo por proceso, memoria conjunta y memoria comprometida se interpretan por separado. [MEM-2/3](https://github.com/bimnodes/unifc/issues/100#issuecomment-7155518823) · [MEM-4 natural](https://github.com/bimnodes/unifc/issues/100#issuecomment-7158376853)

| Escenario | Evidencia publicada y estado actualizado |
|---|---|
| MEM-1 | **Sintético, auditado:** `versions` de 86,5 y 121,2 MiB, tres ejecuciones por carga en escritorio de 32 GiB. Integridad byte a byte y métricas provisionales favorables para esas cargas. Los JSON auditados carecían de SHA del código y la memoria comprometida quedó sin medir. [25×3](https://github.com/bimnodes/unifc/issues/100#issuecomment-7145308952) · [35×3](https://github.com/bimnodes/unifc/issues/100#issuecomment-7145352386) |
| MEM-2 | **Sintético, auditado:** `project` de 120 MiB con tres PDF sintéticos, 3/3 con recursos íntegros. La cobertura con archivos representativos sigue pendiente. [Auditoría MEM-2/3](https://github.com/bimnodes/unifc/issues/100#issuecomment-7155518823) |
| MEM-3 | **Sintético, auditado:** ciclo completo del mismo `project`, sin reinicio intermedio, 3/3 con reexportación idéntica dentro de cada ejecución. Se cumplieron las métricas provisionales por proceso para esta carga. Quedan pendientes variedad de cargas y memoria comprometida. [Auditoría MEM-2/3](https://github.com/bimnodes/unifc/issues/100#issuecomment-7155518823) |
| MEM-4 | **IFC real, evidencia auditada de una carga:** `versions` de 25,4 MiB y una generación. Integridad funcional acreditada dentro de los ensayos descritos abajo. La etapa 1 está fusionada. La validación general de memoria sigue abierta. [Auditoría del IFC real](https://github.com/bimnodes/unifc/issues/100#issuecomment-7156156395) · [Cierre de etapa 1](https://github.com/bimnodes/unifc/pull/129#issuecomment-7160699106) |
| MEM-5 | **BLOCKED** para validar 8 GiB. La evidencia publicada de los ensayos anteriores corresponde a un escritorio de 32 GiB. [Cobertura del ensayo](https://github.com/bimnodes/unifc/issues/100#issuecomment-7155518823) |
| MEM-6 | **BLOCKED** para medición de memoria en Safari/macOS y móvil. M-14 aporta observaciones funcionales parciales en Chrome y Safari de macOS. [Síntesis manual](https://github.com/bimnodes/unifc/issues/100#issuecomment-7141759467) |
| MEM-7 | **Comprobación dirigida acreditada para el selector de paquetes:** el escenario P01 de #126 registró cero lecturas `arrayBuffer()` para archivos por encima del límite del contenedor. El alcance es el rechazo antes de leer el ZIP. `chooseFile` sigue como deuda separada. [Informe instrumentado](https://github.com/bimnodes/unifc/issues/100#issuecomment-7095481968) · [Dictamen](https://github.com/bimnodes/unifc/issues/100#issuecomment-7095616493) |

### MEM-4: integridad y memoria por modalidad

- **GC natural, base previa al #129, Edge con GPU NVIDIA:** 3/3 en integridad funcional auditada para el mismo IFC real. Incrementos de heap y búferes de 4,08× al importar y 3,77–3,79× al reexportar, por encima del objetivo preferente. El pico del proceso de renderizado fue 1035,3–1037,6 MiB, una señal operativa en esta carga de 25,4 MiB. La memoria de trabajo durante `inspect` quedó sin muestra en dos ejecuciones, conforme a la excepción acotada del dictamen. [Excepción de sondeo](https://github.com/bimnodes/unifc/issues/100#issuecomment-7158277169) · [Repetibilidad natural](https://github.com/bimnodes/unifc/issues/100#issuecomment-7158376853)
- **GC condicionado entre fases, rama auditada del #129:** 3/3 en integridad y repetibilidad del incremento de reexportación de 76,7 MiB (3,02×), frente a 101,9 MiB (4,01×) en una ejecución de referencia bajo ese protocolo. La comparación cuantifica el beneficio condicionado. En el piloto natural de la rama, la variación de GC impidió cuantificar el ahorro de pico y el proceso de renderizado siguió por encima de 1 GiB. [Repetibilidad condicionada](https://github.com/bimnodes/unifc/pull/129#issuecomment-7160319357) · [Auditoría post-fusión](https://github.com/bimnodes/unifc/pull/129#issuecomment-7160699106)
- **Informes pendientes de verificación directa:** los logs locales de la puerta previa a la fusión del #129 se comunicaron sin adjuntar para cotejo independiente. Los perfiles brutos del diagnóstico de CPU/OPFS citado en el issue tampoco se aportaron en ese dictamen. Se registran como informes, separados de las mediciones auditadas. [Puerta previa a fusión](https://github.com/bimnodes/unifc/pull/129#issuecomment-7160451666) · [Diagnóstico CPU/OPFS](https://github.com/bimnodes/unifc/issues/100#issuecomment-7157071216)

**Estado de la puerta:** abierta. El presupuesto de 128 MiB sigue siendo provisional para escritorio experimental. Faltan cargas representativas, memoria comprometida y validación en los entornos pendientes. Las etapas 2 y 3 de MEM-4 siguen sin autorización y **P1-07 sigue en NO-GO**. [Dictamen post-fusión](https://github.com/bimnodes/unifc/pull/129#issuecomment-7160699106)
