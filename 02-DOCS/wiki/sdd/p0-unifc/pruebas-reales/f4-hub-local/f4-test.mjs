// P0-F4 — pruebas contra el Hub LOCAL (wrangler dev --local, puerto 8799). Salida JSON por stdout; exit 1 si algo falla.
// Uso: (en f4-hub-local) npx wrangler dev --local --port 8799 --persist-to .wrangler-state   y luego   node f4-test.mjs [fase]
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const BASE = process.env.HUB ?? 'http://127.0.0.1:8799'
const AUTH = { authorization: 'Bearer p0-lab-token' }
const project = 'proj-' + (process.argv[3] ?? Date.now().toString(36))
const P = path => `${BASE}/p/${project}${path}`
const post = (cmd, headers = AUTH) => fetch(P('/submit'), { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(cmd) }).then(async r => (r.status === 401 ? { status: 'http401' } : r.json()))
let n = 0
const RUN = Math.random().toString(36).slice(2, 8)
const cmd = (over = {}) => ({ commandId: `c-${project}-${RUN}-${++n}`, actorId: 'ana', expectedVersion: 0, entityId: 'inst-1', field: 'volumen', value: 10, ...over })
const out = { project, checks: {} }
const check = async (name, fn) => {
  try {
    out.checks[name] = { pass: true, detail: await fn() }
  } catch (e) {
    out.checks[name] = { pass: false, error: String(e.message).slice(0, 300) }
  }
}

const phase = process.argv[2] ?? 'all'

