import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readNative } from './ifcNative.ts'
import { writeNative, writeProject } from './ifcNativeWrite.ts'
import { decodeBytes } from './ifcSetup.ts'

const bytes = (text: string) => new TextEncoder().encode(text)
const text = (data: Uint8Array) => decodeBytes(data)
const unchanged = (out: Uint8Array, original: string) => assert.deepEqual(out, bytes(original))

const ifc = (project: string, site: string, building: string, extra = '') => `ISO-10303-21;
HEADER;
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCOWNERHISTORY($,$,$,.NOCHANGE.,$,$,$,0);
#2=IFCPROJECT('0YZJ1fD2zA0RJOOnVTk$6c',#1,${project});
#4=IFCSITE('1YZJ1fD2zA0RJOOnVTk$6c',#1,'Site',$,$,$,$,$,.ELEMENT.,${site});
#5=IFCBUILDING('2YZJ1fD2zA0RJOOnVTk$6c',#1,${building});
${extra}ENDSEC;
END-ISO-10303-21;
`

const empty = () => ifc("'UniFC Project',$,$,$,$,$,$,$,$", '$,$,$,$,$', "'Gebäude',$,$,$,$,$,$,$,$,$,$,$")

test('name, description, building and plot are written to their standard attributes', () => {
  const out = writeNative(bytes(empty()), {
    projectName: 'Büro Süd',
    projectDescription: 'Neubau; Phase 1',
    buildingName: 'Haus A',
    plotNumber: 'DE-123/4',
  })

  assert.deepEqual(readNative(out), {
    projectName: 'Büro Süd',
    projectDescription: 'Neubau; Phase 1',
    buildingName: 'Haus A',
    plotNumber: 'DE-123/4',
  })
  assert.ok([...text(out)].every(char => char.charCodeAt(0) < 128))
})

