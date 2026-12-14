---
author: bimnodes
branch: work/2026-12-14-1344
status: done
merged: 2026-12-14
pr: pendiente
---

# Concepto: habitaciones en el Grundriss, ajuste con tuberías, ascensor y pilares

## Intención
Seguir afinando la detección de Räume por clic (FTD `concepto-grundriss-habitaciones`) con casos reales de un DWG de planta -1: la habitación debe quedar en las caras de los muros, sin dejarse arrastrar por tuberías de otra disciplina dibujadas encima, y un ascensor o un pilar dentro de una sala grande no deben partirla ni recortarla de más.

## Alcance
- **Franja dividida en celdas no es muro** (`absorbStrips`): una banda cortada en celdas por líneas que la cruzan de lado a lado no cuenta como «muro» y no se absorbe la franja limpia de detrás. Antes la sala se estiraba por encima de una columna de cajas.
- **Franja mínima** (`MIN_STRIP` = 0,1 m): una franja de menos de 10 cm, o una línea a menos de 10 cm de la anterior o de la siguiente, es una tubería dibujada con dos líneas (o una línea duplicada), no una capa del muro; la absorción se detiene ahí.
- **Tuberías puestas encima del plano** (`dropPipes`, nueva): antes de la segunda pasada y del ajuste a los muros se quitan las parejas de líneas finas (≤ `THIN` = 0,15 m) que son una tubería. Una pareja cuenta como tubería si:
  - sus dos líneas son casi iguales (longitud ≥ 75 %, solapamiento ≥ 90 %), a más de 3 cm una de otra (menos es una línea duplicada) y cada una es la más cercana de la otra;
  - y la tubería (con sus codos, que se siguen por los extremos que se tocan) cruza por el medio otra línea del plano que no sea parte de una pareja, o arranca de un pilar.
  Un tabique fino cuyas líneas terminan en los muros se conserva. Los circulitos de arranque (segmentos muy cortos encadenados a un extremo de la tubería) se quitan con ella.
- **Pilares** (`COLUMN` = 0,8 m): una caja cerrada de cuatro líneas, sin nada pegado, deja de contar al cerrar huecos de puerta; un pilar no es la jamba de una puerta. Con el pilar suelto, el paso entre un ascensor y un pilar (~1 m) ya no parte la sala en dos. Un pilar contra un muro se conserva.
- **`findRoom`**: sin la tubería la sala puede ser mayor que la primera detección (que la tubería dejaba corta); si la segunda pasada se sale de su ventana, se repite en otra más ancha (hasta 40 m) y se acepta el mayor tamaño solo si se quitaron líneas.
- Fuera de alcance: tuberías que no cruzan nada ni nacen de un pilar; pilares de más de 0,8 m o con algo pegado; distinguir una puerta de verdad entre un pilar y un muro; leer el plano desde la app para validar con la escala calibrada de cada usuario.

## Dónde cambiar (traspaso)
- `src/concept/roomDetect.ts` (+ `.test.ts`): `dropPipes`, `findRoom` (bucle de ventanas) y `absorbStrips`. Constantes arriba: `MIN_STRIP`, `THIN`, `COLUMN`, `MAX_PIPE_LINES` (por encima de 4000 líneas cerca de la sala no se busca).

## Checklist
- ✅ Columna de cajas con líneas cruzadas junto a una franja limpia: la sala se queda en su cara
- ✅ Tubería en L que cruza muros ya no marca el borde (y no se confunde con los muros que se le acercan a 8 cm)
- ✅ Dos líneas de tubería pegadas a la cara de un muro (5 mm a 18 cm) no ensanchan la sala
- ✅ Ascensor dentro de una sala grande: recortado por la cara de su muro, sin tuberías ni circulitos
- ✅ Pilar con tubería hasta el muro: sin muesca y sin partir la sala; mismo resultado (53,76 m²) desde cualquier clic
- ✅ Muro dibujado dos veces no se toma por tubería aunque una tubería lo cruce
- ☐ Tuberías sueltas (sin cruces ni pilar) a menos de 0,6 m de un muro
- ☐ Probar con PDF reales (los casos de esta sesión son de un DWG)

## Evidence
- Probado a mano por el usuario en la app con el DWG de la planta -1 en cada caso (columna de cajas, tuberías bajo la sala, ascensor, ascensor con pilar y tubería).
- Reproducción con el DWG real leído con el mismo código que la app y capturas con Playwright; regresión de ~180 clics (original frente a actual) con solo mejoras: habitación contigua 65,1 → 68,1 m² (ya no sigue la tubería), 8,5 → 7,6 m² (ya no absorbe la tira subdividida), ascensor sin cambios (3,08 m²), la sala del ascensor 53,76 m² desde cualquier clic (antes 20–53 según el clic).
- `tsc -b` limpio; `npm test`: 1371 de 1371 ok (30 en `roomDetect.test.ts`).

## Next
Seguir con casos reales de otras plantas y valorar el contorno a mano y la persistencia del plano (pendientes del FTD anterior).
