// Writes the Vorlage «HLS» (Kategorie > Untergruppe > Objekt, no Anlage) as an IFC file the Vorlage view can open.
//   node scripts/make-vorlage-ifc.mjs [out]      default: vorlagen/Vorlage-Anlagenstruktur-HLS.ifc
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, basename } from 'node:path'
import { applyVorlage, EMPTY_FLAT } from '../src/anlagen/model.ts'
import { VORLAGE_TGA, VORLAGE_TGA_TITLE } from '../src/anlagen/vorlageTga.ts'
import { writeVorlageIfc } from '../src/anlagen/vorlageIfc.ts'

const out = process.argv[2] ?? 'vorlagen/Vorlage-Anlagenstruktur-HLS.ifc'
let n = 0
const state = applyVorlage({ id: 'hls-flat', name: VORLAGE_TGA_TITLE, nodes: VORLAGE_TGA }, () => `v${++n}`, EMPTY_FLAT)
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, writeVorlageIfc(state, VORLAGE_TGA_TITLE, basename(out)))
console.log(`${out}: ${Object.keys(state.nodes).length} nodes`)
