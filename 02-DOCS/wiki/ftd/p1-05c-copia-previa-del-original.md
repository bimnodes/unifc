---
title: "P1-05c — Copia previa del original antes de reescribir un archivo antiguo (D-5 b, AC-04)"
status: shipped
created: 2026-11-22
author: bimnodes
branch: feat/p1-05c-backup-previo
---

# P1-05c — Copia previa del original

## Intent
Tercera entrega de P1-05 (plan `02-DOCS/wiki/sdd/p1-05/UniFC_P1-05_Plan_Tecnico_v0.1.md`; spec §12 M-01 y AC-04; decisión D-5 opción b, autorizada el 2026-11-22): antes de **sobrescribir en su sitio** un archivo antiguo cuyo catálogo se va a reescribir, ofrecer **una vez** una copia descargable del archivo tal como está en disco, con su huella, y no escribir nada hasta que la persona responda.

## Scope
- `src/projectSetup/catalogBackup.ts` (nuevo, puro): `needsOriginalCopy(diskBytes, willRewriteCatalog)` (hay grupos HLSK cuya `Description` no es todavía el id estable `hlsk.NNNN`), `sha256Hex`, `originalCopyName` (`<nombre>.original-<aaaammdd>-<8 primeros de la huella>.ifc`).
- `src/IFCViewer.tsx`: en `saveIfc('overwrite')`, antes de componer, si hace falta copia y no se ha respondido ya para ese contenido de disco, se calcula la huella, se muestra el aviso y **se vuelve sin escribir**. Botones: «Descargar copia y guardar», «Guardar sin copia», «Cancelar». La copia es `src.diskBytes` (lo que hay en disco), no lo editado. El código de descarga se extrajo a `downloadBytes` sin cambiar su comportamiento. «Guardar como» y «Descargar» no preguntan: nunca tocan el original.
- Textos DE/EN/ES (`save.copyOffer*`), cubiertos por `saveIntegration.test.ts` (sin afirmar verificaciones).
- Pruebas: `catalogBackup.test.ts` (4): cuándo se necesita, huella (vector SHA-256 conocido) y nombre, **AC-04** con un archivo falso que publica al cerrar y falla en `create`/`write` (el original queda intacto y el reintento escribe lo mismo) y composición cortada a medias (la entrada no se muta y el reintento es igual que una ejecución limpia).
- E2E: `scripts/e2e/copy-offer.mjs` (aditivo).

## Non-Goals
Aviso de grupos retenidos en Estructura (P1-05d), conjuntos de propiedades (P1-05b′), copia automática en IndexedDB (descartada en D-5), registrar la huella dentro del IFC.

## Verificación
- `tsc -b` 0 · `oxlint` 0 errores (avisos de `main`) · `npm test` **1030 pasan, 0 fallan, 0 `todo`** · `npm run build` + `check:dist` limpios.
- E2E sobre el build de producción (`vite preview`): `copy-offer.mjs` **10/10** (sin oferta si el catálogo no se reescribe; con oferta no se escribe nada y el disco queda intacto; la huella mostrada y la copia descargada son las del archivo en disco byte a byte; nombre con fecha y huella; el guardado continúa y guarda el cambio; la oferta no se repite; cancelar no escribe; guardar sin copia escribe).
- Sin regresión: `successive-saves.mjs` **32/32** y F02 (`save-bytes.mjs --realistic-handles` ×2 comparado con la referencia posterior a P1-05b) **idéntico**.

## Límites que conviene saber
- **Alcance real hoy:** la pantalla de inicio abre archivos con un `<input>` sin asa, así que el primer guardado de un archivo abierto desde ahí es «Guardar como» y no sobrescribe el original. La oferta protege la vía de **sobrescritura con asa** (reapertura desde un asa, y las aperturas con asa que lleguen en P1-06/P1-07). Un archivo que ya escribió el writer nuevo no la dispara.
- El E2E no puede abrir un archivo antiguo con asa por la interfaz real: lo consigue guardando una vez (que escribe el archivo en formato antiguo porque no se tocó el catálogo) y sigue desde ahí.
- La huella no se guarda dentro del IFC: figura en el aviso y en el nombre del archivo de copia. La fecha es la del reloj del navegador.
- Si la persona elige «Guardar sin copia» la escritura es irreversible salvo por sus propias copias (es lo que D-5 b ofrece: una oferta, no una obligación).

## Reversión
Revert del PR (no cambia ningún byte de salida; solo añade un paso previo).
