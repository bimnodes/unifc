---
author: bimnodes
branch: sesion/2026-12-04_07-54
status: done
---

# Concepto: pantalla completa con menú circular y Kategorien navegables (prototipo)

## Intención
Dar a la última pantalla del prototipo «Concepto» el mismo estilo de niveles que Projektstruktur en el árbol de Anlagenstruktur, quitar el reparto 20 % / 80 % a favor de una pantalla completa con un menú de botones circulares (Projektstruktur · Kategorien) y hacer que el árbol de Kategorien se pueda recorrer: seleccionar un elemento, ver su ruta, sus propiedades (si es un Objekt) y lo que le sigue en orden. Continúa `concepto-esquema-por-edificio-3d-clip.md` y `vorlage-nivel-tipo-ifc.md`.

## Alcance
- **Estilo de niveles** (`AnlagenTree`): cada fila es una tarjeta con borde que se tiñe del color de su Kategorie al pasar el ratón, icono propio por nivel (Kategorie, Anlage, Untergruppe, IFC-Typ, Objekt), etiqueta pequeña del nivel encima del nombre, chevron que gira, contador de Exemplare en píldora, y los subniveles cuelgan de una línea vertical en vez de indentarse con relleno. Botones más pequeños que en Projektstruktur (28 px el menú ⋯ y la flecha). El contenido de cada fila no cambia (número editable, nombre, clase IFC, punto de asignación, geometría, menú, arrastre).
- **Pantalla completa con menú circular** (`VorlageView`, solo con `aside`, el flujo Konzept): a la izquierda una columna de dos botones circulares, Projektstruktur y Kategorien, con el nombre al pasar el ratón; la vista elegida ocupa todo el resto. Abre en Projektstruktur. Las dos vistas siguen montadas y solo se oculta la otra (`hidden`), así no se pierde el estado de ninguna. «Übernehmen» lleva a Kategorien. Desaparece el botón «Projektstruktur» de la cabecera. «Ebene ein-/ausklappen» pasa arriba junto al buscador. Los botones que `LevelView` pone en la cabecera (3D / Esquema, volver a la estructura) solo existen en Projektstruktur: en Kategorien no reciben el hueco de la cabecera.
- **Fila entera plegable**: como en Projektstruktur, un clic en cualquier parte de una fila con contenido la pliega o despliega, salvo botones, campos, el número y el menú.
- **Bloqueo**: con la Vorlage bloqueada el recuadro del número ya no se puede editar (antes escribía en el estado), ni se puede soltar un elemento arrastrado en el árbol ni quitar un Exemplar. Arreglo de un fallo que ya existía.
- **Selección y navegación** (`AnlagenTree`, `selectedId` / `onSelect`; estado en `VorlageView`): al seleccionar un elemento el árbol pasa a una página sobre él, con tres partes: (1) en la primera línea su ruta Kategorie › Untergruppe › IFC-Typ › Objekt, cuyos tramos son botones que llevan a ese elemento; (2) debajo, las propiedades, **solo si es un Objekt** (Name, Number, IFC type, Predefined type, 3D geometry y, con asignación, el recuento de Exemplare); (3) debajo, lo que contiene (una Kategorie sus Untergruppen, una Untergruppe sus IFC-Typen, un IFC-Typ sus Objekte) y lo que va **después** en el orden del árbol hasta la última Kategorie, nunca lo anterior. Esa lista conserva el margen de nivel del árbol completo (28 px por nivel).
- **Cómo se selecciona**: sin selección, un clic en un Objekt lo selecciona; con una selección activa, un clic en cualquier fila la selecciona. Cada fila tiene además una flecha ↗ («Öffnen» / «Open» / «Abrir») que abre ese elemento, y el chevron sigue sirviendo para plegar sin navegar. Al seleccionar algo que no es un Objekt, sus subelementos quedan plegados. La ✕ de la primera línea vuelve al árbol completo. Seleccionar no cambia la estructura: funciona con la Vorlage bloqueada.
- Fuera de alcance: editar las propiedades desde esa ventana; más propiedades que las cinco que el modelo guarda hoy (`FamilyDef` solo tiene nombre, clase IFC, `PredefinedType` y geometría); atajos de teclado e historial hacia atrás; líneas de conexión continuas en la lista de después de las propiedades (sus filas padre no se dibujan allí); los otros usos de `AnlagenTree` (asistente del proyecto) solo reciben el estilo, no la selección.

