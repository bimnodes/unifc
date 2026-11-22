import assert from 'node:assert/strict'
import { test } from 'node:test'
import { label, real, type PsetProperty } from './ifcProjectPset.ts'
import { writeSetupText } from './ifcSetup.ts'
import { writeUnitsText } from './ifcUnits.ts'
import { writeViewsText } from './ifcViews.ts'
import { blindGuids, legacyReplacePset, legacyWriteSetupText } from './ifcWritersLegacyFixture.ts'
import { DEFAULT_UNITS, UNIT_KINDS, UNIT_PROPERTY, UNITS_PSET, addUnitEntities, type ProjectUnits } from './units.ts'
import { STANDARD_VIEW_DEFAULTS, type ViewConfig } from './viewSettings.ts'

// P1-04f-1b · O1 (seguimiento de la auditoría) — CASO FRONTERA de la equivalencia. La duda: al cortar un intervalo del texto original, ¿puede quedar contigua una
// sentencia STEP reconocible que antes estaba partida, o cambiar el resultado de una búsqueda posterior (la cadena antigua buscaba sobre el texto ya acortado)?
// Tres pruebas deterministas, siempre contra la copia congelada de 8e081e7 (ifcWritersLegacyFixture.ts), byte a byte, con GlobalId inyectado determinista:
//  (1) TODAS las permutaciones de los trozos de un conjunto (propiedades, unidades, conjunto, relaciones, otra entidad) con distintos separadores: cada frontera entre
//      intervalos contiguos, en cada orden posible, para los tres escritores (unidades, vistas y panel);
//  (2) intercalados al azar con semilla fija: una sentencia se parte en un espacio y se le mete otra entidad dentro (lo que un corte puede volver a juntar);
//  (3) casos escritos a mano del caso teórico (sentencia del conjunto partida por un intervalo que se corta, aguja `,#id);` y relación recortada).
// Si alguna comparación falla, es una diferencia real de O1: se reproduce el caso mínimo y se detiene el trabajo (no se «arregla» aquí).

const counter = () => {
  let n = 0
  return () => `G${String(++n).padStart(21, '0')}`
}
const U: ProjectUnits = { length: 'ft', area: 'm2', volume: 'l', angle: 'deg' }
const V: ViewConfig = { defaults: { '400': { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 } }, views: {} }
const unitProps = (units: ProjectUnits): PsetProperty[] => UNIT_KINDS.map(kind => ({ name: UNIT_PROPERTY[kind], value: label(units[kind]), unit: add => addUnitEntities(add, kind, units[kind]) }))
const metre = (add: (entity: string) => number) => add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')
const viewProperties = (config: ViewConfig): PsetProperty[] => {
  const out: PsetProperty[] = []
  for (const [code, d] of Object.entries(config.defaults)) {
    if (JSON.stringify(d) === JSON.stringify(STANDARD_VIEW_DEFAULTS)) continue
    for (const [key, value] of [['CutHeight', d.cut], ['BottomOffset', d.bottomOffset], ['TopOffset', d.topOffset]] as const) {
      out.push({ name: `Default.${code}.${key}`, value: real('IFCLENGTHMEASURE', value), unit: metre })
    }
    out.push({ name: `Default.${code}.Scale`, value: label(d.scale === null ? 'fit' : String(d.scale)) })
  }
  return out
}

type Family = 'units' | 'views' | 'setup'
const run = (impl: 'current' | 'legacy', family: Family, text: string): string => {
  const g = counter()
  if (family === 'setup') return impl === 'current' ? writeSetupText(text, { projectNumber: 'P-9' }, g) : legacyWriteSetupText(text, { projectNumber: 'P-9' }, g)
  if (family === 'units') return impl === 'current' ? writeUnitsText(text, U, g) : legacyReplacePset(text, UNITS_PSET, unitProps(U), g)
  // writeViewsText builds the same list from the config; the frozen copy is given the equivalent one (only 'Default.400.*' names matter to the removal)
  return impl === 'current' ? writeViewsText(text, V, g) : legacyReplacePset(text, 'Pset_UniFC_ViewSettings', viewProperties(V), g)
}
// text, or the error message
const outcome = (impl: 'current' | 'legacy', family: Family, text: string): string => {
  try {
    const once = run(impl, family, text)
    return blindGuids(`${once}0000${run(impl, family, once)}`) // a second save on the result too
  } catch (error) {
    return `ERR:${(error as Error).message}`
  }
}

