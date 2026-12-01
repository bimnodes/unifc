---
type: spec
title: Generar 3D desde un plano (PDF o DWG)
description: Botón en «Views and plans» que convierte un plano cargado en muros, huecos, puertas, ventanas y estancias dentro del IFC del proyecto, sin enviar nada fuera del equipo
tags: [asdd, spec, plan-to-3d, ifc, dwg, pdf]
topic: asdd
status: proposed
branch: sesion/2026-11-30_08-32
date: 2026-11-30
---

# Generar 3D desde un plano

> **Pendiente de aprobación del propietario.** No hay código de producto escrito. Existe un prototipo fuera de la app (`scripts/plan2ifc/`) que valida la idea con los planos de Rathaus Laudenbach; esta especificación recoge qué se llevaría a la app y qué no.

## Intención
Que desde un plano ya cargado en el proyecto (al crearlo o después) se pueda crear el modelo 3D de esa planta: muros con su grosor, huecos, puertas, ventanas y estancias, como en el vídeo que motivó la petición. El resultado vive en el IFC del proyecto y se ve en el visor.

## Decisiones tomadas (2026-11-30)
- **Solo local.** Nada del plano sale del navegador; no hay API de visión ni clave. Sin coste por uso.
- **Dónde:** en «Views and plans», con una acción «Generar 3D» en cada plano cargado (los PDF/DXF/DWG que cuelgan de una planta, `files` de `PlansView`). Sirve en un proyecto nuevo y en uno abierto.

## Qué hace
1. **Leer la geometría.** DWG/DXF con los lectores que ya tiene la app (`dwgShapes`, `dxfShapes`); PDF vectorial con la lectura de vectores que ya usa el ajuste de escala (`pdfSnapGeometry`, por verificar que alcanza).
2. **Cerrar las líneas en caras** y clasificarlas: caras estrechas (< 60 cm) son muros, el resto estancias. Es el método del prototipo, validado en 4 plantas.
3. **Huecos (puertas y ventanas).** Donde el plano permite compararlo (muros rellenos en el PDF sobre muros del DWG), los tramos sin muro son huecos; exteriores = ventanas, interiores = puertas.
4. **Escribir en el IFC** de la planta correspondiente: `IfcWall`, `IfcOpeningElement` + `IfcDoor`/`IfcWindow`, `IfcSlab`, `IfcSpace`, con la misma escritura nativa que ya usa la app (`ifcNativeWrite`), sin romper lo que el IFC ya tenga.
5. **Revisión antes de aplicar.** Vista previa con lo detectado (cuántos muros, puertas y ventanas) y botón de aceptar o descartar; nada se escribe hasta aceptar.

## Alcance honesto (lo que no promete)
- **PDF escaneados** (imagen, sin vectores): solo se pueden leer los huecos si hay un DWG del mismo plano con el que alinearlos. Sin DWG, un escaneo no genera muros fiables en local. En el prototipo, 2 de 4 plantas escaneadas no encajaron.
- **Alturas supuestas:** altura de planta, puertas de 2,10 m, ventanas con antepecho 0,90 m y altura 1,30 m. Un plano en planta no las trae. Deben poder cambiarse antes de aplicar.
- **Solo muros rectos y poligonales, puertas y ventanas.** Sin escaleras, cubiertas, mobiliario ni muros curvos.
- **Detección de puertas parcial:** en la EG del prototipo se encontraron algunas y se escaparon otras; la vista previa existe para corregirlo.
- **Nombres de estancia:** salen genéricos («Raum N»); los textos del plano no se asignan solos a cada estancia.

## Diseño propuesto
- Módulo nuevo `src/planTo3d/` (geometría pura, sin React): `faces.ts` (cerrar líneas en caras), `classify.ts`, `openings.ts`, `toIfc.ts`. Tests con `node --test`, como el resto.
- Dependencia nueva probable: una librería de geometría plana para construir caras y operar con polígonos (en el prototipo lo hace `shapely`, que no existe en el navegador). Hay que elegir y aprobarla.
- Procesamiento en un Web Worker para no bloquear el visor con planos pesados.
- Textos en de/en/es con las claves del resto de la app.
- Un IFC por planta a escala real, con la elevación de la planta que ya tenga el proyecto.

## Criterios de aceptación
- [ ] En un plano DWG cargado, «Generar 3D» muestra la vista previa y, al aceptar, el visor enseña muros con su grosor real.
- [ ] Con el DWG + PDF de Rathaus, la EG y la OG producen las mismas cifras que el prototipo (≈ 67 / 53 muros).
- [ ] Un plano que no se puede interpretar da un mensaje claro y no cambia el IFC.
- [ ] Descartar la vista previa deja el IFC idéntico byte a byte.
- [ ] Guardar y reabrir el IFC conserva lo generado; el IFC se sigue abriendo en otro visor.
- [ ] Textos de/en/es, `npm run build`, lint y tests en verde.
- [ ] Probado por el propietario en el visor.

## Preguntas abiertas
1. **Dependencia de geometría:** ¿se acepta una librería nueva (p. ej. `polygon-clipping` o `jsts`) o se escribe el cierre de caras a mano? Mi recomendación: librería, para no mantener geometría propia.
2. **Escaneos sin DWG:** ¿basta con avisar de que no se pueden interpretar, o se quiere en una fase posterior el método con IA (opcional, con confirmación)?
3. **Alturas:** ¿se piden en el diálogo de vista previa o se toman de los parámetros del proyecto si existen?
4. **Planta destino:** ¿cada plano genera su propia planta nueva, o se vuelca en la planta de la que cuelga?

## Fases sugeridas (si se aprueba)
1. DWG/DXF → muros y estancias, vista previa y escritura en el IFC (sin huecos).
2. Huecos desde DWG + PDF alineados.
3. PDF vectorial sin DWG.
4. (Opcional, decisión aparte) mejora con IA con confirmación.

## Fuera de alcance
- Modelos de visión por API en esta versión.
- Edición del modelo generado dentro de la app; se corrige en el visor o en el programa de origen.
