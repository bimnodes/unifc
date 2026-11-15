---
type: spec
title: Spec — Recorrido de nuevo proyecto (por pantallas)
description: QUÉ y POR QUÉ del asistente por pantallas que sustituye al salto directo al editor al crear un proyecto.
tags: [sdd, spec]
timestamp: 2026-11-15T12:00:00Z
topic: sdd
slug: new-project-journey
status: clarified
---

# Spec — Recorrido de nuevo proyecto (por pantallas)

> Slug: `new-project-journey` · Status: clarified (2026-11-15); pending approval of the clarifications · Created: 2026-11-15
> Inherits: [constitution](../constitution.md)

## Problem & why
Hoy, «Crear proyecto» lleva directo al editor con un edificio genérico (un solo nombre de proyecto, cuatro plantas fijas EG/1.OG/2.OG/DG y nombres alemanes fijos) y 146 campos vacíos en un formulario enorme. El usuario no elige nada de lo esencial al empezar, no puede indicar sótanos, y no hay forma de partir de planos o modelos que ya tiene. La dirección del producto es que la aplicación se viva como un juego de ir pasando pantallas, con una decisión por pantalla y un edificio que se construye a la vista mientras se responde.

## Cost of not building it
El primer contacto con la aplicación sigue siendo un formulario vacío y un edificio que no corresponde al proyecto real: el usuario tiene que corregir plantas y nombres a mano, y los datos esenciales (tipo, uso, plantas) quedan sin rellenar en el IFC. Para una aplicación cuya apuesta es ser fácil e intuitiva para quien no conoce IFC, ese primer contacto es el que decide si se sigue usando. El coste es de adopción y de calidad de los datos, no de funcionamiento.

## The cheapest alternative
Mantener el salto directo y mejorar solo lo mínimo: pedir el nombre en un cuadro al crear, y ofrecer contadores de sótanos y plantas en el editor existente (las plantas ya se editan en línea en Estructura). Resolvería la mayor parte de la corrección de datos con poco trabajo. No basta porque no cumple el objetivo de producto: un recorrido guiado, con una decisión por pantalla y feedback visual inmediato, que es lo que diferencia la experiencia; y porque no cubre partir de archivos existentes.

## Goals
- Crear un proyecto es un recorrido de pantallas, cada una con una sola decisión, con barra de progreso, y se puede volver atrás.
- Un edificio en vista 3D se construye en vivo mientras el usuario responde (tipo, plantas inferiores y superiores).
- El usuario puede indicar que ya dispone de un modelo IFC o de planos, y la aplicación lo aprovecha (niveles, referencia visual).
- Lo que se elige acaba escrito en el IFC que se genera, sin tener que repetirlo en el editor.
- Nada bloquea: todo paso salvo el nombre se puede saltar y se puede completar después.

## Non-goals / out of scope
- Convertir PDF, DXF o DWG en un modelo 3D (solo se muestran como referencia 2D).
- Editar o guardar el IFC vinculado: el IFC generado es independiente y no lo contiene ni lo modifica.
- Mostrar DWG de fondo: es un formato cerrado; se adjunta como documento.
- Guardar archivos de más de 512 MB (pendiente aparte, ya conocido).
- Rediseñar el editor ni los 146 campos existentes; solo se reutilizan.
- Cuentas de usuario, nube o compartir proyectos.
- Guardar un recorrido a medias como borrador.
- Vincular más de un IFC.
- Que el IFC vinculado y los planos de fondo se recuerden entre sesiones: solo se recuerda el nombre del archivo.

## Users & context
Arquitectos, proyectistas y técnicos de construcción que empiezan un proyecto nuevo, entre ellos quien nunca ha visto un archivo IFC (perfil del proyecto: no técnico). Trabajan en el navegador de escritorio, en alemán, inglés o español (constitución 3.1).

