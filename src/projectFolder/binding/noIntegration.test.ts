import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'

// E20 · the experimental storage is NOT part of the product: nothing the product runs imports it, the harness is not reachable from the product, and
// the production build contains none of it. The first two are checked here on the sources; the third by `scripts/check-dist.mjs`, whose behaviour is
// tested here too and whose output on the real build is part of the evidence.

const root = process.cwd()
const src = join(root, 'src')

function walk(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, found)
    else if (/\.(ts|tsx)$/.test(name)) found.push(path)
  }
  return found
}

// Places that are allowed to know the experimental modules: themselves and their tests
const EXPERIMENTAL = [`projectFolder${sep}binding${sep}`, `projectFolder${sep}storage${sep}`]
const isExperimental = (file: string) => EXPERIMENTAL.some(part => relative(src, file).startsWith(part))
const imports = (text: string): string[] => [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(match => match[1])

test('E20 · ningún archivo del producto importa el almacenamiento experimental (storage/ y binding/)', () => {
  const offenders: string[] = []
  for (const file of walk(src)) {
    if (isExperimental(file)) continue
    for (const target of imports(readFileSync(file, 'utf8'))) if (/projectFolder\/(binding|storage)\//.test(target) || /(^|\/)(binding|storage)\/(folderBinding|bindingStore|migration|recover|repair|versionStore|blobStore|fsaAdapter)/.test(target)) offenders.push(`${relative(root, file)} -> ${target}`)
  }
  assert.deepEqual(offenders, [])
})

test('E20 · la interfaz y el guardado de IFC de producción no importan nada del vínculo de carpeta experimental', () => {
  for (const file of ['IFCViewer.tsx', 'main.tsx', 'App.tsx']) {
    let content = ''
    try {
      content = readFileSync(join(src, file), 'utf8')
    } catch {
      continue
    }
    assert.equal(/binding\/|folderBinding|projectFolder\/storage/.test(content), false, file)
  }
  // The P1-03 files only gained a list of reserved names and a handful of test helpers: they do not import the new modules
  for (const file of ['folderAccess.ts', 'projectFolderStore.ts', 'ProjectFolderCard.tsx']) assert.equal(/binding\/|folderBinding|projectFolder\/storage|storage\//.test(readFileSync(join(src, 'projectFolder', file), 'utf8')), false, file)
})

test('E20 · el arnés no es alcanzable desde el producto: ni index.html, ni vite.config, ni ningún archivo de src lo mencionan, y el build no lo tiene como entrada', () => {
  for (const file of ['index.html', 'vite.config.ts']) assert.equal(/harness/i.test(readFileSync(join(root, file), 'utf8')), false, file)
  const mentions = walk(src).filter(file => !isExperimental(file) && /harness/i.test(readFileSync(file, 'utf8')))
  assert.deepEqual(mentions.map(file => relative(root, file)), [])
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
  assert.equal(/harness/i.test(pkg.scripts.build), false)
  // The harness exists, as a page of its own that only the development server serves
  const page = readFileSync(join(root, 'harness', 'p1-04e.html'), 'utf8')
  assert.match(page, /p1-04e\.ts/)
  const code = readFileSync(join(root, 'harness', 'p1-04e.ts'), 'utf8')
  assert.match(code, /import\.meta\.env\.DEV/)
})

test('E20 · check-dist: un build limpio pasa; uno con el arnés o con código experimental falla, y no existe dist limpio sin comprobar', () => {
  const run = (dir: string) => spawnSync(process.execPath, [join(root, 'scripts', 'check-dist.mjs'), dir], { encoding: 'utf8' })
  const base = mkdtempSync(join(tmpdir(), 'unifc-dist-'))
  const clean = join(base, 'clean')
  mkdirSync(join(clean, 'assets'), { recursive: true })
  writeFileSync(join(clean, 'index.html'), '<html></html>')
  writeFileSync(join(clean, 'assets', 'app.js'), 'console.log("producto")')
  assert.equal(run(clean).status, 0, run(clean).stdout)

  for (const [name, file, content] of [
    ['el arnés como archivo', join('harness', 'p1-04e.html'), '<html></html>'],
    ['una cadena del controlador', join('assets', 'app.js'), 'createFolderBinding()'],
    ['el nombre de la base de datos', join('assets', 'app.js'), 'unifc-folder-bindings'],
    ['una cadena de la migración', join('assets', 'app.js'), 'manifest-migration-plan'],
    ['la página del arnés', join('assets', 'p1-04e.js'), 'x'],
  ] as const) {
    const dirty = join(base, name)
    mkdirSync(join(dirty, 'assets'), { recursive: true })
    mkdirSync(join(dirty, 'harness'), { recursive: true })
    writeFileSync(join(dirty, 'index.html'), '<html></html>')
    writeFileSync(join(dirty, file), content)
    const result = run(dirty)
    assert.equal(result.status, 1, `${name}: ${result.stdout}`)
  }
  assert.equal(run(join(base, 'no-existe')).status, 2)
})
