import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readDocumentsFromText, readStructureFromText } from './ifcStructure.ts'

const ifc = (body: string) => `ISO-10303-21;
HEADER;
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${body}
ENDSEC;
END-ISO-10303-21;
`

test('builds the spatial tree with floors ordered by elevation and element counts', () => {
  const tree = readStructureFromText(
    ifc(`#1=IFCPROJECT('p',$,'Demo',$,$,$,$,$,$);
#2=IFCSITE('s',$,'Site',$,$,$,$,$,.ELEMENT.,$);
#3=IFCBUILDING('b',$,'Haus',$,$,$,$,$,.ELEMENT.,$,$,$);
#4=IFCBUILDINGSTOREY('o2',$,'1.OG',$,$,$,$,$,.ELEMENT.,3.);
#5=IFCBUILDINGSTOREY('o1',$,'EG',$,$,$,$,$,.ELEMENT.,0.);
#6=IFCSPACE('sp',$,'Hall',$,$,$,$,$,.ELEMENT.,.INTERNAL.,$);
#7=IFCRELAGGREGATES('r1',$,$,$,#1,(#2));
#8=IFCRELAGGREGATES('r2',$,$,$,#2,(#3));
#9=IFCRELAGGREGATES('r3',$,$,$,#3,(#4,#5));
#10=IFCRELAGGREGATES('r4',$,$,$,#5,(#6));
#11=IFCRELCONTAINEDINSPATIALSTRUCTURE('c',$,$,$,(#20,#21,#22),#5);`),
  )

  assert.equal(tree.length, 1)
  assert.equal(tree[0].name, 'Demo')
  const building = tree[0].children[0].children[0]
  assert.equal(building.name, 'Haus')
  assert.deepEqual(building.children.map(c => c.name), ['EG', '1.OG'])
  assert.equal(building.children[0].elevation, 0)
  assert.deepEqual(building.children.map(c => c.number), [1, 2])
  assert.equal(building.children[0].elements, 3)
  assert.equal(building.children[0].children[0].name, 'Hall')
  assert.equal(building.children[0].rooms, 1)
  assert.equal(building.rooms, 1)
  assert.equal(tree[0].rooms, 1)
})

test('rooms put into their level by containment, and statements written with spaces, are still read', () => {
  const tree = readStructureFromText(
    ifc(`#1 = IFCPROJECT('p',$,'Demo',$,$,$,$,$,$);
#3 = IFCBUILDING ('b',$,'Haus',$,$,$,$,$,.ELEMENT.,$,$,$);
#5 = IFCBUILDINGSTOREY('o1',$,'EG',$,$,$,$,$,.ELEMENT.,0.);
#6 = IFCSPACE('sp',$,'Hall',$,$,$,$,$,.ELEMENT.,.INTERNAL.,$);
#7=IFCSPACEHEATERTYPE('h',$,'x',$,$,$,$,$,$,.CONVECTOR.);
#8=IFCRELAGGREGATES('r1',$,$,$,#1,(#3));
#9=IFCRELAGGREGATES('r3',$,$,$,#3,(#5));
#11=IFCRELCONTAINEDINSPATIALSTRUCTURE('c',$,$,$,(#6,#20),#5);`),
  )
  const level = tree[0].children[0].children[0]

  assert.deepEqual(level.children.map(c => c.name), ['Hall'])
  assert.equal(level.rooms, 1)
  assert.equal(level.elements, 1)
})

test('files without relations list each spatial entity as a root; no structure gives an empty list', () => {
  const tree = readStructureFromText(ifc(`#2=IFCSITE('s',$,'Site',$,$,$,$,$,.ELEMENT.,$);`))
  assert.deepEqual(tree.map(n => n.name), ['Site'])
  assert.deepEqual(readStructureFromText(ifc('')), [])
})

test('reads document records and bare references, skipping empty ones', () => {
  const docs = readDocumentsFromText(
    ifc(`#1=IFCDOCUMENTINFORMATION('DOC-01','Bauantrag','Antrag',$,$,$,$,'B',$,$,$,$,$,$,$,$,.APPROVED.);
#2=IFCDOCUMENTREFERENCE('https://example.org/plan.pdf',$,'Plan',$,$);
#3=IFCDOCUMENTREFERENCE($,$,$,$,#1);`),
  )

  assert.equal(docs.length, 2)
  assert.deepEqual(
    { id: docs[0].identification, name: docs[0].name, rev: docs[0].revision, status: docs[0].status },
    { id: 'DOC-01', name: 'Bauantrag', rev: 'B', status: 'approved' },
  )
  assert.equal(docs[1].location, 'https://example.org/plan.pdf')
})
