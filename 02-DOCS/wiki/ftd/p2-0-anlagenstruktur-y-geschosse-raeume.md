# P2.0 Anlagenstruktur (prototipo) y Geschosse und Räume

**Status:** ✅ Shipped and verified (revisado en el navegador, paso a paso, por la persona usuaria, 2026-11-27)
**Branch:** `feat/p2-0-anlagenstruktur-prototipo`
**Author:** Claude Code
**Date:** 2026-11-27

## Intención
Llevar el prototipo de la Anlagenstruktur (árbol Kategorie > Anlage > Untergruppe > Objekt > Exemplar, tras la bandera `VITE_UNIFC_P2_ANLAGEN`) a un estado de uso real, y alinear la pestaña «Geschosse und Räume» con el mismo lenguaje visual y de interacción. Las dos vistas se pueden ver a la vez y relacionar entre sí (Exemplare ↔ habitaciones).

## Alcance

### Anlagenstruktur (`src/anlagen/`)
- **Click para plegar/desplegar** en cualquier parte del nombre, no solo en la flecha. Renombrar en el sitio con doble clic o desde el menú (`NameInline`), sin ventana aparte.
- **Números/ids jerárquicos** (`1`, `1.1`, `1.1.1`) en un recuadro que mide lo que mide su texto; borde solo al editar (aro del color del nivel); el campo selecciona el texto al entrar. **Únicos entre hermanos** (sin distinguir mayúsculas ni espacios; el mismo número bajo otro padre vale). Los números automáticos saltan los escritos a mano. Mover un nodo cuyo número escrito ya existe en el destino le devuelve el automático.
- **Orden**: todos los hermanos (también las Kategorien) por número: cifras en orden numérico, luego letras; los automáticos siguen el orden alfabético del nombre.
- **Color por nivel**: cada nivel aclara el color de su Kategorie (`shadeAtDepth`); la barra lateral y el recuadro del número llevan el tono del nivel, texto blanco (prefijo heredado atenuado) y borde oscuro (`darken`).
- **Círculo del Objekt**: verde (todos los Exemplare asociados a una habitación o al modelo), naranja (algunos sin asociar), gris (ninguno o sin Exemplare) — `associationOf`. **Leyenda** fija abajo de la tarjeta, en una fila.
- **Stepper de cantidad**: número centrado, sin flechas nativas, solo − y +.
- **Duplicar** con popup si hay Exemplare debajo («con / sin Exemplare»); `duplicateNode(..., withInstances)`.
- **Mover**: selector agrupado por Kategorie y **arrastrar y soltar** de Untergruppen (sobre una Anlage) y Objekte con sus Exemplare (sobre una Untergruppe), en la misma Kategorie o en otra.

### Geschosse und Räume (`src/projectSetup/StructureView.tsx`)
- El árbol arranca en el **edificio** (sin proyecto ni Grundstück); un clic en la fila selecciona y pliega/despliega.
- **Número de nivel por altura** en un recuadro a la izquierda del nombre: planta baja `00`, por encima `01`, `02`…, por debajo `-1`, `-2`… (sin altura: sin número).
- **Renombrar niveles y habitaciones** con doble clic; se escribe en el IFC (`renameSpatial`, solo el campo Name).
- Las habitaciones de demostración cuelgan del nivel que les corresponde (`levelKeyOf`); se retiró el bloque «Exemplare … (Prototyp)».
- Mismo tamaño de letra en todos los árboles (14 px, normal).
- **Botón circular de transferencia** entre las dos pestañas: abre una vista dividida a pantalla completa (Geschosse und Räume | Anlagenstruktur); el mismo botón o Escape la cierra.
- **Solo con la vista dividida abierta**: arrastrar un Objekt a una habitación crea un Exemplar asociado a ella; arrastrar un Exemplar a otra habitación lo reasocia (`roomDrop.ts`).

## Checklist
- ✅ Modelo de la Anlagenstruktur con tests (unicidad, orden, colores, asociación, duplicar con Exemplare, mover entre Kategorien)
- ✅ `renameSpatialText` con test (nombre con comillas, ids ajenos, nombre vacío)
- ✅ `npx tsc --noEmit` limpio; `npm test` 1254/1254 (incluye F15: la compilación de producción no contiene el prototipo)
- ✅ `npm run lint` sin errores (avisos que ya había)
- ✅ Comprobado en el navegador (`localhost:5199`, `npm run dev:p2`): arrastrar Untergruppe entre Anlagen y rechazo de destino inválido; renombrar nivel (Enter guarda, Escape cancela) sin cambiar el tamaño del texto; vista dividida abre y cierra; arrastrar Objekt a habitación crea «Pumpe 001» y arrastrar el Exemplar a otra habitación lo mueve; leyenda fija con fondo opaco
- ☐ Sin probar con un IFC real con `IfcSpace` (solo proyecto nuevo con habitaciones de demostración) y sin probar el arrastre táctil

## Decisiones
- El prototipo sigue detrás de la bandera y fuera de la compilación de producción; lo común (`NameInline`, `Tabs`, número de nivel) vive fuera de `src/anlagen/` para no arrastrar el prototipo a producción (lo vigila F15).
- La jerarquía no se relaja: un Objekt solo cuelga de una Untergruppe y una Untergruppe de una Anlage.
- Los Exemplare copiados al duplicar conservan habitación y número de serie.
- El estado del prototipo vive solo en el navegador (no en el IFC ni en la carpeta del proyecto).

## Próximo paso
- Probar con un IFC con habitaciones reales (renombrar y arrastrar Exemplare a `IfcSpace`).
- Decidir si el botón de vista dividida debe existir también sin el prototipo (la pestaña de la derecha es entonces el catálogo de Kostengruppen).
- Escribir en el IFC lo que hoy es solo estado del prototipo (Exemplare y asociaciones), cuando se apruebe.