## What the user can do
Desde la pantalla de inicio, pulsar «Crear proyecto» y recorrer pasos en este orden, pudiendo avanzar, retroceder o saltar (salvo el nombre):
1. Nombre del proyecto (obligatorio).
2. Indicar si ya dispone de archivos del proyecto y subirlos: IFC (un solo archivo, que se vincula como modelo de referencia), PDF y DXF (planos de fondo; la planta se elige al subirlos), DWG (se adjunta como documento). Puede subir varios PDF, DXF y DWG.
3. Tipo de obra: nueva construcción, reforma, ampliación o conversión.
4. Uso del edificio: vivienda, oficina, colegio, hospital, industria, mixto u otro.
5. Plantas: número de plantas inferiores (sótanos) y de plantas superiores sobre la planta baja, con nombre y altura editables por planta. Si hay un IFC vinculado, parte de sus niveles.
6. Lugar: dirección y datos de ubicación.
7. Equipo: cliente, proyectista y otros participantes.
8. Fase del proyecto.
9. Resumen y «Empezar a construir», que abre el editor con todo lo elegido.
Cualquier usuario puede hacerlo; no hay roles.

## What result they get
Un editor abierto sobre un proyecto cuyo nombre, tipo, uso, plantas (inferiores y superiores con sus cotas), ubicación, equipo y fase ya están rellenos, con el edificio visible en 3D con esas plantas, y, si subió archivos, el modelo IFC de referencia visible en el visor y los planos 2D de fondo bajo la planta correspondiente. Referencia aprobada por el humano: las pantallas descritas en la conversación del 2026-11-15 (recorrido de 9 pasos, edificio 3D en vivo, dos contadores de plantas). Boceto de baja fidelidad (9 pantallas enlazadas; aprobado por el humano el 2026-11-15 con la condición de bordes redondeados como la pantalla de inicio: tarjetas y paneles a 16 px, borde de 2 px): https://claude.ai/artifact/FDRZBwspfHRDBY59THUtZK . Es la referencia contra la que se comprueba el criterio visual.

## What it must respect
- Constitución 3.1: todo texto visible en de/en/es desde archivos de traducción, nada escrito en el código; el idioma elegido se recuerda.
- Constitución 4: cambios por rama y PR.
- El nombre de plantas y de parcela/edificio sigue el idioma del proyecto (decisión del 2026-11-15).
- El IFC generado es independiente de cualquier IFC vinculado.
- El editor y los 146 campos siguen funcionando igual; lo elegido en el recorrido se ve en Estructura. Estructura es hoy de solo lectura: la edición en línea de plantas que describe el FTD `editable-plants` ya no está en el código desde el cambio #41, así que las plantas solo se eligen en el recorrido (corrección del 2026-11-15, detectada al planificar).
- Abrir un proyecto existente (incluidos archivos grandes de más de 256 MB, con su visor progresivo) no cambia.
- Guardar sigue pasando por «Descargar IFC»; nada se escribe en disco sin acción del usuario.

## How it proves it
- Pruebas automáticas (`npm test`) sobre la lógica pura: generación de plantas inferiores/superiores y sus cotas, nombres por idioma, lectura de niveles de un IFC vinculado, y que el IFC generado contiene lo elegido y ninguna geometría del vinculado.
- `npx tsc -b` y `npm run lint` sin errores.
- Un guion de Playwright recorre el asistente completo en los tres idiomas y deja capturas de cada pantalla en la carpeta de evidencias del plan; se comprueba el IFC descargado leyéndolo de nuevo.
- Prueba con un IFC real vinculado y con un PDF y un DXF de muestra; prueba de que un IFC vinculado de más de 256 MB se ve por la vía progresiva existente.
- El humano revisa las capturas contra el boceto aprobado antes de dar la fase por cerrada.

## Behaviour
- Main path: el usuario completa los pasos; el edificio 3D cambia tras cada decisión relevante; al final, el editor se abre con todo aplicado.
- Edge cases: cero plantas inferiores o cero superiores (solo planta baja); muchas plantas (el edificio sigue legible); IFC vinculado sin plantas; IFC vinculado con coordenadas muy lejanas; varios PDF, DXF o DWG; un segundo IFC cuando ya hay uno vinculado; un PDF de varias páginas; un nombre de proyecto de solo espacios; saltar todos los pasos opcionales; volver atrás y cambiar una decisión que ya movió el edificio.
- Error paths: un archivo que no se puede leer muestra un mensaje en el idioma del usuario y deja continuar sin él; un IFC vinculado que no abre no impide crear el proyecto; el recorrido nunca pierde lo ya contestado al volver atrás.

