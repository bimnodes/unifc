import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { IfcFileHandle } from './fileAccess.ts'
import { createSaveCoordinator, type SaveCoordinator, type WriteResult } from './saveCoordinator.ts'

// P1-04f-1b — the coordinator against a fake file system that can delay, break or hang each stage of a write: S24-S26 (the single save in flight, sessions, selectors),
// S33 (sessions against the same destination, one outcome of the first write at a time), S33b (same size and date, with its NEGATIVE control), S34-S36 (where a write
// failed), S37 (the barrier and the leave warning), S39 (identity of destinations) and S40 («save as» onto a protected destination).
// Nothing here claims the content of a file was verified: «confirmed» is only a close() that resolved.

interface Rec {
  bytes: Uint8Array
  lastModified: number
}
type Stage = 'ok' | 'fail' | 'defer' | 'hang' | 'failAfterCommit'
interface Hooks {
  create: 'ok' | 'fail'
  write: 'ok' | 'fail'
  close: Stage
  keepStat: boolean
}

class Gate {
  promise: Promise<void>
  open!: () => void
  reject!: (error: Error) => void
  constructor() {
    this.promise = new Promise<void>((resolve, reject) => {
      this.open = resolve
      this.reject = reject
    })
  }
}

class FakeFs {
  files = new Map<string, Rec>()
  hooks = new Map<string, Hooks>()
  gates = new Map<string, Gate>()
  log: string[] = []
  aborts = 0
  openCloses = 0
  maxCloses = 0
  openById = new Map<string, number>()
  maxById = new Map<string, number>()
  clock = 1000
  put(id: string, text: string) {
    this.files.set(id, { bytes: new TextEncoder().encode(text), lastModified: (this.clock += 10) })
  }
  text(id: string) {
    return new TextDecoder().decode(this.files.get(id)?.bytes ?? new Uint8Array())
  }
  hook(id: string, patch: Partial<Hooks>) {
    this.hooks.set(id, { create: 'ok', write: 'ok', close: 'ok', keepStat: false, ...(this.hooks.get(id) ?? {}), ...patch })
  }
  gate(id: string) {
    const gate = new Gate()
    this.gates.set(id, gate)
    return gate
  }
  // Several handle objects can stand for one file (the browser gives a new object each time). `withSame: false`: a browser with no isSameEntry.
  handle(id: string, options: { name?: string; withSame?: boolean } = {}): IfcFileHandle {
    return makeHandle(this, id, options)
  }
}

function makeHandle(fs: FakeFs, id: string, options: { name?: string; withSame?: boolean }): IfcFileHandle {
  {
    const handle: IfcFileHandle & { __id: string } = {
      __id: id,
      name: options.name ?? id,
      getFile: async () => {
        const rec = fs.files.get(id)
        return new File([rec ? new Uint8Array(rec.bytes) : new Uint8Array()], handle.name, { lastModified: rec?.lastModified ?? 0 })
      },
      createWritable: async () => {
        const h = { create: 'ok', write: 'ok', close: 'ok', keepStat: false, ...(fs.hooks.get(id) ?? {}) } as Hooks
        // Every failure or delay hook applies to ONE write (the next one), like a single bad moment; keepStat stays
        if (fs.hooks.has(id)) fs.hooks.set(id, { create: 'ok', write: 'ok', close: 'ok', keepStat: h.keepStat })
        fs.log.push(`create ${id}`)
        if (h.create === 'fail') throw new Error('cannot open')
        const chunks: Uint8Array[] = []
        return {
          write: async (data: BlobPart) => {
            if (h.write === 'fail') throw new Error('disk full')
            chunks.push(data as Uint8Array)
          },
          abort: async () => {
            fs.aborts++
            fs.log.push(`abort ${id}`)
          },
          close: async () => {
            fs.log.push(`close-start ${id}`)
            fs.openCloses++
            fs.maxCloses = Math.max(fs.maxCloses, fs.openCloses)
            fs.openById.set(id, (fs.openById.get(id) ?? 0) + 1)
            fs.maxById.set(id, Math.max(fs.maxById.get(id) ?? 0, fs.openById.get(id)!))
            try {
              const commit = () => {
                const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
                const bytes = new Uint8Array(total)
                let at = 0
                for (const chunk of chunks) {
                  bytes.set(chunk, at)
                  at += chunk.length
                }
                const previous = fs.files.get(id)
                fs.files.set(id, { bytes, lastModified: h.keepStat && previous ? previous.lastModified : (fs.clock += 10) })
                fs.log.push(`committed ${id}`)
              }
              if (h.close === 'hang') await new Promise(() => {})
              if (h.close === 'defer') await fs.gates.get(id)?.promise
              if (h.close === 'fail') throw new Error('close failed')
              if (h.close === 'failAfterCommit') {
                commit()
                throw new Error('close failed after the content was published')
              }
              commit()
            } finally {
              fs.openCloses--
              fs.openById.set(id, fs.openById.get(id)! - 1)
            }
          },
        }
      },
    }
    if (options.withSame !== false) handle.isSameEntry = async other => (other as unknown as { __id?: string }).__id === id
    return handle
  }
}

