# Licencia de la lectura de DWG (libredwg-web)

- UniFC lee `.dwg` con `@mlightcad/libredwg-web` (LibreDWG compilado a WASM), con licencia **GPL-3.0**. El repositorio no declara licencia propia.
- **Decisión del usuario (2026-11-17):** de momento el uso es interno y privado; el producto será comercial en el futuro. Debe seguir funcionando con `.dwg`, `.dxf`, `.pdf` e `.ifc`.
- **Por qué importa:** la GPL obliga a abrir el código si el programa se distribuye. Para uso interno no hay conflicto; para uso comercial sí.
- **Qué hacer:** no quitar la lectura de DWG ahora. Antes de cualquier distribución comercial hay que avisar al usuario de que se debe sustituir o relicenciar la librería (licencia comercial de LibreDWG, un conversor DWG→DXF en servidor, o pedir DXF).
- Mantener el uso de la librería aislado en `src/newProject/underlay/dwgShapes.ts` para que cambiarla sea fácil.
