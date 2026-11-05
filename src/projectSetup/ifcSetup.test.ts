import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PSET_NAME, readSetup, writeSetup } from './ifcSetup.ts'

const ALLOWED = new Set(['projectNumber', 'projectName', 'projectDescription', 'buildingUse'])

let counter = 0
const guid = () => `GUID${String(++counter).padStart(18, '0')}`

const ifc = (owner: string) => `ISO-10303-21;
HEADER;
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCOWNERHISTORY($,$,$,.NOCHANGE.,$,$,$,0);
#2=IFCPROJECT('0YZJ1fD2zA0RJOOnVTk$6c',${owner},'Demo; project',$,$,$,$,$,$);
#3=IFCPROPERTYSINGLEVALUE('Other',$,IFCTEXT('keep me'),$);
ENDSEC;
END-ISO-10303-21;
`

const bytes = (text: string) => new TextEncoder().encode(text)
const text = (data: Uint8Array) => new TextDecoder('latin1').decode(data)

test('written values are read back, including umlauts, quotes, semicolons and newlines', () => {
  const values = {
    projectNumber: 'P-001',
    projectName: "Müller's Büro; Haus \\ Süd",
    projectDescription: 'Línea 1\nLínea 2 – ñ ✓',
  }

  const out = writeSetup(bytes(ifc('#1')), values, guid)

  assert.deepEqual(readSetup(out, ALLOWED), values)
  assert.match(text(out), new RegExp(PSET_NAME))
})

test('the output is plain ASCII and keeps the original content untouched', () => {
  const out = text(writeSetup(bytes(ifc('#1')), { projectName: 'Ñandú ✓' }, guid))

  assert.ok([...out].every(char => char.charCodeAt(0) < 128))
  assert.ok(out.includes("#3=IFCPROPERTYSINGLEVALUE('Other',$,IFCTEXT('keep me'),$);"))
  assert.ok(out.indexOf("IFCPROPERTYSET('") < out.lastIndexOf('ENDSEC;'))
})

test('new ids do not collide with existing ones and point at the project', () => {
  const out = text(writeSetup(bytes(ifc('#1')), { projectNumber: 'A' }, guid))

  assert.match(out, /#4=IFCPROPERTYSINGLEVALUE\('projectNumber'/)
  assert.match(out, /#5=IFCPROPERTYSET\('[^']+',#1,'Pset_UniFC_ProjectSetup',\$,\(#4\)\);/)
  assert.match(out, /#6=IFCRELDEFINESBYPROPERTIES\('[^']+',#1,\$,\$,\(#2\),#5\);/)
})

test('works when the project has no owner history (IFC4 files often use $)', () => {
  const out = writeSetup(bytes(ifc('$')), { projectNumber: 'A' }, guid)

  assert.deepEqual(readSetup(out, ALLOWED), { projectNumber: 'A' })
})

test('saving twice replaces the previous set instead of stacking them', () => {
  const first = writeSetup(bytes(ifc('#1')), { projectNumber: 'A', buildingUse: 'office' }, guid)
  const second = writeSetup(first, { projectNumber: 'B' }, guid)

  assert.deepEqual(readSetup(second, ALLOWED), { projectNumber: 'B' })
  assert.equal(text(second).match(/IFCPROPERTYSET\(/g)?.length, 1)
  assert.equal(text(second).match(/IFCRELDEFINESBYPROPERTIES\(/g)?.length, 1)
  assert.equal(text(second).match(/IFCPROPERTYSINGLEVALUE\(/g)?.length, 2) // 'Other' + projectNumber
})

test('empty values are not written, and clearing everything removes the set', () => {
  const filled = writeSetup(bytes(ifc('#1')), { projectNumber: 'A' }, guid)
  const cleared = writeSetup(filled, { projectNumber: '  ', projectName: '' }, guid)

  assert.deepEqual(readSetup(cleared, ALLOWED), {})
  assert.doesNotMatch(text(cleared), /Pset_UniFC_ProjectSetup/)
})

test('a file without the set, with unknown ids or with garbage reads safely', () => {
  assert.deepEqual(readSetup(bytes(ifc('#1')), ALLOWED), {})
  assert.deepEqual(readSetup(bytes('not an ifc at all'), ALLOWED), {})

  const out = writeSetup(bytes(ifc('#1')), { projectNumber: 'A', hacked: 'x' }, guid)
  assert.deepEqual(readSetup(out, ALLOWED), { projectNumber: 'A' })
})

test('a file without an IfcProject cannot be written', () => {
  assert.throws(() => writeSetup(bytes('DATA;\n#1=IFCWALL($);\nENDSEC;'), { projectNumber: 'A' }, guid))
})
