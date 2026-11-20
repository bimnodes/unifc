# D37 — informe técnico de decisión: caracterización del respaldo, diseño de O2 y comparación de opciones (P1-04f-1b, PR #94)

**Solo medición y documentación. No se modificó ningún código de producto** (escritores, `composeIfc.ts`, coordinación de guardados, lectores) ni evidencias históricas, y no se tocó `ifcopenshell.txt`. **No aprueba D37, no implementa O2, B, avisos por tamaño ni nada funcional.** HEAD auditado de partida: `608ee66`. Fecha: 2026-11-20.
Convención: **MEDIDO** = hay una evidencia en este repositorio; **HIPÓTESIS** = razonamiento o estimación sin medición suficiente. Cifras: pico adicional por guardado (MiB sobre el RSS al empezar), mediana (máximo individual).

## 1. Caracterización del respaldo en Chromium (escenario `semicolon`)
El escenario: el IFC abierto ya contiene un conjunto de vistas cuyo nombre de nivel contiene un `;` (válido, y UniFC puede escribirlo). El patrón antiguo de propiedades se detiene en ese `;`, así que al volver a guardar las vistas O1 recurre a la cadena antigua (el respaldo). `scripts/perf/save-peak-browser-sweep.mjs --scenario semicolon`, `perf-o1d/browser/semicolon/` y `browser-report.md`. «Antes» = `8e081e7`; «O1» = HEAD corregido. 3 repeticiones por celda; RAM libre 8,8 GiB; **límite del navegador sin tocar (25 × tamaño ≤ 40 %): 50 y 100 MiB cupieron, 200 MiB omitido** (5000 MiB estimados > 40 % de 8,8 GiB), sin forzar. En esta sesión el guardado que usa el respaldo es el 3.º (las vistas).

| Abierto | Versión | G3 (usa el respaldo) | G4 | G5 | **Peor guardado** | RSS renderer abs. máx. | ms por guardado | RSS retenida tras GC (heap JS) |
|---|---|---|---|---|---|---|---|---|
| 50,4 | antes | 860 (862) | 718 (798) | 435 (455) | 860 (862) | 1335 (1336) | 1893 (2007) | 291 (295) (2) |
| 50,4 | O1 | 884 (898) | 455 (455) | 458 (483) | 884 (898) | 1332 (1342) | 1758 (2052) | 287 (288) (2) |
| 100,8 | antes | 1895 (1915) | 1512 (1513) | 1205 (1208) | 1895 (1915) | 2577 (2595) | 3736 (4082) | 477 (477) (2) |
| 100,8 | O1 | 1713 (1714) | 1086 (1108) | 809 (**1208**) | 1713 (1714) | 2398 (2400) | 3535 (4277) | 479 (481) (2) |

Lectura (MEDIDO):
1. El guardado que usa el respaldo cuesta **lo mismo que antes de O1** (884 frente a 860 a 50 MiB, +3 %, dentro del ruido; 1713 frente a 1895 a 100 MiB, −10 %): O1 no empeora la memoria de la ruta irregular y no la mejora. Pico del peor guardado: **17,5 × (máx 17,8 ×) el tamaño a 50 MiB y 17,0 × a 100 MiB**, frente al 8,8-10,0 × de la ruta normal (`perf-o1c/browser-report.md`).
2. Los demás guardados mejoran como en el caso normal (G4: 718 → 455 a 50 MiB, 1512 → 1086 a 100 MiB), **salvo la variabilidad**: el G5 a 100 MiB con O1 tiene mediana 809 pero **un máximo de 1208**, igual al del código anterior; con 3 repeticiones no se puede decir que ese guardado haya mejorado de forma fiable. **Una mediana no es una garantía.**
3. El tiempo no cambia de forma apreciable (≈ 3,5 s a 100 MiB) y la RSS retenida tras GC es idéntica (479 frente a 477 MiB; el heap JS vuelve a +2 MiB): el pico es transitorio.
4. El respaldo no añade en Chromium un peor caso que el que ya existía en `8e081e7`. El coste extra de O1 al usarlo (≈ +15 % de tiempo, medido en Node en `perf-o1c`) no se distingue del ruido del navegador (3535 frente a 3736 ms).

