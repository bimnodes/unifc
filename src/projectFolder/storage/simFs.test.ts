import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StorageAdapter } from './contract.ts'
import { SimCrash, SimFs, forEachCrashPoint, type BoundaryEvent } from './simFs.ts'

const bytes = (text: string) => new TextEncoder().encode(text)
const names = (events: BoundaryEvent[]) => events.map(event => event.boundary)

async function scenario(run: (adapter: StorageAdapter, fs: SimFs) => Promise<unknown>, prepare: (fs: SimFs) => void = () => {}) {
  const fs = new SimFs()
  prepare(fs)
  await run(fs.adapter(), fs)
  return fs
}

// ---- Determinism and trace ---------------------------------------------------------------------------------------------------

test('las fronteras de cada operación salen en un orden fijo', async () => {
  const create = await scenario(adapter => adapter.createIfAbsent('a/b/new.txt', bytes('x')))
  assert.deepEqual(names(create.trace), ['check', 'mkdir', 'mkdir', 'open', 'write', 'close', 'ack'])

  const replace = await scenario(adapter => adapter.writeAtomic('f.txt', bytes('x')))
  assert.deepEqual(names(replace.trace), ['open', 'write', 'close', 'ack'])

  const reads = await scenario(async adapter => {
    await adapter.read('f.txt')
    await adapter.list('')
    await adapter.exists('f.txt')
  })
  assert.deepEqual(names(reads.trace), ['read', 'list', 'exists'])
})

test('determinista: el mismo escenario y las mismas reglas dan la misma traza y el mismo estado, siempre', async () => {
  const run = async () => {
    const fs = new SimFs()
    fs.seed('blobs/old.bin', 'old')
    fs.rules.push({ op: 'writeAtomic', path: /HEAD/, boundary: 'close', action: 'io' })
    const adapter = fs.adapter()
    await adapter.writeAtomic('blobs/new.bin', bytes('new'))
    await adapter.writeAtomic('HEAD.a.json', bytes('head'))
    await adapter.createIfAbsent('commits/1.json', bytes('c'))
    return { trace: fs.trace, state: fs.state() }
  }
  const first = await run()
  for (let i = 0; i < 5; i++) assert.deepEqual(await run(), first)
})

test('una ruta inválida se rechaza sin producir ninguna frontera', async () => {
  const fs = await scenario(async adapter => {
    await adapter.writeAtomic('../x', bytes('x'))
    await adapter.createIfAbsent('a//b', bytes('x'))
    await adapter.read('')
  })
  assert.equal(fs.trace.length, 0)
  assert.deepEqual(fs.state(), {})
})

// ---- Crash at every boundary -------------------------------------------------------------------------------------------------

test('corte en cada frontera de writeAtomic sobre un archivo NUEVO: nunca contenido a medias (ausente, vacío o completo)', async () => {
  const seen: Record<string, string | null> = {}
  const boundaries = await forEachCrashPoint(
    () => new SimFs(),
    adapter => adapter.writeAtomic('dir/file.txt', bytes('FULL')),
    (fs, at) => {
      seen[at.boundary] = fs.text('dir/file.txt')
      assert.ok([null, '', 'FULL'].includes(fs.text('dir/file.txt')), `${at.boundary}: ${fs.text('dir/file.txt')}`)
    }
  )

  assert.deepEqual(names(boundaries), ['mkdir', 'open', 'write', 'close', 'ack'])
  assert.deepEqual(seen, { mkdir: null, open: null, write: '', close: '', ack: 'FULL' })
})

test('corte en cada frontera de writeAtomic sobre un archivo EXISTENTE: siempre el contenido anterior o el nuevo entero', async () => {
  const seen: Record<string, string | null> = {}
  await forEachCrashPoint(
    () => {
      const fs = new SimFs()
      fs.seed('f.txt', 'OLD')
      return fs
    },
    adapter => adapter.writeAtomic('f.txt', bytes('NEW')),
    (fs, at) => {
      seen[at.boundary] = fs.text('f.txt')
      assert.ok(['OLD', 'NEW'].includes(fs.text('f.txt') ?? ''), `${at.boundary}: ${fs.text('f.txt')}`)
    }
  )

  assert.deepEqual(seen, { open: 'OLD', write: 'OLD', close: 'OLD', ack: 'NEW' })
})

