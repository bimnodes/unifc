---
type: spec
title: Geometría 3D de los Objekte de la Vorlage
description: Vista previa 3D de cada Objekt (IFC-Typ) de la Vorlage, con geometría cargada desde un IFC y una biblioteca local con buscador; todo en el equipo
tags: [asdd, spec, vorlage, ifc, geometria, 3d]
topic: asdd
status: approved
branch: sesion/2026-12-01_10-30
date: 2026-12-01
---

# Geometría 3D de los Objekte de la Vorlage

> **Aprobada por el propietario (2026-12-01); se implementa a mano, fase por fase.** No hay código escrito. Cubre las fases 1 y 2; el resto queda descrito como futuro, sin compromiso.

## Intención
Que un Objekt de la Vorlage (p. ej. «Nassläuferpumpe», un `IfcPumpType`) pueda tener una **forma 3D** y que se vea en una vista previa al seleccionarlo. La forma viaja dentro del propio IFC de la Vorlage, sin ficheros sueltos. Todo se queda en el equipo: no hay servicios externos ni claves.

## Decisiones tomadas
- **Formato principal: IFC.** Un `IfcPumpType` puede llevar su geometría como `IfcRepresentationMap`; la app ya lee y dibuja IFC con web-ifc y three.
- **STEP CAD (`.stp`/`.step`) no entra en estas fases.** Necesita un motor CAD en WebAssembly (del orden de 7 MB) y los ficheros de fabricante pesan mucho. Se deja como fase futura (ver más abajo).
- **Local.** La biblioteca es una carpeta del usuario; la app no se conecta a catálogos de terceros.

## Fase 1 — Cargar una geometría y verla
1. En cada Objekt, una acción «Geometría 3D» con **Añadir desde un IFC**: el usuario elige un `.ifc` (p. ej. el que da el fabricante).
2. La app lee el fichero, toma la geometría del elemento (o elementos) y la **normaliza**: origen en la base del objeto, unidades en metros, una sola malla simplificada si el original es muy pesada.
3. **Vista previa 3D** en un panel junto al Objekt: girar, acercar, encajar a la vista. Con el visor ya existente, sin abrir otro proyecto.
4. La geometría queda ligada al Objekt y se **escribe en el IFC de la Vorlage** como `IfcRepresentationMap` del tipo (`IfcPumpType`, etc.) y se lee de vuelta al abrir la Vorlage. Dos Objekte pueden compartir la misma geometría.
5. **Quitar lo que sobra:** en la vista previa se pueden seleccionar piezas (clic, Mayús para varias, o la lista) y eliminarlas con Supr o con el botón: textos, rótulos, marcos, tornillería. Las piezas de un fichero nuevo son sus elementos IFC; «Dividir en piezas sueltas» las parte en trozos sin conexión. «Restaurar» vuelve a lo leído. Doble clic con la rueda encuadra todo. Nada llega al Objekt hasta «Aplicar».
6. Acciones: **Sustituir** y **Quitar** la geometría. Quitarla deja el Objekt como estaba.
7. Textos de/en/es, como el resto de la app.

## Fase 2 — Biblioteca local con buscador
1. El usuario elige una **carpeta de biblioteca** (ficheros `.ifc`). La app la indexa: nombre, tipo IFC de cada fichero, fabricante si lo trae, tamaño. El índice se guarda junto a la biblioteca.
2. **Buscador pequeño** dentro de «Geometría 3D»: busca por nombre o por palabra clave y filtra por el tipo IFC del Objekt (una bomba solo ve bombas, salvo que se quite el filtro). Cada resultado enseña una **miniatura** y, al elegirlo, la vista previa.
3. Elegir un resultado hace lo mismo que la fase 1: copia la geometría al Objekt. La biblioteca no se modifica.
4. Nada se envía fuera. Si la carpeta no está accesible, se avisa y se puede seguir cargando a mano.
5. Mientras no haya carpeta de biblioteca, la fase 1 sigue funcionando sola.

