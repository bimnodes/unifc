---
author: bimnodes
branch: sesion/2026-11-30_08-32
status: done
merged: 2026-12-01
---

# Arranque único con `npm run dev`

**Date:** 2026-12-01 · **Branch:** `sesion/2026-11-30_08-32` · **Author:** Claude Code

## Intención
Un solo sitio de desarrollo y una sola forma de arrancar. Antes, la Vorlage / Anlagenstruktur solo aparecía con `npm run dev:p2` (puerto 5199); con `npm run dev` se veía la creación de proyecto.

## Alcance
- `.env.development` activa `VITE_UNIFC_P2_ANLAGEN=1`. Solo lo lee `vite` en desarrollo; `vite build` lo ignora, así que `check:dist` sigue rechazando builds que lo contengan.
- Se añade, sin integrar en la app, el prototipo `scripts/plan2ifc/` (plano DWG + PDF a IFC con muros, huecos, puertas, ventanas y estancias) y la especificación `02-DOCS/wiki/asdd/plan-to-3d.md` (estado: propuesta, pendiente de aprobar).
- `npm run dev:p2` se mantiene por compatibilidad.

## Checklist
- ✅ `npm run dev` en Windows: Template → New template abre «Vorlage-Anlagenstruktur»
- ✅ Mac verificado con `dev:p2` (mismo resultado)
- ☐ Mac tras `git pull`: comprobar con `npm run dev`

## Fuera
- No se toca código de producto. No se implementa «Generar 3D».
