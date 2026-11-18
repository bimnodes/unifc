---
title: "P1-04b — Almacén de blobs inmutables"
status: shipped
created: 2026-11-18
author: bimnodes
branch: feat/p1-04b-almacen-blobs
---

# P1-04b — Almacén de blobs inmutables

## Intent
Segunda entrega de P1-04 (plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04_Plan_Tecnico_v0.1.md`): guardar contenido direccionado por SHA-256, verificado al escribir y al leer, que resista cortes, reintentos y escritores concurrentes sin pisar, borrar ni reparar nada.

## Scope
Todo en `src/projectFolder/storage/`; **la aplicación no lo usa todavía** (sin botones, sin indicador, sin commits, `HEAD`, recuperación ni migración; abrir y guardar IFC, el diseño y Cloudflare no cambian).
- `contract.ts` — **contrato v2, aditivo sobre v1**: `read(path, {maxBytes})` rechaza (`too-large`) un archivo mayor que el límite **antes de cargarlo**, y `size(path)` da el tamaño físico sin leer. Nada de lo que prometía v1 cambia (solo se añadió un parámetro opcional, un método y una capacidad `boundedRead`); un adaptador v1 no puede usarse con el almacén (falla al crearlo). Implementado en el adaptador FSA y en el simulador; 2 casos de conformidad nuevos (C17, C18).
- `blobStore.ts` — `createBlobStore(adapter, opciones)`: `put`, `get`, `has`, `inspect`. Referencia `{hash, size}`; se verifican **longitud y SHA-256** al escribir (relectura) y al leer. Límite provisional por blob: **50 MiB**, aplicado a **todas** las lecturas (ver «Lectura acotada»).
- `blobConformance.ts` — 12 casos (B01-B12) ejecutados sobre los mismos tres destinos que el contrato.
- `simFs.ts` ampliado: `corrupt` (un bit, truncar, vaciar), `digest`, `bytes`.
- `scripts/perf/blobstore-bench.mjs` (`npm run bench:blobs`) — mediciones opcionales, **fuera de `npm test`**, con ficheros sintéticos.
- `scripts/e2e/storage-conformance.mjs` — ahora también el almacén; un navegador esperado (Chromium, Firefox) que no pueda ejecutarse es un fallo; solo WebKit puede quedar «no disponible».

## Conflicto arquitectónico y solución (P1-04b exigía documentarlo antes de cualquier reparación destructiva)
**Conflicto.** El plan proponía `blobs/<aa>/<sha256>.bin`. Con el contrato de P1-04a, un archivo nuevo existe, **vacío**, desde `open()` hasta `close()`: un corte deja un vacío **en la ruta final** y, para continuar, el reintento tendría que **escribir encima**. Sin renombrar ni creación exclusiva eso es una reparación, y no se distingue de pisar bytes ajenos o dañados.
**Solución adoptada (no destructiva):** `blobs/<aa>/<sha256>/<intento>.bin`, un archivo por intento (**32 hex aleatorios = 128 bits**), creado siempre con `createIfAbsent`.
- Un blob **existe** si algún intento **verifica** (longitud y SHA-256). Decide la verificación, nunca el nombre.
- Un vacío, un corrupto o una entrada ajena se **ignora y se informa**; el reintento escribe **otro** intento. Nada se sobrescribe, borra, mueve ni repara (una prueba espía el adaptador: el almacén **nunca llama a `writeAtomic`**).
- Dos escritores a la vez escriben dos intentos que verifican; ninguno pisa al otro (con una sola ruta, el segundo `close()` reemplazaría al primero: lo demuestra P1-04a).
- **128 bits minimizan las colisiones de nombre; NO garantizan exclusividad.** `createIfAbsent` es «comprobar y luego crear»: dos navegadores o equipos que sacaran el mismo nombre (o cualquier escritor que ignore las reglas de nombres) podrían pisarse. El diseño no depende de la exclusividad sino de la verificación; si el nombre ya existe, el almacén toma otro y nunca escribe encima (prueba de colisión). Los identificadores antiguos de 16 hexadecimales dejan de ser intentos y se tratan como entradas inesperadas (ignoradas, intactas).
- **Coste:** los intentos que nunca verifican (casi siempre vacíos) se acumulan hasta una limpieza explícita posterior; `inspect` los lista. Un blob con varios intentos válidos (carrera) ocupa espacio duplicado.
- El plan queda actualizado con la nueva estructura.

## Lectura acotada por memoria (revisión del PR #82)
El límite no es solo de `put`: **ninguna lectura carga un archivo sin conocer antes su tamaño físico**.
- **Referencia demasiado grande** (`ref.size` > límite): `get`, `has` e `inspect` responden `too-large` **sin tocar el adaptador** (ni siquiera listan).
- **Intento físicamente mayor que el límite:** se pregunta su tamaño (`size`), se informa como `oversized` y **no se carga jamás**; no se confunde con `too-large` (que es de la referencia) ni se clasifica como bloque válido (`get` responde `corrupt` si no hay otro intento válido). `inspect` lo lista con su tamaño físico.
- **Intento de tamaño distinto al de la referencia** (vacío o `size-mismatch`): se rechaza **sin leer su contenido**. Solo se lee, y se hashea, un archivo cuyo tamaño físico es **exactamente** el referenciado y no supera el límite.
- **Toda lectura lleva `maxBytes`** (incluida la relectura tras escribir): si el archivo creció entre la consulta del tamaño y la lectura, la lectura lo rechaza (`oversized`).
- Un fallo al preguntar el tamaño (`denied`, E/S) es `unreadable` y se propaga como ese error, **nunca como corrupción**.
- Ninguno de estos archivos se borra, sobrescribe ni repara (comprobado por comparación byte a byte y espiando las llamadas al adaptador).

## Garantías y comportamientos (cada uno con prueba)
- **Idempotencia:** guardar lo mismo devuelve `exists` tras verificar y **no escribe** (cero fronteras de escritura).
- **Reutilización solo tras verificar:** un bloque existente se usa únicamente si pasa longitud y hash.
- **Corrupción** (bit cambiado, truncado, vacío, tamaño esperado distinto): `corrupt`, con el motivo por intento; los archivos quedan **exactamente** como estaban (comparación byte a byte del sistema simulado).
- **Corte en cada frontera de `put`** (`forEachCrashPoint`): el reintento termina, verifica y **no cambia ni un byte** de lo que dejó el corte; cortado en `write`, queda un vacío y se escribe otro intento; cortado tras publicar, el reintento reutiliza el bloque.
- **Resultado desconocido** (el dato se publicó y el llamador recibe un error en `ack`): se comprueba antes de decidir; si aparece verificado, éxito con `recoveredAfterError: true` y **sin segundo intento**; si tampoco se puede comprobar, `outcome: 'unknown'`, ni éxito ni fallo definitivo.
- **Fallos de escritura** (`open`, `write`, `close`): `io-error`, `outcome: 'not-stored'`; el reintento funciona. **Escritura que se relee distinta:** `verify-failed`, el archivo queda como está.
- **Permisos y lectura:** `denied` en listar, escribir o leer, sin excepción; un fallo de lectura es `io-error`/`denied`, **nunca `corrupt`** (no se puede afirmar).
- **Pérdida de energía tras un guardado verificado** (L1 no es L2): `get` da `corrupt` (vacío); guardar de nuevo recupera sin tocar el vacío.
- **Dos escritores concurrentes:** con el cerrojo compartido, uno escribe y el otro encuentra el bloque; **sin cerrojo** (dos navegadores, equipos, sincronizador) ambos escriben su intento y ninguno pisa al otro.
- **Entradas inesperadas** (carpeta, archivo con otro nombre, contenido ajeno con nombre de intento): ignoradas, informadas, intactas. **Entradas inválidas:** sin tocar el disco.
- **Límites de exclusión:** el almacén usa `bestLocks()` (Web Locks entre pestañas del mismo perfil; respaldo único en memoria). **No hay exclusión entre navegadores ni equipos**; por eso el diseño tolera la carrera en vez de intentar evitarla.

## Rendimiento y tamaño (ficheros sintéticos, equipo de desarrollo)
Tabla completa en `02-DOCS/wiki/sdd/evidence/p1-04b-almacen-blobs/rendimiento.md`. Equipo: i7-14700, 28 CPU, 32 GiB RAM (16 GiB libres), Windows. Mediana de 3 repeticiones hasta 10 MiB; 1 por encima.

| MiB | put nuevo (Chromium/OPFS) | put nuevo (Firefox/OPFS) | get (Chromium) | pico de memoria del navegador (Chromium / Firefox) |
|---|---|---|---|---|
| 1 | 6 ms | 28 ms | 3 ms | +27 / +22 MiB |
| 10 | 34 ms | 71 ms | 12 ms | +185 / +132 MiB |
| 50 | 148 ms | 251 ms | 57 ms | +374 / +268 MiB |
| 100 | 290 ms | 470 ms | 99 ms | +738 / +616 MiB |
| 250 | 722 ms | 706 ms | 271 ms | +1766 / +1276 MiB |

- **El tiempo no es el límite**: 250 MiB se guardan en menos de un segundo; el SHA-256 cuesta ~0,6 ms/MiB.
- **La memoria sí**: el crecimiento del pico es ~5–7× el tamaño (la banca mide también el buffer, la relectura cruda y los tres pasos seguidos, así que es una **cota superior**; un `put` solo mantiene el contenido, la relectura y el resumen). `crypto.subtle.digest` y `read()` necesitan el archivo entero en memoria.
- **Límite provisional propuesto: 50 MiB por blob** (pico ≈ 375 MiB adicionales, < 0,3 s). Es conservador a propósito: solo se midió en un equipo de 32 GiB; no se ha medido en equipos modestos ni con el visor 3D del IFC abierto al mismo tiempo. Los IFC mayores **no entran en el almacén nuevo** (`put` devuelve `too-large` sin tocar el disco) y siguen con el abrir/guardar actual. Subir el límite exige repetir la medición en un equipo limitado y, probablemente, hash y lectura por bloques.
- **Re-medición tras la revisión** (lectura acotada, 50 MiB, solo para comprobar que no hay regresión): Chromium sin cambios (put 151 ms, get 53 ms). Firefox midió hoy lecturas más lentas (get 241 ms frente a 88 ms), pero también la lectura cruda del adaptador (298 ms frente a 143 ms), así que se atribuye a variación del entorno y no al cambio; la tabla de arriba sigue siendo la de la medición completa.
- Limitaciones de la medición: un solo equipo y una sola ejecución por encima de 10 MiB; en Node la memoria es `maxRSS` del proceso entero; WebKit sin medir (OPFS no disponible); sin disco real elegido por la persona.

## Qué no se ha comprobado
Carpetas reales elegidas por la persona y unidades de red (D6); macOS y Safari; equipos con poca memoria; fallos reales del sistema operativo (solo simulados); limpieza de intentos huérfanos (no existe, por diseño).

## Non-Goals
Commits, `HEAD`, recuperación operativa, migración del manifiesto, interfaz y indicador (P1-04c..f).

## Tasks
- [x] Almacén de blobs con verificación de longitud y hash al escribir y al leer
- [x] Estructura de rutas sin sobrescritura (conflicto documentado y resuelto)
- [x] Simulador ampliado y 40 pruebas del almacén + 12 casos de conformidad en tres destinos
- [x] Revisión del PR #82: lectura acotada (contrato v2 aditivo) e identificadores de 128 bits
- [x] Mediciones opcionales (1, 10, 50, 100, 250 MiB) y límite provisional
- [x] `tsc -b`, lint, `npm test`, build, E2E del recorrido y de carpeta, conformidad en navegadores
- [x] Revisión y merge por la persona responsable

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04b-almacen-blobs/`: `tsc`, `lint`, `test`, `build`, `e2e-journey`, `e2e-project-folder`, `e2e-storage-conformance` (todos `exit=0`), `conformance.json`/`.md`, `rendimiento.json`/`.md` y `bench-salida.txt`. Reproducir: `npm test`; con `npm run dev` en marcha, `node scripts/e2e/storage-conformance.mjs --url … --out …` y `npm run bench:blobs -- --url …`.

## Next step
P1-04c (commit y puntero `HEAD`): condiciones en el informe de entrega de este PR.

## Resultado
Fusionado en `main` (PR #82, merge `b7997ce`); rama borrada. Siguiente entrega: P1-04c (`p1-04c-commits-head.md`).
