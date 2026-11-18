// The measurement of scripts/perf/blobstore-bench.mjs. A module of its own because the browsers load it from the dev server and Node
// imports it: the same code measures both. It has no outside names and imports nothing.

export async function measure({ megabytes, repetitions, modules }) {
  const { sha256, createFsaAdapter, createBlobStore, memoryLocks, makeAdapter } = modules
  const adapter = await makeAdapter(createFsaAdapter)
  const store = createBlobStore(adapter, { locks: memoryLocks(), maxBytes: Number.MAX_SAFE_INTEGER })
  const rows = []

  for (let run = 0; run < repetitions; run++) {
    const size = megabytes * 1024 * 1024
    const bytes = new Uint8Array(size)
    // Pseudo-random fill (xorshift32): not compressible, and the same bytes every run
    const words = new Uint32Array(bytes.buffer, 0, size >>> 2)
    let x = (0x9e3779b9 + run * 7919 + megabytes) >>> 0
    for (let i = 0; i < words.length; i++) {
      x ^= x << 13
      x >>>= 0
      x ^= x >>> 17
      x ^= x << 5
      x >>>= 0
      words[i] = x
    }
    const timed = async work => {
      const start = performance.now()
      const value = await work()
      return [performance.now() - start, value]
    }

    const row = { run: run + 1 }
    let hash
    ;[row.hashMs, hash] = await timed(() => sha256(bytes))
    const path = `bench-${megabytes}-${run}/raw.bin`
    let written
    ;[row.writeMs, written] = await timed(() => adapter.createIfAbsent(path, bytes))
    if (!written.ok) throw new Error(`raw write failed: ${written.code} ${written.message ?? ''}`)
    let back
    ;[row.readBackMs, back] = await timed(() => adapter.read(path))
    if (!back.ok) throw new Error(`read back failed: ${back.code}`)
    let verified
    ;[row.verifyMs, verified] = await timed(async () => (await sha256(back.value)) === hash && back.value.length === size)
    if (!verified) throw new Error('raw read back does not verify')
    back.value = null

    let put
    ;[row.putNewMs, put] = await timed(() => store.put(bytes))
    if (!put.ok) throw new Error(`store.put failed: ${put.code} ${put.message ?? ''}`)
    let again
    ;[row.putExistsMs, again] = await timed(() => store.put(bytes))
    if (!again.ok || again.status !== 'exists') throw new Error('second put is not "exists"')
    let got
    ;[row.getMs, got] = await timed(() => store.get(put.ref))
    if (!got.ok || got.bytes.length !== size) throw new Error('store.get failed')
    rows.push(row)
  }
  return rows
}
