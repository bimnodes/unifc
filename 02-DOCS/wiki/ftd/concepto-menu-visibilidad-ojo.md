---
author: bimnodes
branch: rama-20261216-0930
status: done
merged: 2026-12-16
pr: #168
---

# Concepto: menú de visibilidad (ojo) común a planta y 3D, y slider de altura centrado en el viewcube

## Intención
Poder ocultar, mostrar y aislar lo que se dibuja en la vista de un nivel, edificio o terreno, y las Kategorien del proyecto, con una única barra para la planta y el 3D.

## Alcance
- **Botón del ojo** arriba a la izquierda (a la altura de «Zoom a todo»; en planta y 3D, no en Schema). Se abre al pasar el ratón y se cierra al salir del botón y del panel (150 ms de margen); un clic lo deja fijo hasta otro clic en el botón (o Esc). Estilo del panel de Habitaciones, que ahora baja a `top: 56px`.
- **Sección Elementos**: plano adjunto (solo planta), habitaciones una a una (solo planta), perímetro, muros exteriores/interiores y niveles (solo 3D con varios). Ojo = ocultar/mostrar, mira = aislar (dentro de su dimensión; aislar otra vez lo muestra todo).
- **Sección Categorías**: las Kategorien de la Anlagenstruktur del proyecto, con sus sistemas y color. Solo están activas las que tienen Exemplare en habitaciones de lo que se mira; el resto, en gris y bloqueadas. Hoy el estado solo se guarda: las vistas de nivel aún no dibujan esos elementos.
- **Una sola barra**: lo oculto se conserva al cambiar planta ↔ 3D; aislar tiene en cuenta lo que puede dibujar cualquiera de las dos vistas.
- Lo oculto no se dibuja, no se selecciona con clic ni con el rectángulo de Ctrl y sale de la selección. Las habitaciones ocultas no se seleccionan.
- **Slider de altura** del 3D centrado con el viewcube (columna `lv-tools` centrada).
- Fuera de alcance: dibujar los elementos de las Kategorien en las vistas; el IFC adjunto a un edificio o terreno como categoría; recordar lo oculto entre sesiones.

## Dónde cambiar (traspaso)
- `src/concept/levelVisibility.ts` (+ test): claves, menú (`buildMenu`), `toggle`, `isolate`, `wallShown`… lógica pura.
- `src/concept/LevelVisibility.tsx`: botón y panel (hover/clic fijo, filas bloqueadas).
- `src/concept/LevelView.tsx`: estado `hidden`, menú, plano adjunto, selección. `levelGroup3d.ts` (`setShown`), `PlanRooms.tsx` (`hidden`), `wallPick.ts` (`shown`).
- `src/anlagen/VorlageView.tsx` (`ProjectCategory`, 5.º parámetro de `aside`) → `StructurePanel.tsx` (`present`).

## Checklist
- ✅ Lógica pura probada (menú, ojo, aislar por dimensión, categorías bloqueadas)
- ✅ Probado por la persona en el navegador: el menú funciona y los cambios se reflejan entre planta y 3D
- ☐ Categorías: efecto visible cuando se dibujen sus elementos

## Evidence
- `tsc -b` limpio; `npm test`: 1399 tests, 0 fallos; comprobación manual de la persona en el navegador.

## Next
Dibujar en las vistas los elementos de las Kategorien y conectarlos a sus claves.
