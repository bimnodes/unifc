// P1-04f-1b · O1 — Scenarios for the memory measurements: the same generated IFC (same size) with or without what makes O1 fall back to the sequential chain of replacements.
//   plain             the generated IFC as is (no earlier set: the first units save removes nothing)
//   semicolon         an earlier VIEW-settings set whose level name contains a ';' (a STEP string with a semicolon): the old property pattern stops at that ';', so O1 must use the
//                     sequential chain when the views are saved again (the units and the setup set stay regular)
//   existing-regular  an earlier units set (written by the tree's own writer) that O1 removes in one pass at the first units save
//   existing-shared   the same, plus a second set of the same name that shares its properties: O1 must use the sequential chain for it (the cost the code had before O1)
// Uses the writers of the tree it runs in (the file is identical for any tree: the writers did not change the bytes).
import { decodeBytes, encodeText } from '../../src/projectSetup/ifcSetup.ts'
import { writeUnitsText } from '../../src/projectSetup/ifcUnits.ts'
import { writeViewsText } from '../../src/projectSetup/ifcViews.ts'

export const SCENARIOS = ['plain', 'semicolon', 'existing-regular', 'existing-shared']

export function setupValue(_scenario, i) {
  return `P-${i}`
}

export function applyScenario(bytes, scenario) {
  if (scenario === 'plain') return bytes
  let n = 0
  if (scenario === 'semicolon') {
    const config = { defaults: { 400: { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 } }, views: { '400|L1': { cut: 1.1, bottomOffset: 0, topOffset: 0, scale: null, baseLevel: 'Level;1', topLevel: 'Top', locked: false } } }
    return encodeText(writeViewsText(decodeBytes(bytes), config, () => `S${String(++n).padStart(21, '0')}`))
  }
  let text = writeUnitsText(decodeBytes(bytes), { length: 'mm', area: 'm2', volume: 'm3', angle: 'rad' }, () => `S${String(++n).padStart(21, '0')}`)
  if (scenario === 'existing-shared') {
    const set = /#(\d+)=IFCPROPERTYSET\('[^']*',[^,]*,'Pset_UniFC_ProjectUnits',\$,\(([^)]*)\)\);/.exec(text.slice(text.lastIndexOf('Pset_UniFC_ProjectUnits') - 200))
    if (!set) throw new Error('no units set to duplicate')
    let top = 0
    for (const match of text.slice(text.length - 20000).matchAll(/^#(\d+)=/gm)) top = Math.max(top, Number(match[1]))
    const end = text.lastIndexOf('ENDSEC;')
    text = `${text.slice(0, end)}#${top + 1}=IFCPROPERTYSET('0dddddddddddddddddddd1',$,'Pset_UniFC_ProjectUnits',$,(${set[2]}));\n#${top + 2}=IFCRELDEFINESBYPROPERTIES('0dddddddddddddddddddd2',$,$,$,(#1),#${top + 1});\n${text.slice(end)}`
  }
  return encodeText(text)
}
