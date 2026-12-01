// Plan description (JSON) -> IFC4 file, no dependencies.
// Usage: node plan2ifc.mjs <plan.json> <out.ifc>
// Units: metres. Two ways to describe a storey (they can be mixed):
//   walls:   { id, a:[x,y], b:[x,y], t }                    straight wall by centre line + thickness (openings go on these)
//            { outer:[[x,y]...], holes?:[[[x,y]...]] }      free-form wall footprint
//   rooms:   { name, poly:[[x,y]...] } | { name, outer, holes }
//   slab:    { poly, t } | { polys:[{outer,holes}], t }
// A plan is either one storey (walls/openings/rooms/slab at top level) or { storeys:[ {name, elevation, height, ...} ] }.
import { readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'

const [, , inPath, outPath] = process.argv
if (!inPath || !outPath) { console.error('Usage: node plan2ifc.mjs <plan.json> <out.ifc>'); process.exit(1) }
const plan = JSON.parse(readFileSync(inPath, 'utf8'))
const storeysIn = plan.storeys ?? [{ name: plan.storey ?? 'Planta 0', elevation: 0, height: plan.height ?? 2.8, walls: plan.walls, openings: plan.openings, rooms: plan.rooms, slab: plan.slab }]

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'
const guid = () => {
  let v = BigInt('0x' + randomBytes(16).toString('hex')), r = ''
  for (let i = 0; i < 22; i++) { r = ALPHABET[Number(v & 63n)] + r; v >>= 6n }
  return r
}
const real = n => { const s = String(Math.round(n * 1e6) / 1e6); return /[.eE]/.test(s) ? s : s + '.' }
// STEP strings: non-ASCII characters are written as \X2\ escapes
const str = s => "'" + [...String(s)].map(c => {
  if (c === "'") return "''"
  if (c === '\\') return '\\\\'
  const cp = c.codePointAt(0)
  return cp < 128 ? c : '\\X2\\' + cp.toString(16).toUpperCase().padStart(4, '0') + '\\X0\\'
}).join('') + "'"
const G = () => "'" + guid() + "'"

const lines = []
let n = 0
const add = body => { lines.push(`#${++n}=${body};`); return `#${n}` }
const pt = (x, y, z) => add(`IFCCARTESIANPOINT((${real(x)},${real(y)}${z === undefined ? '' : ',' + real(z)}))`)
const dir = (x, y, z) => add(`IFCDIRECTION((${real(x)},${real(y)},${real(z)}))`)

// --- project skeleton ---
const person = add(`IFCPERSON($,'plan2ifc',$,$,$,$,$,$)`)
const org = add(`IFCORGANIZATION($,'plan2ifc',$,$,$)`)
const po = add(`IFCPERSONANDORGANIZATION(${person},${org},$)`)
const app = add(`IFCAPPLICATION(${org},'0.1','plan2ifc','plan2ifc')`)
const O = add(`IFCOWNERHISTORY(${po},${app},$,.ADDED.,$,$,$,${Math.floor(Date.now() / 1000)})`)
const origin = pt(0, 0, 0)
const Z = dir(0, 0, 1)
const X = dir(1, 0, 0)
const place = (loc, ref, parent) => add(`IFCLOCALPLACEMENT(${parent ?? '$'},${add(`IFCAXIS2PLACEMENT3D(${loc},${Z},${ref})`)})`)
const world = add(`IFCAXIS2PLACEMENT3D(${origin},${Z},${X})`)
const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${world},$)`)
const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`)
const units = add(`IFCUNITASSIGNMENT((${add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`)
const project = add(`IFCPROJECT(${G()},${O},${str(plan.name)},$,$,$,$,(${ctx}),${units})`)
const sitePl = place(origin, X)
const site = add(`IFCSITE(${G()},${O},'Site',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`)
const bldPl = place(origin, X, sitePl)
const building = add(`IFCBUILDING(${G()},${O},${str(plan.name)},$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`)
const agg = (parent, kids) => add(`IFCRELAGGREGATES(${G()},${O},$,$,${parent},(${kids.join(',')}))`)
agg(project, [site]); agg(site, [building])

