import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WriteStageError, writeToHandle, type IfcFileHandle } from '../fileAccess.ts'
import { composeIfcBytes } from './composeIfc.ts'
import { needsOriginalCopy, originalCopyName, sha256Hex } from './catalogBackup.ts'
import { readCatalogSelection } from './ifcCatalog.ts'
import { writeCatalog } from './ifcCatalogWrite.ts'
import { CATALOG_SELECTION, legacyProject } from './ifcIdentityFixture.ts'
import { newGuid as globalGuid } from '../ifcGuid.ts'

// P1-05c — the copy of the original offered before an old file is rewritten (D-5 b, M-01) and the interrupted write (AC-04).

const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0

test('an old file whose catalog will be rewritten needs the copy; anything else does not', () => {
  const old = legacyProject()
  assert.equal(needsOriginalCopy(old, true), true)
  // The catalog is not rewritten in this save: nothing of it changes, no copy
  assert.equal(needsOriginalCopy(old, false), false)
  // A file with no catalog groups has nothing old to protect
  assert.equal(needsOriginalCopy(legacyProject([]), true), false)
  // Once written by the new writer every group carries its identity: the copy is offered once, never again
  const rewritten = writeCatalog(old, readCatalogSelection(old))
  assert.equal(needsOriginalCopy(rewritten, true), false)
})

test('the fingerprint is the SHA-256 of the exact bytes and the name says what, when and which', async () => {
  assert.equal(await sha256Hex(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  const hash = await sha256Hex(legacyProject())
  assert.equal(originalCopyName('Haus.ifc', hash, new Date(2026, 10, 22)), `Haus.original-20261122-${hash.slice(0, 8)}.ifc`)
  assert.equal(originalCopyName('Haus.IFC', hash, new Date(2026, 0, 5)).startsWith('Haus.original-20260105-'), true)
})

// A file that publishes its content only on close(), like the browser's writable; each stage can be made to fail
class FakeFile {
  bytes: Uint8Array
  failAt: 'none' | 'create' | 'write' | 'close' = 'none'
  constructor(bytes: Uint8Array) {
    this.bytes = bytes
  }
  handle(): IfcFileHandle {
    return {
      name: 'x.ifc',
      getFile: async () => new File([this.bytes as BlobPart], 'x.ifc'),
      createWritable: async () => {
        if (this.failAt === 'create') throw new Error('no permission')
        let pending: Uint8Array | null = null
        return {
          write: async (data: BlobPart) => {
            if (this.failAt === 'write') throw new Error('disk full')
            pending = data as Uint8Array
          },
          abort: async () => {
            pending = null
          },
          close: async () => {
            if (this.failAt === 'close') throw new Error('lost')
            if (pending) this.bytes = pending
          },
        }
      },
    }
  }
}

test('AC-04: a write cut at create or at write leaves the original intact and the retry writes the same bytes', async () => {
  const original = legacyProject()
  const copy = new Uint8Array(original)
  const composed = composeIfcBytes({ ifcBytes: original, values: {}, catalog: ['410.0.1', '430.4.3'], newGuid: globalGuid }).data
  for (const stage of ['create', 'write'] as const) {
    const file = new FakeFile(original)
    file.failAt = stage
    await assert.rejects(writeToHandle(file.handle(), composed), (error: unknown) => error instanceof WriteStageError && error.stage === stage)
    assert.equal(same(file.bytes, copy), true, `${stage}: the original is untouched`)
    file.failAt = 'none'
    await writeToHandle(file.handle(), composed)
    assert.equal(same(file.bytes, composed), true, `${stage}: the retry publishes the composition`)
  }
})

test('AC-04: a composition cut midway changes nothing of the input, and the retry is the same as an uninterrupted run', () => {
  const original = legacyProject()
  const copy = new Uint8Array(original)
  let draws = 0
  const cut = () => {
    if (++draws === 1) throw new Error('interrupted')
    return globalGuid()
  }
  assert.throws(() => composeIfcBytes({ ifcBytes: original, values: {}, catalog: [...CATALOG_SELECTION, '420.1.0'], newGuid: cut }), /interrupted/)
  assert.equal(same(original, copy), true, 'the input bytes are never mutated')
  // The same choice composed twice from the same bytes with a fixed generator gives the same bytes: nothing was left half-done anywhere
  let n = 0
  const fixed = () => `g${(n++).toString().padStart(21, '0')}`
  const a = composeIfcBytes({ ifcBytes: original, values: {}, catalog: [...CATALOG_SELECTION, '420.1.0'], newGuid: fixed }).data
  n = 0
  const b = composeIfcBytes({ ifcBytes: original, values: {}, catalog: [...CATALOG_SELECTION, '420.1.0'], newGuid: fixed }).data
  assert.equal(same(a, b), true)
})
