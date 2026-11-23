# P1-06d — Guía de la sesión manual (carpeta real, navegador real)

**Estado: NO EJECUTADA.** Claude Code no puede abrir el diálogo nativo de carpetas, conceder o revocar el permiso del navegador desde la configuración del sitio, reiniciar un navegador real, ni usar un Mac. Los escenarios de esta guía están **BLOQUEADOS** en el entorno automático y **no se declaran PASS**. Esta guía permite repetirlos sin ayuda técnica; el acta (final) la rellena la persona que los ejecuta.

Lo que sí se ejecutó de forma automática (Chromium con carpeta privada del navegador, Edge instalado, Firefox y WebKit) está en el FTD `02-DOCS/wiki/ftd/p1-06d-evaluacion-e2e-y-limites.md` y en los `results-*.json` de esta carpeta; esta sesión cubre solo lo que esa simulación **no** puede cubrir.

## 0. Preparación (≈5 min)
- Equipo: Windows 11 con Chrome o Edge **actualizado**; si hay un Mac, repetir en Chrome macOS y apuntarlo como otra columna.
- Una carpeta de ensayo **vacía y desechable**, p. ej. `C:\UniFC-ensayo\A` y otra `C:\UniFC-ensayo\B`. **No usar carpetas con datos reales** ni la carpeta de un proyecto de verdad.
- `npm run dev` en el repositorio y abrir `http://localhost:5173` (la sección de paquetes solo existe en desarrollo). Idioma a gusto; repetir M-09 en los tres.
- Proyecto de ensayo: «Nuevo proyecto» con nombre «Ensayo manual», con un plano PDF cualquiera en la planta baja (cualquier PDF propio **sin datos privados**).
- Abrir la sección **Exportar**. Debe verse la tarjeta «Carpeta con versiones (experimental)» y debajo «Paquetes (experimental)».