## 2. Diseño de O2 (solo propuesta)

### 2.1 Flujo exacto de bytes y textos por guardado (código actual)
`IFCViewer.tsx:440` llama a `composeIfcBytes` (`src/projectSetup/composeIfc.ts:42-56`) con `snap.src.bytes` (el origen: **un `Uint8Array`**, 1 × el tamaño del archivo). Cada escritor recibe bytes y devuelve bytes; **cada uno decodifica y vuelve a codificar el archivo completo**:

| Orden | Escritor (archivo:línea) | Cuándo | Operaciones sobre el texto completo | Sale |
|---|---|---|---|---|
| 1 | `writeProject` (`ifcNativeWrite.ts:92`) | siempre | `decodeBytes` (T1) → `applyNative` (`applyEdits`, concatenación `out += …`, `ifcNativeWrite.ts:67`) → `writeSetupText` (O1: `Cuts.apply` + `join`; luego `slice+insertar+slice`) → `encodeText` | bytes B1 |
| 2 | `writeCatalog` (`ifcCatalogWrite.ts:11`) | si cambió el catálogo | `decodeBytes` → **2 × `text.replace`** (`GROUP`, `RELATION`, copias completas) → escaneo del mayor `#id` → `slice+insertar+slice` → `encodeText` | B2 |
| 3 | `writePlanPlacements` (`ifcPlans.ts:93`) | si cambió un plano | `decodeBytes` → por plano `pattern.test` + `text.replace` → `encodeText` solo si cambió | B3 (o el mismo B2) |
| 4 | `writeUnits` (`ifcUnits.ts:41`) | si cambiaron | `decodeBytes` → `writeUnitsText` (O1) → `encodeText` | B4 |
| 5 | `writeViews` (`ifcViews.ts:95`) | si cambiaron | `decodeBytes` → `writeViewsText` (O1) → `encodeText` | B5 |

`decodeBytes` (`ifcSetup.ts:28`): `TextDecoder('windows-1252')` y un `RegExp.test` de todo el texto para remapear 0x80-0x9F; `encodeText` (`ifcSetup.ts:89`): un bucle `charCodeAt`. Cada uno crea **1 ×** el tamaño (MEDIDO en D37 `perf-d37/README.md` §3 «Primitivas»: decodificar +1,0 × y 21-27 ms a 52 MiB; codificar +1,0 × y 64-68 ms). Un guardado típico de la interfaz cambia **un** grupo, así que ejecuta 2 escritores (1 + el del grupo); un primer guardado o «todo» ejecuta hasta 5.
Tras el guardado, `adoptAfterSave` (`saveSession.ts:67`) deja `Src { bytes: data, diskBytes: data }` (el **mismo** buffer: 1 × retenido, MEDIDO «memoria viva» ≈ 1,0 × en todos los informes).

