import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readNative, readProjectValues, splitArgs } from './ifcNative.ts'
import { writeSetup } from './ifcSetup.ts'

const ALLOWED = new Set([
  'projectName',
  'projectDescription',
  'buildingName',
  'plotNumber',
  'coordinates',
  'street',
  'postalCity',
  'stateCountry',
  'projectNumber',
])

const bytes = (text: string) => new TextEncoder().encode(text)

const ifc = (project: string, site: string, building: string, extra = '') => `ISO-10303-21;
HEADER;
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCOWNERHISTORY($,$,$,.NOCHANGE.,$,$,$,0);
#2=IFCPROJECT('0YZJ1fD2zA0RJOOnVTk$6c',#1,${project});
#3=IFCPOSTALADDRESS($,$,$,$,('Hauptstraße 1','Hinterhaus'),$,'Berlin','Berlin','10115','Deutschland');
#4=IFCSITE('1YZJ1fD2zA0RJOOnVTk$6c',#1,'Site',$,$,$,$,$,.ELEMENT.,${site});
#5=IFCBUILDING('2YZJ1fD2zA0RJOOnVTk$6c',#1,${building});
${extra}ENDSEC;
END-ISO-10303-21;
`

const full = ifc(
  "'0001','Bürogebäude; Neubau',$,'Neues Verwaltungsgebäude',$",
  '(52,31,12,500000),(13,24,18,0),34.5,\'DE-123/4\',#3',
  "'Haus A',$,$,$,$,$,$,$"
)

test('splitArgs keeps nested lists, quotes and commas inside strings together', () => {
  assert.deepEqual(splitArgs("#1=X('a,b',(1,2,(3,4)),$,'it''s');"), ['\'a,b\'', '(1,2,(3,4))', '$', "'it''s'"])
})

test('reads project, building, site and postal address from their standard places', () => {
  assert.deepEqual(readNative(bytes(full)), {
    projectName: 'Neues Verwaltungsgebäude',
    projectNumber: '0001',
    projectDescription: 'Bürogebäude; Neubau',
    buildingName: 'Haus A',
    plotNumber: 'DE-123/4',
    coordinates: '52.520139, 13.405000',
    street: 'Hauptstraße 1, Hinterhaus',
    postalCity: '10115 Berlin',
    stateCountry: 'Berlin, Deutschland',
  })
})

test('with a LongName, Name is the project number (Revit style)', () => {
  assert.equal(readNative(bytes(full)).projectNumber, '0001')
})

test('"Nicht definiert" means no data in any field', () => {
  const revit = ifc("'XXXX-X',$,$,'Nicht definiert',$", '$,$,$,$,#3', "'B',$,$,$,$,$,$,$").replace("('Hauptstraße 1','Hinterhaus')", "('Nicht definiert')")
  const values = readNative(bytes(revit))

  assert.equal(values.projectName, undefined)
  assert.equal(values.projectNumber, 'XXXX-X')
  assert.equal(values.street, undefined)
})

test('Revit address with shifted slots is put back in order', () => {
  const revit = ifc("'N',$,$,$,$", '$,$,$,$,#3', "'B',$,$,$,$,$,$,$").replace(
    "('Hauptstraße 1','Hinterhaus'),$,'Berlin','Berlin','10115'",
    "('Nicht definiert'),$,'Schellerdamm','21079','Hamburg'"
  )
  const values = readNative(bytes(revit))

  assert.equal(values.street, 'Schellerdamm')
  assert.equal(values.postalCity, '21079 Hamburg')
  assert.equal(values.stateCountry, 'Deutschland')
})

test('a normal address is not reordered', () => {
  const values = readNative(bytes(full))

  assert.equal(values.postalCity, '10115 Berlin')
  assert.equal(values.stateCountry, 'Berlin, Deutschland')
})

test('without a LongName, Name is the project name', () => {
  const noLong = ifc("'Solo Name',$,$,$,$", '$,$,$,$,$', "'B',$,$,$,$,$,$,$")

  assert.equal(readNative(bytes(noLong)).projectName, 'Solo Name')
  assert.equal(readNative(bytes(noLong)).projectNumber, undefined)
})

