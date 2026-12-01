import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { IfcAPI } from 'web-ifc'
import { boundsOf, meshId, normalizeMesh, prepareMesh, simplifyMesh, triangleCount, weldMesh, type Mesh } from './mesh.ts'
import { readIfcMesh } from './readIfcMesh.ts'

// a box of 2 x 1 x 0.5 with its own vertices on every face, standing at (10, 20, 5)
function box(): Mesh {
  const p: number[] = []
  const i: number[] = []
  const face = (a: number[], b: number[], c: number[], d: number[]) => {
    const n = p.length / 3
    p.push(...a, ...b, ...c, ...d)
    i.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  const [x0, y0, z0, x1, y1, z1] = [10, 20, 5, 12, 21, 5.5]
  face([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0])
  face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])
  face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1])
  face([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1])
  face([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1])
  face([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1])
  return { positions: Float32Array.from(p), indices: Uint32Array.from(i) }
}

test('a shape is centred, stands on the floor and keeps its size', () => {
  const mesh = normalizeMesh(box())
  const { min, max } = boundsOf(mesh)
  assert.deepEqual(min.map(v => +v.toFixed(4)), [-1, -0.5, 0])
  assert.deepEqual(max.map(v => +v.toFixed(4)), [1, 0.5, 0.5])
})

test('vertices at the same place are joined', () => {
  const welded = weldMesh(box())
  assert.equal(welded.positions.length / 3, 8)
  assert.equal(triangleCount(welded), 12)
})

test('a heavy shape is simplified to the triangles it may keep, a light one is left alone', () => {
  // a grid of 100 x 100 squares: 20 000 triangles
  const n = 100
  const p: number[] = []
  const i: number[] = []
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) p.push(x / n, y / n, Math.sin(x / 9) * 0.1)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const a = y * (n + 1) + x
      i.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1)
    }
  const grid = { positions: Float32Array.from(p), indices: Uint32Array.from(i) }
  assert.equal(triangleCount(grid), 20_000)
  assert.equal(simplifyMesh(grid, 30_000), grid)
  const simple = simplifyMesh(grid, 2_000)
  assert.ok(triangleCount(simple) <= 2_000 && triangleCount(simple) > 200, String(triangleCount(simple)))
  const { min, max } = boundsOf(simple)
  assert.ok(max[0] - min[0] > 0.9 && max[1] - min[1] > 0.9, 'it keeps its size')
})

test('the id is the shape: the same shape the same id, another shape another', () => {
  const a = prepareMesh(box()).mesh
  assert.equal(meshId(a), meshId(prepareMesh(box()).mesh))
  assert.notEqual(meshId(a), meshId(prepareMesh({ ...box(), positions: box().positions.map(v => v * 2) }).mesh))
})

async function webIfc() {
  const api = new IfcAPI()
  api.SetWasmPath('node_modules/web-ifc/', true)
  await api.Init()
  return api
}

test('the shape of an IFC file is read in metres with Z up', async () => {
  const api = await webIfc()
  const result = readIfcMesh(api, new Uint8Array(readFileSync('scripts/plan2ifc/demo-piso.ifc')))
  assert.ok(result.ok)
  if (!result.ok) return
  assert.ok(result.elements > 10)
  const { min, max } = boundsOf(result.mesh)
  // the flat is 8.3 m x 6.3 m and its walls 2.8 m high: Z is the height
  assert.ok(max[0] - min[0] > 8 && max[0] - min[0] < 8.6)
  assert.ok(max[1] - min[1] > 6 && max[1] - min[1] < 6.6)
  assert.ok(max[2] - min[2] > 2.7 && max[2] - min[2] < 3.4)
})

test('what is not an IFC file, or has no geometry, is refused', async () => {
  const api = await webIfc()
  assert.deepEqual(readIfcMesh(api, new TextEncoder().encode('not an ifc')), { ok: false, reason: 'not-ifc' })
  const empty = readIfcMesh(api, new TextEncoder().encode(readFileSync('vorlagen/Vorlage-Anlagenstruktur-HLS.ifc', 'utf8')))
  assert.deepEqual(empty, { ok: false, reason: 'no-geometry' })
})