const bytes = (text: string) => new TextEncoder().encode(text)
const ORIG = 'orig-data'
// One save as the interface does it: begin, write, end
async function save(c: SaveCoordinator, handle: IfcFileHandle, text: string): Promise<WriteResult> {
  const op = c.begin()!
  try {
    return await c.write(op, handle, bytes(text))
  } finally {
    c.end(op)
  }
}
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 5))

// The session reads the file: its base
async function read(c: SaveCoordinator, fs: FakeFs, sessionId: number, id: string) {
  const handle = fs.handle(id)
  c.recordBase(sessionId, handle, await handle.getFile())
  return handle
}

test('P2 · un solo guardado en vuelo por sesión, contado desde la pulsación; terminar o cambiar de sesión lo libera', () => {
  const c = createSaveCoordinator()
  assert.equal(c.begin(), null, 'no active session: no operation')
  c.activate(1, 'P')
  const op = c.begin()
  assert.ok(op)
  assert.equal(c.begin(), null, 'a second click with the selector open is ignored')
  c.end(op)
  assert.ok(c.begin(), 'after the save ended a new one can start')
  c.activate(2, 'P')
  assert.ok(c.begin(), 'another session has its own')
})

test('S24/S38 · una operación de una sesión abandonada, o de otro proyecto, ya no es la actual: su escritura no empieza', async () => {
  for (const change of ['session', 'project', 'deactivate', 'cancel'] as const) {
    const fs = new FakeFs()
    fs.put('F', ORIG)
    const c = createSaveCoordinator()
    const handle = await read(c, fs, 1, 'F')
    c.activate(1, 'P')
    const op = c.begin()!
    if (change === 'session') c.activate(2, 'P')
    if (change === 'project') c.activate(1, 'OTHER')
    if (change === 'deactivate') c.deactivate(1)
    if (change === 'cancel') c.cancel(op)
    assert.equal(c.isCurrent(op), false, change)
    const result = await c.write(op, handle, bytes('late'))
    assert.deepEqual([result.status, result.current], ['cancelled', false], change)
    assert.equal(fs.log.length, 0, `${change}: not even createWritable was called`)
    assert.equal(fs.text('F'), ORIG)
  }
})

