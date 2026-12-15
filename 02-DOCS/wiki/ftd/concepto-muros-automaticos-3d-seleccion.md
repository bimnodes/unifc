---
author: bimnodes
branch: rama-20261215-1049
status: done
merged: 2026-12-15
pr: pendiente
---

# Concepto: muros automáticos entre perímetro y habitaciones, 3D de los niveles y selección/borrado

## Intención
Con el perímetro del edificio y las habitaciones ya emplazadas, crear de una vez todos los muros del hueco (entre habitaciones y entre habitaciones y perímetro) y escribirlos en el IFC. Verlos en el 3D de los niveles, y poder seleccionarlos y borrarlos en la planta y en el 3D.

## Alcance
- **Crear muros** (botón bajo Perímetro, activo con perímetro): muro = perímetro menos la unión de las habitaciones (banda de hueco: el espesor es la distancia real entre contornos). `fillWalls` (pura): gira el plano para alinear el lado mayor del perímetro, une coordenadas a menos de 3 cm, corta el plano en celdas por las esquinas, marca como muro las celdas dentro del perímetro y fuera de toda habitación, las cubre con el menor número de rectángulos (exteriores e interiores por separado, para que un muro interior pare en el exterior) y une los que comparten un lado entero. Una zona de más de 0,8 m de espesor no es muro: se deja sin rellenar y se avisa de sus m² (falta una habitación). Pulsado otra vez quita los muros.
- **IFC**: cada muro es un `IfcWall` extruido hasta la planta siguiente, contenido en su `IfcBuildingStorey`; un `IfcWallType` por clase y espesor («Außenwand 30 cm», «Innenwand 20 cm») con `IfcMaterial` + capa; se leen de vuelta al abrir (`SpatialRow.walls`).
- **3D de los niveles** (`levelGroup3d.ts`): muros como cajas (exteriores oscuros, interiores más claros, con aristas) y perímetro como línea roja; solo el nivel visto o todos los de un Gebäude/Gelände; las habitaciones no se dibujan en 3D. El deslizador de corte vertical recorta (con 1 cm de margen). Los grises son medios a propósito: la cara superior recibe casi toda la luz del visor y con un gris claro salía blanca, como un hueco.
- **Seleccionar y borrar** (planta y 3D): clic en un muro lo selecciona (naranja), Shift/Ctrl suman, clic en vacío limpia; Supr/Retroceso o el botón «Eliminar (n)» borran; Esc limpia. No funciona con una herramienta de la planta activa; en solo lectura se selecciona pero no se borra.
- Fuera de alcance: muros no ortogonales (salen en escalera); recalcular los muros al cambiar habitaciones o perímetro (hay que quitarlos y crearlos otra vez); `IfcRelSpaceBoundary`; editar un muro suelto antes de confirmar; seleccionar y borrar perímetro o habitaciones en 3D.

## Dónde cambiar (traspaso)
- `src/concept/wallFill.ts` (+ `.test.ts`): `fillWalls`; constantes `SNAP`, `MIN_THICK`, `MAX_THICK`, `MIN_LENGTH`.
- `src/anlagen/spatialIfc.ts` (+ test): `SpatialRow.walls`, escritura (`extrude`, `IFCWALLTYPE`, material, `IFCRELDEFINESBYTYPE`, `IFCRELCONTAINEDINSPATIALSTRUCTURE`) y lectura.
- `src/concept/levelGroup3d.ts`: geometría del 3D, selección por material, corte. `LevelView.tsx`: encuadre, corte (`CLIP_PAD`), clics y teclado de la selección, botón de borrar.
- `src/concept/PlanRooms.tsx`: botón «Crear muros», muros sobre el plano. `StructurePanel.tsx`: `walls`/`setWalls`, `geometry`, `onRemoveWalls`.

## Checklist
- ✅ Dos habitaciones en un perímetro: muros exteriores + un interior que rellenan todo el hueco (área exacta)
- ✅ Caras desalineadas unos mm no dejan migas; edificio girado da lo mismo; zona sin habitación queda sin rellenar
- ✅ Muros escritos como `IfcWall`/`IfcWallType` y leídos de vuelta (ida y vuelta)
- ✅ 3D renderizado en Chromium sin pantalla con un plano de ejemplo: muros macizos
- ☐ Probar en el navegador con el DWG real: crear muros, 3D de un nivel y del edificio, selección y borrado con el ratón
- ☐ Muros en plantas con puertas (el contorno de la habitación cruza el hueco de la puerta)

## Evidence
- `tsc -b` limpio; `npm run build` y `check:dist` limpios; `npm test`: 1387 tests, 0 fallos.
- El 3D se comprobó con un arnés temporal (borrado) que renderizó `buildLevelGroup` con swiftshader; la selección, el borrado y la planta no se probaron con clics reales.

## Next
Probar con los DWG reales y decidir si las habitaciones y el perímetro también se seleccionan y borran.
