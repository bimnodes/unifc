// Checks that the production build (`dist/`) holds none of the experimental folder storage, its versioned-folder card or its development harness (P1-04e plan D5; P1-04f plan D25-D27):
//  - no file or directory of the harness, and no chunk of the experimental card (`VersionedFolderCard-<hash>.js`),
//  - none of the strings that only the experimental modules contain (the controller, the manifest migration, the card, its own texts and the build flag that switches it on).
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
  // P1-04f-2: the experimental card and what switches it on
  'VersionedFolderCard',
  'folderStore.',
  'VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE',
  'unifc-experimental-f2',
  // P2.0: the Anlagenstruktur prototype and the flag that switches it on (never in production)
  'VITE_UNIFC_P2_ANLAGEN',
  'unifc-p2-anlagen-prototype',
  // The Concepto screens (prototype): lazy chunk behind the same flag
  'concept-continue',
  // P1-06: the package engine and the experimental integration (restoring files, relinking, partial recoveries)
  // (string literals and property names: identifiers do not survive the minifier, so those would guard nothing)
  'content-hashes-only-not-authenticity',
  'head-references-only',
  'store-has-different-file',
  'store-content-unknown',
  'name-collision',
  'unifcProvenance',
  'partial-read-only',
  'unifc-package',
  // only the packages section itself holds these (an attribute and a key of its texts): their presence in a build means the section is in it
  'data-packages-section',
  'packages.relink.confirm',
]

const found = []
function walk(current) {
  for (const name of readdirSync(current)) {
    const path = join(current, name)
    const shown = relative(dir, path).split('\\').join('/')
    if (/harness|p1-04e|VersionedFolderCard/i.test(shown)) found.push(`file: ${shown}`)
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
