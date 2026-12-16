---
author: bimnodes
branch: rama-20261216-1331
status: done
merged: 2026-12-16
pr: pendiente
---

# Concepto: categorías navegables, insertar objetos en habitaciones (arrastrar / clic) y guardarlos en el IFC

## Intención
Que el menú del ojo de planta y 3D permita recorrer todos los objetos de las Kategorien aunque no haya ninguno en la vista, insertar ejemplares directamente en una habitación (quedan asociados a ella para el Schema y la Projektstruktur) y que esos ejemplares se vean, se seleccionen, se borren y sobrevivan a guardar y reabrir.

## Alcance
- **Categorías en gris navegables**: el árbol llega hasta los Objekte (Kategorie > Untergruppe > IFC-Typ > Objekt). Sin ejemplares en la vista la fila va en gris (ojo y aislar bloqueados) pero se despliega. Un clic en el nombre despliega/pliega (también en Elementos).
- **Insertar**: arrastrar un Objekt del menú a la planta o al 3D, o «+» y clic en una habitación (Esc termina). La habitación es la que está bajo el punto; con una habitación aislada en 3D, esa. Fuera de una habitación con contorno avisa y no inserta. El ejemplar guarda habitación y punto (`Instance.position`, metros este/norte del 0,0 de la Ebene).
- **Dibujado**: marcador (punto + nombre, color de la Kategorie) y la forma 3D del Objekt si la tiene, en planta y 3D de una Ebene. El Schema lista los ejemplares dentro de cada habitación.
- **Elementos › Objetos**: una fila por ejemplar de la vista, con ojo, aislar y papelera. Seleccionar (fila o marcador; Shift/Ctrl suma) y eliminar (Supr, botón «Eliminar (n)» o papelera). Comparte selección con los muros.
- **Guardado en el IFC**: cada ejemplar es un elemento de la clase de su tipo (`IfcPump` para `IfcPumpType`), `IfcRelDefinesByType`, contenido en su `IfcSpace`, con posición y forma (`IfcMappedItem` del `RepresentationMap` del tipo) para que se vea en otros programas. Al abrir el concepto vuelven a su habitación y punto.
- Fuera de alcance: dibujar ejemplares en la vista de Gebäude o Gelände; guardar ejemplares sin habitación; recuperar los de archivos guardados antes (no estaban en el IFC).

## Dónde cambiar (traspaso)
- `src/concept/levelVisibility.ts` (+ test): menú recursivo, filas en gris con hijos, grupo `instances`, claves `inst:`.
- `src/concept/LevelVisibility.tsx`: despliegue por clic en el nombre, arrastre, «+», filas de objetos.
- `src/concept/LevelView.tsx`: inserción (drop / clic), selección y borrado, marcadores, formas 3D, lista en Schema. `InstanceMarkers.tsx`, `LevelView.css`.
- `src/anlagen/model.ts` (`Instance.position`, `addInstance`), `persist.ts`, `VorlageView.tsx` (`ProjectNode`, `PlacedInstance`, `aside` con `insert`, `placed`, `removeInstances`).
- `src/anlagen/spatialIfc.ts` (`appendSpatial` con ejemplares, `readSpatialInstances`), `instanceFile.ts` (+ test), `vorlageIfc.ts` (`nodeGuidOf`), `App.tsx` (`withFileInstances` al abrir).
- `src/concept/StructurePanel.tsx`, `ConceptScreen.tsx`: paso de los datos.

## Checklist
- ✅ Menú, ejemplares en Elementos y guardado/lectura del IFC con test
- ✅ Probado en navegador (Playwright, concepto de prueba): marcador y forma en planta y 3D, lista en Elementos, selección y borrado con Supr, inserción por «+» y clic
- ☐ Sin probar a mano: arrastrar y soltar, selección múltiple, papelera de la fila, ver el IFC en otro programa

## Evidence
- `tsc -b` limpio; `npm test`: 1415 tests, 0 fallos; prueba en navegador con concepto de ejemplo.

## Next
Dibujar los ejemplares en Gebäude y Gelände; comprobar el IFC en un visor externo.
