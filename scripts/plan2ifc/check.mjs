import * as WebIFC from 'web-ifc'
import { readFileSync } from 'node:fs'
const api = new WebIFC.IfcAPI()
api.SetWasmPath('../../node_modules/web-ifc/', true)
await api.Init()
const id = api.OpenModel(new Uint8Array(readFileSync(process.argv[2])))
let meshes = 0, tris = 0
api.StreamAllMeshes(id, m => { meshes++; for (let i = 0; i < m.geometries.size(); i++) tris += api.GetGeometry(id, m.geometries.get(i).geometryExpressID).GetIndexDataSize() / 3 })
const count = t => api.GetLineIDsWithType(id, t).size()
console.log({ meshes, tris, walls: count(WebIFC.IFCWALL), doors: count(WebIFC.IFCDOOR), windows: count(WebIFC.IFCWINDOW), spaces: count(WebIFC.IFCSPACE), voids: count(WebIFC.IFCRELVOIDSELEMENT) })
