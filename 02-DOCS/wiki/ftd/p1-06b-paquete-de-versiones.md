---
title: "P1-06b — Paquete de versiones IFC con linaje original (motor puro)"
status: shipped
created: 2026-11-22
author: bimnodes
branch: feat/p1-06b-package
---

# P1-06b — Paquete de versiones IFC con linaje original

## Intent
Segunda entrega de P1-06 (plan v0.2 §6–§7, adenda v0.3, ADR-P1-06-02). **Autorizada por el propietario el 2026-11-22** ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7078565508)) con las condiciones del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7078552650)): D-8 (conservar el linaje original y las identidades de commit), D-1 (ZIP STORED estricto, sin dependencia nueva), D-3 (exportación normal rechazada si la cadena no verifica; recuperación parcial aparte). **Motor puro: sin interfaz y sin ningún cambio en el paquete de producción** (`check:dist` limpio; nada de esto aparece en `dist/`).

## Scope
- `zipStored.ts`: perfil ZIP **STORED** estricto (lector y escritor propios, ~300 líneas, sin dependencias). Gates: un solo disco, sin comentario ni datos finales, sin huecos (las entradas locales **teselan** `[0, directorio)` en el orden del directorio), `flags = 0`, método 0, sin extras, sin ZIP64, sin directorios, cabecera local = directorio central en firma, método, flags, CRC-32, tamaños, nombre y offset; **CRC-32 comprobado**; nombres ASCII `[A-Za-z0-9._-/]` sin `.`/`..`/vacíos/absolutos/barra invertida/segmento que acabe en punto/nombres reservados de Windows, **sin duplicados ni colisión por mayúsculas** ni conflicto fichero/carpeta. Límites comprobados **antes de leer datos** (número de entradas del registro final, suma y tamaño de cada entrada **declarados**, tamaño del archivo) y contra el tamaño real; un llamante puede bajarlos, nunca superar los techos (1 024 entradas, 50 MiB por entrada, 256 MiB en total); presupuesto por defecto **128 MiB**. El lector devuelve **vistas** (sin copias).
- `packageFormat.ts`: manifiesto `unifc-package.json` v1 (JSON canónico, esquema cerrado, formato mayor se rechaza), nombres de entrada derivados de la generación (`versions/<10 dígitos>/commit.json` y `model.ifc`, nada de `commits/`, `blobs/` ni `HEAD.*`).
- `importPackage.ts`: `verifyPackage` (puro: contenedor, manifiesto y **linaje completo** — SHA-256 de cada commit = su id, commit canónico y válido, proyecto, generación, `parent` (cadena contigua desde la generación 1), `ifc.hash`/`size` contra el IFC real, entradas = exactamente las que lista el manifiesto) y `applyPackage` (IFC con `BlobStore.put`, commits **originales** con `CommitStore.put` y comprobación de que conservan su id, **HEAD el último**, bajo el cerrojo del almacén, solo en destino vacío o con una importación anterior interrumpida de la misma cadena, hueco construido con `encodeSlot`, y lectura final con `openVerified(verifyChain: true)`). Conserva `instanceId` y `clientId`; no escribe `unifc.json`.
- `exportPackage.ts`: `versions` solo si `openVerified(verifyChain: true)` da `opened`, oficial, cadena `verified` y diagnóstico completo; si no, **rechazo con causa**. `recovery-partial` es otra llamada, con la punta elegida entre versiones cuya cadena verifica hasta la 1, `completeness: partial-recovery`, origen **no verificado**, cuántas versiones superiores se dejaron fuera, otro nombre sugerido, y se rechaza si no falta nada (`not-partial`). Lo construido se relee con `verifyPackage` antes de devolverlo.
- `openVerified.ts`: dos exportaciones aditivas (`blobReader`, `refusingWrites`); su comportamiento no cambia.
- Pruebas: `zipStored.test.ts` (13) y `package.test.ts` (17).

## Non-Goals
Proyecto portable con recursos externos (P1-06b′), interfaz y vínculo con carpetas (P1-06c), E2E y sesión manual (P1-06d), activación en producción (P1-07), migración del formato físico, compresión.

