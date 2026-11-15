import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encodeText } from '../projectSetup/ifcSetup.ts'
import { generateProjectIfc } from './generateProjectIfc.ts'
import { readLinkedReference } from './linkedReference.ts'
import { build } from './levels.ts'

const ifc = (references: { name: string; kind: 'linked-model' | 'attachment' }[]) =>
  encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(0, 1, 'de'), references }))

test('returns the name of the linked model', () => {
  assert.equal(readLinkedReference(ifc([{ name: 'estructura.ifc', kind: 'linked-model' }])), 'estructura.ifc')
})

test('attachments are not the linked model', () => {
  assert.equal(readLinkedReference(ifc([{ name: 'plano.pdf', kind: 'attachment' }, { name: 'solar.dwg', kind: 'attachment' }])), null)
})

test('picks the linked model among several references', () => {
  const bytes = ifc([
    { name: 'plano.pdf', kind: 'attachment' },
    { name: 'modelo base.ifc', kind: 'linked-model' },
    { name: 'solar.dwg', kind: 'attachment' },
  ])

  assert.equal(readLinkedReference(bytes), 'modelo base.ifc')
})

test('a file with no references, or one that is not an IFC, gives null', () => {
  assert.equal(readLinkedReference(ifc([])), null)
  assert.equal(readLinkedReference(encodeText('not an ifc')), null)
  assert.equal(readLinkedReference(new Uint8Array()), null)
})

test('names with accents and quotes come back as written', () => {
  assert.equal(readLinkedReference(ifc([{ name: "Müller's Ñandú.ifc", kind: 'linked-model' }])), "Müller's Ñandú.ifc")
})

test('an ordinary document reference with other words in its description is not taken for it', () => {
  const text = `ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCDOCUMENTREFERENCE('plan.pdf',$,'Plan','a unifc:linked-model look-alike',$);\nENDSEC;\nEND-ISO-10303-21;\n`

  assert.equal(readLinkedReference(encodeText(text)), null)
})
