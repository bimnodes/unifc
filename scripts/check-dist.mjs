// Checks that the production build (`dist/`) holds none of the experimental folder storage or its development harness (P1-04e, plan D5):
//  - no file or directory of the harness,
//  - none of the strings that only the experimental modules contain.
// Usage: node scripts/check-dist.mjs [dir]   (default: dist)    Exit: 0 clean · 1 something experimental is in it · 2 the folder does not exist
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const dir = process.argv[2] ?? 'dist'
if (!existsSync(dir) || !statSync(dir).isDirectory()) {
  console.error(`check-dist: ${dir} does not exist: nothing was checked`)
  process.exit(2)
}

// Strings that exist only in the experimental modules and the harness
const MARKERS = [
  'createFolderBinding',
  'FolderBinding',
  'unifc-folder-bindings',
  'manifest-migration-plan',
  'manifest-migration-result',
  'scanManifestBackups',
  'planMigration',
  'duplicate-instance',
  'unpublished-commit',
  'outside-official-history',
  'stale-decision',
  'ambiguous-backups',
  'p1-04e',
  'recovery/manifest',
]

const found = []
function walk(current) {
  for (const name of readdirSync(current)) {
    const path = join(current, name)
    const shown = relative(dir, path).split('\\').join('/')
    if (/harness|p1-04e/i.test(shown)) found.push(`file: ${shown}`)
    if (statSync(path).isDirectory()) walk(path)
    else if (/\.(js|mjs|css|html|json|map|txt|svg)$/i.test(name)) {
      const content = readFileSync(path, 'utf8')
      for (const marker of MARKERS) if (content.includes(marker)) found.push(`${shown}: contains "${marker}"`)
    }
  }
}
walk(dir)

if (found.length > 0) {
  console.error(`check-dist: ${dir} holds experimental code:\n${found.map(item => `  - ${item}`).join('\n')}`)
  process.exit(1)
}
console.log(`check-dist: ${dir} is clean (no harness, none of ${MARKERS.length} experimental markers)`)
