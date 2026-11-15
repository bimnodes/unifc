---
type: spec
title: Spec — Recorrido de nuevo proyecto (por pantallas)
description: QUÉ y POR QUÉ del asistente por pantallas que sustituye al salto directo al editor al crear un proyecto.
tags: [sdd, spec]
timestamp: 2026-11-15T12:00:00Z
topic: sdd
slug: new-project-journey
status: approved
---

# Spec — Recorrido de nuevo proyecto (por pantallas)

> Slug: `new-project-journey` · Status: approved (2026-11-15, by the user); clarify pending · Created: 2026-11-15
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

## Users & context
Arquitectos, proyectistas y técnicos de construcción que empiezan un proyecto nuevo, entre ellos quien nunca ha visto un archivo IFC (perfil del proyecto: no técnico). Trabajan en el navegador de escritorio, en alemán, inglés o español (constitución 3.1).

## What the user can do
Desde la pantalla de inicio, pulsar «Crear proyecto» y recorrer pasos en este orden, pudiendo avanzar, retroceder o saltar (salvo el nombre):
1. Nombre del proyecto (obligatorio).
2. Indicar si ya dispone de archivos del proyecto y subirlos: IFC (se vincula como modelo de referencia), PDF y DXF (planos de fondo por planta), DWG (se adjunta como documento). Puede subir varios.
3. Tipo de obra: nueva construcción, reforma, ampliación o conversión.
4. Uso del edificio: vivienda, oficina, colegio, hospital, industria, mixto u otro.
5. Plantas: número de plantas inferiores (sótanos) y de plantas superiores sobre la planta baja, con nombre y altura editables por planta. Si hay un IFC vinculado, parte de sus niveles.
6. Lugar: dirección y datos de ubicación.
7. Equipo: cliente, proyectista y otros participantes.
8. Fase del proyecto.
9. Resumen y «Empezar a construir», que abre el editor con todo lo elegido.
Cualquier usuario puede hacerlo; no hay roles.

## What result they get
Un editor abierto sobre un proyecto cuyo nombre, tipo, uso, plantas (inferiores y superiores con sus cotas), ubicación, equipo y fase ya están rellenos, con el edificio visible en 3D con esas plantas, y, si subió archivos, el modelo IFC de referencia visible en el visor y los planos 2D de fondo bajo la planta correspondiente. Referencia aprobada por el humano: las pantallas descritas en la conversación del 2026-11-15 (recorrido de 9 pasos, edificio 3D en vivo, dos contadores de plantas). Boceto de baja fidelidad (9 pantallas enlazadas, pendiente de aprobación del humano): https://claude.ai/artifact/FDRZBwspfHRDBY59THUtZK . Hasta que lo apruebe, el criterio visual no es comprobable.

## What it must respect
- Constitución 3.1: todo texto visible en de/en/es desde archivos de traducción, nada escrito en el código; el idioma elegido se recuerda.
- Constitución 4: cambios por rama y PR.
- El nombre de plantas y de parcela/edificio sigue el idioma del proyecto (decisión del 2026-11-15).
- El IFC generado es independiente de cualquier IFC vinculado.
- El editor, los 146 campos y la edición de plantas en Estructura (spec/FTD `editable-plants`) siguen funcionando igual; lo elegido en el recorrido se ve y se puede cambiar allí.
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
- Edge cases: cero plantas inferiores o cero superiores (solo planta baja); muchas plantas (el edificio sigue legible); IFC vinculado sin plantas; IFC vinculado con coordenadas muy lejanas; varios archivos del mismo tipo; saltar todos los pasos opcionales; volver atrás y cambiar una decisión que ya movió el edificio.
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
- Given que el usuario abre un proyecto existente (también uno de más de 256 MB), When lo abre, Then no ve el asistente y el comportamiento es el mismo de antes.

## Points to clarify
- **pregunta abierta** — ¿Se aprueba el boceto tal como está (9 pantallas, edificio a la derecha, contadores separados de plantas)? Hasta entonces «cómo se ve» no es comprobable.
- **pregunta abierta** — Al reabrir un proyecto con IFC vinculado, el navegador no recuerda la ruta: ¿basta con recordar el nombre y volver a pedir el archivo, o se quiere persistir el permiso de acceso (no funciona en todos los navegadores)?
- **pregunta abierta** — ¿Cómo se asigna un PDF o DXF a una planta (el usuario elige planta al subirlo, o se asigna después en el editor)? Y la escala y el origen del plano: ¿los define el usuario o se asumen?
- **suposición tomada** — Los planos de fondo (PDF/DXF) van en una fase propia, posterior a las pantallas básicas y al IFC vinculado. *Base:* son lo más laborioso (alineación con cotas y escala) y no bloquean el resto. *Riesgo:* si hay que entregarlo todo junto, el plan crece y se retrasa la primera versión usable.
- **suposición tomada** — La altura por defecto de cada planta es 3 m, igual que hoy. *Base:* es el valor actual del producto. *Riesgo:* para sótanos puede quedar alta; no cambia ningún criterio.
- **decisión diferida** — Guardar archivos de más de 512 MB y la vista previa al pasar el ratón en el 3D de archivos grandes.
- **área no formulable** — «Misiones secundarias» con indicador de proyecto completado (p. ej. «al 40 %») para los campos que no entran en el recorrido: se ve venir, aún no se sabe cómo medir ese porcentaje.
