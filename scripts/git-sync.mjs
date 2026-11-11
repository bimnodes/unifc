#!/usr/bin/env node
// Mantiene este clon idéntico a GitHub (origin/main). Funciona igual en macOS y Windows.
//
//   node scripts/git-sync.mjs start   -> al empezar: config + fetch --prune + pull --rebase
//   node scripts/git-sync.mjs end     -> al terminar: pull --rebase + push + avisa de lo pendiente
//
// Nunca descarta trabajo: no usa reset --hard, ni force-push, ni borra ramas con commits sin subir.
// Si hay divergencia que no se puede resolver sola, lo dice en voz alta y no toca nada.
import { spawnSync } from 'node:child_process'

const mode = process.argv[2] ?? 'start'
const BRANCH = 'main'

const git = (...args) => {
  const r = spawnSync('git', args, { encoding: 'utf8' })
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const say = (msg) => process.stderr.write(`[git-sync] ${msg}\n`)

if (!git('rev-parse', '--git-dir').ok) process.exit(0)

// Config idempotente: misma configuración en cada máquina, sin pasos manuales.
const config = {
  'pull.rebase': 'true',
  'rebase.autoStash': 'true',
  'fetch.prune': 'true',
  'push.autoSetupRemote': 'true',
  'push.default': 'current',
  'core.autocrlf': 'false', // los finales de línea los fija .gitattributes (evita ruido Mac<->Windows)
}
for (const [k, v] of Object.entries(config)) {
  if (git('config', '--get', k).out !== v) git('config', k, v)
}

const counts = () => {
  const r = git('rev-list', '--left-right', '--count', `${BRANCH}...origin/${BRANCH}`)
  if (!r.ok) return null
  const [ahead, behind] = r.out.split(/\s+/).map(Number)
  return { ahead, behind }
}

const current = git('rev-parse', '--abbrev-ref', 'HEAD').out
if (!git('fetch', '--prune', 'origin').ok) {
  say('No se pudo contactar con GitHub (sin red?). Estado sin verificar.')
  process.exit(0)
}

// Limpieza: ramas locales cuya rama remota ya no existe y que no tienen nada sin subir.
const gone = git('for-each-ref', '--format=%(refname:short) %(upstream:track)', 'refs/heads').out
  .split('\n')
  .filter((l) => l.includes('[gone]'))
  .map((l) => l.split(' ')[0])
  .filter((b) => b && b !== current)
for (const b of gone) {
  const unmerged = git('log', '--oneline', `origin/${BRANCH}..${b}`).out
  if (unmerged) say(`Rama '${b}' ya no existe en GitHub pero tiene commits propios; no se borra (revísala).`)
  else git('branch', '-D', b)
}
git('worktree', 'prune')

if (current !== BRANCH) {
  say(`Estás en '${current}', no en ${BRANCH}. Sincronización de ${BRANCH} omitida.`)
  process.exit(0)
}

let c = counts()
if (!c) process.exit(0)

if (c.behind > 0) {
  const r = git('pull', '--rebase', '--autostash', 'origin', BRANCH)
  if (!r.ok) {
    git('rebase', '--abort')
    say(`DIVERGENCIA: local y GitHub no se pueden unir solos (${r.err.split('\n')[0]}).`)
    say('No se ha tocado nada. Resuelve con el usuario antes de seguir.')
    process.exit(0)
  }
  say(`Traídos ${c.behind} commit(s) de GitHub.`)
  c = counts()
}

if (mode === 'end' && c && c.ahead > 0) {
  const r = git('push', 'origin', BRANCH)
  if (r.ok) say(`Subidos ${c.ahead} commit(s) a GitHub.`)
  else say(`NO se pudo subir a GitHub: ${r.err.split('\n')[0]}`)
  c = counts()
}

if (mode === 'end') {
  const dirty = git('status', '--porcelain', '--untracked-files=no').out
  if (dirty) say(`Hay cambios sin commitear (no están en GitHub):\n${dirty}`)
}

if (c && (c.ahead || c.behind)) say(`Estado: ${c.ahead} por subir, ${c.behind} por bajar.`)
else if (mode === 'end') say('Todo sincronizado con GitHub (0/0).')
