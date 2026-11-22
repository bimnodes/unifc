import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'

// E20 · the experimental storage is NOT part of the product: nothing the product runs imports it, the harness is not reachable from the product, and
// the production build contains none of it. The first two are checked here on the sources; the third by `scripts/check-dist.mjs`, whose behaviour is
// tested here too and whose output on the real build is part of the evidence.
//
// P1-04f-2 (plan §7.2, F15, F17): `src/projectFolder/experimental/` is now an experimental zone too (the card of the versioned folder, its controller and its texts). Outside it
// NO static import of it is allowed; the only way in is ONE dynamic `import()`, in `ExportView.tsx`, behind a build-time flag written inline there; `IFCViewer.tsx`, `main.tsx`,
// `App.tsx` and `PropertiesDock.tsx` do not mention it. The marker defence is `check-dist`: its markers and the real builds (production clean, experimental rejected) are tested below.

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
const EXPERIMENTAL = [`projectFolder${sep}binding${sep}`, `projectFolder${sep}storage${sep}`, `projectFolder${sep}experimental${sep}`]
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
    // P1-04f-2: the card, its chunk, its texts, its controller and the flag that switches it on (one case per marker)
    ['el chunk de la tarjeta experimental', join('assets', 'VersionedFolderCard-B3jhvNJ0.js'), 'x'],
    ['el nombre de la tarjeta', join('assets', 'app.js'), 'VersionedFolderCard'],
    ['los textos propios de la tarjeta', join('assets', 'app.js'), 'folderStore.title'],
    ['el indicador de compilación', join('assets', 'app.js'), 'import.meta.env.VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE'],
    ['la versión del controlador experimental', join('assets', 'app.js'), 'unifc-experimental-f2'],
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

// ------------------------------------------------------------------------------------------------------------ P1-04f-2: F17 (sources) and F15 (real builds)
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const STATIC_EXPERIMENTAL = /(?:^|\n)\s*(?:import|export)\b[^;'"\n]*?(?:from\s*)?['"]([^'"]*projectFolder\/experimental\/[^'"]*|\.\/experimental\/[^'"]*)['"]/g
const DYNAMIC_EXPERIMENTAL = /\bimport\(\s*['"]([^'"]*experimental\/[^'"]*)['"]\s*\)/g

test('F17 · ninguna importación estática de la zona experimental fuera de ella y exactamente un import() dinámico, en ExportView.tsx', () => {
  const staticImports: string[] = []
  const dynamicImports: string[] = []
  for (const file of walk(src)) {
    if (isExperimental(file)) continue
    const text = stripComments(readFileSync(file, 'utf8'))
    for (const match of text.matchAll(STATIC_EXPERIMENTAL)) staticImports.push(relative(root, file) + ' -> ' + match[1])
    for (const match of text.matchAll(DYNAMIC_EXPERIMENTAL)) dynamicImports.push(relative(root, file).split(sep).join('/') + ' -> ' + match[1])
  }
  assert.deepEqual(staticImports, [])
  assert.deepEqual(dynamicImports, ['src/projectSetup/ExportView.tsx -> ../projectFolder/experimental/VersionedFolderCard'])
})

test('F17 · IFCViewer, main, App y PropertiesDock no mencionan la zona experimental ni el indicador, y nada que una persona pueda activar en producción (URL, localStorage)', () => {
  for (const file of ['IFCViewer.tsx', 'main.tsx', 'App.tsx', join('projectSetup', 'PropertiesDock.tsx')]) {
    assert.equal(/projectFolder\/experimental|VersionedFolderCard|VITE_UNIFC_EXPERIMENTAL|folderStore\./.test(readFileSync(join(src, file), 'utf8')), false, file)
  }
  const bridge = readFileSync(join(src, 'projectSetup', 'ExportView.tsx'), 'utf8')
  // The condition is written INLINE here (so the bundler folds it to false); no other file of the product carries the flag
  assert.ok(bridge.includes("import.meta.env.DEV || import.meta.env.VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE === '1'"))
  assert.equal((stripComments(bridge).match(/VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE/g) ?? []).length, 1)
  assert.equal(/localStorage|sessionStorage|URLSearchParams|location\.(search|hash)/.test(stripComments(bridge)), false, 'nothing a person can switch on')
  const others = walk(src).filter(file => !isExperimental(file) && !file.endsWith('ExportView.tsx') && !/\.test\.ts$/.test(file) && /VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE/.test(readFileSync(file, 'utf8')))
  assert.deepEqual(others.map(file => relative(root, file)), [])
})

test('D27 · npm run build encadena check:dist; build:experimental es aparte, escribe fuera de dist y no encadena la comprobación', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
  assert.match(pkg.scripts.build, /vite build && npm run check:dist$/)
  assert.equal(pkg.scripts['check:dist'], 'node scripts/check-dist.mjs dist')
  assert.match(pkg.scripts['build:experimental'], /build-experimental\.mjs/)
  assert.equal(/check:dist|check-dist/.test(pkg.scripts['build:experimental']), false)
  assert.equal(/build:experimental/.test(pkg.scripts.build), false)
  assert.match(readFileSync(join(root, 'scripts', 'build-experimental.mjs'), 'utf8'), /dist-experimental/)
})

// F15 with REAL builds (about a second each): the production build is clean and has no chunk of the card; the build with the flag HAS the chunk and the markers, and check-dist rejects it
// (the positive control: without it, a clean result could just mean that check-dist looks at the wrong thing)
test('F15 · compilaciones reales: producción limpia y sin chunk; con el indicador sí hay chunk y marcadores, y check:dist lo rechaza', { timeout: 180_000 }, () => {
  const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js')
  const base = mkdtempSync(join(tmpdir(), 'unifc-f15-'))
  const env = { ...process.env }
  delete env.VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE
  const check = (dir: string) => spawnSync(process.execPath, [join(root, 'scripts', 'check-dist.mjs'), dir], { encoding: 'utf8' })
  const assets = (dir: string) => readdirSync(join(dir, 'assets'))

  const production = join(base, 'production')
  const built = spawnSync(process.execPath, [vite, 'build', '--outDir', production, '--emptyOutDir'], { cwd: root, env, encoding: 'utf8' })
  assert.equal(built.status, 0, built.stderr + built.stdout)
  assert.equal(assets(production).some(name => /VersionedFolderCard/i.test(name)), false, 'no chunk of the card in production')
  assert.equal(check(production).status, 0, check(production).stderr)

  const experimental = join(base, 'experimental')
  const builtWithFlag = spawnSync(process.execPath, [join(root, 'scripts', 'build-experimental.mjs'), experimental], { cwd: root, env, encoding: 'utf8' })
  assert.equal(builtWithFlag.status, 0, builtWithFlag.stderr + builtWithFlag.stdout)
  assert.ok(assets(experimental).some(name => /^VersionedFolderCard-.*\.js$/.test(name)), 'the chunk of the card is in the build with the flag')
  const rejected = check(experimental)
  assert.equal(rejected.status, 1, rejected.stdout)
  assert.match(rejected.stderr, /VersionedFolderCard/)
  assert.match(rejected.stderr, /folderStore\./)
  // P1-06c.3: the packages section travels in the same chunk, and its markers (string literals that survive the minifier) are found, so a clean production result means something
  for (const marker of ['store-has-different-file', 'partial-read-only', 'content-hashes-only-not-authenticity', 'unifc-package', 'unifcProvenance', 'data-packages-section', 'packages.relink.confirm']) assert.match(rejected.stderr, new RegExp(marker), `the experimental build holds ${marker}`)
})
