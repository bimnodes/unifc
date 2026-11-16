---
author: bimnodes
branch: fix/dark-mode-and-save-ifc
status: shipped
merged: 2026-11-16
merged_by: bimnodes
---

# Modo oscuro legible y «IFC speichern»

## Intent
Con el sistema en modo oscuro (Windows o Mac) la pantalla de inicio mostraba las tarjetas y el selector de idioma con fondo blanco y texto claro: no se leía nada. Lo mismo pasaba con los botones del editor y el diálogo de sobrescribir. Además, al terminar de configurar un proyecto había casos en que no se podía guardar, y la etiqueta decía «herunterladen» aunque el botón guarda.

## Scope
- Fondos fijos `white` sustituidos por los colores del tema (`var(--bg)`, `var(--text-primary)`, `var(--border)`) en: inicio (cabecera, tarjetas, selector de idioma y su lista), botones del editor, diálogo de sobrescribir y botón de la pantalla de error.
- Etiqueta del botón y texto de aviso: «IFC speichern» / «Guardar IFC» / «Save IFC».
- Guardado más robusto: si el navegador rechaza su diálogo de «Guardar como», se cae a una descarga normal en vez de fallar; el enlace de descarga se añade al DOM (Safari y Firefox).

## Checklist
- [x] `tsc -b` y `npm test` (197) verdes
- [x] Capturas en oscuro y claro de inicio y editor
- [x] Guardado con selector simulado: escribe el archivo y pide confirmar al sobrescribir
- [ ] No se reprodujo un fallo de guardado concreto: la causa más probable era no ver el botón/diálogo en modo oscuro; queda por confirmar con el usuario

## Next step
Si el guardado sigue fallando en algún caso, anotar navegador y pasos.