// a manufacturer's file in millimetres: one pump body of 400 x 300 x 500 mm
const MM_PUMP = `ISO-10303-21;
HEADER;FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');FILE_NAME('pump.ifc','2026-01-01T00:00:00',(''),(''),'','','');FILE_SCHEMA(('IFC4'));ENDSEC;
DATA;
#1=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',$,'P',$,$,$,$,(#9),#6);
#2=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#3=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);
#6=IFCUNITASSIGNMENT((#2,#3));
#7=IFCCARTESIANPOINT((0.,0.,0.));
#8=IFCAXIS2PLACEMENT3D(#7,$,$);
#9=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#8,$);
#10=IFCLOCALPLACEMENT($,#8);
#11=IFCRECTANGLEPROFILEDEF(.AREA.,$,#12,400.,300.);
#12=IFCAXIS2PLACEMENT2D(#13,$);
#13=IFCCARTESIANPOINT((0.,0.));
#14=IFCEXTRUDEDAREASOLID(#11,#8,#15,500.);
#15=IFCDIRECTION((0.,0.,1.));
#16=IFCSHAPEREPRESENTATION(#9,'Body','SweptSolid',(#14));
#17=IFCPRODUCTDEFINITIONSHAPE($,$,(#16));
#18=IFCPUMP('1YvctVUKr0kugbFTf53O9L',$,'Pump',$,$,#10,#17,$,$);
ENDSEC;
END-ISO-10303-21;
`

test('a file in millimetres gives a shape in metres', async () => {
  const api = await webIfc()
  const result = readIfcMesh(api, new TextEncoder().encode(MM_PUMP))
  assert.ok(result.ok)
  if (!result.ok) return
  const { min, max } = boundsOf(prepareMesh(result.mesh).mesh)
  assert.deepEqual([max[0] - min[0], max[1] - min[1], max[2] - min[2]].map(v => +v.toFixed(3)), [0.4, 0.3, 0.5])
  // it stands on the floor and is centred, whatever the file did
  assert.equal(min[2], 0)
  assert.equal(+(min[0] + max[0]).toFixed(4), 0)
})

import { mergeMeshes, splitComponents, splitPieces } from './mesh.ts'
import { readIfcPieces } from './readIfcMesh.ts'

test('a shape made of two loose boxes splits into two pieces, and a single box stays one', () => {
  const far = (m: Mesh, dx: number): Mesh => ({ positions: m.positions.map((v, i) => (i % 3 === 0 ? v + dx : v)), indices: m.indices })
  const two = mergeMeshes([box(), far(box(), 10)])
  assert.equal(splitComponents(two).length, 2)
  assert.equal(splitComponents(box()).length, 1)
  const pieces = splitPieces([{ id: 7, label: 'x', mesh: two }], n => `Piece ${n}`)
  assert.deepEqual(pieces.map(piece => piece.label), ['Piece 1', 'Piece 2'])
  assert.equal(pieces.reduce((sum, piece) => sum + triangleCount(piece.mesh), 0), triangleCount(two))
  // merging the pieces back gives the same triangles
  assert.equal(triangleCount(mergeMeshes(pieces.map(piece => piece.mesh))), 24)
})

test('an IFC file gives one piece for each element, with its class and name', async () => {
  const api = await webIfc()
  const read = readIfcPieces(api, new Uint8Array(readFileSync('scripts/plan2ifc/demo-piso.ifc')))
  assert.ok(read.ok)
  if (!read.ok) return
  assert.ok(read.pieces.length > 10)
  assert.ok(read.pieces.some(piece => /^IfcWall · /.test(piece.label)), read.pieces.map(piece => piece.label).slice(0, 4).join(' | '))
  assert.equal(new Set(read.pieces.map(piece => piece.id)).size, read.pieces.length)
})