### 2.2 Copias simultáneas y tiempo de vida
Dentro de un escritor, en su punto más alto coexisten (HIPÓTESIS razonada desde el código, no medida copia a copia): bytes de entrada A (1 ×) + texto decodificado T (1 ×) + el texto editado T′ (1 ×; una cadena de V8 en árbol, p. ej. `slice+insertar+slice` o `applyEdits`, se aplana —otra copia— al ejecutar una expresión regular o `charCodeAt`) + los bytes de salida B (1 ×) ≈ **4-5 ×**. Entre escritores: `composeIfcBytes` guarda `written`, `withCatalog`, `withPlans`, `withUnits` como `const` hasta devolver (`composeIfc.ts:43-52`); lo que `writeCatalog` recibe (B1) sigue siendo alcanzable mientras corren los demás, y V8 solo libera las cadenas temporales en una recolección mayor (D37 §3: «el pico depende de cuántas copias se acumulan antes de esa recolección»). MEDIDO: el pico por etapa del peor guardado con O1 (`perf-o1/node-o1-report.md`): `writeProject` 210 / 514 MiB y `writeCatalog` **367 / 822 MiB** a 52 / 103 MiB (un escritor «suma lo suyo sobre lo que el anterior dejó sin recolectar»).
Además (MEDIDO ahora, Node, `readers-peak-*.json`): tras adoptar los bytes, **seis lectores** (`readProjectId`, `readPlanRefs`, `readViews`, `readStructure`, `readCatalogSelection`, `readUnits`; `IFCViewer.tsx:195-338`, `useMemo` sobre `ifcBytes`) **decodifican cada uno el archivo entero** (`decodeForReading` ≤ 256 MiB): pico extra de **314 MiB (6,0 ×) a 52 MiB y 562 MiB (5,5 ×) a 103 MiB** seguidos, 0,3-0,6 s; `readStructure` por sí solo 2 ×. Esto ocurre **fuera de la ventana que miden los benchmarks de guardado** (clic → escritura confirmada) y de `composeIfcBytes`, pero en la misma sesión y justo después del guardado: **no está en el presupuesto de ninguna cifra de D37 y no se midió en el navegador**.

### 2.3 Alternativas para reducir copias sin cambiar la semántica
| Id | Idea | Qué cambia | Copias que quita |
|---|---|---|---|
| O2-a | **Cadena de texto**: `composeIfcBytes` decodifica una vez, pasa el texto por variantes `*Text` (ya existen `writeSetupText`, `writeUnitsText`, `writeViewsText`; faltan `writeCatalogText`, `writePlanPlacementsText` y la parte nativa de `writeProject`) y codifica una vez | `composeIfc.ts` + escritores de catálogo, planos y proyecto (variante de texto; las funciones de bytes pasan a delegar) | hasta 4 pares decodificar/codificar de 5 (en un guardado de un solo grupo: 1 par de 2) |
| O2-b | **Higiene de referencias** en `composeIfcBytes`: `let` encadenado en vez de cuatro `const`, para que ni B1 ni B2 sigan alcanzables | solo `composeIfc.ts` | 0-2 buffers vivos a la vez; HIPÓTESIS: V8 puede o no liberarlos antes de volver |
| O2-c | **Catálogo en una pasada** (el mismo método de rangos de O1 para `GROUP`/`RELATION`) | solo `ifcCatalogWrite.ts` | las 2 `replace` que quedan (MEDIDO: 2 copias en el guardado 5 de `perf-o1/replace-count/`) |
| O2-d | Unir el aplanado y el recorte final (`slice+insertar+slice`) con `Cuts.apply` | `ifcSetup.ts`, `ifcProjectPset.ts`, `ifcCatalogWrite.ts` | 1 aplanado por escritor |
| O2-e | **Lectores**: una sola decodificación compartida tras adoptar (p. ej. caché por `Uint8Array`, como ya existe `readingCache` para archivos grandes) | lectores / `IFCViewer.tsx` | de 6 decodificaciones a 1 en `useMemo`; **no es parte de `composeIfc`** |
| — | Trabajar sobre bytes por tramos (O3) | todos | fuera de alcance; no se diseña aquí |

### 2.4 Módulos que habría que modificar (por etapa, §2.9)
`composeIfc.ts`; `ifcNativeWrite.ts` (`writeProject`/`applyNative` en texto); `ifcCatalogWrite.ts`; `ifcPlans.ts` (`writePlanPlacements`); según la etapa `ifcSetup.ts`/`ifcProjectPset.ts` (O2-d); y para O2-e `ifcSetup.ts` (`decodeForReading`) o el visor. **No** `saveCoordinator.ts`, `saveSession.ts` ni los lectores de campo.

