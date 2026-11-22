import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { exportPackage } from './exportPackage.ts'
import * as importModule from './importPackage.ts'
import { isVerifiedPackage, verifyPackage } from './importPackage.ts'
import { createBlobStore } from './blobStore.ts'
import { sharedMemoryLocks } from './locks.ts'
import { readOnly } from './readOnly.ts'
import { SimFs } from './simFs.ts'
import { createVersionStore } from './versionStore.ts'

// P1-06c.0 — the mark of «this package was verified» is encapsulated: nothing outside importPackage.ts can mark an object (the architect's observation on `issue()`), and nobody
// presents the mark as impossible to forge by code that runs in the same page: the guarantee is the re-check inside applyPackage and recreatableFiles.

const dir = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const sources = readdirSync(dir).filter(name => /\.ts$/.test(name) && !/\.test\.ts$/.test(name))

test('C0 · ningún módulo exporta una forma de marcar un objeto como verificado, y el registro está solo en importPackage.ts', () => {
  assert.equal('issue' in importModule, false)
  assert.equal(typeof importModule.isVerifiedPackage, 'function')
  assert.equal(sources.includes('verifiedBrand.ts'), false, 'the shared marking helper is gone')
  for (const name of sources) {
    const text = readFileSync(join(dir, name), 'utf8')
    assert.equal(/verifiedBrand/.test(text), false, `${name} still refers to the removed helper`)
    assert.equal(/export (function|const) issue\b/.test(text), false, `${name} exports a way to mark objects`)
    // Only importPackage.ts keeps the set of verified objects
    if (name !== 'importPackage.ts') assert.equal(/new WeakSet/.test(text) && /verif/i.test(text) && /\.add\(/.test(text), false, `${name} keeps its own registry of verified packages`)
  }
})

test('C0 · el lenguaje no vende la marca como imposible de falsificar: la garantía es la revalidación', () => {
  const text = readFileSync(join(dir, 'importPackage.ts'), 'utf8')
  assert.equal(/unforgeable|cannot be forged|no falsificable|impossible to forge/i.test(text), false)
  assert.ok(/re-?check|revalidat/i.test(text))
})

test('C0 · copias, spreads, clones, herencia y proxies de un paquete verificado no están verificados; el original sí', async () => {
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks })
  const store = createVersionStore(adapter, { blobs, locks, appVersion: 'test' })
  assert.ok((await store.save({ projectId: '0AbCdEfGhIjKlMnOpQrStU', bytes: new TextEncoder().encode('ISO-10303-21;\nDATA;\nENDSEC;\n') })).ok)
  const exported = await exportPackage(readOnly(fs.adapter('x')), { projectId: '0AbCdEfGhIjKlMnOpQrStU' })
  assert.ok(exported.ok)
  const verified = await verifyPackage(exported.bytes)
  assert.ok(verified.ok)
  const real = verified.package
  assert.equal(isVerifiedPackage(real), true)
  for (const other of [{ ...real }, Object.create(real), new Proxy(real, {}), structuredClone({ ...real, versions: [] }), JSON.parse(JSON.stringify({ ...real, versions: [] })), null, undefined, 3, 'x']) assert.equal(isVerifiedPackage(other), false)
})