test('S37 · la barrera: dos escrituras al MISMO destino nunca tienen dos close() a la vez y se ordenan; destinos distintos sí corren a la vez', async () => {
  const fs = new FakeFs()
  fs.put('F', ORIG)
  fs.put('G', 'g0')
  const c = createSaveCoordinator()
  const a = await read(c, fs, 1, 'F')
  fs.hook('F', { close: 'defer' })
  const gate = fs.gate('F')
  c.activate(1, 'P')
  const writeA = c.write(c.begin()!, a, bytes('A'))
  await tick()
  assert.equal(c.isWriting(), true)
  // Another session writes ANOTHER destination (proven different) while A's close is pending: it is not held back
  c.activate(2, 'P')
  const g = await read(c, fs, 2, 'G')
  assert.equal((await save(c, g, 'G')).status, 'confirmed')
  assert.equal(fs.maxCloses, 2, 'two different destinations were closing at the same time')
  // The same session then reads F WHILE it is being written and tries to write it: it waits
  const b = await read(c, fs, 2, 'F')
  const opB = c.begin()!
  const writeB = c.write(opB, b, bytes('B'))
  await tick()
  assert.equal(c.isWaiting(2), true, 'B waits on the barrier')
  assert.equal(fs.maxById.get('F'), 1, 'never two close() at once on the same destination')
  gate.open()
  assert.equal((await writeA).status, 'confirmed')
  const resultB = await writeB
  assert.deepEqual([resultB.status, (resultB as { reason?: string }).reason], ['blocked', 'stale'], "B read during A's write: its base is not valid even if the metadata ended up equal")
  assert.equal(fs.text('F'), 'A', 'nothing of B was written')
  assert.equal(fs.maxById.get('F'), 1)
  await c.whenIdle()
  assert.equal(c.isWriting(), false)
})

test('S37 · el aviso de salida está activo mientras hay una escritura en vuelo y se quita al terminar', async () => {
  const listeners = new Map<string, Set<unknown>>()
  const g = globalThis as unknown as { window?: unknown }
  const had = g.window
  g.window = {
    addEventListener: (name: string, fn: unknown) => (listeners.get(name) ?? listeners.set(name, new Set()).get(name)!).add(fn),
    removeEventListener: (name: string, fn: unknown) => listeners.get(name)?.delete(fn),
  }
  try {
    const fs = new FakeFs()
    fs.put('F', ORIG)
    const c = createSaveCoordinator()
    const h = await read(c, fs, 1, 'F')
    fs.hook('F', { close: 'defer' })
    const gate = fs.gate('F')
    c.activate(1, 'P')
    const write = save(c, h, 'A')
    await tick()
    assert.equal(listeners.get('beforeunload')?.size, 1, 'on while writing, with nothing unsaved')
    gate.open()
    await write
    assert.equal(listeners.get('beforeunload')?.size ?? 0, 0, 'off when nothing is being written')
  } finally {
    g.window = had
  }
})

// ---- S33: A's write in one session, B in the next, the same file ------------------------------------------------------------------------------------------------

type AOutcome = 'confirmed' | 'failed-create' | 'failed-write' | 'unknown-published' | 'unknown-unpublished' | 'never'

async function scenario(outcome: AOutcome, bReads: 'before' | 'during' | 'after', options: { keepStat?: boolean; witness?: boolean } = {}) {
  const fs = new FakeFs()
  fs.put('F', ORIG)
  const c = createSaveCoordinator({ generationWitness: options.witness })
  const a = await read(c, fs, 1, 'F')
  const bBefore = bReads === 'before' ? await read(c, fs, 2, 'F') : null
  fs.hook('F', { keepStat: options.keepStat ?? false, create: outcome === 'failed-create' ? 'fail' : 'ok', write: outcome === 'failed-write' ? 'fail' : 'ok', close: outcome === 'confirmed' ? 'defer' : outcome === 'unknown-published' ? 'failAfterCommit' : outcome === 'unknown-unpublished' ? 'fail' : outcome === 'never' ? 'hang' : 'ok' })
  const gate = outcome === 'confirmed' ? fs.gate('F') : null
  c.activate(1, 'P')
  const opA = c.begin()!
  const writeA = c.write(opA, a, bytes('A-content'))
  await tick()
  // Session B is mounted while A's write may still be running
  c.activate(2, 'P')
  const b = bBefore ?? (bReads === 'during' ? await read(c, fs, 2, 'F') : null)
  let resultA: WriteResult | null = null
  if (outcome !== 'never') {
    gate?.open()
    resultA = await writeA
  }
  // 'after': B reads the file once A is over (a fresh reopen)
  const bHandle = b ?? (await read(c, fs, 2, 'F'))
  const opB = c.begin()!
  const writeB = c.write(opB, bHandle, bytes('B-content'))
  await tick()
  return { fs, c, opB, writeA, writeB, resultA }
}

