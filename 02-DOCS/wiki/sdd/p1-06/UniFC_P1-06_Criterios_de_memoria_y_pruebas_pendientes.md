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