### 2.5 Estimación: hipótesis frente a mediciones
**Medición de un experimento, no de una implementación** (`scripts/perf/save-peak-profile.mjs --chain text-all`, `perf-o1d/node-o2-estimate-report.md`; Node, IFC normal, 3 repeticiones, mismo equipo): la cadena de texto —un `decodeBytes`, `writeSetupText`, una copia del escritor de catálogo **en texto con sus 2 `replace` sin cambiar**, `writeUnitsText`, `writeViewsText` y un `encodeText`; **no aplica la parte nativa de `writeProject` ni compara bytes**—:

| Abierto | Cadena | G1 | G2 (cat.) | G3 | G4 | G5 (cat.) | **Peor guardado** | RSS abs. máx. | ms por guardado (mediana) |
|---|---|---|---|---|---|---|---|---|---|
| 52,4 | producción (O1) | 192 (195) | 328 (328) | 262 (262) | 314 (314) | 367 (367) | 367 (367) | 674 (674) | 551 |
| 52,4 | text-all | **88** (88) | 225 (328) | 262 (263) | 314 (314) | 367 (367) | 367 (367) | 674 (674) | **435** |
| 102,8 | producción (O1) | 393 (401) | 617 (704) | 617 (617) | 719 (719) | 822 (822) | 822 (822) | 1230 (1230) | 1059 |
| 102,8 | text-all | **84** (96) | 410 (515) | 514 (514) | 411 (412) | 514 (720) | **515 (720)** | **922 (1127)** | **826** |

MEDIDO en ese experimento: (i) **G1, G4 y la duración mejoran** (G1 −55 % / −79 %; G4 a 100 MiB −43 %; −21/−22 % de tiempo por guardado); (ii) **a 50 MiB el peor guardado no cambia (367)**: lo marca el catálogo (G5), cuyas 2 `replace` siguen ahí; (iii) a 100 MiB el peor guardado baja de 822 a 515 en la mediana (−37 %) pero **el máximo individual baja solo de 822 a 720 (−12 %)** y el RSS absoluto máximo de 1230 a 922 (−25 %; máximo 1127). 200 MiB: **no medido en este experimento** (la regla de seguridad lo omitió con 8,8 GiB libres).
HIPÓTESIS (sin medir): (a) O2-a **más** O2-c (catálogo en una pasada) llevaría los guardados de catálogo al nivel de los de unidades/vistas (≈ 260-310 MiB a 50 MiB, ≈ 410-520 a 100 MiB), es decir, un peor guardado de ≈ 5-6 × el tamaño en la ruta normal; (b) la parte nativa de `writeProject` (no incluida) suma una copia más; (c) en Chromium el tiempo es 3-4 × el de Node por una causa **no explicada** (D37 §6), así que la mejora de tiempo del experimento de Node no se puede trasladar; (d) la ruta irregular (respaldo) **no** mejora con O2-a salvo en los pares decodificar/codificar; (e) O2-e quitaría el pico de los lectores (≈ 5,5-6 × → ≈ 2 ×, HIPÓTESIS por decodificar una vez; `readStructure` seguiría duplicando).

