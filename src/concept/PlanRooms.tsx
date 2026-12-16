// P2.0 prototype: the Räume of an Ebene in its Grundriss. The outlines of the rooms that have one are drawn over the plan (with their number and name); with the tool «Räume» on, a click inside a
// closed room of the plan finds its outline by itself (roomDetect.ts) and either gives it to the room that is selected or makes a new Raum of it. The Räume are the ones of the Projektstruktur:
// what is made, renamed or deleted here is made, renamed or deleted there (the same rows), and the other way round.
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { IfcViewerAPI } from 'web-ifc-viewer'
import { useLanguage } from '../hooks/useLanguage'
import { isPdf, renderPlan } from '../newProject/underlay/planRender.ts'
import { getPdfSnapGeometry } from '../newProject/underlay/pdfSnapGeometry.ts'
import { fillWalls } from './wallFill.ts'
import { isolateRoom as isolateRoomKeys, isRoomIsolated, PERIMETER, roomKey, WALLS_EXTERIOR, WALLS_INTERIOR } from './levelVisibility.ts'
import { findPerimeter, findRoom, mergeOutlines, pointInPolygon, rasterize, type Pt, type RoomRaster } from './roomDetect.ts'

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
  // `others` are dropped and `keep` takes `outline`: the Räume made one
  merge: (keep: string, others: string[], outline: Pt[]) => void
  // The outer outline of the building on this Ebene (the outer face of its outer walls), in metres like a room's; null takes it away
  perimeter?: Pt[]
  setPerimeter: (outline: Pt[] | null) => void
  // The walls of this Ebene, found between the perimeter and the Räume (rectangles, four corners each); null takes them away
  walls?: { corners: Pt[]; exterior: boolean }[]
  setWalls: (walls: { corners: Pt[]; exterior: boolean }[] | null) => void
}

type Placement = { scale: number; offset: { x: number; y: number } }

