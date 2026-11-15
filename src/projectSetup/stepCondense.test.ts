import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readNativeFromText } from './ifcNative.ts'
import { readObjectsFromText } from './ifcObjects.ts'
import { decodeBytes, decodeForReading } from './ifcSetup.ts'
import { readStructureFromText } from './ifcStructure.ts'
import { condenseFile, condenseStep } from './stepCondense.ts'

const body = `#1=IFCPROJECT('p',$,'Demo',$,$,'Long',$,$,$);
#2=IFCSITE('s',$,'Site',$,$,$,$,$,.ELEMENT.,$);
#3=IFCBUILDING('b',$,'Haus; mit Semikolon',$,$,$,$,$,.ELEMENT.,$,$,$);
#4=IFCBUILDINGSTOREY('o1',$,'EG',$,$,$,$,$,.ELEMENT.,0.);
#5=IFCRELAGGREGATES('r1',$,$,$,#1,(#2));
#6=IFCRELAGGREGATES('r2',$,$,$,#2,(#3));
#7=IFCRELAGGREGATES('r3',$,$,$,#3,(#4));
#10=IFCWALLTYPE('t',$,'Basic Wall:Generic',$,$,$,$,$,$,.NOTDEFINED.);
#11=IFCRELDEFINESBYTYPE('d',$,$,$,(#20,#21),#10);
#30=IFCCARTESIANPOINT((0.,0.,0.));
#31=IFCPOLYLOOP((#30,#30,#30));
`
const file = `ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${body}ENDSEC;\nEND-ISO-10303-21;\n`

test('condensing in tiny chunks keeps what the readers need and drops geometry', () => {
  const bytes = new TextEncoder().encode(file)
  const small = condenseStep(bytes, decodeBytes, head => !head.includes('IFCCARTESIANPOINT') && !head.includes('IFCPOLYLOOP'), 7)

  assert.ok(!small.includes('IFCPOLYLOOP'))
  assert.ok(small.includes("'Haus; mit Semikolon'"))
  assert.deepEqual(readStructureFromText(small), readStructureFromText(file))
  assert.deepEqual(readObjectsFromText(small), readObjectsFromText(file))
  assert.deepEqual(readNativeFromText(small), readNativeFromText(file))
})

test('decodeForReading decodes small files whole', () => {
  assert.equal(decodeForReading(new TextEncoder().encode(file)), file)
})

test('condenseFile reads a Blob in chunks with the same result as the bytes', async () => {
  const keep = (head: string) => !head.includes('IFCCARTESIANPOINT') && !head.includes('IFCPOLYLOOP')
  const bytes = new TextEncoder().encode(file)

  assert.equal(await condenseFile(new Blob([bytes]), decodeBytes, keep, 11), condenseStep(bytes, decodeBytes, keep, 11))
})
