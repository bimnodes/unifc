import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readObjectsFromText, splitTypeName } from './ifcObjects.ts'

const ifc = (body: string) => `ISO-10303-21;
HEADER;
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${body}
ENDSEC;
END-ISO-10303-21;
`

test('splits Revit "Family:Type:id" names, and leaves plain names without a family', () => {
  assert.deepEqual(splitTypeName('Basic Wall:Generic - 200mm:123456'), { family: 'Basic Wall', type: 'Generic - 200mm' })
  assert.deepEqual(splitTypeName('M_Single:0915 x 2134'), { family: 'M_Single', type: '0915 x 2134' })
  assert.deepEqual(splitTypeName('Standard'), { family: '', type: 'Standard' })
})

test('groups types by category and family and counts instances, unused types included', () => {
  const tree = readObjectsFromText(
    ifc(`#1=IFCWALLTYPE('a',$,'Basic Wall:Generic 200',$,$,$,$,$,$,.STANDARD.);
#2=IFCWALLTYPE('b',$,'Basic Wall:Generic 100',$,$,$,$,$,$,.STANDARD.);
#3=IFCDOORTYPE('c',$,'Single:0915',$,$,$,$,$,$,.DOOR.,.NOTDEFINED.,.F.,$);
#4=IFCRELDEFINESBYTYPE('r1',$,$,$,(#10,#11,#12),#1);
#5=IFCRELDEFINESBYTYPE('r2',$,$,$,(#13),#3);
#6=IFCTYPEOBJECT('x',$,'Abstract',$,$,$,$);`),
  )

  assert.deepEqual(tree.map(c => [c.className, c.instances]), [['IFCDOOR', 1], ['IFCWALL', 3]])
  const wall = tree[1]
  assert.equal(wall.families.length, 1)
  assert.equal(wall.families[0].name, 'Basic Wall')
  assert.deepEqual(wall.families[0].types.map(t => [t.name, t.instances]), [['Generic 100', 0], ['Generic 200', 3]])
  // Express ids, so the viewer can select them; categories and families gather their types' ids
  assert.deepEqual(wall.families[0].types[1].instanceIds, [10, 11, 12])
  assert.deepEqual(wall.instanceIds, [10, 11, 12])
  assert.deepEqual(tree[0].instanceIds, [13])
})

test('IFC2X3 door styles count as door types; no types gives an empty list', () => {
  const tree = readObjectsFromText(ifc(`#1=IFCDOORSTYLE('a',$,'D1',$,$,$,$,$,.SINGLE_SWING.,.NOTDEFINED.,.F.,.F.);`))
  assert.deepEqual(tree.map(c => c.className), ['IFCDOOR'])
  assert.deepEqual(readObjectsFromText(ifc('')), [])
})
