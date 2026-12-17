---
author: bimnodes
branch: rama-20261217-0828
status: done
merged: 2026-12-17
pr: PENDIENTE
---

# Concepto: panel de visibilidad desplegable y objetos y habitaciones en el 3D del edificio

## Intención
Cambiar el acceso al menú de visibilidad (el ojo flotante no gustaba) y que el 3D de un Gebäude o Gelände se comporte como el de una Ebene respecto a los ejemplares y las habitaciones.

## Alcance
- **Botón de visibilidad**: botón horizontal del ancho del panel (340 px, ojo + «Sichtbarkeit» + flecha) arriba a la izquierda; un clic despliega el panel justo debajo (mismas pestañas y filas) y otro lo pliega. Sin hover. Empieza plegado; con la herramienta de habitaciones activa se queda abierto. Esc solo termina esa herramienta.
- **Ejemplares en 3D de Gebäude/Gelände**: antes la lista de marcadores salía vacía si la vista no era una Ebene. Ahora se buscan en las habitaciones de todas las Ebenes mostradas y cada ejemplar se dibuja a la altura del suelo de su Ebene (`Marker.z`).
- **Habitaciones en 3D de Gebäude/Gelände**: pestaña Habitaciones con la lista de todas las Ebenes (cabecera por Ebene) y aislar. La habitación aislada se dibuja como caja de muros sobre su propia Ebene y con solo los muros de esa Ebene (`setRing(ring, levelId)`).
- **Insertar en 3D de Gebäude/Gelände**: arrastrar o «+» y clic. El clic se proyecta sobre el suelo de cada Ebene; gana la habitación que contiene el punto y está más cerca de la cámara. Con una habitación aislada, esa. Fuera de una habitación con contorno avisa.
- Fuera de alcance: dibujar suelo o contorno de las habitaciones; empujar el lienzo al abrir el panel.

## Dónde cambiar (traspaso)
- `src/concept/LevelVisibility.tsx`, `LevelView.css` (`.lv-dock*`): botón + panel desplegable.
- `src/concept/LevelView.tsx`: `viewRoomList` (habitaciones de la vista con Ebene y altura), `markers`, `around`, inserción (`spotAt` por altura de suelo, `put`).
- `src/concept/levelGroup3d.ts`: `setRing` con la Ebene. `InstanceMarkers.tsx`: `Marker.z`. `RoomIsolateList.tsx`: cabeceras por Ebene. `StructurePanel.tsx`: el contorno de cada habitación llega en `groups`.

## Checklist
- ✅ Botón y panel desplegable
- ✅ Ejemplares y habitaciones (lista, aislar) en el 3D del edificio; confirmado por el usuario que los ejemplares se ven bien
- ✅ Inserción en el 3D del edificio (código)
- ☐ Sin probar a mano: inserción en el 3D del edificio (clic y arrastre), aislar una habitación en un Gelände con varios Gebäude

## Evidence
- `tsc -b` limpio; `npm test`: 1415 tests, 0 fallos. Sin tests nuevos (lógica de vista en `LevelView`).

## Next
Probar la inserción en Gebäude y Gelände; valorar que el lienzo se desplace al abrir el panel.