test('with a LongName the name goes to LongName and the number to Name', () => {
  const revit = ifc("'XXXX-X',$,$,'Alt',$,$,$,$,$", '$,$,$,$,$', "'B',$,$,$,$,$,$,$,$,$,$,$")
  const out = writeNative(bytes(revit), { projectName: 'Neu', projectNumber: 'P-9' })

  assert.match(text(out), /IFCPROJECT\('[^']+',#1,'P-9',\$,\$,'Neu'/)
  assert.deepEqual(readNative(out).projectName, 'Neu')
  assert.deepEqual(readNative(out).projectNumber, 'P-9')
})

test('without a LongName the number is not written natively', () => {
  const out = writeNative(bytes(empty()), { projectNumber: 'P-9' })

  unchanged(out, empty())
})

test('coordinates round-trip, also negative and on the equator', () => {
  for (const coordinates of ['52.520139, 13.405000', '-33.865000, -70.650000', '0.000000, 13.405000', '-0.500000, 0.000000']) {
    assert.equal(readNative(writeNative(bytes(empty()), { coordinates })).coordinates, coordinates)
  }
})

test('coordinates that are not two valid numbers are ignored', () => {
  for (const coordinates of ['abc', '91, 10', '10, 181', '1, 2, 3']) {
    unchanged(writeNative(bytes(empty()), { coordinates }), empty())
  }
})

test('an address is created on the site when the file has none', () => {
  const out = writeNative(bytes(empty()), {
    street: 'Hauptstraße 1',
    postalCity: '10115 Berlin',
    stateCountry: 'Berlin, Deutschland',
  })

  assert.match(text(out), /#6=IFCPOSTALADDRESS\(/)
  assert.deepEqual(readNative(out), {
    street: 'Hauptstraße 1',
    postalCity: '10115 Berlin',
    stateCountry: 'Berlin, Deutschland',
  })
})

test("an existing address is reused and Revit's shifted slots end up in order", () => {
  const revit = ifc("'N',$,$,$,$,$,$,$,$", '$,$,$,$,#3', "'B',$,$,$,$,$,$,$,$,$,$,$", "#3=IFCPOSTALADDRESS($,$,$,$,('Nicht definiert'),$,'Schellerdamm','21079','Hamburg','Deutschland');\n")
  const out = writeNative(bytes(revit), { street: 'Neue Str. 5' })
  const read = readNative(out)

  assert.equal(read.street, 'Neue Str. 5')
  assert.equal(read.postalCity, '21079 Hamburg')
  assert.equal(read.stateCountry, 'Deutschland')
  assert.equal(text(out).match(/IFCPOSTALADDRESS\(/g)?.length, 1)
})

test('only what changed is touched; an unchanged file stays identical', () => {
  const full = ifc("'0001',$,$,'Neu',$,$,$,$,$", '$,$,$,$,$', "'Haus A',$,$,$,$,$,$,$,$,$,$,$")

  unchanged(writeNative(bytes(full), { projectName: 'Neu', projectNumber: '0001', buildingName: 'Haus A' }), full)
  unchanged(writeNative(bytes(full), {}), full)
})

test('a field the user emptied is emptied in the file; fields not mentioned are left alone', () => {
  const full = ifc("'0001','Alt',$,'Neu',$,$,$,$,$", "(52,31,12,500000),(13,24,18,0),$,'P-1',$", "'Haus A',$,$,$,$,$,$,$,$,$,$,$")
  const out = readNative(writeNative(bytes(full), { projectName: '  ', buildingName: '', coordinates: '', plotNumber: '' }))

  assert.deepEqual(out, { projectNumber: '0001', projectDescription: 'Alt' })
  assert.deepEqual(readNative(writeNative(bytes(full), { projectDescription: '' })).projectDescription, undefined)
  assert.equal(readNative(writeNative(bytes(full), { projectDescription: '' })).buildingName, 'Haus A')
})

test('emptying the project name keeps the Revit number as a number', () => {
  const revit = ifc("'XXXX-X',$,$,'Alt',$,$,$,$,$", '$,$,$,$,$', "'B',$,$,$,$,$,$,$,$,$,$,$")
  const read = readNative(writeNative(bytes(revit), { projectName: '' }))

  assert.equal(read.projectName, undefined)
  assert.equal(read.projectNumber, 'XXXX-X')
})

test('emptying one address part leaves the others', () => {
  const addr = ifc("'N',$,$,$,$,$,$,$,$", '$,$,$,$,#3', "'B',$,$,$,$,$,$,$,$,$,$,$", "#3=IFCPOSTALADDRESS($,$,$,$,('Hauptstr. 1'),$,'Berlin','Berlin','10115','Deutschland');\n")
  const read = readNative(writeNative(bytes(addr), { street: '' }))

  assert.equal(read.street, undefined)
  assert.equal(read.postalCity, '10115 Berlin')
  assert.equal(read.stateCountry, 'Berlin, Deutschland')
})

test('writeProject writes the standard places and the own set in one go', () => {
  const guid = () => 'GUID000000000000000000'
  const { data: out, native } = writeProject(bytes(empty()), { projectName: 'Büro', projectNumber: 'P-9' }, guid)

  assert.equal(native, true)

  assert.equal(readNative(out).projectName, 'Büro')
  assert.match(text(out), /Pset_UniFC_ProjectSetup/)
  assert.match(text(out), /'projectNumber'/)
})

test('a file without the entities, or garbage, comes back unchanged', () => {
  const none = 'DATA;\n#1=IFCWALL($);\nENDSEC;'

  unchanged(writeNative(bytes(none), { projectName: 'X', street: 'Y', coordinates: '1, 2' }), none)
  unchanged(writeNative(bytes('not an ifc'), { projectName: 'X' }), 'not an ifc')
})

test('quotes and semicolons in values do not break the statement', () => {
  const out = writeNative(bytes(empty()), { projectName: "O'Neil; Büro", buildingName: 'A, B' })

  assert.equal(readNative(out).projectName, "O'Neil; Büro")
  assert.equal(readNative(out).buildingName, 'A, B')
})

test('a building LongName that repeated the name follows it; a different one is left alone', () => {
  const same = ifc("'N',$,$,$,$,$,$,$,$", '$,$,$,$,$', "'Alt',$,$,$,$,'Alt',$,$,$,$")
  const other = ifc("'N',$,$,$,$,$,$,$,$", '$,$,$,$,$', "'Alt',$,$,$,$,'Anders',$,$,$,$")

  assert.match(text(writeNative(bytes(same), { buildingName: 'Neu' })), /IFCBUILDING\('[^']+',#1,'Neu',\$,\$,\$,\$,'Neu'/)
  assert.match(text(writeNative(bytes(other), { buildingName: 'Neu' })), /'Neu',\$,\$,\$,\$,'Anders'/)
})

test('changing one address part leaves the others exactly as they were', () => {
  const nl = ifc("'N',$,$,$,$,$,$,$,$", '$,$,$,$,#3', "'B',$,$,$,$,$,$,$,$,$,$,$", "#3=IFCPOSTALADDRESS($,$,$,$,('Hauptstr. 1','Hinterhaus'),$,'Amsterdam','Noord-Holland','1012 AB','Nederland');\n")

  const street = text(writeNative(bytes(nl), { street: 'Neue Str. 5' }))
  assert.match(street, /\('Neue Str\. 5'\),\$,'Amsterdam','Noord-Holland','1012 AB','Nederland'/)

  const city = text(writeNative(bytes(nl), { postalCity: '1012 AB Rotterdam' }))
  assert.match(city, /\('Hauptstr\. 1','Hinterhaus'\),\$,'Rotterdam','Noord-Holland','1012 AB','Nederland'/)
})

test('a single state/country value goes to the slot the file already uses', () => {
  const region = ifc("'N',$,$,$,$,$,$,$,$", '$,$,$,$,#3', "'B',$,$,$,$,$,$,$,$,$,$,$", "#3=IFCPOSTALADDRESS($,$,$,$,$,$,'Ort','Bayern','80331',$);\n")

  assert.match(text(writeNative(bytes(region), { stateCountry: 'Sachsen' })), /'Ort','Sachsen','80331',\$\)/)
})

test('coordinates with a decimal comma and a semicolon are understood', () => {
  const out = writeNative(bytes(empty()), { coordinates: '52,520139; 13,405' })

  assert.equal(readNative(out).coordinates, '52.520139, 13.405000')
})
