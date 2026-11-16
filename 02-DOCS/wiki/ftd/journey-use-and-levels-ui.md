---
author: bimnodes
branch: feature/journey-use-and-levels-ui
status: in-review
---

# «Crear proyecto»: uso mixto con varias opciones y pantalla de plantas

## Intent
Dos ajustes del recorrido que el usuario pidió al probarlo en local.

## Scope
**Paso «uso»**
- «Mixto» pasa a ser «Guardería» (`kindergarten`) entre las opciones.
- Debajo del texto de ayuda, antes de las opciones, hay un interruptor on/off «Gemischt» sin recuadro ni descripción: gris apagado, verde encendido. Encendido, se pueden marcar varias opciones; apagado, solo una (al apagarlo se queda la primera marcada).
- El paso «tipo de proyecto» funciona igual, con su propio interruptor (se puede ser, por ejemplo, Neubau y Erweiterung a la vez; el cimiento se dibuja si entre ellos está Neubau).
- Varias opciones se guardan juntas en el campo del panel (`buildingUse` o `projectType`, p. ej. `office, school`); el panel de datos del proyecto muestra esa lista. En el 3D, un uso mixto se tiñe con el color de «mixto».

**Paso «plantas»**
- Título, texto, contadores (inferiores y superiores) y tabla forman un bloque que empieza al 15 % de la altura de la imagen de la derecha y acaba al 15 % de su final (la tabla ocupa el espacio que queda y hace scroll). Los dos contadores van lado a lado. En pantallas estrechas vuelve la disposición normal.
- Nombres completos por defecto: `-1. Untergeschoss`, `Erdgeschoss`, `1. Obergeschoss`… (en es: `-1. Sótano`, `Planta baja`, `1. Planta`; en en: `-1. Basement`, `Ground floor`, `1. Floor`). Un IFC vinculado sigue mandando con sus propios nombres.
- Se quita la columna «Geschosshöhe (m)» y sus cajas. Queda «Höhe (mm)» (es: «Altura (mm)», en: «Height (mm)»), editable y alineada a la derecha: es la cota de la planta, en milímetros (el estado sigue en metros).
- Las cajas de la tabla no se mueven al aparecer la barra de scroll (`scrollbar-gutter: stable`) y su foco es un anillo fino de 1 px dentro del hueco entre filas. Una planta solo puede quedar estrictamente entre sus vecinas; la planta baja (cota 0) no se edita. Mover una cota ajusta las alturas de esa planta y de la de debajo, y el resto no se mueve.

## Checklist
- [x] Tests del estado (uso y tipo con y sin mixto, cota editable) y de nombres
- [x] `npx tsc -b`, `npm run lint` (0 errores), `npm test` (161) verdes
- [x] Medido en el navegador: bloque al 15,0 % arriba y 15,0 % abajo
- [ ] Probado por el usuario en el localhost
- [ ] Guiones e2e (`scripts/e2e`) con textos y cotas actualizados; sin ejecutar aún (falta el navegador de Playwright en este equipo)

## Plantas de un IFC vinculado, bloqueadas
Con un IFC vinculado cuyas plantas se adoptaron, los contadores, los nombres y las alturas quedan bloqueados (en pantalla y en el reductor: `setCounters`, `editLevel` y `editElevation` no hacen nada mientras `levelsFromIfc`). Al quitar el IFC vuelven las plantas por defecto y todo se puede editar otra vez. Aviso en pantalla: «no se pueden cambiar mientras el modelo esté vinculado».

## Paso «archivos»
El grupo de archivos ya elegidos (IFC vinculado, planos y adjuntos) lleva el borde en verde suave (`#86efac`); solo existe cuando hay archivos, así que se distingue de la zona de arrastre y de la ayuda de formatos.

## Incidencia corregida
Un commit anterior de este PR cortó el CSS del recorrido desde «Mixed use» hasta el final (fases, lista de archivos, resumen, diálogos y media queries), y el panel de archivos se veía solo en texto. Restaurado; comprobadas todas las clases del CSS original.

## Next step
Que el usuario pruebe y confirme; entonces fusionar y marcar como Shipped.
No se añadió «Dachgeschoss» automático a la última planta; si se quiere, decidir la regla.