test('S33 (a) A publicó: B, que leyó antes o durante, queda bloqueado y el archivo es el de A; si B lee después (reapertura fresca) escribe', async () => {
  for (const bReads of ['before', 'during'] as const) {
    const { fs, writeB } = await scenario('confirmed', bReads)
    const result = await writeB
    assert.deepEqual([result.status, (result as { reason?: string }).reason], ['blocked', 'stale'], bReads)
    assert.equal(fs.text('F'), 'A-content', `${bReads}: A's changes are kept and B did not overwrite`)
  }
  const fresh = await scenario('confirmed', 'after')
  assert.equal((await fresh.writeB).status, 'confirmed')
  assert.equal(fresh.fs.text('F'), 'B-content')
})

test('S33 (b) A no publicó: createWritable rechazado no sube g (B puede escribir); write rechazado sí (B bloqueado hasta reabrir); no se exige ningún cambio de A', async () => {
  const create = await scenario('failed-create', 'before')
  assert.equal(create.resultA?.status, 'failed')
  assert.equal((await create.writeB).status, 'confirmed', 'nothing was opened: the file is as B read it')
  assert.equal(create.fs.text('F'), 'B-content')

  const write = await scenario('failed-write', 'before')
  assert.equal(write.resultA?.status, 'failed')
  assert.equal(write.fs.aborts, 1, 'the writer was aborted when write() failed')
  const blocked = await write.writeB
  assert.deepEqual([blocked.status, (blocked as { reason?: string }).reason], ['blocked', 'stale'])
  assert.equal(write.fs.text('F'), ORIG, 'the file is the original: no A changes are expected or invented')
  const reread = await scenario('failed-write', 'after')
  assert.equal((await reread.writeB).status, 'confirmed', 'a fresh read after the failed write is a valid base')
})

test('S33 (c) resultado desconocido de A: en las dos variantes (publicó / no publicó) B queda bloqueado AUNQUE tamaño y fecha coincidan; solo una reapertura fresca lo desbloquea', async () => {
  for (const outcome of ['unknown-published', 'unknown-unpublished'] as const) {
    const run = await scenario(outcome, 'before', { keepStat: true })
    assert.equal(run.resultA?.status, 'unknown', outcome)
    const blocked = await run.writeB
    assert.deepEqual([blocked.status, (blocked as { reason?: string }).reason], ['blocked', 'uncertain'], `${outcome}: not inferred from matching metadata`)
    assert.equal(run.fs.text('F'), outcome === 'unknown-published' ? 'A-content' : ORIG, `${outcome}: the file is whatever it is; nobody overwrote it`)
    const fresh = await scenario(outcome, 'after', { keepStat: true })
    assert.equal((await fresh.writeB).status, 'confirmed', `${outcome}: a fresh read after the write ended is evidence of what is on disk`)
  }
})

test('S33 (d) A no termina: el destino sigue bloqueado para B (espera), el archivo es el original, B puede cancelar la espera y no escribe', async () => {
  const { fs, c, opB, writeB } = await scenario('never', 'before')
  assert.equal(c.isWaiting(2), true)
  assert.equal(c.isWriting(), true)
  c.cancel(opB)
  // The cancelled operation stops waiting only when the barrier lets it go; it must never write. Release nothing: check it did not touch the file.
  assert.equal(fs.text('F'), ORIG)
  assert.equal(fs.log.filter(line => line.startsWith('create')).length, 1, 'only A opened a writer')
  void writeB
})

test('S33b · mismos tamaño y fecha: A cambia los bytes y conserva tamaño y fecha; B (base anterior) NO debe sobrescribir; CONTROL NEGATIVO: sin testigo de generación sí sobrescribiría', async () => {
  const protectedRun = await scenario('confirmed', 'before', { keepStat: true })
  // The file keeps exactly the size and date B read...
  const before = await protectedRun.fs.handle('F').getFile()
  assert.equal(protectedRun.fs.files.get('F')!.lastModified, before.lastModified)
  const result = await protectedRun.writeB
  assert.deepEqual([result.status, (result as { reason?: string }).reason], ['blocked', 'stale'])
  assert.equal(protectedRun.fs.text('F'), 'A-content')

  // ...so metadata alone cannot tell: with the generation witness OFF the same scenario overwrites A's bytes (the protection failure the witness exists to prevent)
  const unprotected = await scenario('confirmed', 'before', { keepStat: true, witness: false })
  const wrong = await unprotected.writeB
  assert.equal(wrong.status, 'confirmed', 'negative control: without the generation witness B is let through')
  assert.equal(unprotected.fs.text('F'), 'B-content', 'negative control: A\'s changes were overwritten from an obsolete base')
})

