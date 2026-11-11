<!-- rsc:claude-md-shadow -->
# Project instructions

Claude Code reads this file. Every other assistant wired in this project reads `AGENTS.md`.

Project instructions for Claude Code go below.

<!--
  Why rsc created this file
  =========================
  rsc's always-on layer reaches Claude Code through its SessionStart hook, and reaches the
  AGENTS.md-family assistants through the root AGENTS.md. From Claude Code 2.1.277, a project
  with no CLAUDE.md is read through AGENTS.md directly — which would deliver that same body a
  second time, every session. The existence of this file is what prevents it.

  Do NOT add "@AGENTS.md" here: the import would expand the always-on block into context and
  bring the duplication back.

  rsc removes this file on uninstall while it is still untouched. Edit it and it is yours —
  rsc then leaves it alone, and it keeps doing its job just as well.
-->

## Sincronización con GitHub (obligatorio)

GitHub (`origin/main`) es la única fuente de verdad. El proyecto se usa en **macOS y Windows**: cualquier máquina debe poder abrir el repo y ver exactamente la misma historia. Nada vive solo en local.

**Automático** (`scripts/git-sync.mjs`, enganchado en `.claude/settings.json`):
- Al empezar sesión (`start`): configura git de forma idéntica en cada máquina, hace `fetch --prune`, `pull --rebase` y borra ramas locales ya mergeadas/borradas en GitHub.
- Al terminar cada turno (`end`): `pull --rebase` y `push` de lo pendiente; avisa si quedan cambios sin commitear.
- GitHub borra las ramas de los PR al mergear (`delete_branch_on_merge`). `.gitattributes` fija finales de línea LF en ambos sistemas.
- Si el script avisa de `DIVERGENCIA` o de un fallo de push: parar y resolverlo con el usuario antes de seguir.

**Reglas para el agente:**
1. Un FTD no está cerrado mientras `git rev-list --left-right --count main...origin/main` no dé `0 0` y el árbol (sin ignorados) esté limpio. Commitea y sube todo lo que sea trabajo; no lo dejes colgando.
2. Si se usa rama y PR: tras el merge, borrar rama (GitHub y local) y el worktree. Nunca commitear `.claude/worktrees/`.
3. **Nunca** `git reset --hard`, `git push --force` ni descartar cambios sin commitear sin confirmación explícita del usuario, y guardar respaldo antes.
4. Si rsc reescribe `.claude/settings.json` (upgrade) y desaparecen los hooks de `scripts/git-sync.mjs`, volver a añadirlos: son el mecanismo que mantiene Mac y Windows alineados.
5. Al terminar, informar del estado final (por subir / por bajar) en una línea.