### 2.6 Riesgos (GlobalId, entidades, orden, codificación, excepciones)
- **GlobalId.** `writeProject`, `writeUnits` y `writeViews` toman `newGuid`; **`writeCatalog` usa el generador global** (`ifcGuid.ts`, hallazgo de f-1 en `composeIfcFixture.ts`). El orden de las llamadas al generador es el de la cadena; la cadena de texto no lo cambia, **siempre que las etapas se ejecuten en el mismo orden y no se llame al generador de más ni de menos**. Hay que fijar ambas fuentes en la prueba (como hace `composeDeterministic`).
- **Entidades y `#id`.** Cada escritor calcula el mayor `#id` sobre **su** texto de entrada: igual en la cadena de texto si el texto intermedio es el mismo. Es el punto donde un cambio de orden o una copia mal recortada produciría ids distintos (el primer guardado debe seguir dando `97ccf567…`).
- **Orden de escritura.** Lo añadido va antes del último `ENDSEC;` en cada etapa, en el orden de etapas.
- **Codificación.** Hoy cada frontera hace `encodeText` → `decodeBytes`. Es la **identidad** si el texto solo contiene caracteres ≤ 0xFF (lo que los escritores emiten: `encodeStepString` fuerza ASCII); un carácter > 0xFF se truncaría con `& 0xff` **en cada** frontera hoy y **una sola vez** al final en O2: sería una diferencia silenciosa. Hay que probar la identidad `decodeBytes(encodeText(t)) === t` para los textos de la prueba, incluidos bytes 0x80-0x9F (remapeo `REMAPPED`) y ≥ 0xA0, y vigilar que ningún escritor produzca > 0xFF.
- **Excepciones.** `writeProject` captura los errores de `applyNative` (`native = false`) y sigue; `writeSetupText` lanza «No IfcProject found…»; `writeCatalog` lanza «Not a STEP file: no ENDSEC». Con una cadena de texto el error de una etapa descarta igualmente todo el resultado (`composeIfcBytes` lanza). `writeNative` devuelve los **mismos bytes** si falla; en texto sería devolver el mismo texto: misma semántica, pero hay que preservar el valor `native`.
- **`writePlanPlacements`** devuelve el mismo objeto si no cambió nada: en texto, el mismo texto (sin diferencia observable).
- **Memoria.** Una cadena de texto única de 256 MiB (el límite de lectura `WHOLE_FILE_LIMIT`) se acerca al máximo de una cadena JS (~512 MB): hoy ya existe por escritor, pero se mantiene viva más tiempo (T durante toda la cadena en vez de por etapa). HIPÓTESIS a medir; es el riesgo de memoria **opuesto** (menos picos, pero T vivo todo el guardado).

### 2.7 Impacto sobre F01, S01–S40, S33b, F02 y planos
- **F01** (`composeIfc.test.ts`, hashes dorados de 33 combinaciones sobre `legacyCompose`): es **el oráculo directo**: la cadena de texto debe darlos sin tocar los dorados.
- **S01–S40 / S33b:** operan sobre la política de guardado (`saveSession`, `saveCoordinator`), no sobre los bytes internos: **no cambian si los bytes son idénticos**; hay que re-ejecutarlos como regresión (32/32 E2E + unitarias).
- **F02 / S13:** el primer guardado debe seguir dando `97ccf56779f7367fa050830c14fbd1daf6f47339ab14144878c55ba1f0b62442` (`compare-successive-f02.mjs`); S32 (conservación en guardados sucesivos) se re-ejecuta.
- **Planos (S11, S22, S29):** `writePlanPlacements` pasa a texto; `pdf-snap` y `successive-saves-plans.mjs` son la regresión.

### 2.8 Pruebas de equivalencia y controles negativos imprescindibles
1. Contra `legacyCompose` (copia congelada, `composeIfcFixture.ts`) **byte a byte**, con GlobalId inyectado y el global fijados: los 33 casos de F01 + las 16 combinaciones de grupos × 5 guardados sucesivos × los documentos del corpus de O1 (IFC2x3 e IFC4, CRLF, una línea…) + archivos corrompidos con semilla (incluido el indicador `native` y los mensajes de error).
2. Identidad de codificación (§2.6) sobre textos con 0x80-0xFF.
3. Cuenta de llamadas (espías): **1** `decodeBytes` y **1** `encodeText` por `composeIfcBytes` con N grupos.
4. **Controles negativos:** invertir el orden de dos etapas debe **fallar** F01; inyectar un carácter > 0xFF en un escritor debe **fallar** la prueba de identidad; no fijar el generador global debe **fallar** la comparación del catálogo (como en f-1). Si un control negativo no falla, la prueba no sirve.
5. Memoria: el espía de `replace` de `o1Copies.test.ts` extendido al catálogo (0 sustituciones completas); mediciones Node y Chromium (50, 100, y 200 si la RAM lo permite) con medianas **y máximos**.