test('S33 · una modificación EXTERNA que conserva tamaño y fecha no se detecta (limitación declarada); una que cambia la fecha sí', async () => {
  const fs = new FakeFs()
  fs.put('F', ORIG)
  const c = createSaveCoordinator()
  const h = await read(c, fs, 1, 'F')
  c.activate(1, 'P')
  // External writer keeps size and date: nothing known to this tab happened, only size and date exist
  fs.files.set('F', { bytes: bytes('X'.repeat(ORIG.length)), lastModified: fs.files.get('F')!.lastModified })
  assert.equal((await save(c, h, 'mine')).status, 'confirmed', 'declared limit: not detectable from here and there is no atomic compare-and-write')
  fs.put('G', 'g0')
  const g = await read(c, fs, 1, 'G')
  fs.files.set('G', { bytes: bytes('g1'), lastModified: fs.files.get('G')!.lastModified + 1 })
  const result = await save(c, g, 'mine')
  assert.deepEqual([result.status, (result as { reason?: string }).reason], ['blocked', 'stale'])
})

// ---- S34-S36: where a write failed -------------------------------------------------------------------------------------------------------------------------

test('S34 · fallo antes de close(): createWritable() rechazado (sin escritor, g no sube) y write() rechazado (se aborta el escritor, g sube); el reintento de la propia sesión se permite solo si la medida lo confirma', async () => {
  const fs = new FakeFs()
  fs.put('F', ORIG)
  const c = createSaveCoordinator()
  const h = await read(c, fs, 1, 'F')
  c.activate(1, 'P')
  fs.hook('F', { create: 'fail' })
  const first = await save(c, h, 'A')
  assert.deepEqual([first.status, (first as { stage?: string }).stage], ['failed', 'create'])
  assert.equal(c.inspect().entries[0].g, 0, 'no writer existed: g does not go up')
  fs.hook('F', { create: 'ok', write: 'fail' })
  const second = await save(c, h, 'A')
  assert.deepEqual([second.status, (second as { stage?: string }).stage], ['failed', 'write'])
  assert.equal(fs.aborts, 1, 'the writer was aborted')
  assert.equal(c.inspect().entries[0].g, 1)
  assert.equal(fs.text('F'), ORIG)
  fs.hook('F', { write: 'ok' })
  assert.equal((await save(c, h, 'retry')).status, 'confirmed', 'the same session retries: the file still has the size and date it read')
  assert.equal(fs.text('F'), 'retry')
})

test('S35 · fallo durante close(): resultado desconocido en las dos variantes (publicó / no publicó); la sesión que escribió también queda bloqueada hasta releer; abort no se llama tras close()', async () => {
  for (const close of ['fail', 'failAfterCommit'] as const) {
    const fs = new FakeFs()
    fs.put('F', ORIG)
    const c = createSaveCoordinator()
    const h = await read(c, fs, 1, 'F')
    c.activate(1, 'P')
    fs.hook('F', { close, keepStat: true })
    const result = await save(c, h, 'A')
    assert.deepEqual([result.status, (result as { stage?: string }).stage], ['unknown', 'close'], close)
    assert.equal(fs.aborts, 0, 'abort is never called once close() started')
    assert.equal(c.inspect().entries[0].state, 'incierto')
    fs.hook('F', { close: 'ok' })
    const again = await save(c, h, 'again')
    assert.deepEqual([again.status, (again as { reason?: string }).reason], ['blocked', 'uncertain'], `${close}: the writer's own base is not trusted either`)
    // A fresh read of the file (a reopen) after the write ended is a valid base
    c.recordBase(1, fs.handle('F'), await fs.handle('F').getFile())
    assert.equal((await save(c, h, 'after reread')).status, 'confirmed', close)
    assert.equal(c.inspect().entries[0].state, 'idle')
  }
})

