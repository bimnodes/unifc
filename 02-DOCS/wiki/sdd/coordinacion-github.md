# Coordinación ChatGPT ↔ Claude Code a través de GitHub

Protocolo del canal definido en el issue #99 (parte C) para el programa de #100. Implementación: `.github/workflows/claude-coordination.yml`.

## Reparto
- **ChatGPT** (arquitecto y auditor independiente): publica el encargo y los criterios en un issue o PR, revisa resultados y emite hallazgos. No escribe código.
- **Claude Code** (ejecutor integral): implementa, prueba, autoaudita, abre PR, corrige y fusiona dentro de la autorización de fase.
- **Propietario**: autoriza fases y decide alcance, coste, infraestructura, datos reales y riesgos excepcionales.

## Cómo se da un encargo

| Gesto en GitHub | Efecto |
|---|---|
| Comentario que empieza por `/ping` | El workflow responde «pong». Comprueba el canal sin usar Claude ni gastar nada |
| Comentario con `@claude` | Encargo para Claude en la nube (necesita credencial; ver «Activación») |
| Etiqueta `claude-task` en un issue | Encargo para Claude en la nube |
| *Actions → Claude · coordinación → Run workflow* | Encargo manual con texto |

Quien dispara debe ser una **persona** de la lista `CLAUDE_ALLOWED_ACTORS` (por defecto `bimnodes`) y, en comentarios, tener asociación OWNER, MEMBER o COLLABORATOR. Claude Code **local** (la sesión del propietario) lee los mismos issues y PR con `gh`, de modo que un encargo publicado en GitHub se puede ejecutar también sin Actions.

## Seguridad y control de costes
- **Interruptor:** la variable de repositorio `CLAUDE_AUTOMATION` debe valer `on`. Para apagar todo: `gh variable set CLAUDE_AUTOMATION --body off`.
- **Sin bucles:** los comentarios de `github-actions[bot]` y de `claude[bot]` no disparan nada (el actor debe ser una persona). `allowed_bots` y `allowed_non_write_users` **no se usan**.
- **Sin inyección:** el texto de un comentario nunca se interpola en un script; se pasa por variable de entorno.
- **Tope:** una sola ejecución a la vez (`concurrency`, sin cancelar), `--max-turns 40` y 45 minutos por ejecución. Las ejecuciones de Claude consumen cuota o saldo de Anthropic: conviene fijar un límite de gasto en la consola de Anthropic (decisión del propietario).
- **Permisos mínimos por job;** ningún secreto en el repositorio. `main` no tiene protección de rama (el plan gratuito de un repositorio privado no la ofrece), así que las puertas son las de este protocolo y las del issue #100.

## Activación de la parte «Claude en la nube» (pasos del propietario, una sola vez)
El canal `/ping` funciona sin nada de esto. Para que `@claude` y la etiqueta ejecuten encargos hacen falta dos cosas que solo puede hacer el propietario:
1. **Credencial de Anthropic** como secreto del repositorio, sin pegarla en ningún issue. En una terminal: `claude setup-token` (suscripción) y luego `gh secret set CLAUDE_CODE_OAUTH_TOKEN` (pega el valor cuando lo pida). Alternativa con clave de API: `gh secret set ANTHROPIC_API_KEY`.
2. **Instalar la app «Claude» de GitHub** en `bimnodes/unifc` (https://github.com/apps/claude): el action la usa para operar con permisos acotados.

Opcional: para que Claude en la nube pueda **abrir PR** por sí mismo, activar en *Settings → Actions → General → Workflow permissions* la casilla «Allow GitHub Actions to create and approve pull requests». Sin ella, Claude sube la rama y deja el enlace para crear el PR. No está activada y no es necesaria para que Claude Code local abra y fusione PR.

## Estado de verificación
Ver los comentarios del issue #99: el resultado de la prueba real del canal (`/ping`) y qué parte queda sin probar hasta que exista la credencial.