test('description is read from the project', () => {
  const withDescription = ifc("'N','A nice building',$,$,$", '$,$,$,$,$', "'B',$,$,$,$,$,$,$")

  assert.equal(readNative(bytes(withDescription)).projectDescription, 'A nice building')
})

test('southern and western coordinates are negative', () => {
  const south = ifc("'N',$,$,$,$", '(-33,-51,-54,0),(-70,-39,0,0),$,$,$', "'B',$,$,$,$,$,$,$")

  assert.equal(readNative(bytes(south)).coordinates, '-33.865000, -70.650000')
})

test('encoded characters are decoded', () => {
  const encoded = ifc("'N',$,$,'M\\X2\\00FC\\X0\\ller B\\X2\\00FC\\X0\\ro',$", '$,$,$,$,$', "'B',$,$,$,$,$,$,$")

  assert.equal(readNative(bytes(encoded)).projectName, 'Müller Büro')
})

test('empty, null and default placeholder values are ignored', () => {
  const placeholders = ifc("'UniFC Project',$,$,$,$", '$,$,$,$,$', "'Gebäude',$,$,$,$,$,$,$")

  assert.deepEqual(readNative(bytes(placeholders)), {})
})

test('a file without those entities, or garbage, reads as empty', () => {
  assert.deepEqual(readNative(bytes('DATA;\n#1=IFCWALL($);\nENDSEC;')), {})
  assert.deepEqual(readNative(bytes('not an ifc')), {})
})

test('values saved by this app win over what the file carries natively', () => {
  const saved = writeSetup(bytes(full), { projectName: 'Mi nombre', projectNumber: 'P-9' }, () => 'GUID000000000000000000')
  const values = readProjectValues(saved, ALLOWED)

  assert.equal(values.projectName, 'Mi nombre')
  assert.equal(values.projectNumber, 'P-9')
  assert.equal(values.buildingName, 'Haus A') // native, not overridden
})

test('reading never changes the file', () => {
  const original = bytes(full)
  const copy = original.slice()

  readProjectValues(original, ALLOWED)

  assert.deepEqual(original, copy)
})

test('a site on the equator or the prime meridian keeps its coordinates', () => {
  const equator = ifc("'N',$,$,$,$", '(0,0,0,0),(13,24,18,0),$,$,$', "'B',$,$,$,$,$,$,$")
  const greenwich = ifc("'N',$,$,$,$", '(51,28,38,0),(0,0,0,0),$,$,$', "'B',$,$,$,$,$,$,$")

  assert.equal(readNative(bytes(equator)).coordinates, '0.000000, 13.405000')
  assert.equal(readNative(bytes(greenwich)).coordinates, '51.477222, 0.000000')
})

test('the address is also found on the building when the site has none', () => {
  const onBuilding = ifc("'N',$,$,$,$", '$,$,$,$,$', "'B',$,$,$,$,$,$,$,$,#3")

  assert.equal(readNative(bytes(onBuilding)).postalCity, '10115 Berlin')
  assert.equal(readNative(bytes(onBuilding)).street, 'Hauptstraße 1, Hinterhaus')
})

test('default names are ignored only for names, not for address parts', () => {
  const town = ifc("'N',$,$,$,$", '$,$,$,$,#3', "'B',$,$,$,$,$,$,$").replace("'Berlin','Berlin'", "'Gebäude','Gebäude'")

  assert.equal(readNative(bytes(town)).postalCity, '10115 Gebäude')
})

test('characters outside the BMP written with X4 are decoded', () => {
  const emoji = ifc("'N',$,$,'Haus \\X4\\0001F3E0\\X0\\',$", '$,$,$,$,$', "'B',$,$,$,$,$,$,$")

  assert.equal(readNative(bytes(emoji)).projectName, 'Haus \u{1F3E0}')
})

test('files written in Latin-1 are read correctly too', () => {
  const text = ifc("'N',$,$,'Büro',$", '$,$,$,$,$', "'B',$,$,$,$,$,$,$")
  const latin1 = Uint8Array.from(text, char => char.charCodeAt(0))

  assert.equal(readNative(latin1).projectName, 'Büro')
})
