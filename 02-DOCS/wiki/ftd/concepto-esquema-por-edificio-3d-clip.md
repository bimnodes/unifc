---
author: bimnodes
branch: sesion/2026-12-03_20-28
status: done
---

# Concepto: un Esquema por edificio en el Gelände, cota del tejado, clip del 3D junto al cubo y botones de nivel en alemán (prototipo)

## Intención
Pulir la vista de Gelände y de Gebäude del prototipo «Concepto» (continuación de `concepto-gelaende-norte-esquema-corte.md`, que dejó abierto qué ve el Esquema de un Gelände con varios edificios y la revisión visual): cada edificio tiene su propio Esquema, la cota del tejado dice la verdad, el clip del 3D no estorba al cubo y los botones de la Projektstruktur caben en alemán.

## Alcance
- **Botones «Ebene ausklappen / einklappen»** (Projektstruktur y Anlagenstruktur en la vista de Konzept): en alemán se partían en dos líneas dentro de una altura fija de 34 px (visto en Safari, MacBook Air). Ahora `white-space: nowrap`, una sola fila, fuente 13 px, relleno 8 px y hueco 6 px.
- **Esquema del Gelände:** un Esquema por Gebäude, uno al lado del otro (72 px entre ellos), con el nombre del edificio como título; cada uno con sus líneas laterales, losas y tejado. Los suelos de edificios distintos quedan en la misma línea (margen inferior = diferencia de cota × 90 px/m). La etiqueta de cada Ebene vuelve a ser solo su nombre. Gebäude: una sola columna sin título. Ebene: sin cambios.
- **Cota del tejado** (Gebäude y Gelände): solo si el último nivel del edificio no tiene Räume; entonces el tejado lleva la cota de ese nivel (que no se dibuja). Si el último nivel tiene Räume no hay cota (antes se inventaba suelo + 3 m). La marca se oculta con `visibility`, así la losa no se mueve.
- **3D de Gebäude y Gelände:** el clip de adjuntar empieza en el borde izquierdo del cubo, a la altura del tirador superior del slider; el slider, pegado al borde derecho del cubo (sin relleno lateral, solo en `.lv-tools`: el visor principal no cambia); el clip se difumina (0,18 → 1 al pasar el ratón o con foco) como el slider; el texto «Anhängen» sale a su izquierda; el clic abre directamente el selector de `.ifc`, sin fila de botones (solo se admite un `.ifc`).
- Fuera de alcance: la Planta de una Ebene (conserva su fila de tres botones, el tooltip debajo y el clip siempre nítido); Ebenas vacías intermedias (siguen sin dibujarse); contenido real del 3D; probar un `.ifc` real; los tres archivos del upgrade de rsc (`.claude/settings.json`, `.gitignore`, `.rsc.json`), que van aparte.

## Dónde cambiar (traspaso)
- `src/concept/LevelView.tsx`: `SchemaGroup` (`buildingId`, `buildingName`, `floor`), `renderBuilding(list, roof)`, `columns`/`lowest`, `tools` (`!simple && …`), clase `is-3d` del clip y del aviso, clic del clip.
- `src/concept/LevelView.css`: `.lv-schema-building` (antes `.lv-schema-fit.is-uniform`), `.lv-schema-fit.is-simple`, `.lv-schema-col`, `.lv-schema-title`, `.lv-tools` (`align-items: flex-end`, slider sin relleno), `.lv-attach-bar.is-3d`, `.lv-attach-error.is-3d`.
- `src/concept/StructurePanel.tsx`: `groups` por edificio en el orden del árbol, cada uno de arriba abajo, con `buildingId`/`buildingName`/`floor`.
- `src/concept/StructurePanel.css`, `src/anlagen/anlagen.css`: `nowrap` y tamaños de los botones.

## Checklist
- ✅ Botones de nivel en alemán, en una fila
- ✅ Un Esquema por edificio en el Gelände, lado a lado y con los suelos alineados
- ✅ Cota del tejado solo con el último nivel sin Räume
- ✅ Clip a la izquierda del cubo, slider al borde derecho, difuminado, tooltip a la izquierda
- ✅ Clip del 3D abre el selector de `.ifc` sin desplegar nada
- ✅ `tsc -b`, `npm run build`, `check:dist`, `npm test`
- ☐ Revisión en Safari / MacBook Air de los botones en alemán (el autor lo probará)
- ☐ Probar la carga de un `.ifc` real desde el clip
- ☐ Decidir qué se hace con las Ebenas vacías intermedias del Esquema y con un edificio sin Räume en el Gelände
- ☐ Posiciones del clip en 3D ligadas a las medidas del cubo (hoy fijas)

## Evidence
- Playwright manual (Chromium, `npm run dev`, 1400×900): Gelände con 2 edificios (3 y 2 Ebenas) → 2 Esquemas con títulos «Building 1» y «Building 2» y las cotas +0 mm en la misma línea; vista de un Gebäude → 1 Esquema sin título; cota del tejado con el último nivel de «Building 1» vacío → `+6000 mm` visible, «Building 2» (último nivel con Räume) → oculta; 3D: cubo x 1266–1354, clip x 1266 y slider con su borde derecho en 1354; opacidad del clip 0,18 en reposo, 1 con el ratón encima, 0,18 al apartarlo; clip en 3D: 1 botón al pasar el ratón y 1 tras el clic, y el selector de archivos se abre (de un solo archivo); tooltip a la izquierda del clip; 0 errores de consola.
- `tsc -b`, `npm run build` y `check:dist` limpios («none of 31 experimental markers»). `npm test`: 1310, 1306 ok, 0 fallos, 4 omitidas (una ejecución anterior falló una vez en `src/projectFolder/experimental/versions.test.ts`, el test inestable ya anotado).
- oxlint: avisos `react(set-state-in-effect)` de `LevelView.tsx`, del mismo tipo que los ya existentes; ningún error.
- `rsc risk` sobre los cinco archivos de código: tier 1 (un revisor de contexto limpio). Sobre toda la rama sale tier 2 solo por `.claude/settings.json` (upgrade de rsc), que no entra en este PR.
- Revisión (tier 1, un revisor de contexto limpio, sin renderizar): sin fallos críticos ni altos. (1) con varios niveles vacíos arriba la cota decía la del más alto y el tejado se dibuja sobre el primero vacío → **corregido** (la cota es el techo del último nivel dibujado) y verificado en navegador; (2) dos Ebenas a la misma cota, una vacía y otra con Räume: el resultado depende del orden → **no corregido**, datos raros; (3) un edificio con todas sus Ebenas vacías no sale en el Gelände y, si queda uno solo, conserva el título → **no corregido**, anotado; (4) posiciones fijas del clip (125/72 px) frente al cubo y el slider, y alineación del slider aproximada (el tirador queda unos px dentro del borde) → **no corregido**, anotado; (5) los botones sin `flex-wrap` pueden apretar el título en un panel muy estrecho → **no corregido**, sin comprobar.
- No se probó en Safari ni con un `.ifc` real.

## Next
Se fusiona en main el 2026-12-03 (PR en `Evidence` del cierre automático). Queda revisar en Safari los botones en alemán.
