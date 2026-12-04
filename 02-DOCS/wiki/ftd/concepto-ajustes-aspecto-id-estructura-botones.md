---
author: bimnodes
branch: sesion/2026-12-04_15-50
status: in-progress
---

# Concepto: ID en Kategorien, Ajustes › Aspecto con unidades persistentes, botones de Projektstruktur junto al nombre y tests estables (prototipo)

## Intención
Seguir puliendo la pantalla Konzept (continuación de `concepto-kategorien-estructura-ajustes-unidades.md`): que el número de jerarquía de Kategorien se lea como los contadores de Projektstruktur, dar a Ajustes un apartado de Aspecto (tamaño de tarjetas y claro/oscuro) con un diseño más compacto, que las unidades elegidas no haya que volver a elegirlas al reabrir, y que los botones de cada fila de Projektstruktur queden junto al nombre con la flecha de plegar a la derecha. Además, quitar la intermitencia de varios tests de `versions.test.ts`.

## Alcance
- **Kategorien** (`AnlagenTree`): el número de jerarquía (`1`, `1.1`, `1.1.1`...) deja de ser una caja de color y pasa a la línea del nivel tras un `|`, con el prefijo «ID:» (`CATEGORY | ID: 1.1`). Sigue editable al pulsarlo.
- **Ajustes › Aspecto**: «Estilo de las tarjetas» (Grande / Pequeña) y «Tema» (Claro / Oscuro), en desplegables (`OptionSelect`, mismo estilo que los de unidades). Pequeña devuelve a las filas de Kategorien y Projektstruktur la altura compacta. Oscuro es un filtro de inversión (`invert` + `hue-rotate`) sobre la pantalla Konzept, no una paleta propia; imágenes, vídeo, canvas y el logo se invierten de vuelta. Se guarda en el navegador (`appearance.ts`).
- **Ajustes, diseño**: dos secciones, Aspecto y Einheiten, cada una de media anchura (una columna por debajo de 820 px), con cabecera de icono teñido y contador, y filas de 50 px con icono, nombre, subtítulo y el desplegable de 128 px alineado a la derecha, todos en la misma columna. Subtítulos y contador en de/en/es.
- **Unidades persistentes**: las unidades de cotas y de altitud se guardan en el navegador (`unitsStore.ts`) y se leen al abrir. Cada unidad se valida por separado; una desconocida o un texto roto vuelven a su valor por defecto.
- **Projektstruktur**: el ojo (Ansicht) y, en las Ebenen, el botón de la lista de Räume pasan a la línea del nombre, delante de él y con un `|` (más pequeños, 26 px, para que la fila no crezca). La flecha de plegar pasa al borde derecho de todas las filas, centrada, apuntando abajo si está plegado y arriba si está desplegado; una fila sin nada que plegar deja un hueco del mismo ancho. En las Ebenen la flecha abre y cierra la lista de Räume, sincronizada con el botón de la lista. La barra `|` queda exactamente a la misma distancia (11,59 px) de la tinta del último icono y de la tinta del nombre, con una compensación propia tras el icono de lista (`is-after-list`).
- **Tests inestables** (`versions.test.ts`): `flush()` daba un número fijo de vueltas y la verificación de la cadena usa `crypto.subtle.digest`, que corre en otro hilo; con la máquina cargada fallaban F20, I-2 y M-F3 (`'observing'` en vez de `'connected'`). Los hashes en vuelo se cuentan en ese archivo y `flush()` espera a que no quede ninguno; F20 e I-2 usan además un `until()` acotado. No se toca código de producción.
- Fuera de alcance: **guardar las unidades (y el aspecto) dentro del IFC**, para que viajen con el archivo entre Mac y Windows (ver Next); una paleta oscura real; el tamaño «Pequeña» y el modo oscuro no se han revisado a fondo en Projektstruktur; los otros ~15 sitios de `versions.test.ts` con `phase, 'connected'` no se han tocado porque no han fallado.

## Dónde cambiar (traspaso)
- `src/anlagen/AnlagenTree.tsx`: el `CodeBox` va dentro de `.anl-kindline`, tras `.anl-dash` y «ID:».
- `src/anlagen/VorlageView.tsx`: estados `appearance` y `units` (con su guardado), clases `is-cards-*` / `is-light|dark` en `.vorlage-shell`, y la vista `settings` con `.vorlage-settings-grid`, `SETTINGS_ICONS`.
- `src/anlagen/OptionSelect.tsx`, `appearance.ts`, `unitsStore.ts` (+ sus `.test.ts`): desplegable genérico y las dos persistencias.
- `src/anlagen/anlagen.css`: estilos de Ajustes, tarjetas pequeñas y oscuro.
- `src/anlagen/texts.ts`: `settingsAppearance`, `appearance*`, `*Hint`, `settingsCount` en de/en/es.
- `src/concept/StructurePanel.tsx` / `.css`: botones en `.sp-nameline`, flecha `.sp-fold` a la derecha, `.sp-dash.is-after-list`.
- `src/projectFolder/experimental/versions.test.ts`: contador de hashes, `flush()`, `until()`.

