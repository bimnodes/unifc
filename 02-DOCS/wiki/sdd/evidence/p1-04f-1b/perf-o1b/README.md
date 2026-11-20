# O1 — seguimiento de la auditoría (P1-04f-1b, PR #94) — DETENIDO por una diferencia real

Partida: `28b75ea`. **No se modificó ningún código funcional** (`ifcProjectPset.ts`, `ifcSetup.ts` intactos). Este seguimiento solo añade pruebas, un script de trazabilidad y estas evidencias. D37 sigue abierta; PR #94 sin fusionar.

## 1. Caso frontera: O1 NO es byte a byte idéntico en todos los archivos malformados
**Resultado: diferencia real encontrada y reproducida; el trabajo funcional se detiene aquí, a la espera de autorización.**

Pruebas (`src/projectSetup/o1Boundary.test.ts`, siempre contra la copia congelada de 8e081e7, GlobalId determinista, dos guardados seguidos por caso):
| Prueba | Resultado |
|---|---|
| Todas las permutaciones de los trozos de un conjunto (propiedades, unidades, conjunto, relaciones, otra entidad) × 3 separadores × escritores unidades/vistas/panel (≈ 50 000 documentos; ruta rápida y respaldo ejercitadas) | **0 diferencias** (cada frontera entre intervalos contiguos, en cada orden) |
| 8 casos a mano: sentencia del conjunto partida por un intervalo cortado (delante y detrás de la real), aguja `,#id);` a caballo de un corte, relación recortada, ids repetidos, sentencias pegadas | **0 diferencias** |
| 12 000 intercalados al azar (semilla 20261121): una sentencia partida en un espacio con otra entidad dentro | **34 diferencias** (unidades 16, vistas 18, panel 0) |
| Mínimo de unidades | **diferencia** |
| Mínimo del panel | **diferencia** |

**Mínimo de unidades** (entrada, dentro de `DATA;`; el conjunto es `Pset_UniFC_ProjectUnits`, se reescribe con unidades `mm,m2,m3,rad`):
```
#104 #107=IFCPROPERTYSINGLEVALUE('AreaUnit',$,IFCLABEL('b'),#104);
=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);
#110=IFCPROPERTYSET('G',$,'Pset_UniFC_ProjectUnits',$,(#107));
```
Antes (cadena antigua): se corta la propiedad `#107…;`; el texto acortado queda `#104 =IFCSIUNIT(…);`, una sentencia nueva; la unidad `#104` ya estaba en el conjunto «a borrar» (la propiedad apunta a ella) y su `drop` la encuentra y **la borra**. O1 (busca en el texto original, donde `#104` va seguido de `#107`, no de `=`): **la deja** (`#104 =IFCSIUNIT(…)` sobrevive) y los `#id` nuevos salen distintos (desde `#105`, frente a `#2` en el antiguo, porque la búsqueda del máximo ve otro texto).

**Mínimo del panel:** `#211 #201=IFCPROPERTYSINGLEVALUE(…);\n=IFCRELDEFINESBYPROPERTIES('H',$,$,$,(#1),#210);` con el conjunto `Pset_UniFC_ProjectSetup` `#210` que lista `#201`: la cadena antigua une `#211 =IFCRELDEFINESBYPROPERTIES(…)` al cortar `#201` y borra esa relación; O1 la deja.

**Causa.** Mi argumento de equivalencia («si una búsqueda sobre el texto acortado encuentra algo, sobre el original lo encuentra también, con el mismo comienzo») era **falso cuando el intervalo cortado está entre el número de la entidad y su `=`** (o entre `#n` y el tipo): el patrón `#id\s*=` o `#\d+\s*=\s*IFCREL…` de la cadena antigua casa tras unir las dos mitades, y sobre el original no existe. Mi guarda de «un resultado que toca un intervalo cortado» no lo ve, porque el resultado de O1 es «no encontrado». El caso teórico que dejé anotado (sentencia del conjunto partida por un corte) **no** era el único: esta es una variante más común (búsquedas por `#id`).