## Verificación
- `tsc -b` 0 · `oxlint` 0 errores · `npm test` **1087 pasan, 0 fallan, 0 omitidas, 0 `todo`** (ejecutado con `UNIFC_REQUIRE_INDEPENDENT_READERS=1`, que hace fallar la prueba si Python o `unzip` no están: un chequeo omitido no cuenta como pasado) · `npm run build` + `check:dist` limpios.
- **Linaje (B8) e ida y vuelta (B9):** exportar → importar → reabrir con `openVerified(verifyChain: true)` da los mismos ids de commit, los mismos IFC por versión, `instanceId`/`clientId` originales, `recover` sin errores, bifurcaciones ni huérfanos, y **reexportar da un paquete idéntico byte a byte**; el siguiente guardado normal sigue el HEAD importado.
- **Escritura segura (B10):** HEAD es la **última** escritura (una sola); destino no vacío, de otro proyecto o con otra historia, o ilegible, se rechaza sin escribir (resumen de la carpeta idéntico); **corte en cada una de las más de 30 fronteras de la importación** (simulador de archivos): nunca hay un HEAD oficial que apunte a algo no verificado, y repetir la importación la completa (o se rechaza por ya importada); cancelar antes de HEAD no publica nada.
- **Origen intacto (B11):** la exportación solo lee (traza sin fronteras de escritura y estado idéntico).
- **Gates del ZIP (B3, B6, B7):** una prueba negativa por gate (registro final, directorio central, cabecera local, disposición, nombres, límites); lectores independientes: **Python `zipfile`** (con `testzip`) y **`unzip -t`** de Info-ZIP abren lo que escribe el escritor; ZIP escritos por Python **dentro** del perfil los lee el lector y los **fuera** del perfil (deflate, comentario, directorio, extra, comentario de entrada, nombre UTF-8, ZIP64 forzado, duplicados, mayúsculas, `..`, ruta absoluta) se rechazan con su causa; mutación aleatoria con semilla fija (6 000 casos sobre el ZIP y 2 500 sobre el paquete): nunca lanza, y **lo que el lector acepta es siempre exactamente lo que el escritor escribiría** para esas entradas (un solo paquete por cadena), con el mismo linaje y los mismos bytes.
- **Lo que parece correcto pero no lo es (B3/B8):** un IFC alterado con contenedor válido, un commit alterado, un commit sustituido con su id corregido en el manifiesto (lo caza el padre del siguiente), proyecto ajeno, versiones permutadas o con hueco, entrada de más o de menos, tamaños, manifiesto no canónico, con campos desconocidos, de formato futuro o con `kind`/`origin` incoherentes: todo rechazado con su causa y **ningún** almacén tocado.
- Los `limits` que el paquete dice de sí mismo **no se usan**: unos enormes no relajan los del lector y unos minúsculos no hacen fallar un paquete bueno.

## Revisión independiente (antes de fusionar)
Un auditor de solo lectura, con instrucciones de romper el motor (ZIP que otros lectores interpreten distinto, desbordes enteros, amplificación de CPU/memoria, ataques de linaje, carreras y estados inseguros en la importación, exportación con cadena mal leída, pruebas que pasarían aunque el código estuviera mal), **no consiguió publicar un paquete malo ni romper las decisiones de aceptar/rechazar del lector** (40 000 mutaciones comparadas con Python `zipfile`: ninguna divergencia de nombres ni de bytes). Reprodujo **3 defectos menores**, corregidos con su prueba:
1. **(Medio)** la recuperación parcial de una versión válida **por encima de un HEAD retrocedido** fallaba: el exportador producía un manifiesto que su propia verificación rechazaba (`headGeneration < tip`). Ahora el origen de una recuperación puede tener HEAD por debajo de la punta (sigue sin darse por verificado).
2. **(Bajo)** el lector aceptaba metadatos no canónicos (fecha, hora, atributos —incluido un modo Unix de enlace simbólico, que un `unzip` manual habría extraído—, «versión de creación», «versión necesaria» local ≠ central): muchos paquetes distintos para una cadena. Ahora **todos** deben ser exactamente las constantes del perfil (`metadata`); un ZIP de otra herramienta queda fuera del perfil por diseño. Cierra la condición «coherencia exhaustiva» del arquitecto.
3. **(Bajo)** el campo `limits` del manifiesto seguía las opciones del llamante, así que el paquete reexportado no era idéntico con otros límites. Ahora es siempre el techo del formato.
Además: `resumed` ya no se dice cuando solo había un hueco HEAD vacío, la estimación del manifiesto en la comprobación previa es más ajustada, y las pruebas que usan Python/`unzip` fallan (en vez de omitirse) cuando se exige su presencia. Sospechas no confirmadas: un objeto `VerifiedPackage` forjado a mano no puede publicar nada malo (se comparan hash de IFC, ids y la lectura final con `openVerified`), y la etiqueta de una recuperación parcial no queda en la carpeta (límite declarado arriba).

## Límites y riesgos declarados
- **Integridad no es autenticidad** (spec §5.4): quien controle el paquete y rehaga commits, huellas y cadena completos no sería detectado; el manifiesto lo dice (`integrity`).
- **Memoria:** el paquete se construye y se lee en memoria. Lectura ≈ 1× el tamaño (vistas); escritura ≈ 2× (partes leídas + búfer final). Los 256 MiB son un techo de formato, **no** una promesa de seguridad: el presupuesto por defecto es 128 MiB y la medición con tamaños crecientes es de P1-06d. No se midió rendimiento.
- **La etiqueta de una recuperación parcial vive en el paquete y en el resultado de la importación**, no en la carpeta (no hay sitio sin cambiar la disposición física, D-6); quien lo muestre (P1-06c) debe enseñarla. Importarla exige `acceptPartialRecovery: true`.
- **`instanceId` y adopción:** el destino no recibe `unifc.json` aquí. Al vincular la carpeta, la política vigente de P1-04e tratará la historia importada como `advanced-by-other` y exigirá confirmación antes del primer guardado; no se probó aquí porque es de P1-06c.
- Un paquete con más de 511 versiones excede los 1 024 entradas: se rechaza con causa.
- El almacén importado conserva los commits originales aunque su `appVersion` o escritor sean otros: es lo pedido (D-8).

## Reversión
Revert del PR: archivos nuevos y dos exportaciones aditivas en `openVerified.ts`; nada importa estos módulos desde producción.
