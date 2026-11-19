import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DirHandle } from '../folderAccess.ts'
import { FakeDir } from '../folderFakeFs.ts'
import { BLOB_CONFORMANCE, runBlobConformance } from './blobConformance.ts'
import { VERSION_CONFORMANCE, runVersionConformance } from './versionConformance.ts'
import { CONFORMANCE, runConformance } from './conformance.ts'
import type { StorageAdapter } from './contract.ts'
import { createFsaAdapter } from './fsaAdapter.ts'
import { memoryLocks, sharedMemoryLocks } from './locks.ts'
import { SimFs } from './simFs.ts'

// The same battery over two adapters in Node. The third target, OPFS, runs in real browsers: scripts/e2e/storage-conformance.mjs
const TARGETS: [string, () => Promise<StorageAdapter>][] = [
  ['sistema de archivos simulado', async () => new SimFs().adapter()],
  ['adaptador FSA sobre manejadores simulados', async () => createFsaAdapter(new FakeDir('raíz') as unknown as DirHandle)],
]

for (const [target, fresh] of TARGETS) {
  for (const testCase of CONFORMANCE) {
    test(`conformidad [${target}] ${testCase.id}: ${testCase.title}`, async () => {
      const [result] = await runConformance(fresh, { only: [testCase.id], locks: memoryLocks() })
      assert.equal(result.status, 'pass', result.detail)
    })
  }
}

for (const [target, fresh] of TARGETS) {
  for (const testCase of BLOB_CONFORMANCE) {
    test(`conformidad del almacén de blobs [${target}] ${testCase.id}: ${testCase.title}`, async () => {
      const [result] = await runBlobConformance(fresh, { only: [testCase.id], locks: sharedMemoryLocks() })
      assert.equal(result.status, 'pass', result.detail)
    })
  }
}

for (const [target, fresh] of TARGETS) {
  for (const testCase of VERSION_CONFORMANCE) {
    test(`conformidad de versiones (commits y HEAD) [${target}] ${testCase.id}: ${testCase.title}`, async () => {
      const [result] = await runVersionConformance(fresh, { only: [testCase.id], locks: sharedMemoryLocks() })
      assert.equal(result.status, 'pass', result.detail)
    })
  }
}

test('conformidad de versiones: los ids son únicos y ordenados', () => {
  const ids = VERSION_CONFORMANCE.map(testCase => testCase.id)
  assert.deepEqual(ids, [...new Set(ids)].sort())
})

test('conformidad del almacén: una prueba que falla se informa como fallo del caso; los ids son únicos y ordenados', async () => {
  const broken = async (): Promise<StorageAdapter> => ({ ...new SimFs().adapter(), list: async () => ({ ok: true, value: [] }) })
  const [result] = await runBlobConformance(broken, { only: ['B02'] })
  assert.equal(result.status, 'fail')
  const ids = BLOB_CONFORMANCE.map(testCase => testCase.id)
  assert.deepEqual(ids, [...new Set(ids)].sort())
})

test('conformidad: una prueba que falla se informa como fallo del caso, no rompe la ejecución', async () => {
  const broken = async (): Promise<StorageAdapter> => ({ ...new SimFs().adapter(), read: async () => ({ ok: true, value: new Uint8Array([9]) }) })
  const results = await runConformance(broken, { only: ['C03', 'C01'] })

  assert.deepEqual(results.map(result => [result.id, result.status]), [['C01', 'pass'], ['C03', 'fail']])
  assert.match(results[1].detail ?? '', /content/)
})

test('conformidad: un adaptador que promete más de lo honesto no pasa C01', async () => {
  const boastful = async (): Promise<StorageAdapter> => ({ ...new SimFs().adapter(), capabilities: { ...new SimFs().adapter().capabilities, durability: 'fsync' } as never })
  const [result] = await runConformance(boastful, { only: ['C01'] })
  assert.equal(result.status, 'fail')
})

test('conformidad: un adaptador con una operación de borrado no pasa C02', async () => {
  const withDelete = async (): Promise<StorageAdapter> => ({ ...new SimFs().adapter(), remove: async () => ({ ok: true, value: undefined }) } as StorageAdapter)
  const [result] = await runConformance(withDelete, { only: ['C02'] })
  assert.equal(result.status, 'fail')
})

test('conformidad: los ids de los casos son únicos y están ordenados', () => {
  const ids = CONFORMANCE.map(testCase => testCase.id)
  assert.deepEqual(ids, [...new Set(ids)])
  assert.deepEqual(ids, [...ids].sort())
})