## Acceptance criteria
- Given la pantalla de inicio, When el usuario pulsa «Crear proyecto», Then ve el paso 1 (nombre) con una barra de progreso y no el editor.
- Given el paso 1 vacío, When intenta avanzar, Then no avanza; given cualquier otro paso, When pulsa saltar, Then avanza sin exigir respuesta.
- Given 2 plantas inferiores y 3 superiores, When llega al resumen y abre el editor, Then Estructura lista 6 plantas (2 sótanos con cota negativa, planta baja a 0 y 3 superiores) y el IFC descargado las contiene.
- Given el paso de plantas, When cambia un contador, Then el edificio 3D muestra el nuevo número de plantas sin recargar.
- Given un IFC con 5 niveles subido en el paso 2, When llega al paso de plantas, Then parte de esos 5 niveles con sus nombres y cotas, y el modelo se ve en el visor.
- Given un IFC vinculado, When descarga el IFC del proyecto, Then el archivo no contiene la geometría del vinculado y nombra su archivo como referencia.
- Given un PDF o DXF subido y asignado a una planta, When abre el editor, Then lo ve de fondo bajo esa planta.
- Given un DWG subido, When abre el editor, Then aparece en Documentación y no intenta dibujarse.
- Given el idioma alemán, When completa el recorrido, Then los nombres de planta, parcela y edificio del IFC están en alemán; given inglés o español, en el idioma elegido.
- Given que vuelve atrás desde cualquier paso, When regresa, Then conserva lo que ya había respondido.
- Given un archivo ilegible, When lo sube, Then ve un mensaje de error en su idioma y puede seguir.
- Given un IFC vinculado, When llega a los pasos 5 a 9, Then el 3D muestra solo ese modelo y no los bloques generados.
- Given un IFC ya vinculado, When sube otro IFC, Then se le pide confirmar que reemplaza al primero.
- Given un recorrido con respuestas a medias, When pulsa volver al inicio, Then ve un aviso de que lo contestado se perderá; y When confirma, Then vuelve al inicio sin haber creado ningún proyecto.
- Given un PDF de varias páginas, When lo asigna a una planta, Then elige qué página usa.
- Given un plano de fondo, When indica dos puntos y la distancia real entre ellos, Then el plano se escala a esa medida.
- Given un proyecto con IFC vinculado, When se reabre el IFC generado, Then se muestra el nombre del archivo vinculado y se pide volver a indicarlo, y el proyecto abre igual si no se aporta.
- Given que ya había editado las plantas a mano, When cambia el IFC vinculado, Then se le pide confirmar antes de sustituir las plantas.
- Given el teclado solamente, When recorre el asistente, Then puede completarlo y Enter avanza al paso siguiente.
- Given que el usuario abre un proyecto existente (también uno de más de 256 MB), When lo abre, Then no ve el asistente y el comportamiento es el mismo de antes.
- Given que renombró una planta o cambió su altura, When cambia después un contador de plantas, Then conserva lo editado y solo se añaden o quitan plantas en los extremos.

## Clarifications

Registro de lo decidido con el humano (2026-11-15).

- **¿Qué pasa al reabrir un proyecto con IFC vinculado?** → Solo se recuerda el nombre del archivo; al reabrir se muestra y se pide volver a indicarlo, y el proyecto abre igual sin él. *Por qué:* el navegador no conserva la ruta de un archivo y guardar el permiso no funciona en todos. Lo mismo vale para los planos de fondo (PDF y DXF): no se guardan dentro del IFC, así que hay que volver a aportarlos.
- **¿Cómo se asigna un plano a una planta?** → El usuario elige la planta al subir el archivo. *Por qué:* evita un paso extra en el editor y deja claro a qué cota pertenece.
- **¿Escala y origen de los planos?** → La escala la fija el usuario con una medida de referencia (dos puntos y la distancia real). *Por qué:* no se puede suponer la unidad de un PDF ni de un DXF. El origen se resuelve como suposición (abajo).
- **¿Qué muestra el 3D del recorrido con un IFC vinculado?** → Solo el modelo vinculado; los bloques generados se ocultan. *Por qué:* no mezclar dos edificios.
- **¿Qué pasa al salir a medias?** → Lo contestado se pierde, con aviso antes. *Por qué:* es simple y no deja proyectos a medias.
- **¿Cuántos IFC se vinculan?** → Uno solo. *Por qué:* sus plantas rellenan el paso 5 sin ambigüedad.