test('corte en cada frontera de createIfAbsent: sobre un archivo que existe no cambia nada; sobre uno nuevo, igual que writeAtomic', async () => {
  await forEachCrashPoint(
    () => {
      const fs = new SimFs()
      fs.seed('f.txt', 'OLD')
      return fs
    },
    adapter => adapter.createIfAbsent('f.txt', bytes('NEW')),
    fs => assert.equal(fs.text('f.txt'), 'OLD')
  )

  const seen: Record<string, string | null> = {}
  await forEachCrashPoint(
    () => new SimFs(),
    adapter => adapter.createIfAbsent('f.txt', bytes('NEW')),
    (fs, at) => void (seen[at.boundary] = fs.text('f.txt'))
  )
  assert.deepEqual(seen, { check: null, open: null, write: '', close: '', ack: 'NEW' })
})

test('corte en cada frontera de una secuencia de tres archivos (blob, commit, puntero): el estado es siempre un prefijo, sin atomicidad entre archivos', async () => {
  const states: string[] = []
  const boundaries = await forEachCrashPoint(
    () => new SimFs(),
    async adapter => {
      await adapter.createIfAbsent('blobs/aa/blob.bin', bytes('BLOB'))
      await adapter.createIfAbsent('commits/1-c.json', bytes('COMMIT'))
      await adapter.writeAtomic('HEAD.a.json', bytes('HEAD'))
    },
    fs => {
      const part = (path: string) => (fs.text(path) === null ? '-' : fs.text(path) === '' ? '0' : 'F')
      states.push(part('blobs/aa/blob.bin') + part('commits/1-c.json') + part('HEAD.a.json'))
    }
  )

  // blob: check, 2 mkdir, open, write, close, ack (7) · commit: check, mkdir, open, write, close, ack (6) · puntero: open, write, close, ack (4)
  assert.equal(boundaries.length, 17)
  // Cada archivo pasa por ausente → vacío → completo, y el siguiente no empieza hasta que el anterior termina
  const allowed = new Set(['---', '0--', 'F--', 'F0-', 'FF-', 'FF0', 'FFF'])
  for (const state of states) assert.ok(allowed.has(state), `estado imposible: ${state}`)
  // Y se alcanzan los estados «a medias» entre archivos: un cabo suelto sin puntero es posible, y lo cubrirá la recuperación
  assert.ok(states.includes('FF-') && states.includes('FF0') && states.includes('FFF'))
})

// ---- Faults without a crash --------------------------------------------------------------------------------------------------

test('error de E/S en cada frontera de escritura: el llamador recibe io-error y el estado es el de esa frontera (en ack, el dato SÍ está: resultado desconocido)', async () => {
  const seen: Record<string, string | null> = {}
  for (const boundary of ['mkdir', 'open', 'write', 'close', 'ack'] as const) {
    const fs = new SimFs()
    fs.rules.push({ boundary, action: 'io' })
    const result = await fs.adapter().writeAtomic('dir/file.txt', bytes('NEW'))
    assert.deepEqual(result, { ok: false, code: 'io-error', message: undefined }, boundary)
    seen[boundary] = fs.text('dir/file.txt')
  }
  assert.deepEqual(seen, { mkdir: null, open: null, write: '', close: '', ack: 'NEW' })
})

test('error de E/S al reemplazar: el contenido anterior sobrevive en mkdir, open, write y close', async () => {
  for (const boundary of ['open', 'write', 'close'] as const) {
    const fs = new SimFs()
    fs.seed('f.txt', 'OLD')
    fs.rules.push({ boundary, action: 'io' })
    const result = await fs.adapter().writeAtomic('f.txt', bytes('NEW'))
    assert.equal(result.ok, false)
    assert.equal(fs.text('f.txt'), 'OLD', boundary)
  }
})

test('permiso revocado: las lecturas y las escrituras contestan denied, sin excepción', async () => {
  const fs = new SimFs()
  fs.seed('f.txt', 'x')
  fs.rules.push({ action: 'denied', repeat: true })
  const adapter = fs.adapter()

  for (const result of [await adapter.read('f.txt'), await adapter.list(''), await adapter.exists('f.txt'), await adapter.writeAtomic('g.txt', bytes('x')), await adapter.createIfAbsent('h.txt', bytes('x'))]) {
    assert.deepEqual(result.ok ? 'ok' : result.code, 'denied')
  }
  assert.equal(fs.text('f.txt'), 'x')
})