test('S36 · una escritura confirmada renueva la base de la propia sesión: el guardado siguiente no se bloquea y el resultado dice «confirmed» (la relectura o reapertura posteriores son otra fase)', async () => {
  const fs = new FakeFs()
  fs.put('F', ORIG)
  const c = createSaveCoordinator()
  const h = await read(c, fs, 1, 'F')
  c.activate(1, 'P')
  for (const text of ['one', 'two', 'three']) assert.equal((await save(c, h, text)).status, 'confirmed')
  assert.equal(fs.text('F'), 'three')
  assert.equal(c.inspect().entries[0].g, 3)
})

// ---- S39 / S40: identity of destinations and «save as» -------------------------------------------------------------------------------------------------------

test('S39 · identidad: el nombre no decide (mismo nombre, archivos distintos se escriben a la vez); sin isSameEntry se trata como el MISMO destino; objetos distintos del mismo archivo son el mismo', async () => {
  const fs = new FakeFs()
  fs.put('dir1/model.ifc', 'a')
  fs.put('dir2/model.ifc', 'b')
  const c = createSaveCoordinator()
  const first = fs.handle('dir1/model.ifc', { name: 'model.ifc' })
  const second = fs.handle('dir2/model.ifc', { name: 'model.ifc' })
  fs.hook('dir1/model.ifc', { close: 'defer' })
  const gate = fs.gate('dir1/model.ifc')
  c.activate(1, 'P')
  const w1 = save(c, first, '1')
  await tick()
  c.activate(2, 'P')
  assert.equal((await save(c, second, '2')).status, 'confirmed', 'same name, proven different: no waiting')
  gate.open()
  await w1
  // The same file through another handle object is the same destination
  const again = fs.handle('dir1/model.ifc', { name: 'model.ifc' })
  c.activate(3, 'P')
  assert.deepEqual([(await save(c, again, '3')).status], ['blocked'], 'this tab already wrote it and this session holds no base of it')

  // A browser without isSameEntry: identity cannot be told, so a write to another file waits behind one in flight (conservative)
  const fs2 = new FakeFs()
  fs2.put('x', 'x')
  fs2.put('y', 'y')
  const c2 = createSaveCoordinator()
  const hx = fs2.handle('x', { withSame: false })
  const hy = fs2.handle('y', { withSame: false })
  fs2.hook('x', { close: 'defer' })
  const gate2 = fs2.gate('x')
  c2.activate(1, 'P')
  const wx = save(c2, hx, 'x1')
  await tick()
  c2.activate(2, 'P')
  const wy = save(c2, hy, 'y1')
  await tick()
  assert.equal(c2.isWaiting(2), true, 'treated as the same destination')
  assert.equal(fs2.text('y'), 'y')
  gate2.open()
  await wx
  assert.equal((await wy).status, 'blocked', 'and, being «the same», it has no valid base of it')
})