if (phase === 'all' || phase === 'a') {
  await check('dos escritores / misma propiedad (20 comandos paralelos, misma versión esperada)', async () => {
    const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => post(cmd({ field: 'caudal', value: i, actorId: 'u' + i }))))
    const acc = rs.filter(r => r.status === 'accepted')
    const con = rs.filter(r => r.status === 'conflict')
    assert.equal(acc.length, 1)
    assert.equal(con.length, 19)
    return { accepted: acc.length, conflicts: con.length, conflictCarriesCurrentVersion: con[0].currentVersion }
  })
  await check('propiedades independientes: ambas aceptadas', async () => {
    const [a, b] = await Promise.all([post(cmd({ field: 'p1', value: 1 })), post(cmd({ field: 'p2', value: 2 }))])
    assert.deepEqual([a.status, b.status], ['accepted', 'accepted'])
    return [a.seq, b.seq]
  })
  await check('versión obsoleta rechazada con conflicto', async () => {
    const ok = await post(cmd({ field: 'ver', expectedVersion: 0 }))
    const stale = await post(cmd({ field: 'ver', expectedVersion: 0 }))
    assert.equal(ok.status, 'accepted')
    assert.equal(stale.status, 'conflict')
    return stale
  })
  await check('reintento idempotente: misma respuesta, sin segundo evento', async () => {
    const c = cmd({ field: 'idem' })
    const r1 = await post(c)
    const r2 = await post(c)
    assert.equal(r2.replayed, true)
    assert.equal(r2.seq, r1.seq)
    const events = await (await fetch(P('/events'), { headers: AUTH })).json()
    assert.equal(events.filter(e => e.command_id === c.commandId).length, 1)
    return { seq: r1.seq }
  })
  await check('commandId reutilizado con otro contenido: rechazado', async () => {
    const c = cmd({ field: 'reuse' })
    await post(c)
    const r = await post({ ...c, value: 999 })
    assert.equal(r.status, 'rejected')
    return r.reason
  })
  await check('autorización: sin token => 401', async () => {
    const r = await post(cmd(), {})
    assert.equal(r.status, 'http401')
    return r
  })
  await check('blob: comando con blob no subido => rechazado; hash incorrecto => 422; subida correcta => commit aceptado', async () => {
    const bytes = Buffer.from('PDF-ficticio-' + Date.now())
    const sha = createHash('sha256').update(bytes).digest('hex')
    const before = await post(cmd({ field: 'doc', blobSha256: sha }))
    assert.equal(before.status, 'rejected')
    const bad = await fetch(`${BASE}/blob/${sha}`, { method: 'PUT', headers: AUTH, body: Buffer.from('otro contenido') })
    assert.equal(bad.status, 422)
    const good = await fetch(`${BASE}/blob/${sha}`, { method: 'PUT', headers: AUTH, body: bytes })
    assert.equal(good.status, 201)
    const after = await post(cmd({ field: 'doc2', blobSha256: sha }))
    assert.equal(after.status, 'accepted')
    return { rejectedBeforeUpload: before.reason, hashMismatchHttp: bad.status, acceptedAfterUpload: after.seq }
  })
  await check('fallo entre blob y BD: blob huérfano subido sin comando => ningún evento lo referencia (necesita GC)', async () => {
    const bytes = Buffer.from('huerfano-' + Date.now())
    const sha = createHash('sha256').update(bytes).digest('hex')
    assert.equal((await fetch(`${BASE}/blob/${sha}`, { method: 'PUT', headers: AUTH, body: bytes })).status, 201)
    const events = await (await fetch(P('/events'), { headers: AUTH })).json()
    assert.equal(events.some(e => e.blob === sha), false)
    return { orphanSha: sha.slice(0, 12), referencedByEvent: false, consequence: 'el blob existe sin evento: el estado oficial no cambia; limpieza periódica obligatoria' }
  })
  await check('WebSocket: eventos en vivo; desconexión; replay desde la última seq sin huecos ni duplicados', async () => {
    const wsUrl = BASE.replace('http', 'ws') + `/p/${project}/ws`
    const seen = []
    const open = () =>
      new Promise((res, rej) => {
        const ws = new WebSocket(wsUrl)
        ws.onopen = () => res(ws)
        ws.onerror = () => rej(new Error('ws error'))
        ws.onmessage = m => seen.push(JSON.parse(m.data))
      })
    const ws1 = await open()
    const a = await post(cmd({ field: 'ws1', value: 1 }))
    await new Promise(r => setTimeout(r, 300))
    const lastSeen = Math.max(...seen.filter(m => m.type === 'event').map(m => m.seq))
    assert.equal(lastSeen, a.seq)
    ws1.close() // el cliente se cae
    const missed = [await post(cmd({ field: 'ws2', value: 2 })), await post(cmd({ field: 'ws3', value: 3 }))]
    seen.length = 0
    const ws2 = await open()
    ws2.send(JSON.stringify({ type: 'replay', since: lastSeen }))
    await new Promise(r => setTimeout(r, 400))
    ws2.close()
    const replayed = seen.filter(m => m.replay).map(m => m.seq)
    assert.deepEqual(replayed, missed.map(m => m.seq))
    assert.ok(seen.some(m => m.type === 'replay-done'))
    return { lastSeenBeforeDrop: lastSeen, replayed }
  })
  await check('exportación completa del proyecto (todos los eventos)', async () => {
    const e = await (await fetch(P('/export'), { headers: AUTH })).json()
    assert.ok(e.events.length >= 8)
    const seqs = e.events.map(x => x.seq)
    assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b))
    assert.equal(new Set(seqs).size, seqs.length)
    return { events: e.events.length, firstSeq: seqs[0], lastSeq: seqs.at(-1), contiguous: seqs.every((s, i) => i === 0 || s === seqs[i - 1] + 1) }
  })
  await check('latencia local de 200 comandos secuenciales (NO representativa de producción)', async () => {
    const t0 = performance.now()
    for (let i = 0; i < 200; i++) await post(cmd({ field: 'lat' + i, value: i }))
    const ms = performance.now() - t0
    return { totalMs: Math.round(ms), perCommandMs: +(ms / 200).toFixed(2) }
  })
}

if (phase === 'persist-write') {
  const r = await post(cmd({ field: 'persist', value: 'antes-del-reinicio' }))
  out.checks.persistWrite = { pass: r.status === 'accepted', detail: r }
}
if (phase === 'persist-read') {
  const ev = await (await fetch(P('/events'), { headers: AUTH })).json()
  out.checks.persistRead = { pass: ev.some(e => e.field === 'persist'), detail: { events: ev.length } }
  const r2 = await post(cmd({ field: 'persist', expectedVersion: 0, value: 'x' }))
  out.checks.versionSurvivesRestart = { pass: r2.status === 'conflict', detail: r2 }
}

console.log(JSON.stringify(out, null, 2))
process.exit(Object.values(out.checks).every(c => c.pass) ? 0 : 1)
