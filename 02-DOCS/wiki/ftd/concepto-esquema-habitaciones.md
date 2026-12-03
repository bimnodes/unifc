---
author: bimnodes
branch: dev/2026-12-03-0819
status: done
merged: 2026-12-03
pr: PR_NUMBER
---

# Concepto: vista de nivel en Grundriss por defecto, vista de Gebäude y modo Esquema con las Räume (prototipo)

## Intención
Dar contenido a la vista del nivel del prototipo «Concepto» (continuación de `concepto-vista-cabecera.md`, que dejó los modos en blanco): que se abra en planta, que también se pueda ver un edificio entero y que el modo «Esquema» dibuje las Räume del nivel como un esquema que se pueda recorrer.

## Alcance
- **Grundriss por defecto:** «Ebene anzeigen» abre la vista en Grundriss, no en 3D.
- **Vista de Gebäude:** la fila del edificio tiene su icono de ojo y abre la misma página con el nombre del edificio. El slider de corte del 3D va del nivel más bajo hasta 3 m por encima del más alto (0–3 m si no tiene niveles). Aún no hay geometría: lo que cambia es el rango y las filas del Esquema.
- **Esquema (`src/concept/LevelView.tsx`, `.css`):** las Räume del nivel como tarjetas (borde discontinuo, esquinas de 8 px, número y nombre), una al lado de otra en una sola fila. Un edificio dibuja una fila por nivel, el más alto arriba.
- **Marco:** cada fila va dentro de un rectángulo de esquinas rectas (línea superior e inferior continuas, margen de 28 px por los cuatro lados). A izquierda y derecha, una segunda línea vertical desplazada deja una banda con el nombre del nivel en vertical y centrado, con la misma orientación (de abajo arriba) en los dos lados; las líneas horizontales llegan hasta esas líneas exteriores.
- **Marca de altura:** triángulo invertido (10×9 px) a mitad del margen derecho, con la punta tocando la línea inferior; de su esquina izquierda sale una línea del mismo trazo (1,5 px), en la prolongación de su lado superior, tan larga como el texto de la altura (`+0 mm`, `−3000 mm`), que descansa encima. Línea y triángulo comparten fila y altura para no desalinearse.
- **Encuadre y navegación:** al abrir Esquema todo se ve de una vez, centrado y escalado (hasta ×1,5). Rueda del ratón = zoom sobre el puntero (×0,05–×8), arrastre = mover; botón «Zoom a todo» arriba a la derecha vuelve al encuadre inicial. Al volver a entrar en Esquema empieza otra vez encuadrado.
- Fuera de alcance: contenido de 3D y Grundriss; conexiones o interacción con las tarjetas; zoom por pellizco en táctil; qué dato dará forma y posición a cada Raum.

## Dónde cambiar (traspaso)
- `src/concept/LevelView.tsx`: modo inicial `'plan'`, `SchemaGroup` (`id`, `label`, `height`, `rooms`), capa `.lv-schema` con zoom/arrastre, marca de altura.
- `src/concept/LevelView.css`: tarjetas, marco, bandas, marca de altura.
- `src/concept/StructurePanel.tsx`: icono de ojo también en `building`, cálculo de rango y de `groups` por nivel.

## Checklist
- ✅ Vista del nivel abre en Grundriss
- ✅ Ojo en Gebäude y vista del edificio completo (rango del slider y una fila por nivel)
- ✅ Tarjetas de Räume en una fila, centradas y encuadradas de una vez
- ✅ Marco rectangular con bandas laterales y nombre del nivel en vertical
- ✅ Marca de altura alineada con la línea inferior y línea igual de larga que el texto
- ✅ Zoom con rueda, arrastre y «Zoom a todo»
- ☐ Zoom por pellizco / táctil: sin implementar ni probar
- ☐ Contenido de 3D y Grundriss y forma/posición de las Räume: sin decidir

## Evidence
- Playwright manual (Chromium, `npm run dev`, 1280×800, también con resolución ×3): 5 Räume → 5 tarjetas; márgenes izquierdo y derecho iguales (28 px); centro del triángulo a 14 px de la última Raum; punta sobre la línea inferior (holgura ≤1 px); inicio de la línea = inicio del texto (x=830,7 con `−3000 mm`); fit `scale(1,055)`, rueda 400 px → `scale(1,92)`, arrastre (−100,−100) → desplazamiento (−100,−100), «Zoom a todo» → `scale(1,055)`; 0 errores de consola.
- `tsc -b`, `npm run build` y `check:dist` limpios («none of 31 experimental markers»). `npm test`: 1310, 1310 ok, 0 fallos.
- oxlint: solo avisos `react(...)` del mismo tipo que los ya existentes; ningún error.

## Next
Fusionado en main el 2026-12-03.
