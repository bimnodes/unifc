---
title: "S0 — Alinear con la spec maestra P0 y preparar la coordinación automática"
status: shipped
created: 2026-11-21
author: bimnodes
branch: docs/s0-spec-maestra-p0
---

# S0 — Alinear con la spec maestra P0 y preparar la coordinación automática

## Intent
Dejar el repositorio y el entorno de trabajo alineados con la **spec maestra aprobada** (programa P0–P8, issue #100) antes de seguir con P1-05, y preparar el canal de coordinación entre el arquitecto (ChatGPT) y el ejecutor (Claude Code) a través de GitHub (issue #99).

## Scope
- **A. Entorno local:** diagnóstico y sincronización segura con `origin/main` (`91b51a2`, PR #98), sin perder cambios locales.
- **B. Documentación P0 en `main`:** recuperar desde `docs/p0-cierre-integracion` @ `3df4d2f` la spec maestra (byte a byte), el plan P0, el informe P0 v0.2, las evidencias, el laboratorio y las fuentes de las pruebas; índice de roadmap y de AC-01…AC-33 en `02-DOCS/wiki/sdd/p0-unifc/README.md`; decisión pendiente (constitución frente a spec) en `02-DOCS/wiki/sdd/decisions.md`.
- **C. Automatización con GitHub Actions** (PR aparte): flujo restringido por actor, etiqueta y permisos; prueba inocua de extremo a extremo.

## Non-Goals
Implementar P1-05…P8; fusionar o rebasar la rama histórica; editar la spec; resolver la divergencia de la constitución; tocar PR #95, carpetas físicas de pruebas, evidencias históricas, `ifcopenshell.txt` ni `check:dist`.

## Tasks
- [x] A. Diagnóstico: rama local `feat/p1-04f-4-e2e-and-manual` @ `fedf8f9` (ya fusionada), `main` local atrasado 16 commits (el hook `scripts/git-sync.mjs` solo sincroniza `main` y omite cualquier otra rama), `ifcopenshell.txt` modificado sin confirmar. Respaldo (parche, copia y SHA-256) antes de tocar nada.
- [x] A. `main` local avanzado por fast-forward a `91b51a2`; cambio de rama sin perder la modificación local (SHA-256 idéntico antes y después); tres ramas locales ya fusionadas y sin commits propios borradas con `git branch -d`; el trabajo nuevo sale de un worktree aislado `.worktrees/s0-docs`.
- [x] B. Documentación P0 recuperada con la spec idéntica al original (SHA-256 `ec8d43f8…15ea`).
- [x] B. Revisión propia, checks y merge documental (PR #101, merge `fa42418`): sin cambios fuera de `02-DOCS/`, Cloudflare Pages SUCCESS también en `main`.
- [x] C. Workflow `.github/workflows/claude-coordination.yml` y protocolo `02-DOCS/wiki/sdd/coordinacion-github.md` (PR aparte; interruptor, lista de actores, sin bucles, sin secretos).
- [x] C. Prueba real del canal: `/ping` y `@claude` sin credencial en el issue #99 (runs 44947472389 y 44947528892); sin bucle. PR #102, merge `01faa7b`.
- [ ] **Abierto, fuera de este FTD:** activar Claude en la nube (credencial de Anthropic y app «Claude» de GitHub: pasos del propietario en `sdd/coordinacion-github.md`) y repetir entonces una prueba inocua con `@claude`. Hasta entonces la ejecución en la nube **no está probada** y está inactiva.

## Evidence
- Informe de ejecución en el issue #99 y resumen en #100. PR #101 (documentación P0, merge `fa42418`) y PR #102 (workflow y protocolo, merge `01faa7b`).
- B: 0 ficheros cambiados fuera de `02-DOCS/`; `tsc -b` 0; `oxlint` 17 avisos y 0 errores (los de `main`); build y `check:dist` limpios; Cloudflare Pages SUCCESS en PR y `main`; spec idéntica byte a byte (SHA-256 `ec8d43f8…15ea`).
- A: `main` local = `origin/main`; `ifcopenshell.txt` intacto (SHA-256 `0c31af6e…`).
- Decisión pendiente del propietario: constitución frente a spec (`sdd/decisions.md`).

## Next step
Análisis técnico de P1-05 a partir de la spec maestra (§12 M-02, AC-01…AC-04, defectos D1–D3), sin implementarlo hasta tener la fase autorizada. Programa: issue #100.
