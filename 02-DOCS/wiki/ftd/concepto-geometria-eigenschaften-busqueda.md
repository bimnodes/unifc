---
author: bimnodes
branch: work/2026-12-10-0951
status: done
---

# Concepto: geometría 3D dentro de Eigenschaften, buscador de modelos en internet y lista de elementos agrupada (prototipo)

## Intención
Que un Objekt de Kategorien muestre su forma 3D en el recuadro de Eigenschaften sin emplazar nada, que la geometría solo se gestione desde ahí (no desde el menú ⋯), que un Objekt sin geometría ofrezca un buscador para encontrar un IFC en internet, y que el panel de Geometría reparta el espacio entre el visor 3D y la lista de elementos. Continúa `concepto-pantalla-completa-categorias-navegables.md`.

## Alcance
- **Vista previa en Eigenschaften** (`AnlagenTree`): un cuadrado de 60 px a la izquierda, del alto de la etiqueta «Eigenschaften» más la fila del Name (alturas de línea fijas: 14 + 8 + 16 + 2 + 20). Las propiedades (Name, Number, IFC type, Predefined type, Geometrie, Anzahl) van todas en la misma fila, a su derecha. Con geometría muestra la forma (se puede girar; la rueda no hace zoom para no secuestrar el scroll); sin ella, un ◈ gris con borde discontinuo. Solo lee `geometry.meshOf`: no crea Exemplare ni escribe nada en el IFC.
- **Un solo acceso**: el ◈ del cuadrado (sin geometría) y el valor de la fila «Geometrie» abren el panel de Geometría, que aparece justo debajo del recuadro de Eigenschaften. Se quita la entrada «Geometría» del menú ⋯. La insignia ◈ de la fila del árbol sigue abriendo el panel (decisión pendiente, ver Next).
- **Buscador de modelos** (`geometrySearch.ts`, solo en el panel de un Objekt sin geometría y sin bloquear): campo con el nombre del Objekt (editable) y siete botones que abren una búsqueda de Google en pestaña nueva: MEPcontent, BIMobject, NBS National BIM Library, BIMsmith, BIM Deutschland (con `site:dominio`), Hersteller (BIM-Daten) y Gesamtes Web. Sin API ni claves: solo sale el texto del campo, y solo al pulsar. Nota de licencia y de cómo añadir después el IFC con «Aus IFC-Datei hinzufügen».
- **Visor 3D** (`GeometryPanel`): sin la rejilla del suelo (las aristas oscuras se mantienen).
- **Panel de Geometría**: visor 3D (75 %) y lista de elementos (25 %) lado a lado, los dos de 260 px de alto (la lista hace scroll por dentro). Sin lista (una sola pieza o solo lectura) el visor ocupa todo el ancho.
- **Lista agrupada por tipo** (`geometry/pieceGroups.ts`): un desplegable por clase IFC del elemento (`IfcAnnotation` para los textos, etc.) con su recuento y una casilla que marca o desmarca todo el grupo (a medias si hay algunas). Empiezan cerrados; una pieza elegida en el 3D abre su grupo. Cada `Piece` guarda ahora su `kind` (la clase IFC, leída en `readIfcPieces`); tras «Cortar en piezas» las piezas pierden el tipo y van al grupo «Einzelteile / Loose pieces / Piezas sueltas».
- Fuera de alcance: guardar los Exemplare en el IFC con `ObjectPlacement` + `IfcMappedItem` (hoy el escritor solo emite tipos con `RepresentationMaps`); asignar geometría a los Abscheider de la Vorlage (no tienen malla); traducir los nombres de las clases IFC de los grupos; resultados de búsqueda dentro de la app.

## Dónde cambiar (traspaso)
- `src/anlagen/AnlagenTree.tsx`: `shape` / `previewMesh`, el bloque `anl-props-shape` y `anl-props-head`, el botón `anl-geom-open`, y `panel(selectedNode, -1)` bajo las propiedades.
- `src/anlagen/GeometryPanel.tsx`: `GeometryThumb` (exportado), `MeshPreview` (opción `zoom`, sin rejilla), `anl-geom-body`, el buscador (`anl-geom-search`) y la lista agrupada (`openKinds`, `selectGroup`).
- `src/anlagen/geometrySearch.ts` (+ test): fuentes y URLs. Para añadir o quitar una, editar `SOURCES`.
- `src/anlagen/geometry/pieceGroups.ts` (+ test), `mesh.ts` (`Piece.kind`), `readIfcMesh.ts`.
- `src/anlagen/anlagen.css`: `.anl-props.has-shape`, `.anl-props-shape*`, `.anl-geom-body`, `.anl-geom-group*`, `.anl-geom-search`.
- `src/anlagen/texts.ts`: `geomPreviewNone`, `geomOpen`, `geomSearch*`, `geomGroupLoose` en de/en/es.

## Checklist
- ✅ Cuadrado 3D a la izquierda de Eigenschaften, propiedades en la misma fila que el Name
- ✅ Nada se emplaza ni se escribe en el IFC
- ✅ Geometría solo desde Eigenschaften (fuera del menú ⋯)
- ✅ Buscador con siete fuentes, sin claves de API
- ✅ Sin rejilla del suelo
- ✅ Visor 75 % / lista 25 %, ambos de 260 px
- ✅ Lista agrupada por clase IFC con casilla de grupo
- ✅ `tsc -b`, `npm run build` + `check:dist`, `npm test`, oxlint sin avisos en `src/anlagen`
- ☐ Revisión visual en el navegador con un IFC real de varios tipos de elemento (no se ha hecho)
- ☐ Comprobar que los dominios de BIMobject, NBS y BIMsmith devuelven resultados (solo se confirmaron mepcontent.com y bimdeutschland.de)
- ☐ Probar en Safari y en móvil

## Evidence
- `tsc -b` limpio; `npm run build` y `check:dist`: «none of 31 experimental markers».
- `npm test`: 1332 pruebas, 1332 ok, 0 fallos (7 nuevas: `geometrySearch.test.ts` 4, `pieceGroups.test.ts` 3).
- oxlint: sin avisos en `src/anlagen` (un aviso de `set-state-in-effect` se corrigió moviendo el «abrir el grupo» al manejador `pick`).
- No se ha abierto en el navegador: solo se ha comprobado el servidor de desarrollo (`localhost:5173`, 200).

## Next
- Decidir si la insignia ◈ de las filas del árbol también debe desaparecer, para que Eigenschaften sea el único acceso.
- Si se quiere el flujo completo del IFC: escribir los Exemplare emplazados como `IFCINTERCEPTOR` con `ObjectPlacement` y `IfcMappedItem` al `RepresentationMap` del tipo, y definir qué cuenta como «emplazado».
