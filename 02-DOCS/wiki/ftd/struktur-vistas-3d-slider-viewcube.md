---
author: bimnodes
branch: feat/session171126_1
status: done
merged: 2026-11-17
pr: pending
---

# Struktur con vistas 3D por nivel y habitación, slider vertical y view cube

## Intent
Que la sección Struktur (Niveles y habitaciones) sirva para ver el modelo: edificio entero, un nivel cortado entre su cota y la del siguiente, o una habitación con lo que la rodea; con un slider vertical para acortar el corte, un view cube con aristas y esquinas, y el doble clic de la rueda encuadrando sin girar. Además, que en un proyecto nuevo con IFC vinculado Struktur muestre las habitaciones, como al abrirlo normal.

## Scope
Dentro:
- Struktur en desplegables como Ansichten und Pläne (`StructureView`); clic en un nodo = vista 3D de ese nodo; el nodo activo se pliega y despliega.
- Lectura de la estructura: habitaciones puestas en su nivel por contención (Revit IFC2x3) y sentencias con espacios (`ifcStructure.ts`).
- Proyecto nuevo con IFC vinculado: Struktur lee la estructura del modelo vinculado (`condenseForReading`); el worker de geometría grande mide la caja de cada habitación y el desplazamiento al origen (`spaces` en `messages.ts`).
- Corte con planos de corte del renderizador: nivel = de su cota a la del siguiente; habitación = su caja +0,3 m, nunca más allá de su nivel.
- Slider vertical de dos puntos (`SectionSlider`) a la derecha, solo con nivel o habitación; separación mínima 300 mm; tenue hasta pasar el ratón; ocupa hasta el mismo margen abajo que arriba.
- Cota inferior 1,5 cm sobre el suelo; cota superior 5 cm bajo el techo o forjado de arriba, hallado con rayos hacia arriba desde la habitación (en una planta, bajo el techo más alto de sus habitaciones).
- View cube (`ViewCube`): caras con texto por idioma (Vorne/Hinten/Rechts/Links/Oben/Unten, Front/Back/…, Frente/Atrás/…), líneas finas entre caras y triángulos en las esquinas, todo clicable. Una cara da la vista ortográfica exacta; una arista o esquina, una vista 3D en perspectiva en ese ángulo.
- Doble clic en la rueda en 3D: centra lo que se ve (con el corte y el slider) conservando la orientación; en ortográfico ajusta el zoom.
- Aviso «Verknüpftes Modell» del visor oculto cuando el modelo ya está cargado (queda si carga, falta o falla).
Fuera:
- Corte exacto de habitaciones en L o giradas (el corte es la caja alineada con los ejes, ensanchada 0,3 m).
- Tapas en los cortes; los cortes quedan abiertos.
- El corte es global: también recorta el modelo vinculado y el IFC del proyecto.
- Identificar techos y forjados por tipo IFC (se hace por geometría).
- Slider en las vistas de planta 2D.

## Checklist
- [x] Tipos: `npx tsc -b` limpio
- [x] `npm test`: 257 pasan, 0 fallan (nuevo: habitaciones por contención y sentencias con espacios)
- [x] `npx oxlint`: sin errores (solo avisos previos)
- [x] Navegador (Edge, `4949_TGA_22.ifc`): abierto normal y vinculado en un proyecto nuevo, 583 habitaciones, corte de nivel y de habitación, slider, cubo, vista Front ortográfica horizontal, doble clic de rueda conservando la orientación
- [x] Capturas revisadas

## Evidence
- Los IFC arquitectónicos de Revit probados no tienen `IfcSpace`: hay que activar la exportación de habitaciones en Revit; el lector se endureció igualmente.
- El error «Die Anwendung konnte nicht geladen werden» visto durante la sesión fue Vite leyendo `IFCViewer.tsx` vacío mientras un script lo reescribía; el archivo estaba bien.
- `fitToBox` de camera-controls giraba la cámara: el doble clic de la rueda calcula su propio encuadre.
- En la habitación 1.1.50 la vista Front ortográfica sale vacía: el corte deja sus paredes laterales de canto y no hay muro al fondo dentro del corte.

## Next
- Cortar habitaciones por su contorno real en vez de la caja.
- Slider y cubo en las vistas 2D si hacen falta.
- Revisar la vista Front de habitaciones sin muro al fondo.
