---
author: bimnodes
branch: main
status: done
---
# Sincronización Git automática (Mac + Windows)

## Intent
Local y GitHub divergían en cada sesión (commits del FTD sin subir + PRs mergeados en GitHub). Se trabaja en macOS y Windows, así que ambos clones deben quedar siempre idénticos a `origin/main`.

## Scope
`scripts/git-sync.mjs` (Node, multiplataforma), hooks SessionStart/Stop en `.claude/settings.json`, `.gitattributes` (LF), `.gitignore` (archivos rsc por máquina), GitHub `delete_branch_on_merge`, reglas en CLAUDE.md. Fuera de alcance: cambiar el flujo de PRs.

## Checklist
- [x] Limpiar ramas y worktrees locales no presentes en GitHub — `git branch -a` solo muestra `main` y remotos.
- [x] Quitar puntero a worktree commiteado por error — `git rm --cached .claude/worktrees/feature+hide-spaces-v2`.
- [x] Script start/end funcionando — ver Evidence.
- [x] GitHub borra ramas al mergear — `gh api` devolvió `true`.
- [x] Finales de línea unificados — `git add --renormalize .` sin cambios.

## Evidence
Ver salida de pruebas en el commit/sesión: start en estado limpio, end con commit pendiente (push automático), 0/0 final.

## Next
Repetir en Windows: `git pull`, abrir sesión; el hook configura git solo. Verificar tras cada `rsc upgrade` que los hooks siguen en settings.json.