## Alcance honesto (lo que no promete)
- **La geometría es solo la forma**, no un modelo de cálculo. No se importan propiedades técnicas del fabricante (caudal, potencia…); eso sería otra especificación.
- **IFC de fabricante muy pesados** (cientos de miles de triángulos) se simplifican; el aspecto cambia respecto al original. Se avisa del tamaño antes de aceptar.
- **Un IFC con varios elementos** produce una forma combinada; no se conservan por separado.
- **No hay catálogos en línea** (BIMobject, MEPcontent, PARTcommunity…): no sé si tienen API abierta y sus condiciones pueden impedir incrustarlos. Si se quiere, es una fase 3 aparte, tras revisar licencias.
- **Hace falta un navegador con acceso a carpetas** (Chrome/Edge) para la biblioteca de la fase 2; en Safari se queda la carga manual de la fase 1.

## Diseño propuesto
- Módulo nuevo `src/anlagen/geometry/` (lógica sin React): lectura y normalización del IFC de origen, simplificación de malla, conversión a `IfcRepresentationMap`, índice de biblioteca. Pruebas con `node --test`, como el resto.
- `vorlageIfc.ts`: escribir y leer la geometría del tipo; los ficheros antiguos sin geometría se siguen abriendo igual.
- Modelo (`model.ts`): el Objekt guarda una referencia a su geometría; duplicar un Objekt **copia la referencia**, no la malla.
- **Dónde vive la malla en la sesión:** en memoria, junto al estado de la Vorlage (que ya vive en memoria, no en `localStorage`); el IFC es lo que la conserva.
- Vista previa: componente propio con three, escena aparte del visor principal.
- Procesamiento pesado en un Web Worker para no bloquear la interfaz.

## Criterios de aceptación
- [ ] Fase 1: cargar un IFC en un Objekt muestra su vista previa; guardar la Vorlage y reabrirla conserva la geometría.
- [ ] El IFC de la Vorlage con geometría se abre sin errores en otro visor.
- [ ] Una Vorlage sin geometría (como las de hoy, incluida `Vorlage-Anlagenstruktur-HLS.ifc`) se abre y se guarda igual que antes.
- [ ] Duplicar un Objekt con geometría da una copia con la misma geometría, sin duplicar la malla.
- [ ] Un fichero que no es IFC, o sin geometría, da un mensaje claro y no cambia nada.
- [ ] Fase 2: indexar una carpeta con ≥ 50 IFC, buscar por nombre y por tipo IFC, y aplicar un resultado a un Objekt.
- [ ] Quitar la geometría deja la Vorlage idéntica a antes de añadirla.
- [ ] Textos de/en/es, `npm run build`, lint y tests en verde.
- [ ] Probado por el propietario con IFC reales de fabricante.

## Decisiones de diseño (2026-12-01)
1. **Origen:** las geometrías vienen de **fabricantes** (IFC, y STEP en la fase futura 3). Por eso hay que simplificar mallas pesadas y avisar del tamaño antes de aceptar.
2. **Dónde vive la malla en la sesión:** en memoria mientras la Vorlage está abierta; el IFC al guardar. (Se comprobó al implementar que la Vorlage ya vive en memoria y no en `localStorage`, así que IndexedDB no hace falta en la fase 1.)
3. **Tamaño máximo** sin aviso: 5 MB tras simplificar; por encima, se avisa y el usuario decide.
4. **Una geometría por Objekt.** Las variantes (tamaños, modelos) serían otros Objekte.

## Fases futuras (sin compromiso)
- **3. STEP CAD** (`.stp`/`.step`): conversión local una sola vez a malla con `occt-import-js`, y a partir de ahí igual que el IFC.
- **4. Catálogos externos**, tras revisar licencias y condiciones de cada uno.

## Fuera de alcance
- Editar la geometría dentro de la app.
- Importar propiedades técnicas del fabricante.
- Colocar la geometría en el modelo del proyecto; aquí solo sirve para la Vorlage.
