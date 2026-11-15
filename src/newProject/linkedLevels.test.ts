import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encodeText } from '../projectSetup/ifcSetup.ts'
import { readStructureFromText } from '../projectSetup/ifcStructure.ts'
import { lengthUnitToMetre, read, readLinkedLevels } from './linkedLevels.ts'

// A minimal IFC: a project with the given units and a building with the given storeys [name, elevation]
function model(units: string[], storeys: Array<[string, string]>, extra: string[] = []) {
  const lines = [
    "#1=IFCPROJECT('p',$,'P',$,$,$,$,$,#2);",
    '#2=IFCUNITASSIGNMENT((#3,#4,#5));',
    ...units,
    "#10=IFCSITE('s',$,'Site',$,$,$,$,$,$,$,$,$,$,$);",
    "#11=IFCBUILDING('b',$,'Building',$,$,$,$,$,$,$,$,$);",
    ...storeys.map(([name, elevation], i) => `#${20 + i}=IFCBUILDINGSTOREY('s${i}',$,'${name}',$,$,$,$,$,.ELEMENT.,${elevation});`),
    '#12=IFCRELAGGREGATES(\'r1\',$,$,$,#1,(#10));',
    '#13=IFCRELAGGREGATES(\'r2\',$,$,$,#10,(#11));',
    `#14=IFCRELAGGREGATES('r3',$,$,$,#11,(${storeys.map((_, i) => `#${20 + i}`).join(',')}));`,
    ...extra,
  ]

  return `ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`
}

const METRES = ['#3=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);', '#4=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);', '#5=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);']
const MILLIMETRES = ['#3=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);', '#4=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);', '#5=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);']

const levelsOf = (text: string) => {
  const unit = lengthUnitToMetre(text)
  return read(readStructureFromText(text), unit)
}

test('reads five levels in metres, highest first, with their heights', () => {
  const levels = levelsOf(model(METRES, [['EG', '0.'], ['1.OG', '3.'], ['2.OG', '6.'], ['UG1', '-3.'], ['3.OG', '9.5']]))

  assert.deepEqual(levels, [
    { name: '3.OG', elevation: 9.5, height: 3 },
    { name: '2.OG', elevation: 6, height: 3.5 },
    { name: '1.OG', elevation: 3, height: 3 },
    { name: 'EG', elevation: 0, height: 3 },
    { name: 'UG1', elevation: -3, height: 3 },
  ])
})

test('a model in millimetres comes out in metres', () => {
  const levels = levelsOf(model(MILLIMETRES, [['EG', '0.'], ['1.OG', '2800.'], ['2.OG', '5600.']]))

  assert.deepEqual(
    levels?.map(level => [level.name, level.elevation, level.height]),
    [['2.OG', 5.6, 3], ['1.OG', 2.8, 2.8], ['EG', 0, 2.8]]
  )
})

test('the unit is found for metres, millimetres, centimetres and conversion-based feet', () => {
  assert.equal(lengthUnitToMetre(model(METRES, [])), 1)
  assert.equal(lengthUnitToMetre(model(MILLIMETRES, [])), 0.001)
  assert.equal(lengthUnitToMetre(model(['#3=IFCSIUNIT(*,.LENGTHUNIT.,.CENTI.,.METRE.);', '#4=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);', '#5=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);'], [])), 0.01)

  const feet = model(
    ['#3=IFCCONVERSIONBASEDUNIT(#6,.LENGTHUNIT.,\'FOOT\',#7);', '#4=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);', '#5=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);'],
    [],
    ['#6=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);', '#7=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),#8);', '#8=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);']
  )
  assert.equal(lengthUnitToMetre(feet), 0.3048)
})

test('a file that tells no length unit is taken as metres', () => {
  assert.equal(lengthUnitToMetre('ISO-10303-21;\nDATA;\nENDSEC;\n'), 1)
  assert.equal(lengthUnitToMetre(''), 1)
})

test('a model with no storeys gives no levels', () => {
  assert.equal(levelsOf(model(METRES, [])), null)
})

test('storeys without an elevation are left out; with none left there are no levels', () => {
  assert.equal(levelsOf(model(METRES, [['A', '$'], ['B', '$']])), null)
  assert.deepEqual(levelsOf(model(METRES, [['A', '$'], ['EG', '0.']])), [{ name: 'EG', elevation: 0, height: 3 }])
})

test('two storeys at the same height do not give a zero height', () => {
  const levels = levelsOf(model(METRES, [['A', '3.'], ['B', '3.'], ['EG', '0.']]))

  assert.ok(levels)
  assert.ok(levels.every(level => level.height > 0))
})

test('a storey with no name gets its elevation as name', () => {
  const levels = levelsOf(model(METRES, [['', '4.']]))

  assert.equal(levels?.[0].name, '4')
})

test('readLinkedLevels reads straight from the bytes of a file', () => {
  const levels = readLinkedLevels(encodeText(model(MILLIMETRES, [['EG', '0.'], ['1.OG', '3000.']])))

  assert.deepEqual(levels?.map(level => level.elevation), [3, 0])
  assert.equal(readLinkedLevels(encodeText('not an ifc')), null)
})