## Dónde cambiar (traspaso)
- `src/anlagen/AnlagenTree.tsx`: `Tile` e iconos por nivel, `choose` (selecciona y pliega lo de debajo), clic de la fila, flecha `anl-open`, `CodeBox` con `readOnly`, `path` / `rest` / `properties` y el bloque `anl-crumbs` / `anl-props` / `anl-rest`.
- `src/anlagen/VorlageView.tsx`: estado `view` y `selectedId`, el `nav.vorlage-rail`, `vorlage-stage`, `headerSlot` solo en Projektstruktur.
- `src/anlagen/anlagen.css`: todo el estilo nuevo va acotado a `.anl` (Projektstruktur reutiliza `.anl-list`, `.anl-instance` y `.anl-dot` en `RoomInstances` y no debe cambiar) y las reglas del raíl, la fila plegable, la ruta y las propiedades.
- `src/anlagen/texts.ts`: `viewCategories`, `properties`, `propNumber`, `path`, `openNode` en de/en/es.

## Checklist
- ✅ Árbol de Anlagenstruktur con el estilo de Projektstruktur, sin cambiar su contenido ni el de Projektstruktur
- ✅ Pantalla completa con raíl de botones circulares; las dos vistas conservan su estado al alternar
- ✅ La barra de la cabecera de la vista de nivel desaparece al pasar a Kategorien y vuelve al regresar
- ✅ Clic en cualquier parte de la fila pliega / despliega
- ✅ Número no editable con la Vorlage bloqueada (probado con un bloqueo real)
- ✅ Selección, ruta navegable, propiedades solo de un Objekt, lista posterior con su margen, sin lo anterior, y subelementos plegados
- ✅ `tsc -b`, `npm run build`, `check:dist`, `npm test`
- ☐ **Propiedades**: la ventana ya aparece al seleccionar un Objekt por cualquier vía, pero el autor pidió «que me muestre las propiedades» y la pregunta de qué falta (más datos, editables, desplegable) quedó sin responder
- ☐ Probar el flujo con un `.ifc` real y en Safari
- ☐ Reparar `scripts/e2e/p2-anlagen-demo.mjs` (falla antes de este cambio: espera `[data-step="name"]` y apunta al puerto 5199)

## Evidence
- Playwright manual (Chromium, 1500×900, servidor con `VITE_UNIFC_P2_ANLAGEN=1` en el puerto 5173), 0 errores de consola en todas las pasadas: alternar Projektstruktur / Kategorien sin perder el Gelände creado; cabecera con `3D`, `Schematic`, `Back to the structure` en la vista de nivel, solo `Konzept` en Kategorien y de nuevo los tres al volver; cuatro clics en zonas distintas de una fila cambian su estado y un clic en el número no; con un bloqueo real (proteger, guardar, bloquear) el número queda `readonly`, escribir `77` lo deja en `1`, Guardar desactivado y 0 menús ⋯.
- Selección: con todo plegado, abrir una Kategorie con su flecha lista sus 3 Untergruppen plegadas; una Untergruppe lista sus 3 IFC-Typen plegados; un IFC-Typ lista sus 2 Objekte y los tipos siguientes plegados; un Objekt muestra las 5 propiedades. Para los tres Objekte del tipo `Pump` la lista de después contiene solo los posteriores (el primero: 2 Objekte + `Tank` + Untergruppen siguientes; el último: `Tank` + Untergruppen). El borde izquierdo de cada nivel en esa lista coincide con el del árbol completo (118 / 146 / 174 / 202 px). Las propiedades salen por fila, flecha, desde un tipo y desde una Untergruppe.
- `npm run build` + `check:dist` limpios («none of 31 experimental markers»). `npm test`: 1310, 1310 ok, 0 fallos, 0 omitidas. `oxlint`: solo avisos (los de `set-state-in-effect` de `LevelView.tsx` y `BuildingPreview.tsx`, y dos de `scripts/perf`), ningún error.
- Revisión (tier 1, un revisor de contexto limpio, sobre el diff de `src/`): sin fallos críticos ni altos. (1) medio: el primer clic de un doble clic sobre un nombre ya navegaba, así que el renombrado por doble clic se rompía → **corregido** (un clic sobre un nombre renombrable espera 250 ms y el doble clic lo cancela; los IFC-Typen, que no se renombran, navegan al instante) y verificado en navegador con selección y sin ella; (2) bajo: un `selectedId` de un nodo que ya no existe dejaba el árbol medio seleccionado → **corregido** (se comprueba el nodo, no el id); (3) bajo: la vista oculta de Projektstruktur sigue montada con su `LevelView` → **comprobado**: el lienzo conserva 1368×774 tras alternar a Kategorien y volver, y la barra de 3D / Esquema reaparece; (4) comentario del CSS que hablaba de una «cadena fija» obsoleta → **corregido**.
- No se probó en Safari ni con un `.ifc` real.

## Next
Fusionar en main. Queda decidir qué propiedades más debe mostrar (y si se editan) la ventana de un Objekt, y arreglar el e2e `p2-anlagen-demo.mjs`.
