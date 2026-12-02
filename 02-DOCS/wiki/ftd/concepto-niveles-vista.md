---
author: bimnodes
branch: sesion/2026-12-02_17-51
status: in-progress
---

# Concepto: niveles y habitaciones (altura en mm, número de nivel, iconos, borrado con confirmación, vista del nivel)

## Intención
Pulir la Projektstruktur del prototipo «Concepto» (`src/concept/StructurePanel.tsx`): que cada Ebene cuente lo que le pasa de un vistazo, que las Räume no estorben hasta que se piden, que nada se borre sin preguntar y que cada Ebene tenga una vista propia en blanco (planta y 3D) lista para el contenido que llegará después.

## Alcance
- **Fila de Ebene:** `EBENE | 00 | +0 mm` junto al tipo (separador: barra dibujada, un espacio a cada lado, alineada por la base del texto). La altura se muestra y se edita en mm (`+3000 mm`); por debajo se guarda en metros, sin cambiar el modelo. Contador de Räume a la derecha del nombre (`Nombre | N Räume`). Chips y botones a la derecha del todo; los botones de añadir y eliminar se despliegan al pasar el ratón sin cambiar el alto de la fila.
- **Número de nivel automático** (`levelCodes`, por edificio): `00` = el nivel a 0 mm o el más cercano (a igual distancia, el superior; con alturas iguales, el primero), hacia arriba `01`, `02`…, hacia abajo `-1`, `-2`…
- **Räume nuevas** numeradas con el número de su nivel y el primer número libre de toda la estructura: `00.01`, `-1.02`… Las existentes **no se renumeran** (el número es editable y no se pisa).
- **Dos iconos por Ebene:** «Ansicht» (ojo) y «Räume» (lista). Las Räume solo se ven al pulsar el icono o la fila del nivel (alterna); la última línea es «Raum hinzufügen» (crea a mano). Se quitó el botón «Raum hinzufügen» de la fila. El nivel ya no se pliega con flecha.
- **Borrado con confirmación** para cualquier fila (diálogo con el estilo de «cambios sin guardar»): nombra lo que se borra y todo su contenido (plantas y espacios). Cancelar por defecto, Escape y clic fuera cancelan.
- **Vista del nivel** (`src/concept/LevelView.tsx`): el panel pasa a ser un visor blanco con cabecera (nivel arriba a la izquierda), botones «Grundriss»/«3D» y «Zurück zur Struktur». 3D con el `ViewCube` y el `SectionSlider` del visor principal (el slider va de la altura del nivel a la del siguiente o +3 m); planta ortogonal cenital con «Zoom a todo», sin cubo ni slider.
- Fuera de alcance: leer o asociar planos (PDF/DXF/DWG) y dibujar habitaciones sobre ellos (se probó y se retiró a petición; vendrá más adelante); contenido de la vista (no hay geometría, el slider no corta nada); renumerar Räume existentes; guardar nada de esto en el IFC (solo la altura, el nombre y el número, como antes).

## Dónde cambiar (traspaso)
- `src/concept/StructurePanel.tsx`: `levelCodes`, `millimetres`/`parseMillimetres`, `add` (numeración), estados `listed`, `viewing`, `deleting`, diálogo de borrado, retorno anticipado a `LevelView`.
- `src/concept/StructurePanel.css`: fila, iconos `.sp-ico`, `.sp-room-add`, `.sp-dash`, `.sp-levelno`.
- `src/concept/LevelView.tsx` / `.css`: visor propio (`IfcViewerAPI` sin cuadrícula ni ejes), modos y herramientas. `ViewCube.tsx` y `SectionSlider.tsx` se reutilizan tal cual.

## Checklist
- ✅ Altura y número de Räume alineados a la derecha, desplegando botones al pasar el ratón sin parpadeo (nowrap + alto fijo)
- ✅ `Ebene | 00 | +0 mm`, altura en mm, separador `|` simétrico y alineado a la base
- ✅ Número de nivel automático con negativos, ceros y alturas iguales
- ✅ Räume numeradas con el número de nivel, sin repetir
- ✅ Iconos Vista/Räume; Räume ocultas hasta pulsar; fila de nivel alterna; «Raum hinzufügen» al final; botón de la fila retirado
- ✅ Borrado con confirmación en Raum, Ebene (con contenido) y filas superiores
- ✅ Vista del nivel: 3D con cubo y slider, planta sin ellos, volver a la estructura
- ☐ Probar arrastrar con el ratón (girar/desplazar) en la vista del nivel
- ☐ Revisión visual en móvil y en otros navegadores distintos de Chromium
- ☐ Contenido de la vista del nivel (Räume, objetos de la Vorlage, planos): sin decidir

## Evidence
- Playwright manual (Chromium, `npm run dev`): sin habitaciones visibles antes del clic; el icono las abre y cierra; clic en la fila alterna (0→1→0→1); dos altas dan 2; borrar una habitación: Cancelar la deja, Eliminar la quita; borrar un nivel nombra «1 espacios» de contenido, Escape cancela, Eliminar quita nivel y habitaciones.
- Números de nivel: alturas 0/3000/6000/9000 → `00 01 02 03`; −3000/0/6000/9000 → `-1 00 01 02`; −3000/−400/500/9000 → `-1 00 01 02`; tres niveles a 0 → `00 01 02`. Habitaciones: `-1.01`, `-1.02`, `00.01`.
- Vista del nivel: título `LEVEL | 00 | +0 mm | Level 1`; en 3D: 1 ViewCube, 1 slider, 1 canvas; en planta: 0 cubo, 0 slider, 1 «Zoom a todo»; volver a 3D recupera el cubo; «Volver» deja el árbol con sus 4 niveles; 0 errores de consola.
- `tsc -b`, `npm run build` y `check:dist` limpios («none of 31 experimental markers»).
- `npm test`: 1310, 1304–1305 ok y 1–2 fallos en `src/projectFolder/experimental/versions.test.ts` (I-2 «Reconectar», M-F3 «tarjeta recupera el vínculo», F20 «HEAD posterior a lastSeen»; en cada ejecución falla uno distinto, 0–2), archivos que no toco; el archivo pasa 55 de 55 ejecutado solo 3 veces seguidas y varía entre ejecuciones (inestables con carga, ya anotado en el FTD anterior). 4 omitidas.
- oxlint: avisos de `react(set-state-in-effect)` / `immutability` en `LevelView.tsx`, del mismo tipo que los ya existentes en `IFCViewer.tsx` y `PropertiesDock.tsx`; ningún error.
- `rsc risk`: tier 1 (clase default) → un revisor de contexto limpio. Sin fallos críticos ni altos. Hallazgos: (1) alturas iguales daban `-1`/`00` → corregido y verificado en navegador; (2) número de habitación repetible entre niveles al renumerarse los niveles → corregido con unicidad en toda la estructura (las existentes siguen sin renumerarse, por decisión anotada arriba); (3) `dispose()` async podía rechazar sin captura → corregido; (4) foco del diálogo de borrado (Escape tras clicar el texto, sin trampa de foco ni retorno al botón) → **no corregido**, menor, deuda anotada; (5) Escape sobre un editor puede guardar el valor: patrón anterior a este cambio, no tocado.

## Next
Cerrar con PR a `main` y borrar la rama. Después: decidir qué muestra la vista del nivel (Räume, objetos de la Vorlage o planos) y, si se retoma, leer planos y dibujar habitaciones sobre ellos.
