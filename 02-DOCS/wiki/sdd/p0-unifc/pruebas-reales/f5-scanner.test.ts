// P0-F5 — ensayo AISLADO del escáner/archivador de carpeta (sistema de ficheros local, datos ficticios).
// NO prueba K:/SMB real (BLOCKED, ver informe). Prueba la lógica de detección y la política de archivo
// que luego deberá repetirse sobre un recurso UNC de laboratorio.
// Ejecutar: node --test 02-DOCS/wiki/sdd/p0-unifc/pruebas-reales/f5-scanner.test.ts
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
interface Rec { size: number; mtimeMs: number; sha: string }
type State = Map<string, Rec>
interface Scan {
  status: 'ok' | 'offline'
  current: State
  unstable: string[]
}
const walk = (root: string, dir = root, out: string[] = []): string[] => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(root, p, out)
    else out.push(relative(root, p).split('\\').join('/'))
  }
  return out
}
/** Escaneo: dos lecturas de tamaño separadas por `settleMs`; si cambian, el archivo es "inestable" (copia parcial) y no se archiva. */
async function scan(root: string, settleMs = 60): Promise<Scan> {
  if (!existsSync(root)) return { status: 'offline', current: new Map(), unstable: [] }
  const files = walk(root)
  const first = new Map(files.map(f => [f, statSync(join(root, f)).size]))
  await new Promise(r => setTimeout(r, settleMs))
  const current: State = new Map()
  const unstable: string[] = []
  for (const f of files) {
    const abs = join(root, f)
    let st
    try { st = statSync(abs) } catch { continue }
    if (st.size !== first.get(f)) { unstable.push(f); continue }
    current.set(f, { size: st.size, mtimeMs: st.mtimeMs, sha: sha(readFileSync(abs)) })
  }
  return { status: 'ok', current, unstable }
}
interface Changes { added: string[]; modified: string[]; deleted: string[]; renamed: [string, string][]; duplicates: string[] }
function compare(prev: State, scanned: Scan): Changes {
  const c: Changes = { added: [], modified: [], deleted: [], renamed: [], duplicates: [] }
  if (scanned.status === 'offline') return c // desconexión: JAMÁS se interpreta como borrado masivo
  const cur = scanned.current
  const gone = [...prev.keys()].filter(k => !cur.has(k) && !scanned.unstable.includes(k))
  const fresh = [...cur.keys()].filter(k => !prev.has(k))
  for (const k of fresh) {
    const from = gone.find(g => prev.get(g)!.sha === cur.get(k)!.sha)
    if (from) { c.renamed.push([from, k]); gone.splice(gone.indexOf(from), 1) }
    else if ([...prev.entries()].some(([p, r]) => cur.has(p) && r.sha === cur.get(k)!.sha)) c.duplicates.push(k)
    else c.added.push(k)
  }
  c.deleted = gone
  for (const [k, r] of cur) if (prev.has(k) && prev.get(k)!.sha !== r.sha) c.modified.push(k)
  return c
}
/** Archivo inmutable por contenido: solo se llama con bytes completos y hash verificado */
function archive(store: string, root: string, rel: string): string {
  const bytes = readFileSync(join(root, rel))
  const h = sha(bytes)
  const dest = join(store, h.slice(0, 2), h)
  if (!existsSync(dest)) { mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, bytes) }
  assert.equal(sha(readFileSync(dest)), h, 'verificación tras escribir')
  return h
}

const base = mkdtempSync(join(tmpdir(), 'unifc-p0-f5-'))
const results: Record<string, unknown> = {}
after(() => {
  writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'evidencia', 'f5-escaner-local.json'), JSON.stringify(results, null, 2) + '\n')
  rmSync(base, { recursive: true, force: true })
})
const mk = (name: string) => { const d = join(base, name); mkdirSync(d, { recursive: true }); return d }
const put = (root: string, rel: string, content: string | Buffer) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), content) }

test('detección recursiva: alta, modificación, borrado, renombre (mismo hash), copia (duplicado)', async () => {
  const root = mk('t1')
  put(root, 'Pläne/EG/A-101_RevA.pdf', 'plan-A')
  put(root, 'Pläne/OG/A-102_RevA.pdf', 'plan-B')
  put(root, 'Berichte/sub/sub2/gutachten.docx', 'doc')
  let s = await scan(root)
  const baseline = s.current
  assert.equal(baseline.size, 3)
  put(root, 'Pläne/EG/A-101_RevB.pdf', 'plan-A-v2') // alta
  writeFileSync(join(root, 'Berichte/sub/sub2/gutachten.docx'), 'doc-editado') // modificación
  rmSync(join(root, 'Pläne/OG/A-102_RevA.pdf')) // borrado
  s = await scan(root)
  let c = compare(baseline, s)
  assert.deepEqual(c.added, ['Pläne/EG/A-101_RevB.pdf'])
  assert.deepEqual(c.modified, ['Berichte/sub/sub2/gutachten.docx'])
  assert.deepEqual(c.deleted, ['Pläne/OG/A-102_RevA.pdf'])
  const b2 = s.current
  renameSync(join(root, 'Pläne/EG/A-101_RevB.pdf'), join(root, 'Pläne/EG/A-101_RevB_final.pdf'))
  c = compare(b2, await scan(root))
  assert.deepEqual(c.renamed, [['Pläne/EG/A-101_RevB.pdf', 'Pläne/EG/A-101_RevB_final.pdf']])
  assert.deepEqual([c.added.length, c.deleted.length], [0, 0], 'un renombre no crea revisión ni borra')
  const b3 = (await scan(root)).current
  copyFileSync(join(root, 'Pläne/EG/A-101_RevB_final.pdf'), join(root, 'Kopie von A-101.pdf'))
  c = compare(b3, await scan(root))
  assert.deepEqual(c.duplicates, ['Kopie von A-101.pdf'])
  results.recursiveDetection = { ok: true, handles: ['added', 'modified', 'deleted', 'renamed(sameHash)', 'duplicateCopy', 'unicode names', 'depth 3'] }
})