## Checklist
- ✅ ID en Kategorien: `CATEGORY | ID: 1`, `SUBGROUP | ID: 1.1`, `IFC TYPE | ID: 1.1.1`, `OBJECT | ID: 1.1.1.1`
- ✅ Aspecto: tamaño de tarjetas y claro/oscuro, guardados y leídos al abrir
- ✅ Ajustes en dos mitades con iconos, subtítulos y desplegables alineados a la derecha (lista abierta sin cortarse)
- ✅ Unidades persistentes: `ft` / `km` siguen tras cerrar y reabrir la pestaña y se aplican en Projektstruktur
- ✅ Botones junto al nombre y flecha a la derecha, centrada y en la misma posición en todos los niveles
- ✅ Barra `|` equidistante del icono y del nombre (11,59 px a cada lado en Gelände, Gebäude y Ebene)
- ✅ Tests de `versions.test.ts` estables
- ✅ `tsc -b`, `npm test`
- ☐ Guardar las unidades y el aspecto dentro del IFC (pendiente, ver Next)
- ☐ Revisar «Pequeña» y oscuro en todas las pantallas de Projektstruktur y de la vista de nivel
- ☐ Probar en Safari (la cuadrícula de unidades ya usaba `subgrid`)

## Evidence
- Playwright manual (Chromium, servidor con `VITE_UNIFC_P2_ANLAGEN=1`), 0 errores de consola en todas las pasadas.
- Kategorien: `CATEGORY | ID: 1`, `SUBGROUP | ID: 1.1`, `IFC TYPE | ID: 1.1.1`, `OBJECT | ID: 1.1.1.1`; el número tiene el mismo tamaño, peso y color que la etiqueta (11 px, 600, mayúsculas).
- Ajustes: las dos secciones miden 628 px cada una (x 101–729 y 743–1371); los cuatro desplegables acaban en x=714 y x=1356, con 150 px primero y 128 px después; «2 options» acaba en el mismo píxel que los desplegables. Una columna a 700 px de ancho.
- Persistencia: tras elegir `ft`, `km` y Pequeña y cerrar la pestaña, la pestaña nueva del mismo contexto muestra `Small, Light, ft, km`; Projektstruktur escribe `+0 ft` y `km ASL`.
- Projektstruktur: cinco filas (Gelände, Gebäude, dos Ebenen, Raum) con la flecha a x=1350 y desfase vertical 0 respecto al centro de la fila; filas de 70 a 71 px. Barra: huecos 18,26 / 11,59 px antes del ajuste y 11,59 / 11,59 px después, en Gelände, Gebäude y Ebene (mido el trazo SVG del icono y los píxeles del nombre a 4×).
- Tests: `tsc -b` limpio. `npm test`: 1321, 1321 ok, 0 fallos, 0 canceladas. Estabilidad: 6 pasadas completas sin fallos con el arreglo final (antes 1 a 2 de cada 6 fallaban: F20, I-2, M-F3) y `versions.test.ts` 25 de 25 con 8 procesos consumiendo CPU. Un cuelgue de 80 minutos de una pasada no se ha vuelto a ver y su causa no está identificada; se usa `--test-timeout` para localizarlo si reaparece.
- `rsc risk`: tier 1, un revisor (agente de contexto limpio, solo lectura). Sin bloqueos; 4 hallazgos. Corregidos: los guardados de unidades y aspecto salen de dentro de la función de `setState` (ya no se escribe en el almacenamiento desde un updater); la lista de los desplegables se cierra al salir con Tab (comprobado: dos Tab desde la primera opción la cierran); el número editable de la línea del nivel ya no se muestra en mayúsculas (se guarda tal cual se escribe). Descartado con medida: que el fondo oscuro de los diálogos no cubra la ventana porque `#root` mida 1126 px; en la app `#root` mide el ancho completo (1900 de 1900) y el fondo del diálogo cubre 1898 de 1900 px, 1 px de borde por lado. Anotado: pulsar la etiqueta «ID:» pliega la fila, igual que la etiqueta del nivel; `Home`/`End` no están en los desplegables.
- Tras las correcciones: `tsc -b` limpio y `npm test` 1321, 1321 ok, 0 fallos, 0 canceladas.

## Next
Decidir si las unidades y el aspecto se guardan dentro del IFC para que viajen con el archivo (hoy viven en el navegador de cada máquina). Es el cambio más grande que queda: hay que tocar la escritura y la lectura del IFC y decidir si cambiar de unidad cuenta como cambio sin guardar.