const HEAD = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a','2026-01-01T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('0aaaaaaaaaaaaaaaaaaaaa',$,'P',$,$,$,$,(#2),#3);\n#2=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#4,$);\n#3=IFCUNITASSIGNMENT((#5));\n#4=IFCAXIS2PLACEMENT3D(#6,$,$);\n#5=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);\n#6=IFCCARTESIANPOINT((0.,0.,0.));\n`
const TAIL = 'ENDSEC;\nEND-ISO-10303-21;\n'
const doc = (tokens: string[], separator: string) => `${HEAD}${tokens.join(separator)}${separator === '' ? '' : '\n'}${TAIL}`

// Los trozos de un conjunto ya guardado, por familia (el nombre del conjunto y de las propiedades cambia con el escritor)
function tokens(family: Family): Record<string, string> {
  const set = family === 'units' ? 'Pset_UniFC_ProjectUnits' : family === 'views' ? 'Pset_UniFC_ViewSettings' : 'Pset_UniFC_ProjectSetup'
  const [n1, n2] = family === 'units' ? ['LengthUnit', 'AreaUnit'] : family === 'views' ? ['Default.400.CutHeight', 'Default.400.Scale'] : ['projectNumber', 'street']
  const value = (v: string) => (family === 'setup' ? `IFCTEXT('${v}')` : `IFCLABEL('${v}')`)
  return {
    P1: `#102=IFCPROPERTYSINGLEVALUE('${n1}',$,${value('a')},${family === 'setup' ? '$' : '#101'});`,
    U1: `#101=IFCSIUNIT(*,.LENGTHUNIT.,.CENTI.,.METRE.);`,
    P2: `#107=IFCPROPERTYSINGLEVALUE('${n2}',$,${value('b')},${family === 'setup' ? '$' : '#104'});`,
    U2: `#104=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);`,
    S: `#110=IFCPROPERTYSET('0bbbbbbbbbbbbbbbbbbbbb',$,'${set}',$,(#102,#107));`,
    R: `#111=IFCRELDEFINESBYPROPERTIES('0ccccccccccccccccccccc',$,$,$,(#1),#110);`,
    F: `#120=IFCCARTESIANPOINT((1.,2.,3.));`,
  }
}
// La variante con cadena de unidad convertida (IFCDIMENSIONALEXPONENTS → IFCMEASUREWITHUNIT → IFCCONVERSIONBASEDUNIT)
function chainTokens(family: Family): Record<string, string> {
  const base = tokens(family)
  return {
    P2: base.P2.replace('#104);', '#106);'),
    D: `#103=IFCDIMENSIONALEXPONENTS(2,0,0,0,0,0,0);`,
    U: `#104=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);`,
    M: `#105=IFCMEASUREWITHUNIT(IFCAREAMEASURE(0.09),#104);`,
    C: `#106=IFCCONVERSIONBASEDUNIT(#103,.AREAUNIT.,'SQUARE FOOT',#105);`,
    S: base.S.replace('(#102,#107)', '(#107)'),
    R: base.R,
  }
}

function* permutations<T>(items: T[]): Generator<T[]> {
  if (items.length <= 1) {
    yield items
    return
  }
  for (let i = 0; i < items.length; i++) {
    for (const rest of permutations([...items.slice(0, i), ...items.slice(i + 1)])) yield [items[i], ...rest]
  }
}

// Cuenta las llamadas a replace de una ejecución: > 0 significa que la cadena antigua (respaldo) atendió el caso
function usedStepwise(fn: () => void): boolean {
  const original = String.prototype.replace
  let calls = 0
  String.prototype.replace = function (this: string, ...args: Parameters<typeof original>) {
    calls++
    return original.apply(this, args)
  } as typeof original
  try {
    fn()
  } catch {
    // errors are compared elsewhere
  }
  String.prototype.replace = original
  return calls > 0
}

test('O1 frontera · todas las permutaciones de los trozos de un conjunto y varios separadores: mismos bytes que la copia congelada', () => {
  let docs = 0
  let fast = 0
  let slow = 0
  const families: Family[] = ['units', 'views', 'setup']
  for (const family of families) {
    const sets: Array<Record<string, string>> = [tokens(family), ...(family === 'units' ? [chainTokens(family)] : [])]
    if (family === 'setup') {
      // another relation that also names the old set among its objects, and another set that shares a property
      const t = tokens(family)
      sets.push({ P1: t.P1, P2: t.P2, S: t.S, R: t.R, R2: `#112=IFCRELDEFINESBYPROPERTIES('0ddddddddddddddddddddd',$,$,$,(#1,#110),#113);`, G: `#113=IFCPROPERTYSET('0eeeeeeeeeeeeeeeeeeeee',$,'Pset_Other',$,(#102));`, F: t.F })
    }
    for (const set of sets) {
      for (const order of permutations(Object.values(set))) {
        for (const separator of ['\n', '', ' \n ']) {
          const text = doc(order, separator)
          const now = outcome('current', family, text)
          assert.equal(now, outcome('legacy', family, text), `${family} ${JSON.stringify(order.map(token => token.slice(0, 5)))} sep=${JSON.stringify(separator)}`)
          docs++
          if (docs % 7 === 0 && usedStepwise(() => run('current', family, text))) slow++
          else if (docs % 7 === 0) fast++
        }
      }
    }
  }
  assert.ok(docs > 40000, `solo ${docs} documentos`)
  // the sample must exercise both paths
  assert.ok(fast > 0 && slow > 0, `ruta rápida ${fast}, respaldo ${slow}`)
})

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Las mismas sentencias con espacios entre sus partes, para que se puedan partir sin cambiar lo que son
const spaced = (statement: string) => statement.replace(/([(),=])/g, ' $1 ').replace(/\s+;$/, ' ;')

// Lo mismo con un `;` y espacios dentro de las cadenas STEP (un corte colocado dentro de una cadena, o un `;` que no termina la sentencia)
const stringy = (statement: string) =>
  statement.replace(/IFC(LABEL|TEXT)\('([^']*)'/, "IFC$1('$2 ; x y'").replace(/'(LengthUnit|AreaUnit|projectNumber|street|Default\.400\.[A-Za-z]+)'/, "'$1 ; n'")

// HISTORIA: este generador (y los dos mínimos de más abajo) encontró en e48d0ec una diferencia real: al cortar un intervalo que estaba ENTRE el número de una entidad y su `=` (o entre
// el `#n` de una relación y `=IFCRELDEFINESBYPROPERTIES(`), el texto acortado de la cadena antigua unía las dos mitades en una sentencia nueva que una búsqueda posterior reconocía y
// borraba, y O1 (que busca en el texto original) no. Se corrigió con una guarda en `Cuts.add()`: el texto anterior al intervalo debe terminar en `;`; un intervalo que empieza a media
// sentencia manda el caso a la cadena antigua. Estas tres pruebas estaban en `todo` y ahora son activas.

test('O1 frontera · 12 000 intercalados al azar (semilla fija): una sentencia partida en un espacio, también dentro de cadenas con `;`, con otra entidad dentro', () => {
  const extra = process.env.O1_INTERLEAVE_SEED !== undefined // a longer run with another seed (scripts/o1-fuzz-trace.mjs --interleave)
  const per = extra ? Number(process.env.O1_INTERLEAVE_N ?? 4000) : 4000
  const random = mulberry32(extra ? Number(process.env.O1_INTERLEAVE_SEED) : 20261121)
  let docs = 0
  for (const family of ['units', 'views', 'setup'] as Family[]) {
    for (let i = 0; i < per; i++) {
      const base = random() < 0.5 ? tokens(family) : { ...tokens(family), ...(family === 'units' ? chainTokens(family) : {}) }
      let pieces = Object.values(base).map(token => (random() < 0.3 ? stringy(spaced(token)) : random() < 0.5 ? spaced(token) : token))
      // pieces may repeat (duplicate sentences) or be dropped
      if (random() < 0.3) pieces = [...pieces, pieces[Math.floor(random() * pieces.length)]]
      if (random() < 0.3) pieces.splice(Math.floor(random() * pieces.length), 1)
      pieces = pieces.sort(() => random() - 0.5)
      // insert one piece inside another at a space
      for (let n = Math.floor(random() * 3); n > 0; n--) {
        const host = Math.floor(random() * pieces.length)
        const guest = pieces.splice(Math.floor(random() * pieces.length), 1)[0]
        const at = Math.min(host, pieces.length - 1)
        // one in three: split anywhere in the statement (mid-token), not only at a space
        const spaces = [...pieces[at].matchAll(random() < 0.33 ? /(?=.)/gs : / /g)].map(match => match.index as number)
        if (spaces.length === 0) {
          pieces.push(guest)
          continue
        }
        const cut = spaces[Math.floor(random() * spaces.length)]
        pieces[at] = `${pieces[at].slice(0, cut + 1)}${guest}\n${pieces[at].slice(cut + 1)}`
      }
      const text = doc(pieces, random() < 0.5 ? '\n' : ' ')
      assert.equal(outcome('current', family, text), outcome('legacy', family, text), `interleaved ${family} #${i}:\n${text.slice(HEAD.length)}`)
      docs++
    }
  }
  assert.equal(docs, 3 * per)
  if (extra) console.log(`O1_INTERLEAVE_RESULT ${JSON.stringify({ seed: Number(process.env.O1_INTERLEAVE_SEED), perFamily: per, documents: docs })}`)
})

// Los dos casos mínimos de la diferencia (uno por escritor). `legacy` = copia congelada de 8e081e7.
const wrapMinimal = (body: string) => `DATA;
#1=IFCPROJECT('0aaaaaaaaaaaaaaaaaaaaa',$,'P',$,$,$,$,(#2),#3);
${body}ENDSEC;
END-ISO-10303-21;
`

test('O1 frontera · MÍNIMO unidades: «#104 » + propiedad que se corta + «=IFCSIUNIT(…)» (la cadena antigua une `#104 =IFCSIUNIT` y lo borra como unidad de la propiedad)', () => {
  const text = wrapMinimal(`#104 #107=IFCPROPERTYSINGLEVALUE('AreaUnit',$,IFCLABEL('b'),#104);
=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);
#110=IFCPROPERTYSET('G',$,'Pset_UniFC_ProjectUnits',$,(#107));
`)
  assert.equal(blindGuids(run('current', 'units', text)), blindGuids(run('legacy', 'units', text)))
})

test('O1 frontera · MÍNIMO panel: «#211 » + propiedad que se corta + «=IFCRELDEFINESBYPROPERTIES(…)» (la cadena antigua une la relación y la borra)', () => {
  const text = wrapMinimal(`#201=IFCPROPERTYSINGLEVALUE('projectNumber',$,IFCTEXT('x'),$);
#210=IFCPROPERTYSET('G',$,'Pset_UniFC_ProjectSetup',$,(#201));
#211 #201=IFCPROPERTYSINGLEVALUE('projectNumber',$,IFCTEXT('y'),$);
=IFCRELDEFINESBYPROPERTIES('H',$,$,$,(#1),#210);
`)
  assert.equal(blindGuids(run('current', 'setup', text)), blindGuids(run('legacy', 'setup', text)))
})

test('O1 frontera · casos a mano: sentencia del conjunto partida por un intervalo que se corta, aguja `,#id);` y relación recortada', () => {
  const t = tokens('units')
  const real = t.S
  // A + B = la sentencia real, y entre A y B hay una propiedad que se corta; delante de la real
  const splitA = real.slice(0, real.indexOf('(#102,') + '(#102,'.length)
  const splitB = real.slice(splitA.length)
  const cases: Record<string, string> = {
    'split-set-then-real-set': doc([`${splitA}\n${t.P1}\n${splitB}`, t.P1, t.U1, t.P2, t.U2, real, t.R], '\n'),
    'split-set-with-space-then-real': doc([`${spaced(splitA)} ${t.P2} ${spaced(splitB)}`, t.P1, t.U1, t.P2, t.U2, real, t.R], '\n'),
    'needle-straddles-a-cut': doc([t.P1, t.U1, t.P2, t.U2, real, `#111=IFCRELDEFINESBYPROPERTIES('0ccccccccccccccccccccc',$,$,$,(#1),\n${t.P2}\n#110);`, t.R], '\n'),
    'relation-keyword-inside-a-cut': doc([t.P1, t.U1, t.P2, t.U2, real, `#130=IFCRELDEFINESBYPROPERTIES('x',$,$,$,(#1),\n${t.P1}\n#110);`], '\n'),
    'relation-start-after-a-cut-without-space': doc([t.P1, t.U1, t.P2, t.U2, real, `${t.P1}${t.R}`], ''),
    'cut-then-relation-glued': doc([t.P2, t.U2, `${t.P1}${t.R}`, t.U1, real], '\n'),
    'set-twice-second-split': doc([t.P1, t.U1, t.P2, t.U2, real, `${splitA}\n${t.P2}\n${splitB}`, t.R], '\n'),
    'same-property-id-twice': doc([t.P1, t.P1, t.U1, t.U1, t.P2, t.U2, real, t.R], '\n'),
  }
  for (const [name, text] of Object.entries(cases)) {
    for (const family of ['units', 'setup'] as Family[]) {
      const source = family === 'setup' ? text.replace(/Pset_UniFC_ProjectUnits/g, 'Pset_UniFC_ProjectSetup') : text
      assert.equal(outcome('current', family, source), outcome('legacy', family, source), `${name} / ${family}`)
    }
  }
})

test('O1 integridad · la eliminación de una unidad compartida con el proyecto es PREEXISTENTE (main la tiene) y O1 no la agrava', () => {
  // The property points at the project's own length unit #5 (also referenced by the IfcUnitAssignment #3): the old chain deletes #5 and leaves #3 dangling.
  const shared = `${HEAD}#102=IFCPROPERTYSINGLEVALUE('LengthUnit',$,IFCLABEL('mm'),#5);\n#110=IFCPROPERTYSET('0bbbbbbbbbbbbbbbbbbbbb',$,'Pset_UniFC_ProjectUnits',$,(#102));\n#111=IFCRELDEFINESBYPROPERTIES('0ccccccccccccccccccccc',$,$,$,(#1),#110);\n${TAIL}`
  const defined = (text: string) => new Set([...text.matchAll(/^#(\d+)=/gm)].map(match => match[1]))
  const dangling = (text: string) => [...new Set([...text.slice(text.indexOf('DATA;')).matchAll(/#(\d+)/g)].map(match => match[1]))].filter(id => !defined(text).has(id))

  const before = legacyReplacePset(shared, UNITS_PSET, unitProps(DEFAULT_UNITS), counter())
  const now = writeUnitsText(shared, DEFAULT_UNITS, counter())
  assert.equal(blindGuids(now), blindGuids(before))
  assert.deepEqual([...defined(shared)].filter(id => !defined(now).has(id)), [...defined(shared)].filter(id => !defined(before).has(id)))
  assert.ok(!defined(now).has('5'), 'the project unit entity #5 is deleted (pre-existing behaviour)')
  assert.deepEqual(dangling(now), dangling(before))
  assert.deepEqual(dangling(shared), [])
  assert.ok(dangling(now).includes('5'), 'the IfcUnitAssignment now points at a missing entity (pre-existing defect, documented, not fixed here)')
})

test('O1 frontera · `;` dentro de cadenas STEP: todas las permutaciones, con el `;` en el valor, en el nombre, en el GlobalId del conjunto y de la relación', () => {
  let docs = 0
  for (const family of ['units', 'setup'] as Family[]) {
    const base = tokens(family)
    const set = {
      P1: base.P1.replace(/IFC(LABEL|TEXT)\('a'\)/, "IFC$1('a;b ; c')"),
      P2: base.P2.replace(/'(AreaUnit|street)'/, "'$1;x'"),
      U: base.U2,
      S: base.S.replace("'0bbbbbbbbbbbbbbbbbbbbb'", "'0b;bbbbbbbbbbbbbbbbbbb'"),
      R: base.R.replace("'0ccccccccccccccccccccc'", "'0c ; ccccccccccccccccccc'"),
      F: `#120=IFCLABEL('x;y;z');`,
    }
    for (const order of permutations(Object.values(set))) {
      for (const separator of ['\n', '', ' ; ']) {
        const text = doc(order, separator)
        assert.equal(outcome('current', family, text), outcome('legacy', family, text), `${family} ${JSON.stringify(order.map(token => token.slice(0, 5)))} sep=${JSON.stringify(separator)}`)
        docs++
      }
    }
  }
  assert.equal(docs, 2 * 720 * 3)
})

test('O1 frontera · fronteras entre rangos contiguos: bloques de 2 a 6 sentencias del conjunto seguidas, con y sin espacio entre ellas y un cuerpo ajeno', () => {
  let docs = 0
  for (const family of ['units', 'views', 'setup'] as Family[]) {
    const t = tokens(family)
    const block = [t.P1, t.U1, t.P2, t.U2, t.S, t.R]
    for (let size = 2; size <= 6; size++) {
      for (let from = 0; from + size <= block.length; from++) {
        for (const glue of ['', '\n', '\n\n', ' ', '\r\n']) {
          for (const around of [[], [t.F], [`#121=IFCLABEL('a;b');`, t.F]]) {
            const rest = block.filter((_, i) => i < from || i >= from + size)
            const text = doc([...around, ...block.slice(from, from + size), ...rest, ...around], glue)
            assert.equal(outcome('current', family, text), outcome('legacy', family, text), `${family} block ${from}+${size} glue=${JSON.stringify(glue)}`)
            docs++
          }
        }
      }
    }
  }
  assert.ok(docs > 400)
})

test('O1 control · los dos mínimos usan el respaldo (la cadena antigua) y un IFC normal usa la ruta rápida, sin ninguna sustitución', () => {
  const minimalUnits = wrapMinimal(`#104 #107=IFCPROPERTYSINGLEVALUE('AreaUnit',$,IFCLABEL('b'),#104);\n=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);\n#110=IFCPROPERTYSET('G',$,'Pset_UniFC_ProjectUnits',$,(#107));\n`)
  const minimalSetup = wrapMinimal(`#201=IFCPROPERTYSINGLEVALUE('projectNumber',$,IFCTEXT('x'),$);\n#210=IFCPROPERTYSET('G',$,'Pset_UniFC_ProjectSetup',$,(#201));\n#211 #201=IFCPROPERTYSINGLEVALUE('projectNumber',$,IFCTEXT('y'),$);\n=IFCRELDEFINESBYPROPERTIES('H',$,$,$,(#1),#210);\n`)
  assert.ok(usedStepwise(() => run('current', 'units', minimalUnits)), 'units minimal: el respaldo debe atender el caso')
  assert.ok(usedStepwise(() => run('current', 'setup', minimalSetup)), 'setup minimal: el respaldo debe atender el caso')

  for (const family of ['units', 'views', 'setup'] as Family[]) {
    const t = tokens(family)
    const normal = doc([t.P1, t.U1, t.P2, t.U2, t.S, t.R, t.F], '\n')
    assert.ok(!usedStepwise(() => run('current', family, normal)), `${family}: un archivo normal debe usar la ruta rápida`)
    for (const variant of [normal.replace(/\n/g, '\r\n'), normal.replace(/\n(?=#)/g, ''), normal.replace(/\n(?=#)/g, '\n\n')]) {
      assert.ok(!usedStepwise(() => run('current', family, variant)), `${family}: CRLF, una línea o líneas en blanco siguen en la ruta rápida`)
    }
  }
})
