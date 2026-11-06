---
type: spec
title: Project setup — borrar datos del IFC y archivos grandes
description: Vaciar un campo borra el dato también en el IFC; abrir y guardar archivos grandes sin bloquear la pestaña
tags: [asdd, spec, project-setup, ifc, performance]
topic: asdd
status: implemented (pending review)
branch: feature/project-setup-clear-and-speed
date: 2026-11-06
---

# Project setup — borrar y velocidad

## Intención
Dos límites que dejó `asdd/project-setup-native-write.md`:
1. Vaciar un campo del panel no borraba el dato del IFC: al reabrir, volvía a aparecer.
2. En archivos de cientos de MB, abrir y descargar congelaba la pestaña varios segundos.

## Decisiones
- **Borrar:** si el panel trae un campo **vacío** (el usuario lo vació) y el archivo tenía valor, el atributo estándar pasa a `$`. Un campo que el panel no menciona no se toca (regla ya existente: solo cambia lo que cambió).
  - Con `LongName` (Revit) vaciar el nombre deja `LongName` como `''` (no `$`) para que `Name` siga leyéndose como *número* y no como nombre.
  - Vaciar la calle, el código postal/ciudad o el estado/país solo vacía esa parte de la dirección.
  - Vaciar las coordenadas pone latitud y longitud a `$`.
- **Velocidad:** nada de recorrer el texto entero con regex para encontrar una entidad: se salta directo a `=IFCTIPO(` con `indexOf`; las líneas que escribe esta app (al final del archivo) se buscan desde el final. El regex completo queda solo para formatos raros (espacios, minúsculas).
  - Se decodifica con el `TextDecoder('windows-1252')` nativo y se restauran los bytes 0x80–0x9F (antes: un bucle de `fromCharCode`, 6,4 s en 258 MB).
  - El archivo se decodifica y codifica **una sola vez** por descarga (`writeProject`) y todas las ediciones se aplican en una sola pasada.
  - Al reemplazar un conjunto anterior, las propiedades se quitan con **un** regex, no uno por propiedad.
- Si falla la escritura en los sitios estándar, la descarga continúa (el conjunto propio lleva todo) y se **avisa** al usuario (`downloadPartial`).

## Medidas (IFC real de Revit 26 + relleno hasta 258 MB, Node 24)
| | Antes | Después |
|---|---|---|
| Abrir (lectura) | 6,9 s | 0,17 s |
| Descargar (nativo + conjunto propio, 2 veces seguidas) | 14,7 s | 2,2 s |

## Criterios de aceptación
- [x] Campos vaciados se vacían en el IFC y no reaparecen al reabrir; el resto intacto
- [x] Vaciar el nombre con `LongName` mantiene el número de Revit
- [x] Todos los bytes 0x00–0xFF sobreviven a decodificar/codificar
- [x] Conjuntos con espacios extra, y varias relaciones apuntando al conjunto viejo, se leen y reemplazan bien
- [x] `npm run build`, `npm run lint`, `npm test` (53) pasan

## Límites conocidos
- Los navegadores limitan una cadena a ~512 MB: un IFC mayor no se puede leer ni guardar como texto (panel vacío al abrir, aviso de error al descargar).
- Aún se recorre el archivo para calcular el mayor id (~0,4 s en 258 MB) y, en formatos raros, con regex.
- La carga no se hace en un hilo aparte (Web Worker): sigue bloqueando la pestaña lo que dure (ahora fracciones de segundo o unos segundos).

## Pendiente de revisar en el futuro: sistema de coordenadas (CRS)
Fuera de esta rama a propósito. Hoy se escribe la latitud/longitud del terreno (punto aproximado). Para
colocar el modelo exactamente en un mapa haría falta `IfcMapConversion` + `IfcProjectedCRS` (IFC4):
sistema de coordenadas (p. ej. ETRS89 / UTM 32N), origen en coordenadas de mapa (este, norte, altura) y
giro respecto al norte. El grupo "Koordinatenbezug" del panel ya recoge esos datos, pero solo en el
conjunto de UniFC.
- Solo existe en IFC4 (no en IFC2x3, que es lo que exportan muchos Revit).
- Son varias entidades enlazadas al contexto geométrico; un error desplaza el modelo en otros programas sin dar error.
- El origen se interpreta en las unidades del modelo, que no se tocan.
- **Cuándo retomarlo:** cuando haya un caso real (coordinación con topografía/GIS) y un IFC4 con un CRS conocido para verificarlo.
