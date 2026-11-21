---
title: "S0 — Alinear con la spec maestra P0 y preparar la coordinación automática"
status: in-progress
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
- [ ] C. Prueba real del canal (`/ping` en el issue #99) y activación de Claude en la nube (necesita credencial de Anthropic: pasos en el protocolo).

## Evidence
PR y comentarios del issue #99. Los resultados de los checks y la comparación del artefacto de producción se anotan aquí al cerrar.

## Next step
Terminar B, abrir el PR de C y, cuando el canal funcione, comenzar con el análisis técnico de P1-05 (sin implementarlo hasta tener autorizada la fase).