### 2.9 Etapas pequeñas e independientes (cada una con su equivalencia y su criterio de abandono)
| Etapa | Alcance | Independiente de | Qué mide |
|---|---|---|---|
| E0 | O2-b: higiene de referencias (`composeIfc.ts`, ~5 líneas) | todas | peor guardado y RSS máx. en Node/Chromium |
| E1 | O2-c: catálogo en una pasada (`ifcCatalogWrite.ts`) con copia congelada y control negativo, **= opción C** | E0, E2-E3 | G2/G5; copias 2 → 0 |
| E2 | Variantes `*Text` de catálogo, planos y proyecto; las funciones de bytes delegan (sin cambiar `composeIfc`) | E0, E1 | solo equivalencia (no cambia la memoria) |
| E3 | `composeIfcBytes` sobre texto (usa E2) | E0, E1 (mejor después de E1) | el efecto principal de O2-a |
| E4 | O2-e: decodificación compartida en los lectores | E0-E3 | pico tras guardar (seis lectores) |
Cada etapa se puede abandonar sin dejar la anterior inservible: E0, E1 y E4 se justifican por sí solas; E2 no cambia el comportamiento; E3 depende de E2.

### 2.10 Criterios para abandonar O2
Medidos con el mismo método que `perf-o1c` (Node y Chromium; 50 y 100 MiB; 200 MiB solo si cabe en el límite; medianas **y** máximos; ≥ 3 repeticiones; escenarios normal e irregular): se abandona **la etapa** si (a) cualquier byte difiere del oráculo sin explicación; (b) el peor guardado de la ruta normal no baja al menos un 20 % en la mediana **y** un 10 % en el máximo individual en Node y en Chromium, a 100 MiB; (c) el RSS absoluto máximo no baja al menos un 15 %; (d) el tiempo por guardado empeora más de un 10 % en cualquier tamaño; (e) aparece un carácter > 0xFF o un cambio de orden del generador de GlobalId; (f) en el experimento ya medido, a 50 MiB el peor guardado **no** mejora (§2.5): **O2-a sin E1 no basta a 50 MiB**, y esa combinación debe valorarse como una sola decisión. El umbral concreto lo fija la persona responsable de D37; estos son los mínimos propuestos para decidir.

## 3. Comparación de opciones para D37 (ninguna aprobada)
Medido hasta ahora con O1: ruta normal, peor guardado **7,0-8,0 × (Node) y 8,8-10,0 × (Chromium)** el tamaño; ruta irregular **11-12 × (Node) y 17-18 × (Chromium)** en el guardado afectado; RSS absoluta 10-13 × (normal) y hasta 16-18 × (irregular); memoria viva ≈ 1,0 × (ver `perf-o1c/README.md` §7 y esta §1). No se proponen cifras como garantía.

