// P1-04f-1 · F02 — compares two runs of scripts/e2e/save-bytes.mjs byte for byte: every saved file (SHA-256, size and the bytes themselves) and
// what the screen showed at every step. Exit 0: identical · 1: something differs · 2: usage or missing files.
//
//   node scripts/e2e/compare-save-bytes.mjs <folderA> <folderB>

import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const [a, b] = process.argv.slice(2)
if (!a || !b) {
  console.error('usage: compare-save-bytes.mjs <folderA> <folderB>')
  process.exit(2)
}

const load = async dir => JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

let left, right
try {
  ;[left, right] = [await load(a), await load(b)]
} catch (error) {
  console.error(`compare-save-bytes: ${error.message}`)
  process.exit(2)
}

const problems = []
const files = [...new Set([...Object.keys(left.files), ...Object.keys(right.files)])].sort()
for (const file of files) {
  if (!left.files[file] || !right.files[file]) {
    problems.push(`${file}: only in ${left.files[file] ? 'A' : 'B'}`)
    continue
  }
  // With both files present they are read again and compared as bytes, not only through the hashes the runs wrote down. When a folder keeps only
  // the manifest (the repository's evidence does not store the IFC files: they carry the app's default planner data), the recorded SHA-256 and size
  // are compared and the line says so.
  const [bytesA, bytesB] = await Promise.all([readFile(join(a, file)).catch(() => null), readFile(join(b, file)).catch(() => null)])
  if (bytesA && bytesB) {
    const same = bytesA.length === bytesB.length && Buffer.compare(bytesA, bytesB) === 0
    const hashes = sha(bytesA) === left.files[file].sha256 && sha(bytesB) === right.files[file].sha256
    console.log(`${same && hashes ? 'IDENTICAL' : 'DIFFERENT'}  ${file}  ${bytesA.length} / ${bytesB.length} bytes  ${sha(bytesA).slice(0, 16)} / ${sha(bytesB).slice(0, 16)}  (bytes compared)`)
    if (!same) problems.push(`${file}: bytes differ`)
    if (!hashes) problems.push(`${file}: a recorded hash does not match the file`)
  } else {
    const [x, y] = [left.files[file], right.files[file]]
    const same = x.sha256 === y.sha256 && x.size === y.size
    console.log(`${same ? 'IDENTICAL' : 'DIFFERENT'}  ${file}  ${x.size} / ${y.size} bytes  ${x.sha256.slice(0, 16)} / ${y.sha256.slice(0, 16)}  (recorded SHA-256 and size; the file is not stored)`)
    if (!same) problems.push(`${file}: recorded hash or size differs`)
  }
}

const key = steps => JSON.stringify(steps)
if (key(left.steps) !== key(right.steps)) problems.push('the screen states differ')
else console.log(`IDENTICAL  screen states (${left.steps.length} steps: unsaved-work prompt, alerts, status messages, save-as button)`)
for (const field of ['writeNames', 'errorsA', 'errorsB', 'seed', 'lang']) if (key(left[field]) !== key(right[field])) problems.push(`${field} differs`)

if (problems.length > 0) {
  console.error(`compare-save-bytes: NOT identical\n${problems.map(item => `  - ${item}`).join('\n')}`)
  process.exit(1)
}
console.log(`compare-save-bytes: identical (${files.length} files, ${left.steps.length} screen states)`)
