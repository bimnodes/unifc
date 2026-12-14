// P2.0 prototype: the Räume of an Ebene in its Grundriss. The outlines of the rooms that have one are drawn over the plan (with their number and name); with the tool «Räume» on, a click inside a
// closed room of the plan finds its outline by itself (roomDetect.ts) and either gives it to the room that is selected or makes a new Raum of it. The Räume are the ones of the Projektstruktur:
// what is made, renamed or deleted here is made, renamed or deleted there (the same rows), and the other way round.
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { IfcViewerAPI } from 'web-ifc-viewer'
import { useLanguage } from '../hooks/useLanguage'
import { isPdf, renderPlan } from '../newProject/underlay/planRender.ts'
import { getPdfSnapGeometry } from '../newProject/underlay/pdfSnapGeometry.ts'
import { findRoom, pointInPolygon, rasterize, type Pt, type RoomRaster } from './roomDetect.ts'

export interface PlanRoom {
  id: string
  name: string
  number: string
  // Corners in metres east and north of the point 0,0
  outline?: Pt[]
}

// What the Projektstruktur offers the Grundriss: the Räume of this Ebene, and to make, change and delete them
export interface RoomsApi {
  readOnly: boolean
  rooms: PlanRoom[]
  add: (outline?: Pt[]) => string
  patch: (id: string, change: { name?: string; number?: string; outline?: Pt[] | null }) => void
  remove: (id: string) => void
}

type Placement = { scale: number; offset: { x: number; y: number } }

const TEXT = {
  de: { title: 'Räume', add: 'Raum hinzufügen', empty: 'Noch keine Räume: auf einen geschlossenen Raum im Plan klicken', edit: 'Bearbeiten', remove: 'Löschen', redo: 'Umriss neu erkennen', save: 'Übernehmen', cancel: 'Abbrechen', name: 'Name', number: 'Nummer', hintPick: 'In den Raum im Plan klicken', hintNone: 'Ohne Umriss', busy: 'Plan wird gelesen …', open: 'Der Raum ist nicht geschlossen: Wände oder Türen schließen ihn nicht ab', outside: 'Außerhalb des Plans', noLines: 'In dieser Datei gibt es keine Linien, aus denen sich ein Raum erkennen ließe', wall: 'Auf eine Wand geklickt: in den Raum klicken', tooBig: 'Zu viele Linien für die Raumerkennung', locked: 'Gesperrt: die Räume lassen sich nicht ändern', unnamed: 'Raum' },
  en: { title: 'Rooms', add: 'Add room', empty: 'No rooms yet: click inside a closed room of the plan', edit: 'Edit', remove: 'Delete', redo: 'Detect the outline again', save: 'Apply', cancel: 'Cancel', name: 'Name', number: 'Number', hintPick: 'Click inside the room on the plan', hintNone: 'No outline', busy: 'Reading the plan …', open: 'The room is not closed: walls or doors leave it open', outside: 'Outside the plan', noLines: 'This file has no lines a room could be found from', wall: 'That is a wall: click inside the room', tooBig: 'Too many lines for the room detection', locked: 'Locked: the rooms cannot be changed', unnamed: 'Room' },
  es: { title: 'Habitaciones', add: 'Añadir habitación', empty: 'Aún no hay habitaciones: haz clic dentro de una habitación cerrada del plano', edit: 'Editar', remove: 'Eliminar', redo: 'Detectar el contorno otra vez', save: 'Aplicar', cancel: 'Cancelar', name: 'Nombre', number: 'Número', hintPick: 'Haz clic dentro de la habitación en el plano', hintNone: 'Sin contorno', busy: 'Leyendo el plano …', open: 'La habitación no está cerrada: paredes o puertas la dejan abierta', outside: 'Fuera del plano', noLines: 'Este archivo no tiene líneas de las que sacar una habitación', wall: 'Eso es una pared: haz clic dentro de la habitación', tooBig: 'Demasiadas líneas para detectar habitaciones', locked: 'Bloqueado: las habitaciones no se pueden cambiar', unnamed: 'Habitación' }
}

