import * as WebIFC from 'web-ifc'
import { readFileSync } from 'node:fs'
const api = new WebIFC.IfcAPI(); api.SetWasmPath('../../node_modules/web-ifc/', true); await api.Init()
const id = api.OpenModel(new Uint8Array(readFileSync(process.argv[2])))
const bbox = eid => {
  const fm = api.GetFlatMesh(id, eid); let mn=[1e9,1e9,1e9], mx=[-1e9,-1e9,-1e9], tris=0
  for (let i = 0; i < fm.geometries.size(); i++) {
    const pg = fm.geometries.get(i), g = api.GetGeometry(id, pg.geometryExpressID), m = pg.flatTransformation
    const v = api.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize()), ix = api.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize()); tris += ix.length/3
    for (let k = 0; k < v.length; k += 6) { const x=v[k],y=v[k+1],z=v[k+2]
      const w=[m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]]
      for (let a=0;a<3;a++){mn[a]=Math.min(mn[a],w[a]);mx[a]=Math.max(mx[a],w[a])} }
  }
  return { min: mn.map(n=>+n.toFixed(2)), max: mx.map(n=>+n.toFixed(2)), tris }
}
const wins = api.GetLineIDsWithType(id, WebIFC.IFCWINDOW)
for (let i = 0; i < 4; i++) console.log('window', i, JSON.stringify(bbox(wins.get(i))))
const walls = api.GetLineIDsWithType(id, WebIFC.IFCWALL); let hist = {}
for (let i = 0; i < walls.size(); i++) { const t = bbox(walls.get(i)).tris; hist[t] = (hist[t]||0)+1 }
console.log('wall triangle counts', hist)
