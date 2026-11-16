---
author: bimnodes
branch: feature/journey-files-team-catalog
status: shipped
merged: 2026-11-16
merged_by: bimnodes
---

# Recorrido: solo IFC arquitectónico, archivos por nivel, equipo con contacto y catálogo HLSK

## Intent
Simplificar la pantalla de archivos, asociar los documentos y las personas a las entidades IFC que les corresponden, dejar la primera fase seleccionada y añadir un paso nuevo para elegir del catálogo HLSK (KG 400) lo que el proyecto necesita, que después aparece en la sección Struktur.

## Scope
- **Archivos** (paso 2): solo pregunta «¿Existe un modelo IFC de arquitectura?». Solo acepta `.ifc`; un PDF/DXF/DWG da un aviso. Con un IFC se sigue como antes (se vinculan sus plantas).
- **Niveles** (paso 5), solo si no hay IFC vinculado: cada nivel tiene su columna «Dateien» con «+ Datei» para añadir PDF, DXF o DWG. PDF y DXF abren la pantalla de plano (escala y posición) y se dibujan detrás del nivel como antes; el DWG solo se adjunta. Renombrar un nivel conserva sus archivos; quitar el nivel los quita; vincular un IFC los quita.
- **Asociación IFC de los archivos de nivel**: `IfcDocumentInformation` (registro del documento) + `IfcDocumentReference` (referencia al archivo, apunta al registro) + `IfcRelAssociatesDocument` que lo asocia a la `IfcBuildingStorey` del nivel. Un archivo cuyo nivel ya no existe cuelga del proyecto.
- **«Wer ist beteiligt?»** (paso 6): tres grupos desplegables, **Auftraggeber**, **Architekt** y **Planer**; Planer ofrece las opciones **Statiker**, **Elektro** y **Laborplanung** (cada una con su formulario). Por persona: nombre/empresa, dirección, teléfono, e-mail y web. Se quitaron los demás participantes del recorrido (siguen en Projekteinstellungen).
- **Asociación IFC de las personas**: `IfcOrganization` con su `IfcActorRole` (CLIENT, ARCHITECT, STRUCTURALENGINEER, ELECTRICALENGINEER; Laborplanung como `USERDEFINED`), `IfcPostalAddress` y `IfcTelecomAddress` (teléfono, e-mail, web), envuelta en un `IfcActor` y asignada al proyecto con `IfcRelAssignsToActor`. Una persona sin ningún dato no se escribe; con datos pero sin nombre se llama como su rol. Los nombres también rellenan el panel Projekteinstellungen (Auftraggeber + dirección, Planer Architektur/Tragwerk/TGA).
- **Fase** (paso 7): la primera (LP 1) viene seleccionada. Salir del recorrido sin tocar nada no pregunta.
- **Catálogo HLSK** (paso 8, nuevo, entre fase y resumen): árbol KG 400 → grupos 410/420/430/470/490 → subgrupos → servicios, con casillas (marcar un grupo marca lo de debajo; estado parcial). Datos de la hoja de Excel en `src/newProject/catalog/hlsk.ts`.
- **Asociación IFC del catálogo**: un `IfcGroup` por nodo marcado (más sus ancestros) con la marca `unifc:hlsk`, anidados con `IfcRelAssignsToGroup` bajo el grupo «400 Bauwerke - Technische Anlagen». La sección **Struktur** muestra debajo del árbol espacial una tarjeta «HLSK-Katalog (KG 400)» con lo elegido (`ifcCatalog.ts`).
- Pasos del recorrido: 8 sin pantalla de archivos / 9 con ella.

## Decisiones
- El Excel repite códigos DIN 276 (411 ×3, 412 ×4, 494 ×5), así que cada nodo tiene un id por posición (`410.0`, `410.0.3`), no por código.
- Corregidos dos erratas del Excel al copiarlo: «Dämmungung» → «Dämmung», «Ein- un Abläufe» → «Ein- und Abläufe».
- Las columnas del Excel (STLB, Preise, Proj-Me-Var, Aufmaß) no se usan todavía: solo la jerarquía y los textos.
- Los archivos de nivel y las personas se escriben en el IFC desde el recorrido; el IFC se genera una sola vez al terminar, así que lo que se ve en el editor es lo que se guarda.

## Checklist
- [x] Tests: `npm test` (211) verde, incluidos estado, catálogo, generación del IFC (documentos, actores, grupos) y lectura del catálogo; `tsc -b`, lint y `vite build` sin errores
- [x] E2E fases 1, 2 y 3 verdes (`E2E_BROWSER_CHANNEL=msedge`), adaptadas al nuevo flujo; la fase 1 comprueba actores y catálogo en el IFC descargado
- [x] Capturas de archivos, niveles con archivo, equipo, catálogo y Struktur con el catálogo
- [ ] Probado a mano por el usuario con su propio flujo

## Next step
- Decidir si el catálogo debe llevar también las columnas del Excel (Leistung / STLB / Preise) y si se podrá editar después en Struktur.
- Los IfcGroup del catálogo no se pueden editar aún desde el editor: se eligen solo en el recorrido.
