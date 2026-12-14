---
author: bimnodes
branch: rama-20261214-1619
status: done
merged: 2026-12-14
pr: pendiente
---

# Concepto: habitaciones en el Grundriss, muros de tres líneas y arcos de puerta

## Intención
Seguir afinando la detección de Räume por clic con un caso real (EG00_Architekturplan, sala junto a un ascensor): la sala se salía por encima del muro hasta el hueco del ascensor y por la hoja de la puerta. El resultado debe ser el rectángulo entre las caras interiores de los muros.

## Alcance
- **`dropPipes`**: una línea con vecina paralela a ambos lados a distancia parecida (±2 cm, ≤ `THIN`) es una capa de muro (tres líneas a ~12 cm), no una tubería. Antes el muro entre la sala y el ascensor se tomaba por tubería y se borraba junto con las paredes de la sala.
- **`findRoom`**: la segunda pasada, si da «abierto» con el hueco de la primera, prueba con el siguiente hueco mayor (la malla gruesa cierra huecos por celdas enteras; la fina, exactos).
- **`absorbStrips`**: líneas con el mismo espaciado pequeño que la anterior (≤ `THIN` + 3 cm) siguen siendo el muro, no una franja detrás.
- **`dropDoorSwings`** (nueva): quita el arco de una hoja de puerta (cadena de piezas cortas, 55–110°, radio 0,4–1,5 m) cuando hay una línea por su centro y un extremo; quita también la hoja si mide como el radio. Un arco sin hoja se conserva salvo que empiece donde acaba otro ya quitado (doble puerta).
- Fuera de alcance: una caja pegada al muro que sobresale de su cara (el borde izquierdo de este caso queda 26 cm dentro, en la caja); validar con PDF.

## Dónde cambiar (traspaso)
- `src/concept/roomDetect.ts` (+ `.test.ts`): `dropPipes` (`sides`), `dropDoorSwings`, bucle de `findRoom`, `absorbStrips`.

## Checklist
- ✅ Sala junto al ascensor: 15,25 → ~8,6 m², sin el ascensor ni la hoja de la puerta de arriba
- ✅ Muro de tres líneas no se toma por tubería ni se absorbe como franja
- ✅ Puerta con arco dentro de la sala no recorta una bolsa
- ✅ Test existente de la tubería con la cara de un muro a 8 cm sigue en verde
- ☐ Borde izquierdo en la cara del muro (la caja de 0,34 m a caballo sobre el muro lo deja en 41,49 en vez de 41,23)
- ☐ Revisar los ~30 clics de 430 que cambian de área (p. ej. un hall grande, 13,2 → 23,0 m²)

## Evidence
- Reproducido con el DWG real leído con el mismo código que la app; capturas SVG con Playwright.
- `tsc -b` limpio; `roomDetect.test.ts`: 34 de 34 (4 nuevos que fallan con el código anterior).
- No probado a mano por el usuario en la app antes del merge.

## Next
Caja pegada al muro; revisar a mano los clics que cambian de resultado.
