import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readDocumentsFromText, readStructureFromText } from '../projectSetup/ifcStructure.ts'
import { generateProjectIfc } from './generateProjectIfc.ts'
import { build } from './levels.ts'

const make = (language: 'de' | 'en' | 'es' = 'de', references: { name: string; kind: 'linked-model' | 'attachment' }[] = []) =>
  generateProjectIfc({ name: 'Residencial Los Almendros', language, levels: build(2, 3, language), references })

const tree = (text: string) => readStructureFromText(text)[0]

test('writes an IFC4 file with the project, its site and its building', () => {
  const text = make()
  const project = tree(text)

  assert.match(text, /FILE_SCHEMA\(\('IFC4'\)\)/)
  assert.equal(project.type, 'IFCPROJECT')
  assert.equal(project.name, 'Residencial Los Almendros')
  assert.equal(project.children[0].type, 'IFCSITE')
  assert.equal(project.children[0].children[0].type, 'IFCBUILDING')
})

test('2 below and 3 above gives six floors from -6 to +9 with their names', () => {
  const floors = tree(make()).children[0].children[0].children

  assert.deepEqual(floors.map(floor => floor.name), ['-2. Untergeschoss', '-1. Untergeschoss', 'Erdgeschoss', '1. Obergeschoss', '2. Obergeschoss', '3. Obergeschoss'])
  assert.deepEqual(floors.map(floor => floor.elevation), [-6, -3, 0, 3, 6, 9])
})

test('site, building and floors are named in the project language', () => {
  const names = (language: 'de' | 'en' | 'es') => {
    const site = tree(make(language)).children[0]
    return [site.name, site.children[0].name, site.children[0].children[2].name]
  }

  assert.deepEqual(names('de'), ['Grundstück', 'Gebäude', 'Erdgeschoss'])
  assert.deepEqual(names('en'), ['Site', 'Building', 'Ground floor'])
  assert.deepEqual(names('es'), ['Parcela', 'Edificio', 'Planta baja'])
})

test('names with quotes and accents survive the round trip', () => {
  const text = generateProjectIfc({ name: "O'Brien & Müller", language: 'de', levels: build(0, 0, 'de'), references: [] })

  assert.equal(tree(text).name, "O'Brien & Müller")
})

test('holds no geometry: only the spatial structure', () => {
  const text = make('de', [{ name: 'modelo.ifc', kind: 'linked-model' }])

  assert.doesNotMatch(
    text,
    /IFCPRODUCTDEFINITIONSHAPE|IFCSHAPEREPRESENTATION|IFCEXTRUDEDAREASOLID|IFCFACETEDBREP|IFCPOLYLINE|IFCTRIANGULATEDFACESET|IFCWALL|IFCSLAB/
  )
})

test('writes one document reference per file, marked as linked model or attachment', () => {
  const docs = readDocumentsFromText(
    make('de', [
      { name: 'estructura.ifc', kind: 'linked-model' },
      { name: 'planta 1.pdf', kind: 'attachment' },
      { name: 'solar.dwg', kind: 'attachment' },
    ])
  )

  assert.deepEqual(
    docs.map(doc => [doc.location, doc.description]),
    [
      ['estructura.ifc', 'unifc:linked-model'],
      ['planta 1.pdf', 'unifc:attachment'],
      ['solar.dwg', 'unifc:attachment'],
    ]
  )
})

test('no references writes no document entities', () => {
  assert.doesNotMatch(make(), /IFCDOCUMENTREFERENCE|IFCRELASSOCIATESDOCUMENT/)
})

test('every call writes new GlobalIds', () => {
  const ids = (text: string) => [...text.matchAll(/=IFC[A-Z]+\('([0-9A-Za-z_$]{22})'/g)].map(match => match[1])
  const first = ids(make())

  assert.ok(first.length > 6)
  assert.equal(new Set(first).size, first.length)
  assert.equal(ids(make()).some(id => first.includes(id)), false)
})

test('elevations keep their millimetres and are always written as STEP reals', () => {
  const real = (elevation: number) => {
    const text = generateProjectIfc({
      name: 'X',
      language: 'de',
      levels: [{ name: 'EG', elevation, height: 3 }],
      references: [],
    })
    return text.match(/IFCBUILDINGSTOREY\([^;]*,\.ELEMENT\.,([^)]*)\)/)![1]
  }

  assert.equal(real(2.675), '2.675')
  assert.equal(real(3), '3.')
  assert.equal(real(-3), '-3.')
  assert.equal(real(Number.NaN), '0.')
})