**Alcance.** Solo archivos **malformados**: una sentencia partida por otra entidad en medio, con la parte inicial (`#id` o `#n`) separada de `=` o del tipo. UniFC no escribe esto, y ninguno de los 241 documentos del corpus, los 130 000 archivos del fuzz ni las 50 000 permutaciones lo produce; solo el generador de intercalados lo encuentra (0,3 % de sus casos). **No se ha encontrado ninguna diferencia en un archivo bien formado.** Para ese tipo de archivo, además, el resultado antiguo (borrar una entidad que no es del conjunto o una relación ajena) es discutible: **O1 conserva más, no menos**. Pero no son bytes idénticos y la condición exigida era byte a byte.

**Arreglo candidato (no implementado, necesita autorización):** en `Cuts.add`, lanzar `Irregular` (→ cadena antigua) si el texto anterior al intervalo, saltando espacios, no termina en `;` ni es el inicio del archivo (en un archivo normal cada sentencia empieza tras un `;`). Eso cubre «el intervalo cortado empieza a media sentencia» y por tanto toda unión de mitades. Habría que volver a ejecutar las pruebas, el fuzz (con el generador de intercalados) y las mediciones, porque los archivos de una sola línea y otros formatos cambiarían de ruta. No lo he probado en una copia de trabajo: con la restricción de no tocar código funcional, es solo una propuesta razonada.

Estado de las pruebas: las 3 pruebas que fallan están marcadas `todo` (`{ todo: … }`): **`npm test` sigue en verde** (908 pruebas, 902 pasan, 0 fallan, 6 `todo`: 3 antiguos + 3 de esta diferencia), y la diferencia queda a la vista en la salida. Al corregir O1 pasarán solas.

## 2. Trazabilidad del fuzz
**Lo que realmente se conservaba:** de las «130 000 ejecuciones» del informe anterior **no se guardó ningún registro en las evidencias** (solo salida de terminal; el resumen de `pass 1` de las tandas largas estuvo en un archivo temporal fuera del repositorio). Ahora existe `scripts/o1-fuzz-trace.mjs`, que las **vuelve a ejecutar** (las mismas semillas y cantidades, mismo código) y deja `fuzz-trace.json`: semilla, cantidad, comando, código de salida, duración y hash de todos los resultados de cada tanda. Son **ejecuciones nuevas**, no una reconstrucción de las antiguas.
Resultado: 11 tandas (semillas 1-5 × 8 000 y 11-16 × 15 000), **130 000 archivos, todas `exitCode 0`**, mismo resultado que la copia congelada (la prueba compara cada paso). Comando: `node scripts/o1-fuzz-trace.mjs --out <archivo>`; detalle en `fuzz-trace.json`.
**Limitación que esto deja clara:** ese fuzz corrompe líneas de un archivo ya escrito por UniFC y **no produce** el caso de la §1 (una sentencia partida por otra entidad en medio); por eso no lo vio.

## 3. Rendimiento de la ruta irregular, 4. presupuesto D37
**No ejecutados.** Con una diferencia de bytes abierta, O1 puede cambiar (el arreglo candidato mueve casos a la ruta del respaldo) y cualquier medición de la ruta irregular o del presupuesto se tendría que repetir. Se espera a la decisión. Lo que sí queda para decidir cuando se reanude: (a) la medición pedida (IFC normal frente a irregular a 50 MiB, y 100 MiB solo si hay RAM libre; ver las condiciones del equipo en `perf-o1/README.md`), (b) separar memoria viva, RSS retenida, pico adicional y RSS absoluta, (c) 200 MiB sigue sin medirse. **La propuesta de D37 del informe anterior queda en suspenso**, no solo sin aprobar.

## 5. Integridad IFC: la eliminación de unidades compartidas es preexistente y O1 no la agrava
Prueba `O1 integridad` en `o1Boundary.test.ts` (verde): un conjunto cuya propiedad apunta a la unidad de longitud del proyecto (la misma entidad que referencia `IFCUNITASSIGNMENT`): el código **anterior borra esa entidad** y deja la asignación de unidades apuntando a una entidad inexistente; O1 da exactamente los mismos bytes, el mismo conjunto de entidades borradas y las mismas referencias huérfanas. `git diff origin/main 8e081e7 -- src/projectSetup/ifcProjectPset.ts src/projectSetup/ifcSetup.ts` está vacío y la lógica `unitsOf/doomed` viene del PR #69: **el defecto está en `main`**. UniFC no escribe unidades compartidas (cada propiedad escribe su entidad), de modo que solo afecta a archivos editados por otros programas. **No se ha corregido ni se propone corregirlo dentro de O1.**
