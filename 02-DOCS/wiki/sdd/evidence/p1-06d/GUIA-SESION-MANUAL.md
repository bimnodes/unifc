# P1-06d — Guía de la sesión manual (carpeta real, navegador real)

**Estado: NO EJECUTADA.** Claude Code no puede abrir el diálogo nativo de carpetas, conceder o revocar el permiso del navegador desde la configuración del sitio, reiniciar un navegador real, ni usar un Mac. Los escenarios de esta guía están **BLOQUEADOS** en el entorno automático y **no se declaran PASS**. Esta guía permite repetirlos sin ayuda técnica; el acta (final) la rellena la persona que los ejecuta.

Lo que sí se ejecutó de forma automática (Chromium con carpeta privada del navegador, Edge instalado, Firefox y WebKit) está en el FTD `02-DOCS/wiki/ftd/p1-06d-evaluacion-e2e-y-limites.md` y en los `results-*.json` de esta carpeta; esta sesión cubre solo lo que esa simulación **no** puede cubrir.

## 0. Preparación (≈5 min)
- Equipo: Windows 11 con Chrome o Edge **actualizado**; si hay un Mac, repetir en Chrome macOS y apuntarlo como otra columna.
- Una carpeta de ensayo **vacía y desechable**, p. ej. `C:\UniFC-ensayo\A` y otra `C:\UniFC-ensayo\B`. **No usar carpetas con datos reales** ni la carpeta de un proyecto de verdad.
- `npm run dev` en el repositorio y abrir `http://localhost:5173` (la sección de paquetes solo existe en desarrollo). Idioma a gusto; repetir M-09 en los tres.
- Proyecto de ensayo: «Nuevo proyecto» con nombre «Ensayo manual», con un plano PDF cualquiera en la planta baja (cualquier PDF propio **sin datos privados**).
- Abrir la sección **Exportar**. Debe verse la tarjeta «Carpeta con versiones (experimental)» y debajo «Paquetes (experimental)».

## 1. Escenarios

| Id | Qué hacer | Qué debe ocurrir (PASS) | Qué anotar |
|---|---|---|---|
| M-01 | «Elegir carpeta» → elegir `A` con el **diálogo nativo**; conceder el permiso del navegador | La tarjeta pasa a «conectada»; en `A\unifc\` aparece `unifc.json`; nada más | Texto del diálogo y del permiso, versión del navegador |
| M-02 | Cambiar el «Número de proyecto» tres veces y «Guardar versión» tras cada cambio; en el Explorador mirar `A\unifc\` | Tres carpetas de `commits\`, blobs, un `HEAD.a.json`/`HEAD.b.json` con contenido | Captura del árbol (sin datos privados) |
| M-03 | «Verificar el historial» | «El historial entero hasta la generación 3 se comprobó» y tres versiones listadas | — |
| M-04 | **Alterar a mano** un archivo `.bin` de `A\unifc\blobs\…` (cambiar un byte con un editor hexadecimal, en una copia de la carpeta si se prefiere) y pulsar «Verificar el historial» | NO dice «comprobado»; indica que no se pudo verificar y no abre la versión dañada | Texto exacto mostrado |
| M-05 | «Exportar las versiones y los archivos» → se descarga un `.unifc.zip`. **Abrirlo con 7-Zip o con el Explorador de Windows** | Se abre sin error; contiene `unifc-package.json`, `commits/…`, `ifc/…`, `resources/…` | Herramienta y versión; si dio algún aviso |
| M-06 | En otra carpeta `B` vacía: «Elegir paquete» → el `.zip`, «Elegir carpeta vacía e importar» → elegir `B` con el diálogo nativo. Si la tarjeta dice «adoptar esta carpeta», adoptar y repetir el importar | La carpeta queda en «avanzada por otro»; los 3 commits en `B\unifc\commits\` con los **mismos nombres de carpeta (generación + id)** que en `A` | Comparar los nombres de `commits\` de A y B |
| M-07 | Sin guardar nada: «Confirmar» la carpeta importada → «Guardar versión» | Solo tras confirmar se puede guardar; aparece una cuarta versión; las tres anteriores no cambian (misma fecha y tamaño en el Explorador) | Fechas de los archivos antiguos |
| M-08 | **Cerrar el navegador por completo** (todas las ventanas) y volver a abrir `http://localhost:5173`; abrir el mismo IFC (el descargado por «Descargar IFC») | La tarjeta pide «Reconectar» y solo pregunta el permiso al pulsar; sin permiso no lee ni escribe | ¿Chrome pide permiso otra vez? ¿cuántas veces? |
| M-09 | Con el permiso concedido, abrir **Configuración del sitio** de Chrome/Edge → Archivos y revocar el permiso de `localhost`; volver a la pestaña y guardar versión | No escribe nada; la tarjeta no dice «guardado». (Chrome puede pedir recargar para aplicar la revocación: anotar qué pasa antes y después de recargar) | Comportamiento exacto |
| M-10 | Durante la importación de un paquete **grande** (ver M-12) cerrar la pestaña con la importación en marcha; reabrir el IFC | La carpeta no aparece como proyecto completo (sin HEAD); el aviso es honesto | Estado de la tarjeta; si se puede reanudar (ver TD-P1-06d-02) |
| M-11 | Dos copias A/B: repetir M-06 en `B` y en `C` con el mismo paquete; luego en `B` cambiar el número de proyecto y guardar; en `C` otro cambio distinto y guardar; exportar el paquete de cada una e intentar importar el de `B` en una carpeta vacía `D` y el de `C` en `E` | Cada importación conserva sus commits; ninguna sobrescribe el plano de la otra en el navegador (si ambas llevan el mismo nombre de archivo con bytes distintos, solo se guarda uno y el otro queda «pendiente») | Qué se guardó y qué quedó pendiente |
| M-12 | Un IFC real **grande** (el mayor que se pueda; no se copia al repositorio): guardar 2–3 versiones, exportar y reimportar | Anotar tamaño del archivo, tiempo, si la pestaña lo soportó y la memoria del Administrador de tareas (proceso «Navegador: Pestaña») | Tamaños y tiempos |
| M-13 | Idioma DE, EN y ES: repetir M-03, M-05, M-06 y mirar todos los textos | Sin textos sin traducir, sin llaves `{…}` ni claves tipo `packages.xxx` | Capturas |
| M-14 | Safari/macOS o Chrome macOS (si hay Mac): M-01…M-08 | En Safari NO hay diálogo de carpeta: la tarjeta debe decir que no está disponible y la sección de paquetes no romper | Resultado por navegador |

## 2. Acta (rellenar a mano; no se rellena automáticamente)

| Id | Fecha | Navegador y versión | Sistema | SHA evaluado (`git rev-parse HEAD`) | Resultado (PASS / FAIL / NO EJECUTADO) | Observaciones | Quién |
|---|---|---|---|---|---|---|---|
| M-01 | | | | | | | |
| M-02 | | | | | | | |
| M-03 | | | | | | | |
| M-04 | | | | | | | |
| M-05 | | | | | | | |
| M-06 | | | | | | | |
| M-07 | | | | | | | |
| M-08 | | | | | | | |
| M-09 | | | | | | | |
| M-10 | | | | | | | |
| M-11 | | | | | | | |
| M-12 | | | | | | | |
| M-13 | | | | | | | |
| M-14 | | | | | | | |

Un FAIL se abre como deuda `TD-P1-06d-NN` con los pasos para reproducirlo; no se repite hasta que pase sin anotar el primer fallo.