const TEXT = {
  de: { title: 'Räume', add: 'Raum hinzufügen', empty: 'Noch keine Räume: auf einen geschlossenen Raum im Plan klicken', edit: 'Bearbeiten', remove: 'Löschen', redo: 'Umriss neu erkennen', save: 'Übernehmen', cancel: 'Abbrechen', name: 'Name', number: 'Nummer', hintPick: 'In den Raum im Plan klicken', hintNone: 'Ohne Umriss', busy: 'Plan wird gelesen …', open: 'Der Raum ist nicht geschlossen: Wände oder Türen schließen ihn nicht ab', outside: 'Außerhalb des Plans', noLines: 'In dieser Datei gibt es keine Linien, aus denen sich ein Raum erkennen ließe', wall: 'Auf eine Wand geklickt: in den Raum klicken', tooBig: 'Zu viele Linien für die Raumerkennung', locked: 'Gesperrt: die Räume lassen sich nicht ändern', unnamed: 'Raum', isolate: 'Isolieren', ok: 'OK', exists: 'Hier gibt es bereits einen Raum', group: 'Gruppieren', groupHint: 'Räume im Plan oder in der Liste auswählen', groupApply: 'Zu einem Raum zusammenfassen ({n})', groupApart: 'Die Räume grenzen nicht aneinander', groupNoOutline: 'Ohne Umriss: nicht gruppierbar', perimeter: 'Umriss des Gebäudes', perimeterRemove: 'Umriss des Gebäudes entfernen', perimeterOpen: 'Die Außenwände schließen nicht: kein Umriss gefunden', walls: 'Wände erzeugen', wallsRemove: 'Wände entfernen', wallsNeed: 'Zuerst den Gebäudeumriss und mindestens einen Raum festlegen', wallsUnfilled: '{n} m² zwischen den Räumen sind keine Wand (zu dick): dort fehlt noch ein Raum' },
  en: { title: 'Rooms', add: 'Add room', empty: 'No rooms yet: click inside a closed room of the plan', edit: 'Edit', remove: 'Delete', redo: 'Detect the outline again', save: 'Apply', cancel: 'Cancel', name: 'Name', number: 'Number', hintPick: 'Click inside the room on the plan', hintNone: 'No outline', busy: 'Reading the plan …', open: 'The room is not closed: walls or doors leave it open', outside: 'Outside the plan', noLines: 'This file has no lines a room could be found from', wall: 'That is a wall: click inside the room', tooBig: 'Too many lines for the room detection', locked: 'Locked: the rooms cannot be changed', unnamed: 'Room', isolate: 'Isolate', ok: 'OK', exists: 'There is already a room here', group: 'Group', groupHint: 'Select rooms on the plan or in the list', groupApply: 'Make one room of them ({n})', groupApart: 'The rooms do not touch each other', groupNoOutline: 'No outline: cannot be grouped', perimeter: 'Perimeter', perimeterRemove: 'Remove the perimeter', perimeterOpen: 'The outer walls do not close: no perimeter found', walls: 'Create walls', wallsRemove: 'Remove the walls', wallsNeed: 'Set the perimeter and at least one room first', wallsUnfilled: '{n} m² between the rooms is too thick to be a wall: a room is still missing there' },
  es: { title: 'Habitaciones', add: 'Añadir habitación', empty: 'Aún no hay habitaciones: haz clic dentro de una habitación cerrada del plano', edit: 'Editar', remove: 'Eliminar', redo: 'Detectar el contorno otra vez', save: 'Aplicar', cancel: 'Cancelar', name: 'Nombre', number: 'Número', hintPick: 'Haz clic dentro de la habitación en el plano', hintNone: 'Sin contorno', busy: 'Leyendo el plano …', open: 'La habitación no está cerrada: paredes o puertas la dejan abierta', outside: 'Fuera del plano', noLines: 'Este archivo no tiene líneas de las que sacar una habitación', wall: 'Eso es una pared: haz clic dentro de la habitación', tooBig: 'Demasiadas líneas para detectar habitaciones', locked: 'Bloqueado: las habitaciones no se pueden cambiar', unnamed: 'Habitación', isolate: 'Aislar', ok: 'Aceptar', exists: 'Ya existe una habitación aquí', group: 'Agrupar', groupHint: 'Selecciona habitaciones en el plano o en la lista', groupApply: 'Hacer una sola habitación ({n})', groupApart: 'Las habitaciones no son contiguas', groupNoOutline: 'Sin contorno: no se puede agrupar', perimeter: 'Perímetro', perimeterRemove: 'Quitar el perímetro', perimeterOpen: 'Los muros exteriores no cierran: no se encontró el perímetro', walls: 'Crear muros', wallsRemove: 'Quitar los muros', wallsNeed: 'Antes fija el perímetro y al menos una habitación', wallsUnfilled: '{n} m² entre las habitaciones son demasiado gruesos para ser un muro: falta una habitación ahí' }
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

const NONE: ReadonlySet<string> = new Set()

interface Props {
  viewer: IfcViewerAPI | null
  host: RefObject<HTMLDivElement | null>
  elevation: number
  attached: File
  // What the plan on screen has (scale and position), set once it is drawn; `placement` changing says it moved
  planInfo: RefObject<Placement | null>
  placement: Placement | null
  // The Räume tab of the eye menu is on: the list is shown and the plan listens to clicks
  active: boolean
  // The buttons of the Gebäudeumriss and the Wände are drawn in `slot`: the Architektur row of the view; the list of the Räume in `panelSlot`: the Räume tab of the eye menu
  slot: HTMLElement | null
  panelSlot: HTMLElement | null
  api: RoomsApi
  // The walls (places in api.walls) selected: drawn in orange
  selectedWalls?: ReadonlySet<number>
  // What the eye menu has hidden (keys of levelVisibility.ts)
  hidden?: ReadonlySet<string>
  // Isolates a Raum from its row of the list: only the Räume are touched (the walls, the perimeter and the plan stay as the Elemente tab has them)
  onHiddenChange?: (next: Set<string>) => void
}

export function PlanRooms({ viewer, host, elevation, attached, planInfo, placement, active, slot, panelSlot, api, selectedWalls, hidden = NONE, onHiddenChange }: Props) {
  const { language } = useLanguage()
  const tx = TEXT[language as keyof typeof TEXT] ?? TEXT.de
  const apiRef = useRef(api)
  apiRef.current = api
  const hiddenRef = useRef(hidden)
  hiddenRef.current = hidden
  const [selected, setSelected] = useState<string | null>(null)
  // The selected room waits for a click on the plan to get its outline
  const [armed, setArmed] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Grouping: the Räume ticked, to be made one
  const [grouping, setGrouping] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const groupingRef = useRef(grouping)
  groupingRef.current = grouping
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  // «Add room» is waiting for a click on a room of the plan: no Raum is made until then (a Raum with no outline is only made in the Projektstruktur)
  const [adding, setAdding] = useState(false)
  // The room a click of «Add room» fell on: it already has its outline, so the popup says so
  const [exists, setExists] = useState<PlanRoom | null>(null)
  const addingRef = useRef(adding)
  addingRef.current = adding
  const armedRef = useRef(armed)
  armedRef.current = armed

  // What a click can find: the lines of the plan in a grid, made once for the file and the scale (the size of a gap that closes depends on it)
  const segments = useRef<{ file: File; lines: Float32Array | null; note: string | null } | null>(null)
  const raster = useRef<{ file: File; scale: number; value: RoomRaster | null } | null>(null)
  // The lines of the plan, read once per file
  async function ensureSegments(): Promise<{ lines: Float32Array } | { note: string }> {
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
    return read.lines ? { lines: read.lines } : { note: read.note ?? tx.noLines }
  }
  async function ensureRaster(scale: number): Promise<{ raster: RoomRaster } | { note: string }> {
    if (raster.current && raster.current.file === attached && raster.current.scale === scale && raster.current.value) return { raster: raster.current.value }
    const read = await ensureSegments()
    if ('note' in read) return read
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
    setAdding(false)
    setExists(null)
    setEditing(null)
    setNote(null)
    setGrouping(false)
    setPicked([])
  }, [active])
  // A room deleted in the Projektstruktur while it is selected here
  useEffect(() => {
    if (selected && !api.rooms.some(room => room.id === selected)) {
      setSelected(null)
      setArmed(false)
    }
    setPicked(current => (current.every(id => api.rooms.some(room => room.id === id)) ? current : current.filter(id => api.rooms.some(room => room.id === id))))
  }, [api.rooms, selected])

  const togglePick = (id: string) => setPicked(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]))
  // The outer outline of the building, found from the lines of the plan; pressed again it is taken away
  const togglePerimeter = async () => {
    if (api.readOnly) return
    setNote(null)
    if (api.perimeter) return api.setPerimeter(null)
    const info = planInfo.current
    if (!info) return
    setBusy(true)
    try {
      const read = await ensureSegments()
      if ('note' in read) return setNote(read.note)
      await new Promise(resolve => setTimeout(resolve, 0))
      const outline = findPerimeter(read.lines, info.scale)
      if (!outline) return setNote(tx.perimeterOpen)
      apiRef.current.setPerimeter(outline.map(p => metres(p, info)))
    } catch (error) {
      console.error('Could not find the perimeter:', error)
      setNote(tx.perimeterOpen)
    } finally {
      setBusy(false)
    }
  }
  // The walls: everything between the perimeter and the rooms, found at once; pressed again they are taken away
  const toggleWalls = () => {
    if (api.readOnly) return
    setNote(null)
    if (api.walls) return api.setWalls(null)
    const rings = api.rooms.flatMap(room => (room.outline && room.outline.length >= 3 ? [room.outline] : []))
    if (!api.perimeter || api.perimeter.length < 3 || rings.length === 0) return setNote(tx.wallsNeed)
    const { walls, unfilled } = fillWalls(api.perimeter, rings)
    if (walls.length === 0) return setNote(tx.wallsNeed)
    api.setWalls(walls.map(wall => ({ corners: wall.corners, exterior: wall.exterior })))
    if (unfilled > 0.5) setNote(tx.wallsUnfilled.replace('{n}', unfilled.toFixed(1)))
  }
  const startGroup = () => {
    setAdding(false)
    setGrouping(true)
    setPicked([])
    setSelected(null)
    setArmed(false)
    setEditing(null)
    setNote(null)
  }
  const stopGroup = () => {
    setGrouping(false)
    setPicked([])
    setNote(null)
  }
  const applyGroup = () => {
    // In the order of the list: the first keeps its name and number
    const chosen = api.rooms.filter(room => picked.includes(room.id) && room.outline)
    if (chosen.length < 2) return
    const outline = mergeOutlines(chosen.map(room => room.outline!))
    if (!outline) return setNote(tx.groupApart)
    api.merge(chosen[0].id, chosen.slice(1).map(room => room.id), outline)
    setSelected(chosen[0].id)
    stopGroup()
  }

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
      // Grouping: a click inside a room with an outline ticks or unticks it, and does nothing else
      if (groupingRef.current) {
        const hitRoom = current.rooms.find(room => room.outline && pointInPolygon(spot, room.outline))
        if (hitRoom) togglePick(hitRoom.id)
        return
      }
      // Adding: the click is on the room that becomes the new Raum; one already marked out there is not made again over itself
      if (addingRef.current) {
        const existing = current.rooms.find(room => room.outline && pointInPolygon(spot, room.outline))
        if (existing) return setExists(existing)
        return void find(spot, info, null)
      }
      const target = current.rooms.find(room => room.id === selectedRef.current)
      // Waiting for the outline of a room: this click is it
      if (target && armedRef.current) return void find(spot, info, target.id)
      // A click inside a room that has an outline selects it
      const inside = current.rooms.find(room => room.outline && !hiddenRef.current.has(roomKey(room.id)) && pointInPolygon(spot, room.outline))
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
          setAdding(false)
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
  const perimeterShape = useRef<SVGPolygonElement | null>(null)
  const wallShapes = useRef(new Map<number, SVGPolygonElement | null>())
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
        const ring = apiRef.current.perimeter
        if (ring && ring.length >= 3) perimeterShape.current?.setAttribute('points', ring.map(p => { const s = screen(p); return `${s.x.toFixed(1)},${s.y.toFixed(1)}` }).join(' '))
        apiRef.current.walls?.forEach((wall, index) => wallShapes.current.get(index)?.setAttribute('points', wall.corners.map(p => { const s = screen(p); return `${s.x.toFixed(1)},${s.y.toFixed(1)}` }).join(' ')))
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

  // Isolating a Raum hides the other Räume and nothing else; isolating the one already isolated shows them all again
  const roomIds = api.rooms.map(room => room.id)
  const isIsolated = (id: string) => isRoomIsolated(hidden, roomIds, id)
  const isolateRoom = (id: string) => onHiddenChange?.(isolateRoomKeys(hidden, roomIds, id))
  const startAdd = () => {
    if (api.readOnly) return
    if (adding) return setAdding(false)
    // Coming from Gruppieren: it is left, no need to switch it off first
    if (grouping) stopGroup()
    setSelected(null)
    setArmed(false)
    setAdding(true)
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
        {api.perimeter && api.perimeter.length >= 3 && <polygon ref={perimeterShape} className={`lv-perimeter${hidden.has(PERIMETER) ? ' lv-hidden' : ''}`} data-testid="plan-perimeter" />}
        {api.walls?.map((wall, index) => <polygon key={index} ref={node => void wallShapes.current.set(index, node)} className={`lv-wall${wall.exterior ? ' is-exterior' : ''}${hidden.has(wall.exterior ? WALLS_EXTERIOR : WALLS_INTERIOR) ? ' lv-hidden' : ''}${selectedWalls?.has(index) ? ' is-selected' : ''}`} data-testid="plan-wall" />)}
        {drawn.map(room => (
          <g key={room.id} className={`lv-room${hidden.has(roomKey(room.id)) ? ' lv-hidden' : ''}${room.id === selected ? ' is-selected' : ''}${picked.includes(room.id) ? ' is-picked' : ''}`} data-testid="plan-room" data-room={room.id}>
            <polygon ref={node => void shapes.current.set(room.id, node)} />
            <text ref={node => void labels.current.set(room.id, node)} textAnchor="middle" dominantBaseline="middle">
              {[room.number, room.name].filter(Boolean).join(' · ')}
            </text>
          </g>
        ))}
      </svg>
      {slot && createPortal(
      <>
        <button type="button" className={`lv-attach${api.perimeter ? ' is-on' : ''}`} data-testid="level-view-rooms-perimeter" data-tip={api.perimeter ? tx.perimeterRemove : tx.perimeter} aria-label={api.perimeter ? tx.perimeterRemove : tx.perimeter} aria-pressed={!!api.perimeter} disabled={api.readOnly || busy || grouping} onClick={() => void togglePerimeter()}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h12v5h6v9H3z" strokeDasharray="3 2" /></svg>
        </button>
        <button type="button" className={`lv-attach${api.walls ? ' is-on' : ''}`} data-testid="level-view-rooms-walls" data-tip={api.walls ? tx.wallsRemove : tx.walls} aria-label={api.walls ? tx.wallsRemove : tx.walls} aria-pressed={!!api.walls} disabled={api.readOnly || busy || grouping || (!api.walls && !api.perimeter)} onClick={toggleWalls}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18v16H3zM3 12h18M9 4v8M15 12v8" /></svg>
        </button>
      </>,
      slot,
      )}
      {exists && (
        <div className="lv-popup" role="alertdialog" data-testid="level-view-rooms-exists" onPointerDown={event => event.stopPropagation()}>
          <p>{tx.exists}:<br />{[exists.number, exists.name].filter(Boolean).join(' · ') || tx.unnamed}</p>
          <button type="button" className="lv-rooms-apply" onClick={() => setExists(null)}>{tx.ok}</button>
        </div>
      )}
      {active && panelSlot && createPortal(
        <div className="lv-rooms-body" data-testid="level-view-rooms-panel">
          <div className="lv-vis-tabs lv-rooms-actions-bar">
            <button type="button" className={`lv-vis-tab${grouping ? ' is-on' : ''}`} data-testid="level-view-rooms-group" aria-pressed={grouping} disabled={api.readOnly || api.rooms.filter(room => room.outline).length < 2} onClick={grouping ? stopGroup : startGroup}>
              {tx.group}
            </button>
            <button type="button" className={`lv-vis-tab${adding ? ' is-on' : ''}`} data-testid="level-view-rooms-add" aria-pressed={adding} disabled={api.readOnly} onClick={startAdd}>
              {tx.add}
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
                ) : grouping ? (
                  <label className={`lv-rooms-pick lv-rooms-check${room.outline ? '' : ' is-off'}`} title={room.outline ? undefined : tx.groupNoOutline}>
                    <input type="checkbox" data-testid="level-view-room-check" checked={picked.includes(room.id)} disabled={!room.outline} onChange={() => togglePick(room.id)} />
                    <span className="lv-rooms-number">{room.number}</span>
                    <span className="lv-rooms-name">{room.name || tx.unnamed}</span>
                  </label>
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
                    {onHiddenChange && (
                      <button type="button" className={`lv-rooms-btn${isIsolated(room.id) ? ' is-on' : ''}`} data-testid="level-view-room-isolate" aria-label={tx.isolate} title={tx.isolate} aria-pressed={isIsolated(room.id)} onClick={() => isolateRoom(room.id)}>
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3" />
                        </svg>
                      </button>
                    )}
                    <button type="button" className={`lv-rooms-btn lv-rooms-redo${room.outline ? ' is-placed' : ' is-unplaced'}`} aria-label={tx.redo} title={tx.redo} disabled={api.readOnly} onClick={() => { setSelected(room.id); setArmed(true); setNote(null) }}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0" /></svg></button>
                    <button type="button" className="lv-rooms-btn" aria-label={tx.edit} title={tx.edit} disabled={api.readOnly} onClick={() => setEditing(room.id)}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" /></svg></button>
                    <button type="button" className="lv-rooms-btn" aria-label={tx.remove} title={tx.remove} disabled={api.readOnly} onClick={() => api.remove(room.id)}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg></button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {grouping && (
            <div className="lv-rooms-group">
              <p className="lv-rooms-hint">{tx.groupHint}</p>
              <button type="button" className="lv-rooms-apply" data-testid="level-view-rooms-group-apply" disabled={picked.length < 2} onClick={applyGroup}>
                {tx.groupApply.replace('{n}', String(picked.length))}
              </button>
            </div>
          )}
          {((armed && selected) || adding) && <p className="lv-rooms-hint">{tx.hintPick}</p>}
          {busy && <p className="lv-rooms-hint">{tx.busy}</p>}
          {note && <p className="lv-rooms-note" role="alert" data-testid="level-view-rooms-note">{note}</p>}
        </div>,
        panelSlot,
      )}
    </>
  )
}
