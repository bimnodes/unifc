---
author: bimnodes
branch: feat/sesion-2026-11-17
status: done
merged: 2026-11-17
pr: #69
---

# Ajustes de vista, unidades del proyecto, valores de partida por Kostengruppe y escala de PDF con dos puntos

## Intent
Una tanda de cambios pedida iterando sobre «Ansichten und Pläne» y los Ajustes del editor: vistas 2D que no giran, engranaje por vista con popup (altura de corte, nivel base, desfases, nivel superior, escala, bloqueo), unidades del proyecto guardadas en el IFC, valores de partida de las vistas por grupo de la Kostengruppen, zoom total con doble clic en la rueda, escalar un PDF con dos puntos, y reorganización de secciones.

## Scope
Dentro:
- Vista 2D sin giro (clic izquierdo y un dedo desplazan; 3D conserva el orbitado). Doble clic en la rueda: zoom a todo, 2D y 3D, PDF incluidos.
- Zoom 2D corregido: el encuadre ortográfico se lee de la cámara (antes se suponía de 50 m) y la cámara queda 100 m sobre la planta; la escala 1:N y «Ajustar» ya no pierden el PDF.
- Engranaje dentro de la fila de cada vista (candado si está bloqueada); archivos vinculados se despliegan desde el nombre (sin contador); solo la planta seleccionada queda desplegada; el bloque desplegado comparte un fondo.
- Popup centrado de la vista 2D: altura de corte, nivel base, desfase inferior, nivel superior, desfase superior, escala, bloqueo (nada se puede cambiar mientras está activo). Dibujo en sección que sigue lo escrito.
- Click en un PDF de una vista 2D: «Escalar con dos puntos» (dos clics, distancia real, escala alrededor del primer punto). Se guarda en la referencia del plano, así que vale para todas las vistas donde aparece.
- Ajustes › Unidades del proyecto (longitud mm por defecto, superficie, volumen, ángulo): `Pset_UniFC_ProjectUnits` con `IfcSiUnit` / `IfcConversionBasedUnit` reales. Se muestran ya en el popup y en el diálogo de distancia.
- Ajustes › Vistas: árbol de Kostengruppen (400, grupos, subgrupos, líneas que existen) con engranaje y el mismo popup en modo «Kostengruppe». Un grupo sin valores toma los de su padre hasta 400 y el estándar (corte 2000 mm, sin desfases, nivel base el de la planta, nivel superior el siguiente). `Pset_UniFC_ViewSettings` guarda los valores de partida y las vistas que el usuario cambió; una vista cambiada conserva lo suyo.
- Documentación con pestañas «Tablas de planificación», «Cálculos» (movida desde su sección) y «Documentos». «Configuración del proyecto» pasa a «Información de Proyecto».
- `ifcProjectPset.ts`: escritura/lectura común de conjuntos de propiedades del proyecto (la usan unidades y vistas).
Fuera:
- Reescalar la geometría del modelo al cambiar la unidad de longitud (las unidades son de visualización; el `IfcUnitAssignment` no se toca).
- Vistas por subgrupo o línea (los valores de esos niveles quedan guardados y se usarán cuando existan).
- Superficie, volumen y ángulo aún no se muestran en ningún sitio.
- Bloqueo de vista persistido en archivos enormes (los ajustes del proyecto no se editan en archivos que no caben en memoria).

## Checklist
- [x] Tipos: `npx tsc -b` limpio
- [x] `npm test`: 256 pasan, 0 fallan (nuevos: ifcUnits, ifcViews, viewSettings)
- [x] `npx oxlint`: 0 errores (solo avisos previos y uno de fast refresh en ViewSettingsDialog)
- [x] e2e Chromium (Edge) fases 1, 2 y 3: OK
- [x] Navegador (Edge, proyecto con PDF en la planta baja): acordeón de plantas, valores de partida frente a vistas cambiadas, lectura de los valores en el IFC descargado, árbol de Ajustes › Vistas con popup, escala de PDF con dos puntos, nombres de sección y pestañas de Documentación
- [x] Capturas del popup y del árbol revisadas
- [x] PR #69 mergeado, `main...origin/main` = `0 0`, árbol limpio

## Evidence
- `npm test`: ℹ tests 256 / pass 256 / fail 0. `--phase all`: `OK`.
- Guardado: `Default.400.CutHeight` = `IFCLENGTHMEASURE(0.9)` y `View.400|L0.CutHeight` = `IFCLENGTHMEASURE(0.5)` en el IFC descargado.
- Causa del PDF perdido al hacer zoom: la suposición de un encuadre ortográfico de 50 m; el real depende de la distancia de la cámara cuando se pasa de 3D a 2D.
- Decisiones: el PDF de prueba mide 595 × 842 m hasta escalarlo (una unidad del PDF cuenta como 1 m); herencia de los valores por Kostengruppe hasta 400; «Documentos» se mantiene como tercera pestaña de Documentación.

## Next
- Mostrar superficie, volumen y ángulo en las unidades elegidas donde aparezcan.
- Vistas por subgrupo si hacen falta (los valores ya se guardan).
- Si el nivel base de una vista no es el de su PDF, el PDF puede quedar fuera del rango visible.