test('permiso revocado a mitad de una escritura (en close): lo ya escrito en otros archivos se queda, el archivo en curso conserva lo anterior', async () => {
  const fs = new SimFs()
  fs.seed('HEAD.a.json', 'OLD-HEAD')
  fs.rules.push({ path: 'HEAD.a.json', boundary: 'close', action: 'denied' })
  const adapter = fs.adapter()

  assert.equal((await adapter.createIfAbsent('blobs/b.bin', bytes('BLOB'))).ok, true)
  assert.deepEqual(await adapter.writeAtomic('HEAD.a.json', bytes('NEW-HEAD')), { ok: false, code: 'denied', message: undefined })
  assert.deepEqual(fs.state(), { 'HEAD.a.json': 'OLD-HEAD', 'blobs/': null, 'blobs/b.bin': 'BLOB' })
})

test('reglas: nth, repeat, ruta exacta o expresión, operación, frontera y proceso', async () => {
  const fs = new SimFs()
  fs.rules.push({ op: 'writeAtomic', path: /^blobs\//, boundary: 'close', nth: 2, action: 'io' })
  const adapter = fs.adapter()

  assert.equal((await adapter.writeAtomic('blobs/1', bytes('1'))).ok, true, 'la primera pasa')
  assert.equal((await adapter.writeAtomic('other/2', bytes('2'))).ok, true, 'otra ruta no cuenta')
  assert.equal((await adapter.writeAtomic('blobs/3', bytes('3'))).ok, false, 'la segunda coincidencia falla')
  assert.equal((await adapter.writeAtomic('blobs/4', bytes('4'))).ok, true, 'sin repeat, solo esa')

  const again = new SimFs()
  again.rules.push({ process: 'B', boundary: 'open', nth: 1, repeat: true, action: 'io' })
  assert.equal((await again.adapter('A').writeAtomic('x', bytes('x'))).ok, true, 'otro proceso no se ve afectado')
  assert.equal((await again.adapter('B').writeAtomic('y', bytes('y'))).ok, false)
  assert.equal((await again.adapter('B').writeAtomic('z', bytes('z'))).ok, false, 'repeat')
})

// ---- The process dies --------------------------------------------------------------------------------------------------------

test('tras un corte, el proceso no puede seguir hasta reiniciar; lo que estaba en vuelo se pierde y lo publicado se queda', async () => {
  const fs = new SimFs()
  fs.rules.push({ path: 'second.txt', boundary: 'close', action: 'crash' })
  const adapter = fs.adapter()

  assert.equal((await adapter.writeAtomic('first.txt', bytes('1'))).ok, true)
  await assert.rejects(adapter.writeAtomic('second.txt', bytes('2')), SimCrash)
  await assert.rejects(adapter.read('first.txt'), SimCrash, 'proceso muerto')
  assert.equal(fs.crashed, true)

  fs.restart()
  assert.deepEqual(fs.state(), { 'first.txt': '1', 'second.txt': '' })
  assert.equal((await fs.adapter().read('first.txt')).ok, true)
})

test('SimCrash dice dónde ocurrió', async () => {
  const fs = new SimFs()
  fs.rules.push({ boundary: 'write', action: 'crash' })
  const error = await fs.adapter().writeAtomic('f.txt', bytes('x')).catch((caught: unknown) => caught)

  assert.ok(error instanceof SimCrash)
  assert.deepEqual({ op: error.event.op, boundary: error.event.boundary, path: error.event.path, index: error.event.index }, { op: 'writeAtomic', boundary: 'write', path: 'f.txt', index: 2 })
})

// ---- The operating system loses what was never synced ------------------------------------------------------------------------

test('pérdida de energía: lo verificado puede perderse (L1 no es L2); lo anterior no se toca y el orden se respeta', async () => {
  const fs = new SimFs()
  const adapter = fs.adapter()
  await adapter.writeAtomic('HEAD.a.json', bytes('GEN-1'))
  await adapter.writeAtomic('HEAD.b.json', bytes('GEN-2'))
  await adapter.writeAtomic('HEAD.a.json', bytes('GEN-3'))

  const verified = await adapter.read('HEAD.a.json')
  assert.ok(verified.ok && new TextDecoder().decode(verified.value) === 'GEN-3', 'verificado por relectura')

  fs.powerLoss(1)
  assert.deepEqual(fs.state(), { 'HEAD.a.json': 'GEN-1', 'HEAD.b.json': 'GEN-2' }, 'GEN-3 se perdió aunque se había verificado')
  assert.equal(fs.publishes, 2)

  fs.powerLoss(2)
  assert.deepEqual(fs.state(), { 'HEAD.a.json': '', 'HEAD.b.json': '' }, 'los archivos nuevos quedan vacíos')
})

// ---- Writers at the same time (several tabs, programs, people) ---------------------------------------------------------------

async function race(first: 'A' | 'B') {
  const fs = new SimFs()
  const paused = first
  let resume!: () => void
  const gate = new Promise<void>(release => (resume = release))
  let armed = true
  fs.hook = async event => {
    if (event.process === paused && event.boundary === 'open' && armed) {
      armed = false
      await gate
    }
  }
  const a = fs.adapter('A').createIfAbsent('shared/winner.txt', bytes('from-A'))
  const b = fs.adapter('B').createIfAbsent('shared/winner.txt', bytes('from-B'))
  const other = first === 'A' ? b : a
  const otherResult = await other
  resume()
  const results = await Promise.all([a, b])
  return { fs, results, otherResult }
}

test('SIN cerrojo, dos procesos que comprueban antes de que el otro cree: AMBOS creen y gana el último en cerrar (no hay exclusividad entre procesos)', async () => {
  const { fs, results } = await race('A')
  assert.deepEqual(results.map(result => (result.ok ? result.value : result)), [{ created: true }, { created: true }])
  assert.equal(fs.text('shared/winner.txt'), 'from-A', 'A cerró el último y reemplazó lo de B')
  assert.equal(fs.publishes, 2)

  const swapped = await race('B')
  assert.equal(swapped.fs.text('shared/winner.txt'), 'from-B', 'con el orden contrario gana el otro: el resultado depende del reparto de turnos')
})

test('esa misma carrera con contenido direccionado por hash (mismos bytes) es inocua: ambos terminan en el mismo estado', async () => {
  const fs = new SimFs()
  let resume!: () => void
  const gate = new Promise<void>(release => (resume = release))
  let armed = true
  fs.hook = async event => {
    if (event.process === 'A' && event.boundary === 'open' && armed) {
      armed = false
      await gate
    }
  }
  const a = fs.adapter('A').createIfAbsent('blobs/h.bin', bytes('same'))
  const b = fs.adapter('B').createIfAbsent('blobs/h.bin', bytes('same'))
  await b
  resume()
  await a
  assert.equal(fs.text('blobs/h.bin'), 'same')
  assert.deepEqual(Object.keys(fs.state()).sort(), ['blobs/', 'blobs/h.bin'])
})

test('un lector ve el contenido anterior hasta que el escritor cierra (archivo nuevo: vacío; existente: el viejo)', async () => {
  for (const [existing, expected] of [[false, ''], [true, 'OLD']] as const) {
    const fs = new SimFs()
    if (existing) fs.seed('f.txt', 'OLD')
    let seen: string | null = null
    fs.hook = async event => {
      if (event.process === 'W' && event.boundary === 'close') {
        const read = await fs.adapter('R').read('f.txt')
        seen = read.ok ? new TextDecoder().decode(read.value) : `error:${read.code}`
      }
    }
    await fs.adapter('W').writeAtomic('f.txt', bytes('NEW'))
    assert.equal(seen, expected, existing ? 'existente' : 'nuevo')
    assert.equal(fs.text('f.txt'), 'NEW')
  }
})

test('dos escritores de HEAD con el mismo nombre sin cerrojo: gana el último en cerrar, sin estado a medias', async () => {
  const fs = new SimFs()
  let resume!: () => void
  const gate = new Promise<void>(release => (resume = release))
  let armed = true
  fs.hook = async event => {
    if (event.process === 'A' && event.boundary === 'close' && armed) {
      armed = false
      await gate
    }
  }
  const a = fs.adapter('A').writeAtomic('HEAD.a.json', bytes('GEN-5-from-A'))
  await fs.adapter('B').writeAtomic('HEAD.a.json', bytes('GEN-5-from-B'))
  assert.equal(fs.text('HEAD.a.json'), 'GEN-5-from-B')
  resume()
  await a
  assert.equal(fs.text('HEAD.a.json'), 'GEN-5-from-A', 'el escritor lento, al cerrar, reemplaza al rápido sin enterarse')
})