| | Ventajas | Riesgos | Alcance | Evidencias que faltan para aprobar D37 |
|---|---|---|---|---|
| **A. Conservar O1 y fijar un presupuesto con límites de tamaño explícitos** | Sin cambios de código; O1 ya es equivalente y está medida; el presupuesto se fundamenta en máximos conocidos | El presupuesto sería «x × el tamaño» con 17-18 × en la ruta irregular; Chromium con 3 repeticiones y máximos que se parecen al código anterior (G5 100 MiB, §1); lectores tras el guardado sin medir en el navegador; 200 MiB sin medir en Chromium | Solo decisión + documento; posible nota de producto si el límite es de tamaño | Chromium a 200 MiB en un equipo con más RAM libre; más repeticiones (≥ 5) en Chromium; medir el pico de los lectores en el navegador; criterio de cuál es el tamaño máximo soportado (¿200 MiB? el almacén versionado limita a 50 MiB, D2); otro equipo/navegador (Firefox, WebKit) |
| **B. Implementar O2 después, si se aprueba el diseño (§2)** | Quita pares decodificar/codificar; en el experimento: tiempo −21 %, G1 −55/−79 %, G4 −43 % a 100 MiB, RSS −25 % a 100 MiB | A 50 MiB **sin** E1 no mejora el peor guardado (§2.5); riesgo de GlobalId, orden, codificación (§2.6); cadena de texto viva todo el guardado (HIPÓTESIS); mejora real en Chromium sin demostrar (el tiempo del navegador no se entiende) | `composeIfc.ts` y tres escritores; se puede trocear (§2.9) | Un prototipo medido en Chromium; las pruebas de §2.8; criterios de §2.10 acordados antes |
| **C. Reducir solo las copias restantes del catálogo (E1)** | Cambio mínimo (un archivo, método ya probado en O1); quita las 2 copias que quedan; el catálogo es hoy el peor guardado a 50 MiB (367 frente a 262-315 de los demás) | Ganancia limitada: el resto de la cadena sigue (pares decodificar/codificar); el peor guardado pasaría a ser G4/G1 (HIPÓTESIS ≈ 15-30 % menos a 50 MiB, 12-25 % a 100 MiB) | `ifcCatalogWrite.ts` | Medición Node y Chromium tras implementarlo; copia congelada y controles negativos (como O1) |
| **D. Advertencias o limitaciones de tamaño** | No depende de la técnica; da una garantía por diseño del producto para archivos grandes | Cambia la experiencia y el alcance del producto (decisión de producto, no técnica); un umbral mal elegido molesta o no protege; la causa (picos de 7-18 ×) sigue ahí | Interfaz y textos (DE/EN/ES); posible límite duro | Definir el umbral con el tamaño real de los archivos de las personas usuarias (no está medido) y la RAM mínima soportada; criterios de UX; alinear con D2 (50 MiB del almacén) |

Observaciones transversales (MEDIDO/HIPÓTESIS): las opciones **no son excluyentes**: C es independiente y barata; A o D son decisiones de presupuesto que sirven con o sin B. **El efecto de los lectores tras el guardado (≈ 5,5-6 × en Node) es del mismo orden que el pico del guardado que se está presupuestando y no entra en ninguna de las cifras de D37**: cualquier presupuesto de «memoria por guardado» debería decir si lo incluye (E4 lo reduciría).

## 4. Evidencias y cómo reproducirlas
`perf-o1d/browser/semicolon/` (JSON por ejecución) y `browser-report.md`; `node-o2-estimate/` y `node-o2-estimate-report.md`; `readers-peak-50.json`, `readers-peak-100.json`. Scripts nuevos o ampliados (solo medición): `scripts/perf/o2-readers-peak.mjs`, `scripts/perf/o2-estimate-report.mjs`, la cadena `--chain text-all` de `save-peak-profile.mjs` (con la lógica del catálogo copiada en el script, **no** en `src`) y su opción en `save-peak-sweep.mjs`.
```
node scripts/perf/save-peak-browser-sweep.mjs --base <url antes> --fixed <url O1> --out <carpeta> --sizes 50,100,200 --reps 3 --scenario semicolon
node scripts/perf/save-peak-sweep.mjs --out <carpeta>/s100 --sizes 100 --reps 3 --configs fixed,fixed-text-all --scenario plain
node --expose-gc scripts/perf/o2-readers-peak.mjs --mb 50 --out <archivo.json>
node scripts/perf/o1-browser-report.mjs <carpeta> · node scripts/perf/o2-estimate-report.mjs <carpeta>
```
**Límites de esta sesión:** Node y el navegador se midieron en el mismo equipo con 8,8-9,2 GiB libres; Chromium con disco simulado y `.wasm` copiado a mano al `dist` servido con `vite preview` (no es prueba del despliegue de producción); el experimento `text-all` omite la parte nativa de `writeProject` y no compara bytes; 200 MiB no se midió ni en Chromium ni en este experimento (límite de seguridad respetado).
