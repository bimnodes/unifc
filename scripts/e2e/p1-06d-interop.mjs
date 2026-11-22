// P1-06d — a package EXPORTED BY THE BROWSER, opened by ZIP readers that are not ours (Python's zipfile and Windows' own Expand-Archive / tar): they must list it, pass the CRC test and
// extract files whose SHA-256 are the ones the manifest declares.
//   node scripts/e2e/p1-06d-interop.mjs [--url http://localhost:4198] [--out file.json]
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeAll } from './fixtures/make.mjs'
import { makeEnv } from './p1-06d-lib.mjs'
import { manifestOf } from './p1-06d-build.mjs'
import { ifcEntryName } from '../../src/projectFolder/storage/packageFormat.ts'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const E = makeEnv({ url: option('--url', 'http://localhost:4198'), lang: 'en' })
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const result = { readers: {} }
await E.launch()
try {
  const f = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-interop-')))
  const a = await E.linked('interop', { plans: [{ path: f.vectorPdf }] })
  await E.saveVersions(a, 2)
  const exported = await a.pk.exportPackage('project')
  const dir = await mkdtemp(join(tmpdir(), 'unifc-interop-out-'))
  const file = join(dir, exported.name)
  await writeFile(file, exported.bytes)
  const manifest = manifestOf(exported.bytes)
  result.package = { name: exported.name, bytes: exported.bytes.length, versions: manifest.versions.length, resources: manifest.resources.length }
  const declared = new Map()
  for (const v of manifest.versions) declared.set(ifcEntryName(v.generation), v.ifc.hash)
  for (const r of manifest.resources) if (r.sha256) declared.set(`resources/${r.sha256}`, r.sha256)

  // 1. Python zipfile (CRC test + extraction)
  const py = execFileSync('python', ['-I', '-c', `
import sys, zipfile, hashlib, json
z = zipfile.ZipFile(sys.argv[1])
bad = z.testzip()
out = {n: hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()}
print(json.dumps({'testzip': bad, 'names': z.namelist(), 'sha': out}))
`, file], { encoding: 'utf8' })
  const pyOut = JSON.parse(py)
  result.readers.pythonZipfile = { crcTest: pyOut.testzip === null ? 'ok' : `bad: ${pyOut.testzip}`, entries: pyOut.names.length }

  // 2. Windows PowerShell Expand-Archive (needs a .zip name)
  const zipCopy = join(dir, 'copy.zip')
  await writeFile(zipCopy, exported.bytes)
  const target = join(dir, 'expanded')
  let expandNote = 'ok'
  try {
    execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipCopy}' -DestinationPath '${target}' -Force`], { encoding: 'utf8' })
  } catch (error) {
    expandNote = `failed: ${String(error).split('\n')[0]}`
  }
  result.readers.expandArchive = { status: expandNote }
  // 3. tar (bsdtar ships with Windows 10+)
  const target2 = join(dir, 'tar')
  await (await import('node:fs/promises')).mkdir(target2)
  let tarNote = 'ok'
  try {
    execFileSync(process.env.SystemRoot ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar', ['-xf', zipCopy, '-C', target2], { encoding: 'utf8' })
  } catch (error) {
    tarNote = `failed: ${String(error).split('\n')[0]}`
  }
  result.readers.tar = { status: tarNote }

  // the files the readers extracted are the declared ones, byte for byte
  const check = async (root, label) => {
    let compared = 0
    const walk = async (d, prefix) => {
      for (const e of await readdir(d, { withFileTypes: true })) {
        if (e.isDirectory()) await walk(join(d, e.name), `${prefix}${e.name}/`)
        else {
          const name = `${prefix}${e.name}`
          if (declared.has(name)) {
            if (sha(await readFile(join(d, e.name))) !== declared.get(name)) throw new Error(`${label}: ${name} does not match its declared SHA-256`)
            compared++
          }
        }
      }
    }
    await walk(root, '')
    return compared
  }
  if (expandNote === 'ok') result.readers.expandArchive.filesMatchingManifest = await check(target, 'Expand-Archive')
  if (tarNote === 'ok') result.readers.tar.filesMatchingManifest = await check(target2, 'tar')
  for (const [name, hash] of Object.entries(pyOut.sha)) if (declared.has(name) && declared.get(name) !== hash) throw new Error(`python: ${name} does not match its declared SHA-256`)
  result.readers.pythonZipfile.filesMatchingManifest = [...declared.keys()].filter(n => pyOut.sha[n] === declared.get(n)).length
  result.declaredFiles = declared.size
  result.browser = `${process.env.E2E_BROWSER_CHANNEL ?? 'playwright-chromium'} ${E.env.version ?? ''}`.trim()
  result.date = new Date().toISOString()
  const allOk = Object.values(result.readers).every(r => (r.status ?? 'ok') === 'ok' && (r.crcTest ?? 'ok') === 'ok' && r.filesMatchingManifest === declared.size)
  result.verdict = allOk ? 'PASS' : 'FAIL'
} finally {
  await E.close()
}
console.log(JSON.stringify(result, null, 2))
if (option('--out', null)) await writeFile(option('--out', null), JSON.stringify(result, null, 2))
process.exit(result.verdict === 'PASS' ? 0 : 1)