test('copia parcial (archivo creciendo): marcado inestable y NO archivado hasta estabilizarse', async () => {
  const root = mk('t2')
  put(root, 'gross.pdf', Buffer.alloc(1024, 1))
  const timer = setInterval(() => appendFileSync(join(root, 'gross.pdf'), Buffer.alloc(512, 2)), 15)
  const s = await scan(root, 120)
  clearInterval(timer)
  assert.deepEqual(s.unstable, ['gross.pdf'])
  assert.equal(s.current.has('gross.pdf'), false)
  const settled = await scan(root)
  assert.equal(settled.unstable.length, 0)
  assert.equal(settled.current.has('gross.pdf'), true)
  results.partialCopy = { unstableDetected: true, archivedBeforeStable: false, limit: 'heurística por tamaño: un escritor que mantiene el tamaño constante o bloquea el archivo requiere comprobación de bloqueo (handle exclusivo) en SMB real' }
})

test('desconexión: unidad no disponible => estado offline, NO "todo borrado"; reconexión reconcilia', async () => {
  const root = mk('t3')
  put(root, 'a.pdf', 'a')
  put(root, 'b.pdf', 'b')
  const baseline = (await scan(root)).current
  const hidden = root + '-desconectada'
  renameSync(root, hidden) // simula unidad ausente
  const off = await scan(root)
  assert.equal(off.status, 'offline')
  assert.deepEqual(compare(baseline, off), { added: [], modified: [], deleted: [], renamed: [], duplicates: [] })
  renameSync(hidden, root) // reconexión
  put(root, 'c.pdf', 'c')
  const c = compare(baseline, await scan(root))
  assert.deepEqual([c.added, c.deleted], [['c.pdf'], []])
  results.disconnect = { offlineIsNotMassDelete: true, reconnectReconciles: true, note: 'una unidad SMB caída puede también devolver lista vacía sin error; en real habrá que distinguir raíz inaccesible de raíz vacía (centinela .unifc-root en la raíz)' }
})

test('revisiones intermedias NO observables: dos ediciones entre escaneos => solo se archiva la última', async () => {
  const root = mk('t4')
  const store = mk('t4-store')
  put(root, 'plan.pdf', 'rev1')
  const s0 = await scan(root)
  const h1 = archive(store, root, 'plan.pdf')
  writeFileSync(join(root, 'plan.pdf'), 'rev2') // edición no observada
  writeFileSync(join(root, 'plan.pdf'), 'rev3') // última observada
  const c = compare(s0.current, await scan(root))
  assert.deepEqual(c.modified, ['plan.pdf'])
  const h3 = archive(store, root, 'plan.pdf')
  const archived = readdirSync(store).flatMap(d => readdirSync(join(store, d)))
  assert.deepEqual(archived.sort(), [h1, h3].sort())
  assert.ok(!archived.includes(sha(Buffer.from('rev2'))))
  results.unobservableRevisions = { archivedHashes: archived.length, rev2Archived: false, statement: 'se detectan diferencias presentes, no el pasado no observado' }
})

test('archivo por SHA-256: sobrevive al borrado del origen, deduplica, y misma etiqueta con bytes distintos = discrepancia', async () => {
  const root = mk('t5')
  const store = mk('t5-store')
  put(root, 'A-101_RevA.pdf', 'contenido-X')
  put(root, 'copia/A-101_RevA.pdf', 'contenido-X')
  const h = archive(store, root, 'A-101_RevA.pdf')
  assert.equal(archive(store, root, 'copia/A-101_RevA.pdf'), h)
  assert.equal(readdirSync(store).flatMap(d => readdirSync(join(store, d))).length, 1, 'deduplicado por bytes')
  rmSync(root, { recursive: true, force: true })
  assert.equal(readFileSync(join(store, h.slice(0, 2), h), 'utf8'), 'contenido-X', 'recuperable tras borrar el origen')
  const r2 = mk('t5b')
  put(r2, 'A-101_RevA.pdf', 'contenido-Y')
  const h2 = archive(store, r2, 'A-101_RevA.pdf')
  assert.notEqual(h2, h, 'misma etiqueta, otro contenido: dos blobs; la discrepancia la decide una persona')
  results.contentArchive = { dedup: true, survivesSourceDeletion: true, sameLabelDifferentBytes: 'discrepancia pendiente, no sobrescritura' }
})

test('Windows: renombre solo de mayúsculas y rutas largas', async () => {
  const root = mk('t6')
  put(root, 'Plan.pdf', 'p')
  const s0 = (await scan(root)).current
  renameSync(join(root, 'Plan.pdf'), join(root, 'plan.pdf'))
  const c = compare(s0, await scan(root))
  const longRel = Array.from({ length: 12 }, (_, i) => 'ordner-mit-langem-namen-' + i).join('/') + '/datei.pdf'
  let longOk: boolean | string
  try { put(root, longRel, 'l'); longOk = (await scan(root)).current.has(longRel) } catch (e) { longOk = 'ERROR ' + (e as Error).message.slice(0, 80) }
  results.windowsQuirks = { caseOnlyRename: { renamed: c.renamed, added: c.added, deleted: c.deleted }, longPath: { chars: join(root, longRel).length, ok: longOk } }
  assert.ok(true)
})
