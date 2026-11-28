---
author: bimnodes
branch: work/2026-11-28-1330
status: done
merged: 2026-11-28
pr: #139
---

# Vorlage: cabecera de proyecto, estado de guardado y protección con contraseña

**Date:** 2026-11-28 · **Branch:** `work/2026-11-28-1330` · **Author:** Claude Code

## Intención
Que la pantalla de una Vorlage (nueva o abierta) se comporte como el editor de proyecto y que se pueda proteger contra **ediciones accidentales**: cabecera igual que la del proyecto, aviso claro de qué hay por guardar, y un candado con contraseña.

## Alcance
- **Cabecera** (`VorlageView.tsx`, `anlagen.css`): logo UniFC, título editable (= nombre del archivo sin `.ifc`) y descripción a la izquierda; iconos de guardar, candado y cerrar a la derecha. Sin «Zurück zur Startseite» ni botones de texto. Renombrar suelta el handle: el siguiente guardado pregunta dónde guardar el archivo con el nombre nuevo.
- **Guardar sin mensaje verde**: se quita el aviso de éxito (el de error se mantiene) y el tooltip nativo «Save».
- **Etiqueta de guardado** al pasar el ratón: «Hay / No hay cambios por guardar · Último guardado: hoy a las HH:MM» (fecha del archivo al abrirlo; sesión al guardar) y, debajo, la lista de cambios desde el último guardado (`changes.ts`, `diffStates`: añadido, eliminado, renombrado, movido, número, cambio de nombre del archivo, protección). Orden = el de la lista de hermanos del estado, no cronología exacta.
- **Protección** (`protection.ts`, `ProtectionDialog.tsx`): registro en `FILE_DESCRIPTION` del IFC con clave pública ECDSA P-256, clave privada cifrada con la contraseña (PBKDF2 210 000 it. → AES-GCM) y firma de todo el archivo. Bloqueada = solo lectura (`AnlagenTree` `readOnly`); con la contraseña se edita y al guardar se vuelve a firmar; un archivo cambiado por fuera muestra aviso. «Volver a bloquear» solo sin cambios pendientes; «Quitar protección».
- **Diálogo de contraseña** rediseñado (insignia, ojo mostrar/ocultar, aviso ámbar, tarjetas de acción) y textos en de/en/es.
- `App.tsx`: inspecciona la protección al abrir y pasa `modified` y `protection` a la vista.
- **Fuera de alcance:** seguridad frente a quien edite el archivo a mano a propósito (puede borrar el registro); recuperación de contraseña; varias contraseñas o editores; leer la fecha de guardado desde la firma.

## Decisiones
- Protección solo contra accidentes (decisión de la persona usuaria): A + B, sin servidor.
- Supuestos propios: una contraseña compartida, sin recuperación, «Guardar como» conserva la protección porque va dentro del archivo.
- Etiqueta a la izquierda del botón en vez de botón que se expande: arriba no hay sitio (la cabecera está en el borde).

## Checklist
- ✅ Sin mensaje verde al guardar ni tooltip «Save» — observado por la persona usuaria en localhost
- ✅ Etiqueta con estado, fecha/hora y lista de cambios (objetos incluidos) — observado por la persona usuaria; 5 tests de `changes.ts`
- ✅ Cabecera como la del proyecto, también al abrir una existente — observado por la persona usuaria
- ✅ Protección: proteger, guardar, reabrir, desbloquear — probado por la persona usuaria; 5 tests de `protection.ts` (válido, contraseña mala, manipulado, registro dañado, relectura)
- ✅ Diálogo rediseñado — **visto por la persona usuaria solo antes del rediseño final; el aspecto final lo ve al revisar**
- ☐ Sin ejecutar los E2E de `scripts/e2e`
- ☐ Sin probar en Windows ni en navegadores sin File System Access (solo descarga)

## Evidence
- `npx tsc -b`: sin errores.
- `npm test` (tras la revisión): 1275 tests, 1271 pass, 0 fail (el resto no los cuenta el runner como pass).
- `npm run build`: exit 0; `check-dist`: «dist is clean».
- `npx oxlint src/anlagen`: sin avisos.
- `rsc risk`: tier 1, todos los ficheros «default», aprobación humana no requerida → un revisor de contexto limpio (ver Revisión).

## Revisión
Un revisor de contexto limpio (`refuter-correctness`, tier 1) leyó el diff sin ejecutarlo. Encontró 3 problemas y 1 pregunta; todo corregido:
- ✅ **Panel de edición abierto al volver a bloquear** seguía operativo → `AnlagenTree` no pinta paneles en `readOnly`.
- ✅ **Quitar la protección y volver a proteger con otra contraseña** dejaba `dirty` en falso y la contraseña nueva se perdía → se compara la clave pública guardada (`savedKey`), no solo activada/desactivada; la lista dice «Passwort des Schutzes geändert».
- ✅ **Pregunta: registro dañado sin salida** → el diálogo ofrece «Quitar protección» (con aviso visible); si el registro es legible pero no verifica, también sale el aviso.
- ✅ **Regex del registro en todo el archivo** → solo se mira la cabecera (hasta el primer `ENDSEC;`); test nuevo con un nodo llamado como el marcador.
- No visto por el revisor ni por mí: la pantalla final en navegador del panel que reaparece al desbloquear de nuevo (el panel abierto se conserva en memoria pero estaba oculto; inofensivo).

## Next
Fusionado en main el 2026-11-28 (0371893).