- **Corrección al planificar.** La spec daba por existente la edición de plantas en Estructura; el código ya no la tiene. Se corrige «Qué debe respetar» y no se añade edición en el editor (queda fuera de alcance).

- **¿Qué pasa con las plantas editadas a mano al cambiar un contador?** → Se conservan; el contador solo añade o quita plantas en los extremos. *Por qué:* no perder trabajo del usuario.
- **¿Qué ve el usuario entre las entregas por fases?** → Hasta que exista la pantalla de archivos el recorrido tiene 8 pasos y la barra lo muestra («Paso N de 8»); con ella, 9. Mientras no existan los planos de fondo, los PDF y DXF que se suban se guardan como documentos adjuntos, igual que el DWG, y pasan a dibujarse de fondo cuando se entregue esa función. *Por qué:* ningún paso promete algo que no hace.
- **Aceptado tras el análisis:** el aviso de «sin guardar» al salir de un proyecto nuevo recién creado (el plan lo añade; no estaba en la spec) se acepta como parte de «Nada se escribe en disco sin acción del usuario».

## Points to clarify
- **suposición tomada** — La planta baja se llama «EG» en alemán, «GF» en inglés y «PB» en español; las plantas superiores «1.OG», «L1» y «P1», y los sótanos «UG1», «B1» y «S1». La parcela y el edificio se llaman «Grundstück» y «Gebäude», «Site» y «Building», «Parcela» y «Edificio». *Base:* en alemán es lo que hay hoy en el producto; el resto es convención habitual. *Riesgo:* el humano puede preferir otros nombres; solo cambia el contenido de los archivos de traducción.
- **suposición tomada** — El «idioma del proyecto» es el idioma de la interfaz elegido en la pantalla de inicio al crearlo; después se puede cambiar en el campo «Idioma del proyecto» sin renombrar lo ya creado. *Base:* ese campo y el selector de idioma ya existen. *Riesgo:* si se espera que cambiarlo renombre las plantas, habría que añadirlo.
- **suposición tomada** — Los contadores de plantas van de 0 a 10 inferiores y de 0 a 50 superiores. *Base:* hace falta un límite para que el edificio y la tabla sigan siendo legibles; son valores holgados. *Riesgo:* un edificio fuera de ese rango necesitaría ampliar el límite.
- **suposición tomada** — Un plano de fondo se coloca en el origen de su planta y el usuario puede arrastrarlo para alinearlo. *Base:* es lo mínimo que permite alinear sin pedir coordenadas. *Riesgo:* si se quiere alinear con coordenadas exactas, el criterio de aceptación cambia.
- **suposición tomada** — De un PDF de varias páginas se elige una al asignarlo a una planta (una página por plano). *Base:* un plano es una página. *Riesgo:* subir un juego completo de planos exigirá repetir la subida por página.
- **suposición tomada** — Al cambiar el IFC vinculado tras haber editado las plantas a mano, se pide confirmar antes de sustituirlas. *Base:* no perder ediciones sin aviso. *Riesgo:* ninguno sobre criterios.
- **suposición tomada** — Todos los controles son accesibles con teclado y Enter avanza al paso siguiente. *Base:* es el mínimo razonable y la constitución no fija otro. *Riesgo:* ninguno.
- **suposición tomada** — Los planos de fondo (PDF y DXF) van en una fase propia, posterior a las pantallas básicas y al IFC vinculado. *Base:* son lo más laborioso (alineación con cotas y escala) y no bloquean el resto. *Riesgo:* si hay que entregarlo todo junto, el plan crece.
- **suposición tomada** — La altura por defecto de cada planta es 3 m. *Base:* es el valor actual del producto. *Riesgo:* para sótanos puede quedar alta; no cambia ningún criterio.
- **decisión diferida** — Guardar archivos de más de 512 MB y la vista previa al pasar el ratón en el 3D de archivos grandes.
- **área no formulable** — «Misiones secundarias» con indicador de proyecto completado (p. ej. «al 40 %») para los campos que no entran en el recorrido: se ve venir, aún no se sabe cómo medir ese porcentaje.