// The centre of mass of a polygon (the label goes there); the mean of the corners for a degenerate one
function centroid(points: readonly Pt[]): Pt {
  let area = 0
  let x = 0
  let y = 0
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    const q = points[(i + 1) % points.length]
    const cross = p.x * q.y - q.x * p.y
    area += cross
    x += (p.x + q.x) * cross
    y += (p.y + q.y) * cross
  }
  if (Math.abs(area) < 1e-9) return { x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length }
  return { x: x / (3 * area), y: y / (3 * area) }
}

interface Props {
  viewer: IfcViewerAPI | null
  host: RefObject<HTMLDivElement | null>
  elevation: number
  attached: File
  // What the plan on screen has (scale and position), set once it is drawn; `placement` changing says it moved
  planInfo: RefObject<Placement | null>
  placement: Placement | null
  // The tool «Räume» is on: the panel is shown and the plan listens to clicks
  active: boolean
  api: RoomsApi
}

export function PlanRooms({ viewer, host, elevation, attached, planInfo, placement, active, api }: Props) {
  const { language } = useLanguage()
  const tx = TEXT[language as keyof typeof TEXT] ?? TEXT.de
  const apiRef = useRef(api)
  apiRef.current = api
  const [selected, setSelected] = useState<string | null>(null)
  // The selected room waits for a click on the plan to get its outline
  const [armed, setArmed] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const armedRef = useRef(armed)
  armedRef.current = armed

  // What a click can find: the lines of the plan in a grid, made once for the file and the scale (the size of a gap that closes depends on it)
  const segments = useRef<{ file: File; lines: Float32Array | null; note: string | null } | null>(null)
  const raster = useRef<{ file: File; scale: number; value: RoomRaster | null } | null>(null)
  async function ensureRaster(scale: number): Promise<{ raster: RoomRaster } | { note: string }> {
    if (raster.current && raster.current.file === attached && raster.current.scale === scale && raster.current.value) return { raster: raster.current.value }
    if (!segments.current || segments.current.file !== attached) {
      let lines: Float32Array | null = null
      let why: string | null = null
      if (isPdf(attached.name)) {
        const result = await getPdfSnapGeometry(attached, 1)
        if (result.status === 'ready') lines = result.segments
        else why = result.status === 'tooComplex' ? tx.tooBig : tx.noLines
      } else {
        const image = await renderPlan(attached, 1)
        if (image.segments && image.segments.length > 0) lines = image.segments
        else why = tx.noLines
      }
      segments.current = { file: attached, lines, note: why }
    }
    const read = segments.current
    if (!read.lines) return { note: read.note ?? tx.noLines }
    // Let the screen show «busy» before the grid is drawn: it holds the page for a moment
    await new Promise(resolve => setTimeout(resolve, 0))
    const value = rasterize(read.lines, scale)
    raster.current = { file: attached, scale, value }
    return value ? { raster: value } : { note: tx.noLines }
  }
  useEffect(() => {
    // A new file or scale: what was found in the old one is not valid
    raster.current = null
  }, [attached, placement?.scale])

  // Leaving the tool drops what was selected
  useEffect(() => {
    if (active) return
    setSelected(null)
    setArmed(false)
    setEditing(null)
    setNote(null)
  }, [active])
  // A room deleted in the Projektstruktur while it is selected here
  useEffect(() => {
    if (selected && !api.rooms.some(room => room.id === selected)) {
      setSelected(null)
      setArmed(false)
    }
  }, [api.rooms, selected])

  const metres = (p: Pt, info: Placement): Pt => ({ x: info.offset.x + p.x * info.scale, y: info.offset.y + p.y * info.scale })

  // A click on the plan (not a drag) with the tool on
  useEffect(() => {
    const element = host.current
    const context = (viewer as any)?.context
    if (!active || !element || !context) return
    let down: { x: number; y: number } | null = null
    const ray = new Raycaster()
    const floor = new Plane(new Vector3(0, 1, 0), -elevation)
    const hit = new Vector3()
    const onDown = (event: PointerEvent) => {
      down = event.button === 0 ? { x: event.clientX, y: event.clientY } : null
    }
    const onUp = (event: PointerEvent) => {
      const from = down
      down = null
      const info = planInfo.current
      const camera = context.ifcCamera?.activeCamera
      if (!from || !info || !camera || event.button !== 0 || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4) return
      const box = element.getBoundingClientRect()
      ray.setFromCamera(new Vector2(((event.clientX - box.left) / box.width) * 2 - 1, -(((event.clientY - box.top) / box.height) * 2 - 1)), camera)
      if (!ray.ray.intersectPlane(floor, hit)) return
      // Metres east and north of 0,0 (north is the scene's -z)
      const spot = { x: hit.x, y: -hit.z }
      const current = apiRef.current
      setNote(null)
      if (current.readOnly) return setNote(tx.locked)
      const target = current.rooms.find(room => room.id === selectedRef.current)
      // Waiting for the outline of a room: this click is it
      if (target && armedRef.current) return void find(spot, info, target.id)
      // A click inside a room that has an outline selects it
      const inside = current.rooms.find(room => room.outline && pointInPolygon(spot, room.outline))
      if (inside) {
        setSelected(inside.id)
        setArmed(false)
        return
      }
      // A room is selected and the click is on nothing: it is let go
      if (target) {
        setSelected(null)
        return
      }
      // Nothing selected, nothing under the click: a new Raum from the closed room under it
      void find(spot, info, null)
    }
    // Finds the room under `spot` and gives its outline to `existing`, or makes a new Raum of it
    async function find(spot: Pt, info: Placement, existing: string | null) {
      setBusy(true)
      try {
        const made = await ensureRaster(info.scale)
        if ('note' in made) return setNote(made.note)
        const result = findRoom(made.raster, { x: (spot.x - info.offset.x) / info.scale, y: (spot.y - info.offset.y) / info.scale })
        if (!result.ok) return setNote(result.reason === 'outside' ? tx.outside : result.reason === 'wall' ? tx.wall : tx.open)
        const outline = result.outline.map(p => metres(p, info))
        if (existing) {
          apiRef.current.patch(existing, { outline })
          setArmed(false)
        } else {
          // Made: nothing stays selected, so the next click on another room makes the next Raum
          apiRef.current.add(outline)
        }
      } catch (error) {
        console.error('Could not find the room:', error)
        setNote(tx.open)
      } finally {
        setBusy(false)
      }
    }
    element.addEventListener('pointerdown', onDown)
    element.addEventListener('pointerup', onUp)
    return () => {
      element.removeEventListener('pointerdown', onDown)
      element.removeEventListener('pointerup', onUp)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, active, elevation, attached, host, planInfo, tx])

  // The outlines over the plan follow the camera
  const drawn = useMemo(() => api.rooms.filter(room => room.outline && room.outline.length >= 3), [api.rooms])
  const shapes = useRef(new Map<string, SVGPolygonElement | null>())
  const labels = useRef(new Map<string, SVGTextElement | null>())
  useEffect(() => {
    const context = (viewer as any)?.context
    const element = host.current
    if (!context || !element) return
    let raf = 0
    const point = new Vector3()
    const tick = () => {
      const camera = context.ifcCamera?.activeCamera
      if (camera) {
        const width = element.clientWidth
        const height = element.clientHeight
        const screen = (p: Pt) => {
          point.set(p.x, elevation, -p.y).project(camera)
          return { x: ((point.x + 1) / 2) * width, y: ((1 - point.y) / 2) * height }
        }
        for (const room of drawn) {
          const outline = room.outline!
          shapes.current.get(room.id)?.setAttribute('points', outline.map(p => { const s = screen(p); return `${s.x.toFixed(1)},${s.y.toFixed(1)}` }).join(' '))
          const label = labels.current.get(room.id)
          if (label) {
            const c = screen(centroid(outline))
            label.setAttribute('x', c.x.toFixed(1))
            label.setAttribute('y', c.y.toFixed(1))
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [viewer, host, elevation, drawn])

  const startAdd = () => {
    if (api.readOnly) return
    const id = api.add()
    setSelected(id)
    setArmed(true)
    setNote(null)
  }
  const commitEdit = (id: string, form: HTMLFormElement) => {
    const data = new FormData(form)
    const name = String(data.get('name') ?? '').trim()
    const number = String(data.get('number') ?? '').trim()
    api.patch(id, { ...(name ? { name } : {}), number })
    setEditing(null)
  }

  return (
    <>
      <svg className="lv-rooms-svg" data-testid="level-view-rooms-layer" aria-hidden="true">
        {drawn.map(room => (
          <g key={room.id} className={`lv-room${room.id === selected ? ' is-selected' : ''}`} data-testid="plan-room" data-room={room.id}>
            <polygon ref={node => void shapes.current.set(room.id, node)} />
            <text ref={node => void labels.current.set(room.id, node)} textAnchor="middle" dominantBaseline="middle">
              {[room.number, room.name].filter(Boolean).join(' · ')}
            </text>
          </g>
        ))}
      </svg>
      {active && (
        <div className="lv-rooms" data-testid="level-view-rooms" onPointerDown={event => event.stopPropagation()}>
          <div className="lv-rooms-head">
            <strong>{tx.title}</strong>
            <button type="button" className="lv-rooms-add" data-testid="level-view-rooms-add" disabled={api.readOnly} onClick={startAdd}>
              + {tx.add}
            </button>
          </div>
          {api.rooms.length === 0 && <p className="lv-rooms-empty">{tx.empty}</p>}
          <ul className="lv-rooms-list">
            {api.rooms.map(room => (
              <li key={room.id} className={`lv-rooms-item${room.id === selected ? ' is-selected' : ''}`} data-testid="level-view-room-item" data-room={room.id}>
                {editing === room.id ? (
                  <form
                    className="lv-rooms-form"
                    onSubmit={event => {
                      event.preventDefault()
                      commitEdit(room.id, event.currentTarget)
                    }}>
                    <input name="number" defaultValue={room.number} aria-label={tx.number} placeholder={tx.number} className="lv-rooms-number" />
                    <input name="name" defaultValue={room.name} aria-label={tx.name} placeholder={tx.name} className="lv-rooms-name" autoFocus />
                    <button type="submit" className="lv-rooms-btn" aria-label={tx.save} title={tx.save}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg></button>
                    <button type="button" className="lv-rooms-btn" aria-label={tx.cancel} title={tx.cancel} onClick={() => setEditing(null)}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      className="lv-rooms-pick"
                      onClick={() => {
                        setSelected(room.id === selected ? null : room.id)
                        // A room with no outline yet waits for its click at once
                        setArmed(room.id !== selected && !room.outline)
                        setNote(null)
                      }}>
                      <span className={`lv-rooms-dot${room.outline ? ' has-outline' : ''}`} title={room.outline ? undefined : tx.hintNone} />
                      <span className="lv-rooms-number">{room.number}</span>
                      <span className="lv-rooms-name">{room.name || tx.unnamed}</span>
                    </button>
                    <button type="button" className="lv-rooms-btn" aria-label={tx.redo} title={tx.redo} disabled={api.readOnly} onClick={() => { setSelected(room.id); setArmed(true); setNote(null) }}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0" /></svg></button>
                    <button type="button" className="lv-rooms-btn" aria-label={tx.edit} title={tx.edit} disabled={api.readOnly} onClick={() => setEditing(room.id)}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" /></svg></button>
                    <button type="button" className="lv-rooms-btn" aria-label={tx.remove} title={tx.remove} disabled={api.readOnly} onClick={() => api.remove(room.id)}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg></button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {armed && selected && <p className="lv-rooms-hint">{tx.hintPick}</p>}
          {busy && <p className="lv-rooms-hint">{tx.busy}</p>}
          {note && <p className="lv-rooms-note" role="alert" data-testid="level-view-rooms-note">{note}</p>}
        </div>
      )}
    </>
  )
}