test('S40 · «Guardar como» no elude la protección: base propia válida escribe; base obsoleta, destino incierto o archivo que la pestaña ya escribió (sin base válida) se bloquean; un archivo desconocido o nuevo se escribe; en vuelo espera', async () => {
  // (i) own base: valid writes, obsolete blocks
  let fs = new FakeFs()
  fs.put('F', ORIG)
  let c = createSaveCoordinator()
  let h = await read(c, fs, 1, 'F')
  c.activate(1, 'P')
  assert.equal((await save(c, fs.handle('F'), 'mine')).status, 'confirmed', 'save as onto the file the session read: a valid base')
  fs.files.set('F', { bytes: bytes('changed by someone'), lastModified: 9999 })
  assert.equal((await save(c, h, 'mine 2')).status, 'blocked', 'the file changed since this session last read or wrote it')

  // (ii) a new project (no base) picks a file another session of this tab just wrote: blocked, no confirmation hides the loss
  fs = new FakeFs()
  fs.put('F', ORIG)
  c = createSaveCoordinator()
  h = await read(c, fs, 1, 'F')
  c.activate(1, 'P')
  await save(c, h, 'session 1')
  c.activate(2, 'P')
  const asNewProject = await save(c, fs.handle('F'), 'unrelated')
  assert.deepEqual([asNewProject.status, (asNewProject as { reason?: string }).reason], ['blocked', 'known'])
  assert.equal(fs.text('F'), 'session 1')

  // (iii) the destination is uncertain
  fs = new FakeFs()
  fs.put('F', ORIG)
  c = createSaveCoordinator()
  h = await read(c, fs, 1, 'F')
  fs.hook('F', { close: 'fail' })
  c.activate(1, 'P')
  await save(c, h, 'A')
  c.activate(2, 'P')
  const uncertain = await save(c, fs.handle('F'), 'B')
  assert.deepEqual([uncertain.status, (uncertain as { reason?: string }).reason], ['blocked', 'uncertain'])

  // (iv) a file the tab does not know, or a new one: the person's explicit choice (the browser asks to confirm the replacement)
  fs = new FakeFs()
  fs.put('known-nowhere', 'old')
  c = createSaveCoordinator()
  c.activate(1, 'P')
  assert.equal((await save(c, fs.handle('known-nowhere'), 'new')).status, 'confirmed')
  assert.equal(fs.text('known-nowhere'), 'new')

  // (v) in flight: it waits and then evaluates again
  fs = new FakeFs()
  fs.put('F', ORIG)
  c = createSaveCoordinator()
  h = await read(c, fs, 1, 'F')
  fs.hook('F', { close: 'defer' })
  const gate = fs.gate('F')
  c.activate(1, 'P')
  const inFlight = save(c, h, 'A')
  await tick()
  c.activate(2, 'P')
  const waiting = save(c, fs.handle('F'), 'B')
  await tick()
  assert.equal(c.isWaiting(2), true)
  gate.open()
  await inFlight
  assert.equal((await waiting).status, 'blocked', 'after waiting it is a destination this tab wrote and session 2 holds no base of')
  assert.equal(fs.text('F'), 'A')
})

test('metadatos inestables: un manejador cuya fecha cambia en cada lectura no da evidencia (solo protege la generación); uno estable sí', async () => {
  const fs = new FakeFs()
  fs.put('F', ORIG)
  const c = createSaveCoordinator()
  const real = fs.handle('F')
  let reads = 0
  // A non-conforming handle: a fresh modification date on every read
  const flaky: IfcFileHandle = { ...real, getFile: async () => new File([new Uint8Array(real.name.length)], 'F', { lastModified: 5000 + ++reads }) }
  c.recordBase(1, flaky, await flaky.getFile())
  // Session 2 read the file too, before anything was written
  c.recordBase(2, real, await real.getFile())
  c.activate(1, 'P')
  assert.equal((await save(c, flaky, 'first')).status, 'confirmed', 'no evidence from the date: not blocked by it')
  assert.equal((await save(c, flaky, 'second')).status, 'confirmed', 'the same session keeps saving in place')
  // The generation witness still protects against writes this tab knows about
  c.activate(2, 'P')
  const other = await save(c, real, 'third')
  assert.deepEqual([other.status, (other as { reason?: string }).reason], ['blocked', 'stale'])
})

test('metadatos: un tamaño distinto y estable con fecha inestable NO permite sobrescribir una base obsoleta (el tamaño no depende de la fecha)', async () => {
  const fs = new FakeFs()
  fs.put('F', ORIG)
  const c = createSaveCoordinator()
  const real = fs.handle('F')
  let reads = 0
  // Non-conforming date (new on every read) but a size that is stable and DIFFERENT from what the session read
  const changed = new Uint8Array(ORIG.length + 7)
  const flaky: IfcFileHandle = { ...real, getFile: async () => new File([changed], 'F', { lastModified: 7000 + ++reads }) }
  c.recordBase(1, flaky, { size: ORIG.length, lastModified: 1010 })
  c.activate(1, 'P')
  const result = await save(c, flaky, 'mine')
  assert.deepEqual([result.status, (result as { reason?: string }).reason], ['blocked', 'stale'], 'size changed twice in a row: someone else wrote it')
  assert.equal(fs.text('F'), ORIG, 'nothing was written')
  assert.equal(fs.log.filter(entry => entry.startsWith('create')).length, 0)
})

