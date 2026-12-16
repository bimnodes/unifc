---
author: bimnodes
branch: rama-20261216-1047
status: done
merged: 2026-12-16
pr: pendiente
---

# Concepto: botones reorganizados, Crop View, pestañas de visibilidad y habitación aislada en 3D

## Intención
Ordenar los botones de la planta y el 3D, poder recortar la vista, y aislar una habitación en 3D viendo solo la caja de sus muros.

## Alcance
- **Botones de la planta**: columna arriba a la derecha con Adjuntar (solo clip: pregunta si reemplazar el plano, o abre el selector), Vista (desplegable: punto cero, escalar) y Arquitectura (desplegable: perímetro, muros). Botones siempre redondos; el nombre sale tras 0,75 s con el ratón quieto. Menú abierto = borde azul; activado = relleno azul; no seleccionado = negro. La barra cierra solo al salir de ella entera (los botones de Arquitectura viven en un portal y se escuchan eventos del DOM).
- **Abajo y centrado**: Zoom alles (planta, 3D, Esquema) y Crop View (solo planta; rectángulo, quita todo lo de fuera con 4 planos globales). Zoom alles encuadra lo que queda tras el recorte y mantiene la dirección de la cámara.
- **Menú de visibilidad con 3 pestañas**: Elementos, Categorías (ambas ordenadas alfabéticamente) y Habitaciones. Habitaciones lleva la lista de la planta: Agrupar y Añadir habitación como pastillas (Añadir solo espera un clic en una habitación del plano; si ya hay una con contorno, popup «Ya existe una habitación aquí» y no se solapa), ojo→Aislar solo entre habitaciones (marcado en azul), «Umriss neu erkennen» verde/negro según tenga contorno.
- **3D, habitación aislada**: pestaña Habitaciones con solo Aislar; se ven únicamente los muros que la delimitan como una caja cerrada (esquinas en inglete, sin costuras), a su grosor y solo en el tramo de la habitación. Elementos y Categorías se adaptan a la habitación (tipos de muro que tiene; Kategorien con Exemplare en ella); ocultar un tipo de muro deja la caja abierta ahí, sin franja.
- Fuera de alcance: dibujar elementos de las Kategorien y IFC dentro de una habitación (aún no se cargan en el 3D de una Ebene).

## Dónde cambiar (traspaso)
- `src/concept/LevelView.tsx`, `LevelView.css`: barra de botones, Crop View, Zoom alles, estado de aislamiento 3D.
- `src/concept/LevelVisibility.tsx`, `levelVisibility.ts`: pestañas, orden alfabético, `isolateRoom`/`isolatedRoom`.
- `src/concept/PlanRooms.tsx`, `RoomIsolateList.tsx`: lista de habitaciones (plano y 3D).
- `src/concept/roomWalls.ts`, `levelGroup3d.ts` (`setRing`): caja de muros; `cropBounds.ts`: zona visible tras el recorte.
- `src/concept/StructurePanel.tsx`: pasa `rooms` de cada categoría.

## Checklist
- ✅ Botones, pestañas, Crop View, Zoom alles y habitación aislada en 3D
- ✅ Probado por la persona en el navegador
- ☐ Efecto visible de las Kategorien dentro de una habitación

## Evidence
- `tsc -b` limpio; `npm test`: 1409 tests, 0 fallos; comprobación manual de la persona.

## Next
Dibujar los elementos de las Kategorien y el IFC en el 3D de la Ebene y filtrarlos por habitación.