// --- surface styles (colour / transparency) ---
const styleCache = new Map()
const style = (rgb, transparency = 0) => {
  const key = rgb.join(',') + '|' + transparency
  if (!styleCache.has(key)) {
    const c = add(`IFCCOLOURRGB($,${rgb.map(real).join(',')})`)
    const r = add(`IFCSURFACESTYLERENDERING(${c},${real(transparency)},$,$,$,$,$,$,.NOTDEFINED.)`)
    const s = add(`IFCSURFACESTYLE($,.BOTH.,(${r}))`)
    styleCache.set(key, add(`IFCPRESENTATIONSTYLEASSIGNMENT((${s}))`))
  }
  return styleCache.get(key)
}
const WALL_EXT = [0.86, 0.84, 0.8], WALL_INT = [0.93, 0.92, 0.9], DOOR = [0.55, 0.36, 0.2], GLASS = [0.55, 0.78, 0.95], SLAB = [0.62, 0.62, 0.64]

// --- geometry helpers ---
const extrude = (prof, depth, styleRef) => {
  const solid = add(`IFCEXTRUDEDAREASOLID(${prof},${add(`IFCAXIS2PLACEMENT3D(${origin},${Z},${X})`)},${Z},${real(depth)})`)
  if (styleRef) add(`IFCSTYLEDITEM(${solid},(${styleRef}),$)`)
  return solid
}
const rectSolid = (xdim, ydim, cx, cy, depth, styleRef) => {
  const pos2d = add(`IFCAXIS2PLACEMENT2D(${pt(cx, cy)},$)`)
  return extrude(add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${pos2d},${real(xdim)},${real(ydim)})`), depth, styleRef)
}
const curve = ring => add(`IFCPOLYLINE((${[...ring, ring[0]].map(([x, y]) => pt(x, y)).join(',')}))`)
// outer ring + optional holes
const polySolid = (outer, holes, depth, styleRef) => {
  const prof = holes?.length
    ? add(`IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${curve(outer)},(${holes.map(curve).join(',')}))`)
    : add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${curve(outer)})`)
  return extrude(prof, depth, styleRef)
}
const shape = solid => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)}))`)
const ring = o => o.poly ?? o.outer

// An opening in a wall (voids it) with its door or window in it. opPl is the placement of the opening:
// centre of its base, X along the wall. Returns the door/window, which goes in the storey.
// slack makes the void a bit longer than the fill, so the cut is clean where it meets the wall's end faces.
const fillOpening = (hostId, opPl, o, t, slack) => {
  const opening = add(`IFCOPENINGELEMENT(${G()},${O},${str('Hueco ' + o.name)},$,$,${opPl},${shape(rectSolid(o.w + slack, t + 0.1, 0, 0, o.h))},$,.OPENING.)`)
  add(`IFCRELVOIDSELEMENT(${G()},${O},$,$,${hostId},${opening})`)
  const fillPl = place(pt(0, 0, 0), X, opPl)
  const el = o.kind === 'door'
    ? add(`IFCDOOR(${G()},${O},${str(o.name)},$,$,${fillPl},${shape(rectSolid(o.w, t * 0.35, 0, 0, o.h, style(DOOR)))},$,${real(o.h)},${real(o.w)},.DOOR.,.SINGLE_SWING_LEFT.,$)`)
    : add(`IFCWINDOW(${G()},${O},${str(o.name)},$,$,${fillPl},${shape(rectSolid(o.w, t * 0.2, 0, 0, o.h, style(GLASS, 0.6)))},$,${real(o.h)},${real(o.w)},.WINDOW.,.SINGLE_PANEL.,$)`)
  add(`IFCRELFILLSELEMENT(${G()},${O},$,$,${opening},${el})`)
  return el
}

// --- storeys ---
const storeyIds = []
let wallCount = 0, openingCount = 0, spaceCount = 0
for (const st of storeysIn) {
  const H = st.height ?? 2.8
  const stPl = place(pt(0, 0, st.elevation ?? 0), X, bldPl)
  const storey = add(`IFCBUILDINGSTOREY(${G()},${O},${str(st.name)},$,$,${stPl},$,$,.ELEMENT.,${real(st.elevation ?? 0)})`)
  storeyIds.push(storey)
  const contained = []

  // slab(s) under the storey
  if (st.slab) {
    const t = st.slab.t ?? 0.2
    const polys = st.slab.polys ?? [{ outer: ring(st.slab) }]
    polys.forEach((p, i) => {
      const pl = place(pt(0, 0, -t), X, stPl)
      contained.push(add(`IFCSLAB(${G()},${O},${str('Forjado ' + st.name + (polys.length > 1 ? ' ' + (i + 1) : ''))},$,$,${pl},${shape(polySolid(ring(p), p.holes, t, style(SLAB)))},$,.FLOOR.)`))
    })
  }

  // walls (straight with openings, or free-form footprints)
  const wallById = new Map()
  for (const w of st.walls ?? []) {
    wallCount++
    if (w.a) {
      const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1], len = Math.hypot(dx, dy)
      const pl = place(pt(w.a[0], w.a[1], 0), dir(dx / len, dy / len, 0), stPl)
      const sh = shape(rectSolid(len, w.t, len / 2, 0, w.h ?? H, style(w.ext ? WALL_EXT : WALL_INT)))
      const id = add(`IFCWALL(${G()},${O},${str('Muro ' + w.id)},$,$,${pl},${sh},$,.STANDARD.)`)
      wallById.set(w.id, { id, pl, w })
      contained.push(id)
    } else {
      const pl = place(pt(0, 0, 0), X, stPl)
      const sh = shape(polySolid(w.outer, w.holes, w.h ?? H, style(WALL_EXT)))
      const id = add(`IFCWALL(${G()},${O},${str('Muro ' + wallCount)},$,$,${pl},${sh},$,.STANDARD.)`)
      contained.push(id)
      // detected openings: absolute position in the storey, rotated along the wall
      for (const o of w.opens ?? []) {
        openingCount++
        const opPl = place(pt(o.cx, o.cy, o.sill ?? 0), dir(Math.cos(o.ang), Math.sin(o.ang), 0), stPl)
        contained.push(fillOpening(id, opPl, { ...o, w: o.w, h: o.h }, o.t, 0.04))
      }
    }
  }
  for (const o of st.openings ?? []) {
    const host = wallById.get(o.wall)
    if (!host) throw new Error(`Opening "${o.name}": unknown wall ${o.wall}`)
    openingCount++
    const opPl = place(pt(o.at, 0, o.sill ?? 0), X, host.pl)
    contained.push(fillOpening(host.id, opPl, o, host.w.t, 0))
  }
  if (contained.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${G()},${O},$,$,(${contained.join(',')}),${storey})`)

  // rooms (IfcSpace, translucent)
  const spaces = []
  for (const r of st.rooms ?? []) {
    spaceCount++
    const pl = place(pt(0, 0, 0), X, stPl)
    spaces.push(add(`IFCSPACE(${G()},${O},${str(r.name)},$,$,${pl},${shape(polySolid(ring(r), r.holes, H, style(r.color ?? [0.8, 0.8, 0.8], 0.85)))},${str(r.name)},.ELEMENT.,.INTERNAL.,$)`))
  }
  if (spaces.length) agg(storey, spaces)
}
agg(building, storeyIds)

const out = [
  'ISO-10303-21;', 'HEADER;',
  "FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');",
  `FILE_NAME(${str(outPath.split(/[\\/]/).pop())},'${new Date().toISOString().slice(0, 19)}',('plan2ifc'),('plan2ifc'),'plan2ifc','plan2ifc','');`,
  "FILE_SCHEMA(('IFC4'));", 'ENDSEC;', 'DATA;', ...lines, 'ENDSEC;', 'END-ISO-10303-21;', ''
].join('\n')
writeFileSync(outPath, out)
console.log(`${outPath}: ${storeysIn.length} storeys, ${wallCount} walls, ${openingCount} openings, ${spaceCount} spaces, ${n} entities`)