test('metadatos: la segunda lectura que falla o que cambia de tamaño tampoco es evidencia a favor de escribir', async () => {
  for (const second of ['rejects', 'size-moves'] as const) {
    const fs = new FakeFs()
    fs.put('F', ORIG)
    const c = createSaveCoordinator()
    const real = fs.handle('F')
    let reads = 0
    const handle: IfcFileHandle = {
      ...real,
      getFile: async () => {
        reads++
        if (reads === 1) return new File([new Uint8Array(ORIG.length + 3)], 'F', { lastModified: 8001 })
        if (second === 'rejects') throw new Error('gone')
        return new File([new Uint8Array(ORIG.length + 9)], 'F', { lastModified: 8002 })
      },
    }
    c.recordBase(1, handle, { size: ORIG.length, lastModified: 1010 })
    reads = 0
    c.activate(1, 'P')
    assert.equal((await save(c, handle, 'mine')).status, 'blocked', second)
    assert.equal(fs.text('F'), ORIG)
  }
})

test('metadatos: la misma medida con fecha distinta y estable bloquea (la fecha inestable sola sigue sin dar evidencia: prueba anterior)', async () => {
  const fs = new FakeFs()
  fs.put('F', ORIG)
  const c = createSaveCoordinator()
  const h = await read(c, fs, 1, 'F')
  fs.files.set('F', { bytes: new TextEncoder().encode(ORIG), lastModified: 4242 })
  c.activate(1, 'P')
  assert.equal((await save(c, h, 'mine')).status, 'blocked', 'same size, different and stable date')
})

test('reintento tras fallo de write(): solo con base segura; un cambio ocurrido durante el fallo, o una fecha inestable, no renuevan la base; close() fallido nunca la renueva', async () => {
  // (a) the file changed (size) while the write failed: the retry is blocked, and nothing is overwritten
  let fs = new FakeFs()
  fs.put('F', ORIG)
  let c = createSaveCoordinator()
  let h = await read(c, fs, 1, 'F')
  c.activate(1, 'P')
  fs.hook('F', { write: 'fail' })
  const real = h.createWritable.bind(h)
  h.createWritable = async () => {
    fs.files.set('F', { bytes: new TextEncoder().encode('someone else wrote this'), lastModified: 31337 })
    return real()
  }
  assert.equal((await save(c, h, 'A')).status, 'failed')
  fs.hook('F', { write: 'ok' })
  assert.equal((await save(c, h, 'retry')).status, 'blocked', 'metadata no longer matches the base: not renewed')
  assert.equal(fs.text('F'), 'someone else wrote this')

  // (b) a handle with an unstable date never renews the base by a lucky match
  fs = new FakeFs()
  fs.put('F', ORIG)
  c = createSaveCoordinator()
  const plain = fs.handle('F')
  let reads = 0
  const flaky: IfcFileHandle = { ...plain, getFile: async () => new File([new Uint8Array(ORIG.length)], 'F', { lastModified: 1010 + (++reads % 2) }) }
  c.recordBase(1, flaky, { size: ORIG.length, lastModified: 1011 })
  c.activate(1, 'P')
  fs.hook('F', { write: 'fail' })
  assert.equal((await save(c, flaky, 'A')).status, 'failed')
  fs.hook('F', { write: 'ok' })
  assert.equal((await save(c, flaky, 'retry')).status, 'blocked', 'g went up and the date gave no stable confirmation')

  // (c) close() failed: matching metadata proves nothing (S35 also covers it)
  fs = new FakeFs()
  fs.put('F', ORIG)
  c = createSaveCoordinator()
  h = await read(c, fs, 1, 'F')
  c.activate(1, 'P')
  fs.hook('F', { close: 'fail' })
  assert.equal((await save(c, h, 'A')).status, 'unknown')
  assert.equal((await save(c, h, 'retry')).status, 'blocked')
})