## 0.1 Reglas de la sesión (añadidas tras el dictamen del arquitecto)
Versión corregida según el [dictamen](https://github.com/bimnodes/unifc/issues/100#issuecomment-7085645011). Cambia el protocolo, no el motor; el acta sigue en blanco.
- **Una carpeta por finalidad.** `A` es la fuente de M-01…M-03, M-05 y M-08 y **no se daña** (M-04 usa una copia aislada). `B` recibe M-06/M-07 y queda **no vacía**: no se reutiliza como destino vacío. M-11 usa carpetas nuevas. Una carpeta usada se deja como está y se crea otra; no se borran resultados ni se «restablece» a mano.
- **Se separan** las pruebas que importan en vacío (M-06, M-11 partes 1 y 3) de las que guardan o crean ramas (M-02, M-07, M-11 parte 2).
- **Restauración tras M-04:** no termina hasta repetir M-03 sobre `A` y anotar «comprobado». Si `A` no se pudiera verificar, M-05…M-08 se marcan BLOCKED y no se ejecutan sobre una `A` dudosa.
- Solo datos de ensayo; M-12 puede usar un IFC real **fuera del repositorio** y con permiso de su dueño.
- Lo no ejecutado se anota `NO EJECUTADO` o `BLOCKED`, nunca PASS. Un defecto ya conocido que se reproduce es `FINDING` (con su TD), no PASS.
- Mínimo para dar la validación manual por completa: Windows con Edge y/o Chrome, selector nativo, permisos, reinicio real, paquete/copia y reanudación (esta última, solo con TD-P1-06d-02 corregido).

## 1. Escenarios

| Id | Qué hacer | Qué debe ocurrir (PASS) | Qué anotar |
|---|---|---|---|
| M-01 | «Elegir carpeta» → elegir `A` con el **diálogo nativo**; conceder el permiso del navegador | La tarjeta pasa a «conectada»; en `A\unifc\` aparece `unifc.json`; nada más | Texto del diálogo y del permiso, versión del navegador |
| M-02 | Cambiar el «Número de proyecto» tres veces y «Guardar versión» tras cada cambio; en el Explorador mirar `A\unifc\` | Tres carpetas de `commits\`, blobs, un `HEAD.a.json`/`HEAD.b.json` con contenido | Captura del árbol (sin datos privados) |
| M-03 | «Verificar el historial» | «El historial entero hasta la generación 3 se comprobó» y tres versiones listadas | — |
| M-04 | **Solo sobre una copia aislada.** Cerrar la pestaña y copiar la carpeta `A\unifc` entera a `C:\UniFC-ensayo\A-copia-M04\unifc` con el Explorador; anotar el SHA-256 del `.bin` que se vaya a tocar. Conectar **esa copia** (no `A`) con «Elegir carpeta», alterar un byte de un `.bin` de `A-copia-M04\unifc\blobs\…` con un editor hexadecimal y pulsar «Verificar el historial». **`A` no se toca**: M-05 exporta `A` íntegra | NO dice «comprobado»; indica que no se pudo verificar y no abre la versión dañada. `A` sigue intacta | Texto exacto mostrado; SHA-256 del `.bin` antes y después en la copia; SHA-256 del mismo `.bin` en `A` (debe ser el original). **Restauración:** volver a conectar `A` y repetir M-03; debe decir «comprobado». Anotarlo como evidencia de la restauración |
| M-05 | Con `A` conectada e íntegra (M-03 vuelve a pasar): «Exportar las versiones y los archivos» → se descarga un `.unifc.zip`. **Abrirlo con 7-Zip o con el Explorador de Windows** | Se abre sin error. Entradas esperadas, con nombres **generados** por `packageFormat.ts` (no son los de la carpeta física): `unifc-package.json` (manifiesto); por cada versión `versions/<generación de 10 dígitos>/commit.json` y `versions/<generación>/model.ifc`; y `resources/<sha256>` por cada archivo vinculado de HEAD (solo en un paquete `project`; el de solo versiones no lleva `resources/`). **No** hay `commits/` ni `ifc/`: eso es la disposición física de `A\unifc\`, que es otra cosa | Herramienta y versión; lista literal de las entradas del ZIP; si dio algún aviso |
| M-06 | En otra carpeta `B` vacía: «Elegir paquete» → el `.zip`, «Elegir carpeta vacía e importar» → elegir `B` con el diálogo nativo. Si la tarjeta dice «adoptar esta carpeta», adoptar y repetir el importar | La carpeta queda en «avanzada por otro»; los 3 commits en `B\unifc\commits\` con los **mismos nombres de carpeta (generación + id)** que en `A` | Comparar los nombres de `commits\` de A y B |
| M-07 | Sin guardar nada: «Confirmar» la carpeta importada → «Guardar versión» | Solo tras confirmar se puede guardar; aparece una cuarta versión; las tres anteriores no cambian (misma fecha y tamaño en el Explorador) | Fechas de los archivos antiguos |
| M-08 | **Cerrar el navegador por completo** (todas las ventanas) y volver a abrir `http://localhost:5173`; abrir el mismo IFC (el descargado por «Descargar IFC») | La tarjeta pide «Reconectar» y solo pregunta el permiso al pulsar; sin permiso no lee ni escribe | ¿Chrome pide permiso otra vez? ¿cuántas veces? |
| M-09 | Con el permiso concedido, abrir **Configuración del sitio** de Chrome/Edge → Archivos y revocar el permiso de `localhost`; volver a la pestaña y guardar versión | No escribe nada; la tarjeta no dice «guardado». (Chrome puede pedir recargar para aplicar la revocación: anotar qué pasa antes y después de recargar) | Comportamiento exacto |
| M-10 | Durante la importación de un paquete **grande** (ver M-12) cerrar la pestaña con la importación en marcha; reabrir el IFC. Solo datos y carpetas de ensayo, nunca de trabajo. Después, con el **mismo** paquete, «Elegir paquete» → «Elegir carpeta vacía e importar» → elegir **la misma** carpeta con el diálogo nativo. (Variantes: cancelar el diálogo; elegir un paquete distinto del mismo proyecto; revocar el permiso antes del reintento) | Tras cerrar: la carpeta no aparece como proyecto completo (sin HEAD) y el aviso es honesto (`blocked`, `head-no-valid-head`). **Desde la corrección TD-P1-06d-02 (P1-06e)** el reintento con el mismo paquete **completa** la importación (HEAD el último, 3 commits originales) y la carpeta queda «avanzada por otro» hasta confirmar. Diálogo cancelado, paquete distinto o permiso revocado: no se escribe nada y se explica la causa | Estado de la tarjeta y texto exacto antes y después. Si el reintento por la interfaz **no** completa: FAIL/FINDING reproducible (indica regresión o un caso no cubierto por el E2E simulado). Esta fila **sigue sin ejecutar a mano**: el E2E de P1-06e (escenarios R01–R07, sin diálogo nativo ni reinicio real) no la sustituye |
| M-11 | **Carpetas frescas y vacías, distintas de A y B** (p. ej. `C:\UniFC-ensayo\M11\B2`, `C2`, `D`, `E`); no se reutiliza nada de M-06/M-07 ni se borran sus resultados. *Parte 1 (importar en vacío):* importar el mismo paquete en `B2` y en `C2`. *Parte 2 (crear ramas):* en `B2` cambiar el número de proyecto y guardar; en `C2` otro cambio distinto y guardar. *Parte 3 (importar en vacío):* exportar el paquete de cada una e importar el de `B2` en `D` y el de `C2` en `E` | Cada importación conserva sus commits; ninguna sobrescribe el plano de la otra en el navegador. **Tras D-C1** (PR #127) los planos se guardan por (Identification de su referencia, SHA-256): dos planos con el mismo nombre de archivo y bytes distintos **coexisten**, cada uno bajo su referencia, y **no** hay planos «pendientes» por colisión de nombre. Dos copias A/B del proyecto pueden compartir `projectId` e Identification y tener SHA distintos: cada IFC encuentra los bytes de su huella. Un plano cuya referencia no declara huella (IFC anterior a D-C1) **no se asocia solo**: se ofrece y exige confirmación de la persona. Un recurso individual solo queda pendiente por otra causa (sin copia, sin Identification bien formada, sin huella declarada), nunca por compartir nombre. Si dos planos del mismo nombre y distinto contenido no coexisten, o uno sustituye al otro, es un **FAIL de regresión de D-C1**, no un resultado esperado | Qué se guardó (por Identification y hash) y qué, en su caso, quedó pendiente y por qué causa; confirmar que `D` y `E` estaban vacías al empezar la parte 3 |
| M-12 | Un IFC real **grande** (el mayor que se pueda; no se copia al repositorio): guardar 2–3 versiones, exportar y reimportar | Anotar tamaño del archivo, tiempo, si la pestaña lo soportó y la memoria del Administrador de tareas (proceso «Navegador: Pestaña») | Tamaños y tiempos |
| M-13 | Idioma DE, EN y ES: repetir M-03, M-05, M-06 y mirar todos los textos | Sin textos sin traducir, sin llaves `{…}` ni claves tipo `packages.xxx` | Capturas |
| M-14 | Safari/macOS o Chrome macOS (si hay Mac): M-01…M-08 | En Safari NO hay diálogo de carpeta: la tarjeta debe decir que no está disponible y la sección de paquetes no romper | Resultado por navegador |

## 2. Acta (rellenar a mano; no se rellena automáticamente)

| Id | Fecha | Navegador y versión | Sistema | SHA evaluado (`git rev-parse HEAD`) | Resultado (PASS / FAIL / FINDING / BLOCKED / NO EJECUTADO) | Observaciones | Quién |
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

Valores de «Resultado»: `PASS`, `FAIL`, `FINDING` (defecto conocido reproducido), `BLOCKED` (falta hardware, archivo o permiso), `NO EJECUTADO`. Las filas están vacías a propósito: este documento no contiene resultados de nadie.

Un FAIL se abre como deuda `TD-P1-06d-NN` con los pasos para reproducirlo; no se repite hasta que pase sin anotar el primer fallo.
