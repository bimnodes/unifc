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

GitHub (`origin/main`) es la fuente de verdad. Local nunca debe quedar con commits sin subir ni con ramas sobrantes.

1. **Al empezar cualquier sesión con cambios:** `git fetch --prune` y `git pull --rebase`. Si local y remoto han divergido, parar y avisar antes de tocar nada.
2. **Al cerrar un FTD (último paso, no opcional):** `git push`. Un FTD no está cerrado mientras `git rev-list --left-right --count main...origin/main` no dé `0 0`.
3. **Si se usó rama y PR:** tras el merge, borrar la rama en GitHub y en local (`git push origin --delete <rama>`, `git branch -d <rama>`) y quitar su worktree (`git worktree remove`).
4. **Nunca** `git reset --hard`, `git push --force` ni descartar cambios sin commitear sin pedir confirmación explícita. Antes de cualquier operación destructiva, guardar un respaldo.
5. **Al terminar:** informar del estado final (ahead/behind y árbol de trabajo) en una línea.
