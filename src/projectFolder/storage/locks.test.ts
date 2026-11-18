import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bestLocks, createIfAbsentLocked, memoryLocks, webLocks } from './locks.ts'
import { SimFs } from './simFs.ts'

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 1))

test('memoryLocks: la misma clave se serializa en orden de llegada, aunque cada tarea espere', async () => {
  const locks = memoryLocks()
  const log: string[] = []
  const task = (name: string, wait: number) =>
    locks.run('k', async () => {
      log.push(`${name}:start`)
      for (let i = 0; i < wait; i++) await tick()
      log.push(`${name}:end`)
    })

  await Promise.all([task('A', 3), task('B', 1), task('C', 2)])
  assert.deepEqual(log, ['A:start', 'A:end', 'B:start', 'B:end', 'C:start', 'C:end'])
})

test('memoryLocks: claves distintas no se bloquean entre sí', async () => {
  const locks = memoryLocks()
  const log: string[] = []
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  const slow = locks.run('one', async () => {
    log.push('one:start')
    await gate
    log.push('one:end')
  })
  await locks.run('two', async () => void log.push('two'))
  assert.deepEqual(log, ['one:start', 'two'])
  release()
  await slow
})

test('memoryLocks: un error de una tarea libera el cerrojo y llega a quien lo pidió', async () => {
  const locks = memoryLocks()
  await assert.rejects(
    locks.run('k', async () => {
      throw new Error('boom')
    }),
    /boom/
  )
  assert.equal(await locks.run('k', async () => 'siguiente'), 'siguiente')
})

test('el cerrojo no reaparece como estado: la tabla de claves se vacía al terminar', async () => {
  const locks = memoryLocks()
  await Promise.all([locks.run('x', async () => 1), locks.run('x', async () => 2)])
  await tick()
  assert.equal(await locks.run('x', async () => 'libre'), 'libre')
})

test('webLocks: devuelve null si el entorno no tiene navigator.locks, y bestLocks cae a memoria', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })
  try {
    assert.equal(webLocks(), null)
    assert.equal(bestLocks().kind, 'memory')
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete (globalThis as { navigator?: unknown }).navigator
  }
})

test('webLocks: con navigator.locks usa un nombre con prefijo y delega la exclusión', async () => {
  const requested: string[] = []
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { locks: { request: async <T>(name: string, callback: () => Promise<T>) => (requested.push(name), callback()) } },
  })
  try {
    const locks = webLocks()
    assert.equal(locks?.kind, 'web-locks')
    assert.equal(await locks!.run('proyecto-1', async () => 7), 7)
    assert.deepEqual(requested, ['unifc:proyecto-1'])
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete (globalThis as { navigator?: unknown }).navigator
  }
})

test('createIfAbsentLocked: dos escritores bajo el mismo cerrojo y con el hueco abierto: solo uno crea', async () => {
  const fs = new SimFs()
  // Sin cerrojo, A se detendría después de comprobar y B entraría; bajo cerrojo B espera a que A termine
  let pauseA = true
  let continueA!: () => void
  const resumed = new Promise<void>(resolve => (continueA = resolve))
  fs.hook = async event => {
    if (event.process === 'A' && event.boundary === 'open' && pauseA) {
      pauseA = false
      await resumed
    }
  }
  const locks = memoryLocks()
  const a = createIfAbsentLocked(fs.adapter('A'), locks, 'p', 'f.txt', new TextEncoder().encode('A'))
  const b = createIfAbsentLocked(fs.adapter('B'), locks, 'p', 'f.txt', new TextEncoder().encode('B'))
  await tick()
  assert.equal(fs.trace.filter(event => event.process === 'B').length, 0, 'B espera el cerrojo: ni siquiera ha llegado a comprobar')
  assert.equal(fs.text('f.txt'), null, 'A está parado justo antes de abrir')
  continueA()
  const [resultA, resultB] = await Promise.all([a, b])

  assert.deepEqual([resultA, resultB], [
    { ok: true, value: { created: true } },
    { ok: true, value: { created: false } },
  ])
  assert.equal(fs.text('f.txt'), 'A')
})
