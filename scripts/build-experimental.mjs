// P1-04f-2 (plan D25, D27) — A build FOR TESTS with the experimental versioned-folder card switched on: the card of the versioned folder replaces the P1-03 one and its chunk
// is in the output. It writes to `dist-experimental/` (never to `dist/`) and does NOT run `check:dist`: that check must FAIL on this output, which is the positive control of F15
// (`node scripts/check-dist.mjs dist-experimental` exits 1).
//   npm run build:experimental            (type-checks first, then builds)    ·   node scripts/build-experimental.mjs [outDir]
import { build } from 'vite'

process.env.VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE = '1'
const outDir = process.argv[2] ?? 'dist-experimental'
await build({ build: { outDir, emptyOutDir: true } })
console.log(`build:experimental: ${outDir} was built WITH the experimental folder store. It is for tests, never for production (check-dist must reject it).`)
