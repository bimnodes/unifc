import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readStructureFromText } from './ifcStructure.ts'
import { addStoreyText, removeStoreyText, renameSpatialText } from './ifcStructureWrite.ts'

const ifc = (body: string) => `ISO-10303-21;
HEADER;
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${body}
ENDSEC;
END-ISO-10303-21;
`

const BASE = `#1=IFCPROJECT('p',$,'Demo',$,$,$,$,$,$);
#2=IFCSITE('s',$,'Site',$,$,$,$,$,.ELEMENT.,$);
#3=IFCBUILDING('b',$,'Haus',$,$,#30,$,$,.ELEMENT.,$,$,$);
#4=IFCBUILDINGSTOREY('o2',$,'1.OG',$,$,#41,$,$,.ELEMENT.,3.);
#5=IFCBUILDINGSTOREY('o1',$,'EG',$,$,#51,$,$,.ELEMENT.,0.);
#6=IFCSPACE('sp',$,'Hall',$,$,$,$,$,.ELEMENT.,.INTERNAL.,$);
#7=IFCRELAGGREGATES('r1',$,$,$,#1,(#2));
#8=IFCRELAGGREGATES('r2',$,$,$,#2,(#3));
#9=IFCRELAGGREGATES('r3',$,$,$,#3,(#4,#5));
#10=IFCRELAGGREGATES('r4',$,$,$,#5,(#6));
#11=IFCRELCONTAINEDINSPATIALSTRUCTURE('c',$,$,$,(#20,#21),#5);
#12=IFCRELCONTAINEDINSPATIALSTRUCTURE('c2',$,$,$,(#22),#4);
#20=IFCWALL('w1',$,'Wall 1',$,$,$,$,$,$);
#21=IFCDOOR('d1',$,'Door',$,$,$,$,$,$);
#22=IFCWALL('w2',$,'Wall 2',$,$,$,$,$,$);
#23=IFCRELDEFINESBYPROPERTIES('x',$,$,$,(#20,#22),#90);
#24=IFCRELASSOCIATESMATERIAL('m',$,$,$,(#21),#91);
#25=IFCOPENINGELEMENT('o',$,'Hole',$,$,$,$,$,$);
#26=IFCRELVOIDSELEMENT('v',$,$,$,#20,#25);
#30=IFCLOCALPLACEMENT($,#31);
#31=IFCAXIS2PLACEMENT3D(#32,$,$);
#32=IFCCARTESIANPOINT((0.,0.,0.));
#41=IFCLOCALPLACEMENT(#30,#31);
#51=IFCLOCALPLACEMENT(#30,#31);
#80=IFCDOCUMENTREFERENCE('a.pdf',$,'a.pdf','unifc:attachment plan page= scale=1 x=0 y=0',$);
#81=IFCRELASSOCIATESDOCUMENT('ad',$,$,$,(#5),#80);`

test('removing a level takes its rooms, elements and the relationships only they had', () => {
  const out = removeStoreyText(ifc(BASE), '5')
  const tree = readStructureFromText(out)
  const building = tree[0].children[0].children[0]
  assert.deepEqual(building.children.map(c => c.name), ['1.OG'])
  for (const gone of ['#5=', '#6=', '#20=', '#21=', '#25=', '#10=', '#11=', '#24=', '#26=', '#80=', '#81=']) assert.ok(!out.includes(gone), gone)
  // Wall 2 belongs to the other level and stays; the shared relationship keeps it
  assert.ok(out.includes('#22=IFCWALL'))
  assert.ok(out.includes('#23=IFCRELDEFINESBYPROPERTIES(\'x\',$,$,$,(#22),#90);'))
  assert.ok(out.includes('#9=IFCRELAGGREGATES(\'r3\',$,$,$,#3,(#4));'))
})

test('removing an unknown level changes nothing', () => {
  const text = ifc(BASE)
  assert.equal(removeStoreyText(text, '999'), text)
})

test('adding a level puts it under the building with its own placement', () => {
  const out = addStoreyText(ifc(BASE), 'Dach', 6, () => 'NEWGUID')!
  const building = readStructureFromText(out)[0].children[0].children[0]
  assert.deepEqual(building.children.map(c => c.name), ['EG', '1.OG', 'Dach'])
  assert.equal(building.children[2].elevation, 6)
  assert.ok(out.includes("IFCLOCALPLACEMENT(#30,"))
  assert.ok(out.indexOf('IFCBUILDINGSTOREY(\'NEWGUID\'') < out.lastIndexOf('ENDSEC;'))
})

test('adding a level to a building without levels makes the aggregation', () => {
  const out = addStoreyText(ifc(`#1=IFCPROJECT('p',$,'D',$,$,$,$,$,$);
#3=IFCBUILDING('b',$,'Haus',$,$,$,$,$,.ELEMENT.,$,$,$);
#8=IFCRELAGGREGATES('r2',$,$,$,#1,(#3));`), 'EG', 0, () => 'G')!
  assert.deepEqual(readStructureFromText(out)[0].children[0].children.map(c => c.name), ['EG'])
})

test('adding a level to a very large file does not overflow (the highest id is found with a loop)', () => {
  const filler = Array.from({ length: 300_000 }, (_, i) => `#${i + 100}=IFCCARTESIANPOINT((0.,0.,0.));`).join('\n')
  const out = addStoreyText(ifc(`#1=IFCPROJECT('p',$,'D',$,$,$,$,$,$);\n#3=IFCBUILDING('b',$,'Haus',$,$,$,$,$,.ELEMENT.,$,$,$);\n#8=IFCRELAGGREGATES('r2',$,$,$,#1,(#3));\n${filler}`), 'EG', 0, () => 'G')!
  assert.ok(out.includes('#300100=IFCCARTESIANPOINT((0.,0.,0.))'))
  assert.deepEqual(readStructureFromText(out)[0].children[0].children.map(c => c.name), ['EG'])
})

test('renameSpatialText: a level or a room takes another name, nothing else changes', () => {
  const text = ifc(BASE)
  const flat = (nodes: ReturnType<typeof readStructureFromText>): string[] => nodes.flatMap(node => [`${node.id}:${node.name}`, ...flat(node.children)])
  const level = renameSpatialText(text, '5', "Erdgeschoss 'Haupt'")
  assert.ok(flat(readStructureFromText(level)).includes("5:Erdgeschoss 'Haupt'"))
  assert.ok(level.includes("#5=IFCBUILDINGSTOREY('o1',$,'Erdgeschoss ''Haupt''',$,$,#51,$,$,.ELEMENT.,0.);"))
  // everything else is untouched
  assert.equal(level.replace("'Erdgeschoss ''Haupt'''", "'EG'"), text)
  const room = renameSpatialText(text, '6', 'Eingang')
  assert.ok(room.includes("#6=IFCSPACE('sp',$,'Eingang',$,$,$,$,$,.ELEMENT.,.INTERNAL.,$);"))
  // a wall, an unknown id and an empty name change nothing
  assert.equal(renameSpatialText(text, '20', 'X'), text)
  assert.equal(renameSpatialText(text, '999', 'X'), text)
  assert.equal(renameSpatialText(text, '5', '   '), text)
  assert.equal(renameSpatialText(text, '4', 'Dachgeschoss'), text.replace("'1.OG'", "'Dachgeschoss'"))
})
