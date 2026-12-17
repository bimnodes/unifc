// P2.0 prototype: the «Ansicht» of an Ebene. The whole panel becomes a blank viewer with no header of its own: the Ebene's name (only the name) and its buttons «3D», «Grundriss», «Schema» and
// the way back to the structure sit in the page header, left of the save button (`headerSlot`), the name apart from the buttons by a bar. In 3D the view cube and the vertical slider are the viewer's own, as the main viewer has them; the floor plan has neither
// (it is 2D, as in the main viewer). «Schema» is blank for now, seen from above like the floor plan, with neither. There is no geometry yet: the scene is empty and white.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IfcViewerAPI } from 'web-ifc-viewer'
import { boundsInCrop } from './cropBounds.ts'
import { roomRing, roomWallKinds, type RoomRing } from './roomWalls.ts'
import { RoomIsolateList } from './RoomIsolateList.tsx'
import { wallsInRect, type ScreenRect } from './wallPick.ts'
import { Box3, BufferGeometry, Color, DoubleSide, EdgesGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh as ThreeMesh, MeshLambertMaterial, Plane, Raycaster, Uint32BufferAttribute, Vector2, Vector3, type Mesh } from 'three'
import { useLanguage } from '../hooks/useLanguage'
import { SectionSlider } from '../SectionSlider'
import { ViewCube } from '../ViewCube'
import { guessMetresPerUnit } from '../newProject/underlay/dxfShapes.ts'
import { buildPlanMesh, disposePlanMesh, placePlanMesh } from '../newProject/underlay/planMesh.ts'
import { isPdf, renderPlan } from '../newProject/underlay/planRender.ts'
import { getPdfSnapGeometry } from '../newProject/underlay/pdfSnapGeometry.ts'
import { SnapIndex } from '../newProject/underlay/snap.ts'
import { scaleFromTwoPoints } from '../newProject/underlay/scale.ts'
import { pointInPolygon } from './roomDetect.ts'
import { buildLevelGroup, wallKey, type LevelGeometry, type ShownRule } from './levelGroup3d.ts'
import { LevelVisibility, INSERT_MIME } from './LevelVisibility.tsx'
import { InstanceMarkers, type Marker } from './InstanceMarkers.tsx'
import type { PlacedInstance } from '../anlagen/VorlageView'
import { allLeaves, buildMenu, categoryKey, instanceKey, roomKey, isolatedRoom, perimeterShown, planShown, wallShown, WALLS_EXTERIOR, WALLS_INTERIOR, type VisCategoryNode, type VisLabels } from './levelVisibility.ts'
import { PlanRooms, type RoomsApi } from './PlanRooms.tsx'
import { loadConceptPlan, saveConceptPlacement, saveConceptPlan } from './conceptPlanStore.ts'
import './LevelView.css'

const TEXT = {
  de: { visPlan: 'Plan', visRooms: 'Räume', visPerimeter: 'Gebäudeumriss', visWalls: 'Wände', visExterior: 'Außenwände', visInterior: 'Innenwände', visLevels: 'Ebenen', visInstances: 'Objekte', plan: 'Grundriss', schema: 'Schema', view3d: '3D', back: 'Zurück zur Struktur', cut: 'Vertikaler Schnitt', modes: 'Darstellung', noRooms: 'Keine Räume', rooms: 'Räume', origin: 'Nullpunkt', crop: 'Ansicht zuschneiden', cropOff: 'Zuschnitt entfernen', hintCrop: 'Rechteck aufziehen: alles außerhalb wird abgeschnitten', attach: 'Anhängen', viewMenu: 'Ansicht', arch: 'Architektur', replaceAsk: 'Es ist bereits ein Plan angehängt. Ersetzen?', attachFailed: 'Die Datei konnte nicht gezeichnet werden', open: 'Öffnen', scale: 'Skalieren', pickOrigin: 'Nullpunkt wählen', hintScale: 'Zwei Punkte im Plan anklicken', hintOrigin: 'Den Punkt anklicken, der zum Nullpunkt wird', distance: 'Reale Entfernung (mm)', current: 'Aktuelle Entfernung', apply: 'Übernehmen', cancel: 'Abbrechen', invalid: 'Ungültige Entfernung', noSnap: 'In dieser Datei gibt es keine Fangpunkte: Punkte von Hand setzen', snapTooBig: 'Zu viele Linien für den Fang: Punkte von Hand setzen', removeWalls: 'Löschen ({n})', placeHint: 'In einen Raum klicken, um „{name}“ einzufügen · Esc beendet', placeOutside: 'Nicht in einem Raum: in einen Raum mit Umriss klicken oder ziehen' },
  en: { visPlan: 'Plan', visRooms: 'Rooms', visPerimeter: 'Perimeter', visWalls: 'Walls', visExterior: 'Exterior walls', visInterior: 'Interior walls', visLevels: 'Levels', visInstances: 'Objects', plan: 'Floor plan', schema: 'Schematic', view3d: '3D', back: 'Back to the structure', cut: 'Vertical cut', modes: 'View', noRooms: 'No rooms', rooms: 'Rooms', origin: 'Origin', crop: 'Crop view', cropOff: 'Remove the crop', hintCrop: 'Drag a rectangle: everything outside it is cut away', attach: 'Attach', viewMenu: 'View', arch: 'Architecture', replaceAsk: 'A plan is already attached. Replace it?', attachFailed: 'The file could not be drawn', open: 'Open', scale: 'Scale', pickOrigin: 'Select origin', hintScale: 'Click two points on the plan', hintOrigin: 'Click the point that becomes the origin', distance: 'Real distance (mm)', current: 'Current distance', apply: 'Apply', cancel: 'Cancel', invalid: 'Invalid distance', noSnap: 'No snap points in this file: mark the points by hand', snapTooBig: 'Too many lines to snap to: mark the points by hand', removeWalls: 'Delete ({n})', placeHint: 'Click inside a room to insert “{name}” · Esc to stop', placeOutside: 'Not inside a room: click or drop inside a room that has an outline' },
  es: { visPlan: 'Plano', visRooms: 'Habitaciones', visPerimeter: 'Perímetro', visWalls: 'Muros', visExterior: 'Muros exteriores', visInterior: 'Muros interiores', visLevels: 'Niveles', visInstances: 'Objetos', plan: 'Planta', schema: 'Esquema', view3d: '3D', back: 'Volver a la estructura', cut: 'Corte vertical', modes: 'Vista', noRooms: 'Sin habitaciones', rooms: 'Habitaciones', origin: 'Punto cero', crop: 'Recortar vista', cropOff: 'Quitar el recorte', hintCrop: 'Arrastra un rectángulo: se recorta todo lo que quede fuera', attach: 'Adjuntar', viewMenu: 'Vista', arch: 'Arquitectura', replaceAsk: 'Ya hay un plano adjunto. ¿Quieres reemplazarlo?', attachFailed: 'No se pudo dibujar el archivo', open: 'Abrir', scale: 'Escalar', pickOrigin: 'Seleccionar punto cero', hintScale: 'Marca dos puntos del plano', hintOrigin: 'Marca el punto que pasa a ser el punto cero', distance: 'Distancia real (mm)', current: 'Distancia actual', apply: 'Aplicar', cancel: 'Cancelar', invalid: 'Distancia no válida', noSnap: 'Este archivo no tiene puntos a los que ajustar: marca los puntos a mano', snapTooBig: 'Demasiadas líneas para ajustar: marca los puntos a mano', removeWalls: 'Eliminar ({n})', placeHint: 'Haz clic dentro de una habitación para insertar «{name}» · Esc para terminar', placeOutside: 'No es una habitación: haz clic o suelta dentro de una habitación con contorno' },
}

const SLICE_GAP = 0.3
const NEXT_STOREY = 3
// The size of the empty floor plan on first sight, in metres
const PLAN_SPAN = 20
// The marker of the point 0,0 is a fixed size on the screen, whatever the zoom
const ORIGIN_SIZE = 44
// The snap square, in screen pixels whatever the zoom is
const SNAP_SQUARE = 14
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

// The Räume the Schema shows: one group per Ebene (a Gebäude has several, each with its label; an Ebene has one without)
export interface SchemaGroup {
  id: string
  label: string
  // The height of the Ebene, written («+3000 mm»)
  height: string
  // From its floor to the next Ebene's floor of the same Gebäude (3 m for the top one), in metres: a Gebäude or a Gelände draws each Ebene that tall
  span: number
  // Where its ceiling is, written like the height: the top Ebene's one is the last height of the Schema (the roof)
  ceiling: string
  rooms: { id: string; name: string; number: string; outline?: { x: number; y: number }[] }[]
  // The Gebäude it belongs to (a Gelände draws one Schema for each) and the height of its floor, in metres (to put the Gebäude's floors on one line)
  buildingId: string
  buildingName: string
  floor: number
}

// The vertical cut is a little wider than the slider says: a wall's foot and head lie exactly on its ends, and a plane through them cuts the lines and faces there into jagged, unsteady edges
const CLIP_PAD = 0.01
// The biggest the Schema is drawn at when there is room to spare
const SCHEMA_MAX_SCALE = 1.5
// A Gebäude or a Gelände draws its Ebenen to scale: this many pixels for each metre of height (an Ebene never gets smaller than its own Räume need)
const SCHEMA_PX_PER_METRE = 90
// The slab under each Ebene (its floor), drawn at scale: 150 mm
const SLAB_MM = 150
const SLAB_PX = (SLAB_MM / 1000) * SCHEMA_PX_PER_METRE
const SCHEMA_ZOOM_MIN = 0.05
const SCHEMA_ZOOM_MAX = 8

// A Kategorie, or something under it down to its Objekte, as the eye menu lists it
export interface ViewCategoryNode { id: string; name: string; present: boolean; insertable?: boolean; rooms?: string[]; children?: ViewCategoryNode[] }
export interface ViewCategory { id: string; name: string; color?: string; present: boolean; rooms?: string[]; children: ViewCategoryNode[] }

interface Props {
  geometry?: LevelGeometry[]
  // The Kategorien of the project, for the eye menu
  // `rooms`: the Räume that have Exemplare of it (with a Raum isolated in 3D, a Kategorie is only present when it has some in that Raum)
  categories?: ViewCategory[]
  // Puts a new Exemplar of an Objekt of a Kategorie into a Raum of what is looked at (the Raum is what the Schema and the Projektstruktur then show it in); absent: the structure is locked
  onInsert?: (nodeId: string, room: { id: string; label: string }, position?: { x: number; y: number }) => void
  // The Exemplare in rooms (all the Konzept's): the ones in the Räume of what is looked at are drawn
  placed?: PlacedInstance[]
  // Deletes Exemplare by id; absent: they cannot be deleted
  onRemoveInstances?: (ids: string[]) => void
  name: string
  // What is looked at. A Gebäude or a Gelände is shown in 3D and Schema only, and what is attached to it is another IFC file, nothing else (no floor plan, no scale, no zero point)
  kind: 'storey' | 'building' | 'site'
  // The height of the Ebene and of the one above it (null: the last one), in metres
  elevation: number
  upper: number | null
  // A place in the page header, left of the save button: the buttons «3D», «Grundriss» and «Zurück zur Struktur» go there
  headerSlot: HTMLElement | null
  groups: SchemaGroup[]
  // Where the Grundriss of this Ebene is kept between sessions (Konzept + path of the Ebene); undefined = not kept
  planKey?: string
  // The Räume of this Ebene (Ebene only): drawn over the Grundriss, and made, changed and deleted there
  rooms?: RoomsApi
  // Takes the walls away from the Ebenen (the Ebene's row and the place of the wall in its list); none: the walls cannot be deleted
  onRemoveWalls?: (walls: { level: string; index: number }[]) => void
  onClose: () => void
}

export function LevelView({ categories = [], onInsert, placed = [], onRemoveInstances, onRemoveWalls, geometry, name, kind, elevation, upper, headerSlot, groups, planKey, rooms, onClose }: Props) {
  const { language, t } = useLanguage()
  const tx = TEXT[language as keyof typeof TEXT] ?? TEXT.de
  const simple = kind !== 'storey'
  const [mode, setMode] = useState<'plan' | 'schema' | '3d'>(simple ? '3d' : 'plan')
  const host = useRef<HTMLDivElement>(null)
  const [viewer, setViewer] = useState<IfcViewerAPI | null>(null)
  const free = useRef<{ mouse: Record<string, number>; touch: Record<string, number>; zoom: [number, number] } | null>(null)
  const zoomAll = useRef<() => void>(() => undefined)
  const origin = useRef<HTMLDivElement>(null)
  // The file attached to the floor plan (pdf, dwg or dxf); nothing reads it yet
  const fileInput = useRef<HTMLInputElement>(null)
  const [attached, setAttached] = useState<File | null>(null)
  const [attachFailed, setAttachFailed] = useState(false)
  // Ansicht (scale, zero point) and Architektur (Räume, Gebäudeumriss, Wände) unfold a row to their left. Scale and zero point only switch on for now: they do nothing yet.
  // The row opens while the pointer (or the keyboard focus) is on it and closes when it leaves; a click on the clip pins it open until the next click. It also stays open while a tool is on,
  // so the pressed one can still be seen when the pointer goes to the plan.
  type BarGroup = 'view' | 'arch'
  const [pinned, setPinned] = useState<BarGroup | null>(null)
  const [hovered, setHovered] = useState<BarGroup | null>(null)
  // Where the Architektur tools (Räume, Gebäudeumriss, Wände: PlanRooms') are drawn
  const [archSlot, setArchSlot] = useState<HTMLDivElement | null>(null)
  // Where the list of the Räume is drawn: the Räume tab of the eye menu
  const [roomsSlot, setRoomsSlot] = useState<HTMLDivElement | null>(null)
  const [tool, setTool] = useState<'scale' | 'origin' | 'rooms' | null>(null)
  // The clip (Anhängen) is a single button: it opens the file window at once (asking first when a plan is already there). Ansicht (zero point, scale) and Architektur (Räume, Gebäudeumriss, Wände) unfold a row to their left
  // Once a row is open the pointer can go from one button to another (and across the gaps between them) without it folding up: only leaving the whole bar closes it, a moment later
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hover = (group: BarGroup | null) => {
    if (leaving.current) clearTimeout(leaving.current)
    leaving.current = null
    setHovered(group)
  }
  const leaveSoon = () => {
    if (leaving.current) clearTimeout(leaving.current)
    leaving.current = setTimeout(() => setHovered(null), 300)
  }
  useEffect(() => () => { if (leaving.current) clearTimeout(leaving.current) }, [])
  // The Architektur buttons are drawn into the bar by PlanRooms (a portal): React's own enter/leave events would see them as outside the bar, so the bar listens to the DOM itself
  const [barEl, setBarEl] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!barEl) return
    const over = (event: Event) => {
      const group = (event.target as Element).closest?.('.lv-group') as HTMLElement | null
      hover((group?.dataset.group as BarGroup | undefined) ?? null)
    }
    const blur = (event: FocusEvent) => {
      if (!barEl.contains(event.relatedTarget as Node | null)) setHovered(null)
    }
    barEl.addEventListener('mouseover', over)
    barEl.addEventListener('focusin', over)
    barEl.addEventListener('mouseleave', leaveSoon)
    barEl.addEventListener('focusout', blur)
    return () => {
      barEl.removeEventListener('mouseover', over)
      barEl.removeEventListener('focusin', over)
      barEl.removeEventListener('mouseleave', leaveSoon)
      barEl.removeEventListener('focusout', blur)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barEl])
  const isOpen = (group: BarGroup) => pinned === group || hovered === group || (group === 'view' && (tool === 'scale' || tool === 'origin'))
  const toggleGroup = (group: BarGroup) => {
    if (pinned === group && group === 'view') setTool(current => (current === 'scale' || current === 'origin' ? null : current))
    setPinned(pinned === group ? null : group)
  }
  // Where the attached plan lies: its scale (metres per drawing unit) and where its lower-left corner is, in metres east and north of the point 0,0. The point 0,0 never moves: the plan as a whole does.
  // null = as it was first drawn.
  type Placement = { scale: number; offset: { x: number; y: number } }
  const [placement, setPlacement] = useState<Placement | null>(null)
  const placementRef = useRef<Placement | null>(null)
  placementRef.current = placement
  // The Grundriss is kept in this browser: it is read back when the Ebene is opened, and written when a file is attached or the plan is scaled or moved. The writes go one after the other.
  const touched = useRef(false)
  const writes = useRef<Promise<unknown>>(Promise.resolve())
  const keep = (job: () => Promise<unknown>) => {
    writes.current = writes.current.then(job, job)
  }
  useEffect(() => {
    if (simple || !planKey) return
    let alive = true
    void loadConceptPlan(planKey).then(stored => {
      // A file the person attached meanwhile wins over what was stored
      if (!alive || !stored || touched.current) return
      setPlacement(stored.placement)
      setAttached(stored.file)
    })
    return () => {
      alive = false
    }
  }, [simple, planKey])
  useEffect(() => {
    if (simple || !planKey || !placement || !touched.current) return
    keep(() => saveConceptPlacement(planKey, placement))
  }, [simple, planKey, placement])
  // What the plan on screen has now (set once it is drawn)
  const planInfo = useRef<Placement | null>(null)
  // The points marked for the scale, in metres east and north of 0,0, and the real distance typed for them
  const [picks, setPicks] = useState<{ x: number; y: number }[]>([])
  const picksRef = useRef(picks)
  picksRef.current = picks
  const pickDots = useRef<(HTMLDivElement | null)[]>([])
  const pickLine = useRef<HTMLDivElement>(null)
  // The snap: the corners, ends and lines of the plan, so a click takes a real point of the drawing. The orange square shows what a click would take.
  const snapIndex = useRef<SnapIndex | null>(null)
  const snapSquare = useRef<HTMLDivElement>(null)
  const [snapNote, setSnapNote] = useState<'none' | 'tooComplex' | null>(null)
  const [distance, setDistance] = useState('')
  // What the two marked points measure now, in millimetres, written as the form shows it (and offered as the value to type over)
  const [measured, setMeasured] = useState('')
  const [distanceInvalid, setDistanceInvalid] = useState(false)
  // The attached plan as a picture lying on the Ebene, only while the floor plan is shown
  const planMesh = useRef<Mesh | null>(null)
  // The walls and perimeters of the Ebenen, drawn in the 3D view
  const levelGroup = useRef<Group | null>(null)
  const levelApi = useRef<{ setSelected: (keys: ReadonlySet<string>) => void; setClip: (planes: Plane[]) => void; setShown: (rule: ShownRule) => void; setRing: (ring: RoomRing | null, levelId?: string | null) => void } | null>(null)
  // What the eye menu has hidden (keys of levelVisibility.ts); the refs let the effects that draw read it without being made again
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const hiddenRef = useRef(hidden)
  hiddenRef.current = hidden
  // The walls selected (keys `Ebene#number`), in the floor plan and in 3D alike; Delete takes them away
  const [selection, setSelection] = useState<string[]>([])
  // The rectangle being dragged with Ctrl held, in screen pixels
  const [marquee, setMarquee] = useState<ScreenRect | null>(null)
  // Crop view: `cropping` = a rectangle is being drawn (the camera does not move); `crop` = the four planes that keep what lies inside the rectangle, in the world (null = not cropped)
  const [cropping, setCropping] = useState(false)
  const [crop, setCrop] = useState<Plane[] | null>(null)
  // «Zoom alles» reads it when it is pressed: with a crop it frames what is left, not everything
  const cropRef = useRef(crop)
  cropRef.current = crop
  const geometryKey = JSON.stringify(geometry ?? [])
  // 3D, one Raum isolated (the only one of the Räume not hidden): no wall of the Ebene is drawn and no perimeter, but its own walls as one closed box (`ring`). `around` = null: no Raum isolated, or not in 3D
  // An Ebene lists its own Räume; a Gebäude or a Gelände lists those of every Ebene it shows (each remembers its Ebene and its floor, to be isolated and filled on its own floor)
  const viewRoomList = useMemo(() => (simple ? groups.flatMap(group => group.rooms.map(room => ({ id: room.id, name: room.name, number: room.number, outline: room.outline, levelId: group.id, group: group.label, floor: group.floor }))) : (rooms?.rooms ?? []).map(room => ({ ...room, levelId: geometry?.[0]?.id ?? '', group: undefined as string | undefined, floor: elevation }))), [simple, groups, rooms, geometry, elevation])
  const roomIds = viewRoomList.map(room => room.id)
  const isolatedId = mode === '3d' ? isolatedRoom(hidden, roomIds) : null
  const isolatedRoomNow = viewRoomList.find(room => room.id === isolatedId)
  const isolatedOutline = JSON.stringify(isolatedRoomNow?.outline ?? null)
  const isolatedLevel = isolatedRoomNow?.levelId ?? null
  // The kinds of wall the Elemente menu has hidden shrink the box where that kind stands
  const hideExterior = hidden.has(WALLS_EXTERIOR)
  const hideInterior = hidden.has(WALLS_INTERIOR)
  const around = useMemo(() => {
    if (!isolatedId) return null
    const outline = JSON.parse(isolatedOutline) ?? []
    const levelsNow = JSON.parse(geometryKey) as LevelGeometry[]
    // Only the walls of the Raum's own Ebene bound it
    const ownLevels = levelsNow.filter(level => level.id === isolatedLevel)
    return { ring: roomRing(outline, ownLevels, { exterior: hideExterior, interior: hideInterior }), kinds: roomWallKinds(outline, ownLevels), levelId: isolatedLevel }
  }, [isolatedId, isolatedOutline, isolatedLevel, geometryKey, hideExterior, hideInterior])
  const aroundRef = useRef(around)
  aroundRef.current = around
  const wallOk = (hiddenNow: ReadonlySet<string>, around: { ring: RoomRing | null; levelId?: string | null; kinds: { exterior: boolean; interior: boolean } } | null, id: string, exterior: boolean) => wallShown(hiddenNow, id, exterior) && !around
  // Schema: the cards are drawn at their natural size and scaled as one to fit the whole area, centred
  const schemaArea = useRef<HTMLDivElement>(null)
  const schemaFit = useRef<HTMLDivElement>(null)
  const [schemaScale, setSchemaScale] = useState(1)
  // What the person did with the Schema (zoom with the wheel, move by dragging): null = still the fitted, centred drawing. x and y are the offset from the centre, in pixels
  const [schemaView, setSchemaView] = useState<{ scale: number; x: number; y: number } | null>(null)
  const schemaShown = schemaView ?? { scale: schemaScale, x: 0, y: 0 }
  const schemaShownRef = useRef(schemaShown)
  schemaShownRef.current = schemaShown
  const drag = useRef<{ x: number; y: number } | null>(null)

  // The slider goes from this Ebene up to the next one (3 m when it is the last)
  const top = upper !== null && upper > elevation ? upper : elevation + NEXT_STOREY
  const [slice, setSlice] = useState<[number, number]>([elevation, top])

  // The viewer: its own, white and with nothing in it (no grid, no axes)
  useEffect(() => {
    const element = host.current
    if (!element) return
    let alive = true
    let made: IfcViewerAPI | null = null
    try {
      made = new IfcViewerAPI({ container: element })
      // The IFC files attached to a Gebäude or a Gelände are read with the same engine as the main viewer
      void Promise.resolve(made.IFC.setWasmPath('/node_modules/web-ifc-viewer/node_modules/web-ifc/')).catch(() => undefined)
      const scene = (made as any).context?.scene?.scene
      if (scene) scene.background = new Color(0xffffff)
      element.style.backgroundColor = 'white'
    } catch (error) {
      console.error('Could not start the viewer:', error)
    }
    if (alive && made) setViewer(made)
    return () => {
      alive = false
      setViewer(null)
      // dispose() is async: a rejection must not escape
      void Promise.resolve()
        .then(() => (made as any)?.dispose?.())
        .catch(() => undefined)
      element.replaceChildren()
    }
  }, [])

  // 3D: free turning, perspective, looking at the Ebene from a corner. Floor plan: straight from above, orthographic, the mouse moves the view instead of turning it.
  useEffect(() => {
    const context = (viewer as any)?.context
    const camera = context?.ifcCamera
    const controls = camera?.cameraControls
    if (!camera || !controls) return
    let alive = true
    const saved = free.current ?? (free.current = { mouse: { ...controls.mouseButtons }, touch: { ...controls.touches }, zoom: [controls.minZoom, controls.maxZoom] })

    const run = async () => {
      if (mode === '3d') {
        Object.assign(controls.mouseButtons, saved.mouse)
        Object.assign(controls.touches, saved.touch)
        ;[controls.minZoom, controls.maxZoom] = saved.zoom
        camera.projection = 0
        await nextFrame()
        if (!alive) return
        // `keep`: «Zoom alles» keeps the direction the camera is looking from; the first time it is the corner view
        const look = (keep = false) => {
          const box = new Box3()
          if (levelGroup.current && levelGroup.current.children.length > 0) box.expandByObject(levelGroup.current)
          if (box.isEmpty()) return void controls.setLookAt(14, elevation + 10, 14, 0, elevation, 0, false)
          if (cropRef.current) {
            const kept = boundsInCrop(box, cropRef.current)
            if (kept) box.copy(kept)
          }
          const centre = box.getCenter(new Vector3())
          const size = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z, 3)
          const direction = new Vector3(0.9, 0.8, 0.9)
          if (keep) {
            const current = controls.getPosition(new Vector3()).sub(controls.getTarget(new Vector3()))
            if (current.lengthSq() > 1e-9) direction.copy(current.normalize()).multiplyScalar(Math.hypot(0.9, 0.8, 0.9))
          }
          void controls.setLookAt(centre.x + size * direction.x, centre.y + size * direction.y, centre.z + size * direction.z, centre.x, centre.y, centre.z, false)
        }
        look()
        zoomAll.current = () => look(true)
        return
      }
      // Floor plan: only the left button moves the view and only the wheel zooms; the middle and the right button do nothing, so the drawing cannot be lost by accident
      controls.mouseButtons.left = 2 // TRUCK
      controls.mouseButtons.middle = 0 // NONE
      controls.mouseButtons.right = 0
      controls.mouseButtons.wheel = 16 // ZOOM
      controls.touches.one = 64 // TOUCH_TRUCK
      controls.touches.two = 512 // TOUCH_ZOOM
      controls.touches.three = 0
      camera.projection = 1
      await nextFrame()
      if (!alive) return
      // Nothing to see (no geometry): the point 0,0 centred. Otherwise all the geometry that is there, centred.
      const frame = (keep = false) => {
        const box = new Box3()
        for (const model of context.items?.pickableIfcModels ?? []) box.expandByObject(model)
        if (planMesh.current) box.expandByObject(planMesh.current)
        // With something to show, the point 0,0 is part of what must be seen: «Zoom a todo» never leaves the zero point outside. Cropped: only what is left of the geometry counts
        const kept = cropRef.current ? boundsInCrop(box, cropRef.current) : null
        if (kept) box.copy(kept)
        else if (!box.isEmpty()) box.expandByPoint(new Vector3(0, elevation, 0))
        const centre = box.isEmpty() ? new Vector3(0, 0, 0) : box.getCenter(new Vector3())
        const span = box.isEmpty() ? PLAN_SPAN : Math.max(box.max.x - box.min.x, box.max.z - box.min.z, 1)
        // From straight above (the first time); afterwards the way the plan is turned is kept
        const above = new Vector3(0, 100, 0.001)
        if (keep) {
          const current = controls.getPosition(new Vector3()).sub(controls.getTarget(new Vector3()))
          if (current.lengthSq() > 1e-9) above.copy(current.normalize().multiplyScalar(100))
        }
        void controls.setLookAt(centre.x + above.x, elevation + above.y, centre.z + above.z, centre.x, elevation, centre.z, false)
        const ortho = camera.orthographicCamera
        const fit = Math.min((ortho.top - ortho.bottom) / (span * 1.1), (ortho.right - ortho.left) / (span * 1.1))
        // The zoom cannot run away: not further out than a speck, not further in than a few centimetres
        controls.minZoom = fit / 20
        controls.maxZoom = fit * 400
        void controls.zoomTo(fit, false)
      }
      frame()
      zoomAll.current = () => frame(true)
    }
    void run()
    return () => {
      alive = false
    }
  }, [viewer, mode, elevation])

  // The attached plan (PDF, DXF or DWG) is drawn in the floor plan only, its lower-left corner on the point 0,0. A DXF or DWG at the scale its file declares (or the one that
  // gives a plausible building); a PDF has no real scale yet, so its longest side is made PLAN_SPAN metres until it is calibrated.
  useEffect(() => {
    const scene = (viewer as any)?.context?.scene?.scene
    if (mode !== 'plan' || !attached || !scene) return
    let alive = true
    let built: Mesh | null = null
    setAttachFailed(false)
    void (async () => {
      try {
        const image = await renderPlan(attached, 1)
        const longest = Math.max(image.width, image.height, 1e-9)
        const scale = image.segments ? image.unit ?? guessMetresPerUnit(longest) : PLAN_SPAN / longest
        const place = placementRef.current ?? { scale, offset: { x: 0, y: 0 } }
        const mesh = await buildPlanMesh({ file: attached, page: 1, scale: place.scale, offset: place.offset, elevation })
        if (!alive) return disposePlanMesh(mesh)
        built = mesh
        planMesh.current = mesh
        planInfo.current = place
        mesh.visible = planShown(hiddenRef.current)
        scene.add(mesh)
        zoomAll.current()
      } catch (error) {
        console.error('Could not draw the attached plan:', error)
        if (alive) setAttachFailed(true)
      }
    })()
    return () => {
      alive = false
      planMesh.current = null
      planInfo.current = null
      if (built) {
        scene.remove(built)
        disposePlanMesh(built)
      }
    }
  }, [viewer, mode, attached, elevation])

  // 3D: the walls (grey boxes, darker the outer ones) and the perimeter (red line) of the Ebenen looked at. The vertical cut of the slider hides what lies outside it.
  useEffect(() => {
    const context = (viewer as any)?.context
    const scene = context?.scene?.scene
    if (mode !== '3d' || !scene) return
    const levels: LevelGeometry[] = JSON.parse(geometryKey)
    const { group, dispose, setSelected, setClip, setShown, setRing } = buildLevelGroup(levels)
    scene.add(group)
    levelGroup.current = group
    levelApi.current = { setSelected, setClip, setShown, setRing }
    setRing(aroundRef.current?.ring ?? null, aroundRef.current?.levelId)
    setShown({ wall: (id, exterior) => wallOk(hiddenRef.current, aroundRef.current, id, exterior), perimeter: id => perimeterShown(hiddenRef.current, id) && !aroundRef.current })
    zoomAll.current()
    return () => {
      scene.remove(group)
      levelGroup.current = null
      levelApi.current = null
      dispose()
    }
  }, [viewer, mode, geometryKey])
  useEffect(() => {
    const context = (viewer as any)?.context
    const renderer = context?.getRenderer?.() ?? context?.renderer?.renderer
    if (!renderer || !levelApi.current) return
    renderer.localClippingEnabled = true
    levelApi.current.setClip([new Plane(new Vector3(0, -1, 0), slice[1] + CLIP_PAD), new Plane(new Vector3(0, 1, 0), -slice[0] + CLIP_PAD)])
  }, [viewer, slice, geometryKey, mode])

  // The eye menu: what is hidden is not drawn (the 3D walls and perimeters, the attached plan; the plan's outlines are PlanRooms'), and a wall that is hidden is no longer selected
  useEffect(() => {
    levelApi.current?.setRing(around?.ring ?? null, around?.levelId)
    levelApi.current?.setShown({ wall: (id, exterior) => wallOk(hidden, around, id, exterior), perimeter: id => perimeterShown(hidden, id) && !around })
    if (planMesh.current) planMesh.current.visible = planShown(hidden)
    setSelection(current => {
      const levels = JSON.parse(geometryKey) as LevelGeometry[]
      const keep = current.filter(key => {
        const level = levels.find(item => key.startsWith(`${item.id}#`))
        const wall = level?.walls[Number(key.slice(key.lastIndexOf('#') + 1))]
        return !level || !wall || wallOk(hidden, around, level.id, wall.exterior)
      })
      return keep.length === current.length ? current : keep
    })
  }, [hidden, around, geometryKey, mode, viewer, attached])
  // The selected walls are shown in orange in 3D (and in the floor plan: PlanRooms), and the selection ends with the view or the walls it was made of
  useEffect(() => {
    levelApi.current?.setSelected(new Set(selection))
  }, [selection, geometryKey, mode, viewer])
  useEffect(() => setSelection([]), [mode, geometryKey])
  // The selection holds walls (`Ebene#number`) and Exemplare (`inst:id`): Delete takes both away
  const takeAway = () => {
    const wallKeys = selection.filter(key => !key.startsWith('inst:'))
    const instanceIds = selection.filter(key => key.startsWith('inst:')).map(key => key.slice(5))
    if (wallKeys.length > 0 && onRemoveWalls) onRemoveWalls(wallKeys.map(key => ({ level: key.slice(0, key.lastIndexOf('#')), index: Number(key.slice(key.lastIndexOf('#') + 1)) })))
    if (instanceIds.length > 0 && onRemoveInstances) onRemoveInstances(instanceIds)
    setSelection([])
  }
  const selectedInstances = useMemo<ReadonlySet<string>>(() => new Set(selection.filter(key => key.startsWith('inst:')).map(key => key.slice(5))), [selection])
  // Selecting an Exemplar (a click on it or on its row in the menu); Shift or Ctrl adds it to, or takes it from, the selection
  const pickInstance = (id: string, additive: boolean) => setSelection(current => {
    const key = `inst:${id}`
    return additive ? (current.includes(key) ? current.filter(item => item !== key) : [...current, key]) : [key]
  })
  const takeAwayRef = useRef(takeAway)
  takeAwayRef.current = takeAway
  // A click (not a drag) on a wall selects it (Shift or Ctrl adds or takes it from the selection), a click on nothing empties the selection. Not while a tool of the plan is on.
  useEffect(() => {
    const element = host.current
    const context = (viewer as any)?.context
    if (!element || !context || mode === 'schema' || tool) return
    let down: { x: number; y: number } | null = null
    const ray = new Raycaster()
    const floor = new Plane(new Vector3(0, 1, 0), -elevation)
    const hit = new Vector3()
    const onDown = (event: PointerEvent) => {
      down = event.button === 0 ? { x: event.clientX, y: event.clientY } : null
    }
    // The wall under a point of the screen (key of the wall) or none
    const keyAt = (clientX: number, clientY: number): string | null => {
      const camera = context.ifcCamera?.activeCamera
      if (!camera) return null
      const box = element.getBoundingClientRect()
      ray.setFromCamera(new Vector2(((clientX - box.left) / box.width) * 2 - 1, -(((clientY - box.top) / box.height) * 2 - 1)), camera)
      let key: string | null = null
      if (mode === '3d') {
        const meshes: ThreeMesh[] = []
        levelGroup.current?.traverse(object => void ((object as ThreeMesh).isMesh && object.visible && meshes.push(object as ThreeMesh)))
        key = (ray.intersectObjects(meshes, false)[0]?.object.userData.wall as string | undefined) ?? null
      } else if (ray.ray.intersectPlane(floor, hit)) {
        // The floor plan: the point of the Ebene under the pointer (metres east and north; north is the scene's -z) inside a wall
        const point = { x: hit.x, y: -hit.z }
        for (const level of JSON.parse(geometryKey) as LevelGeometry[]) {
          const index = level.walls.findIndex(wall => wallShown(hiddenRef.current, level.id, wall.exterior) && pointInPolygon(point, wall.corners))
          if (index >= 0) key = wallKey(level.id, index)
        }
      }
      return key
    }
    const keysIn = (r: ScreenRect): string[] => {
      const camera = context.ifcCamera?.activeCamera
      return camera ? wallsInRect(JSON.parse(geometryKey) as LevelGeometry[], camera, element.getBoundingClientRect(), r, mode === '3d', (id, exterior) => wallOk(hiddenRef.current, aroundRef.current, id, exterior)) : []
    }
    const onUp = (event: PointerEvent) => {
      const from = down
      down = null
      if (!from || event.button !== 0 || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4) return
      const key = keyAt(event.clientX, event.clientY)
      const additive = event.shiftKey || event.ctrlKey || event.metaKey
      setSelection(current => (key === null ? (additive ? current : []) : additive ? (current.includes(key) ? current.filter(item => item !== key) : [...current, key]) : [key]))
    }
    // Ctrl held and dragged: a rectangle takes in every wall it touches (the camera does not move). Ctrl and a click without moving still add or take away the one wall under it.
    const onDownCapture = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return
      event.stopPropagation()
      const start = { x: event.clientX, y: event.clientY }
      let moved = false
      const move = (e: PointerEvent) => {
        if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) <= 4) return
        moved = true
        setMarquee({ x0: start.x, y0: start.y, x1: e.clientX, y1: e.clientY })
      }
      const end = (e: PointerEvent) => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        setMarquee(null)
        if (e.type === 'pointercancel') return
        if (moved) {
          const inside = keysIn({ x0: start.x, y0: start.y, x1: e.clientX, y1: e.clientY })
          setSelection(current => [...current, ...inside.filter(key => !current.includes(key))])
          return
        }
        const key = keyAt(e.clientX, e.clientY)
        if (key) setSelection(current => (current.includes(key) ? current.filter(item => item !== key) : [...current, key]))
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    }
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      if (event.key === 'Delete' || event.key === 'Backspace') takeAwayRef.current()
      else if (event.key === 'Escape') setSelection([])
    }
    element.addEventListener('pointerdown', onDownCapture, true)
    element.addEventListener('pointerdown', onDown)
    element.addEventListener('pointerup', onUp)
    window.addEventListener('keydown', onKey)
    return () => {
      element.removeEventListener('pointerdown', onDownCapture, true)
      element.removeEventListener('pointerdown', onDown)
      element.removeEventListener('pointerup', onUp)
      window.removeEventListener('keydown', onKey)
    }
  }, [viewer, mode, tool, elevation, geometryKey])

  // Crop view: the person drags a rectangle over the view (plan or 3D); everything outside it is cut away (the four planes through the edges of the rectangle, along the line of sight)
  useEffect(() => {
    const element = host.current
    const context = (viewer as any)?.context
    if (!cropping || !element || !context) return
    const previous = element.style.cursor
    element.style.cursor = 'crosshair'
    const ndc = (x: number, y: number, box: DOMRect, z: number) => new Vector3(((x - box.left) / box.width) * 2 - 1, -(((y - box.top) / box.height) * 2 - 1), z)
    const planesOf = (r: ScreenRect): Plane[] | null => {
      const camera = context.ifcCamera?.activeCamera
      if (!camera) return null
      const box = element.getBoundingClientRect()
      camera.updateMatrixWorld?.()
      const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1), y0 = Math.min(r.y0, r.y1), y1 = Math.max(r.y0, r.y1)
      const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
      const near = corners.map(([x, y]) => ndc(x, y, box, -1).unproject(camera))
      const far = corners.map(([x, y]) => ndc(x, y, box, 1).unproject(camera))
      const centre = ndc((x0 + x1) / 2, (y0 + y1) / 2, box, 0).unproject(camera)
      return corners.map((_, i) => {
        const plane = new Plane().setFromCoplanarPoints(near[i], far[i], near[(i + 1) % 4])
        // Kept side: the one the middle of the rectangle is on
        if (plane.distanceToPoint(centre) < 0) plane.negate()
        return plane
      })
    }
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      event.stopImmediatePropagation()
      event.preventDefault()
      const start = { x: event.clientX, y: event.clientY }
      const move = (e: PointerEvent) => setMarquee({ x0: start.x, y0: start.y, x1: e.clientX, y1: e.clientY })
      const end = (e: PointerEvent) => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        setMarquee(null)
        if (e.type === 'pointercancel' || Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return
        const planes = planesOf({ x0: start.x, y0: start.y, x1: e.clientX, y1: e.clientY })
        if (!planes) return
        setCrop(planes)
        setCropping(false)
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    }
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setCropping(false)
    element.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      element.style.cursor = previous
      element.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [viewer, cropping])
  // The planes cut everything the renderer draws (the plan, the walls, the IFC)
  useEffect(() => {
    const context = (viewer as any)?.context
    const renderer = context?.getRenderer?.() ?? context?.renderer?.renderer
    if (!renderer) return
    renderer.clippingPlanes = crop ?? []
    return () => {
      renderer.clippingPlanes = []
    }
  }, [viewer, crop])
  // A tool of the plan (scale, zero point, Räume) uses the clicks too, and only the floor plan is cropped
  useEffect(() => {
    if (tool || mode !== 'plan') setCropping(false)
    // The crop belongs to the floor plan: leaving it puts the cut away
    if (mode !== 'plan') setCrop(null)
  }, [tool, mode])

  // Scaling or picking the zero point moves the plan already drawn: it is not drawn again
  useEffect(() => {
    if (!placement || !attached || !planMesh.current) return
    placePlanMesh(planMesh.current, { file: attached, page: 1, scale: placement.scale, offset: placement.offset, elevation })
    planInfo.current = placement
    if (host.current) host.current.dataset.plan = JSON.stringify({ scale: placement.scale, x: placement.offset.x, y: placement.offset.y })
  }, [placement, attached, elevation])

  // Two points marked: the form opens with what they measure now, so a plan that is already right is simply left as it is
  useEffect(() => {
    if (picks.length !== 2) return
    const text = Number((Math.hypot(picks[1].x - picks[0].x, picks[1].y - picks[0].y) * 1000).toFixed(1)).toLocaleString(language, { maximumFractionDigits: 1, useGrouping: false })
    setMeasured(text)
    setDistance(text)
  }, [picks, language])

  // Leaving a tool, the floor plan or the file starts the marks again
  useEffect(() => {
    setPicks([])
    setDistance('')
    setDistanceInvalid(false)
    if (mode !== 'plan') setTool(null)
  }, [tool, attached, mode])

  // The lines of the plan, read when a tool is switched on (never just for drawing the plan). A PDF reads them from its page; a DXF or DWG already has them, and their ends are the corners.
  useEffect(() => {
    snapIndex.current = null
    setSnapNote(null)
    if (mode !== 'plan' || !attached || !tool || tool === 'rooms') return
    let alive = true
    void (async () => {
      try {
        if (isPdf(attached.name)) {
          const result = await getPdfSnapGeometry(attached, 1)
          if (!alive) return
          if (result.status === 'ready') snapIndex.current = new SnapIndex(result.segments, result.vertices)
          else setSnapNote(result.status)
        } else {
          const image = await renderPlan(attached, 1)
          if (!alive) return
          if (image.segments && image.segments.length > 0) snapIndex.current = new SnapIndex(image.segments, image.segments)
          else setSnapNote('none')
        }
      } catch (error) {
        console.error('Could not read the lines of the plan:', error)
      }
    })()
    return () => {
      alive = false
      snapIndex.current = null
    }
  }, [mode, attached, tool])

  // With a tool on, the square follows the pointer to the nearest corner, end or line of the plan, and a click (not a drag) marks that point, or the plain point under the pointer when nothing is near:
  // the zero point at once, the two points of the scale one by one
  useEffect(() => {
    const element = host.current
    const context = (viewer as any)?.context
    if (mode !== 'plan' || !tool || tool === 'rooms' || !element || !context) return
    let down: { x: number; y: number } | null = null
    let frame = 0
    const ray = new Raycaster()
    const floor = new Plane(new Vector3(0, 1, 0), -elevation)
    const hit = new Vector3()
    const projected = new Vector3()
    const hideSquare = () => {
      cancelAnimationFrame(frame)
      if (snapSquare.current) snapSquare.current.style.visibility = 'hidden'
    }
    // The corner, end or line point nearest the pointer, in the plan's own units (and where it lies on screen)
    const snapAt = (clientX: number, clientY: number) => {
      const index = snapIndex.current
      const info = planInfo.current
      const size = planMesh.current?.userData as { width: number; height: number } | undefined
      const camera = context.ifcCamera?.activeCamera
      if (!index || !info || !size || !camera) return null
      const box = element.getBoundingClientRect()
      const toScreen = (x: number, y: number) => {
        projected.set(info.offset.x + x * info.scale, elevation, -(info.offset.y + y * info.scale)).project(camera)
        return { x: ((projected.x + 1) / 2) * box.width, y: ((1 - projected.y) / 2) * box.height }
      }
      // Whatever moves the drawing on screen (view, size, scale, position) changes this key, and only then are the lines indexed again
      const a = toScreen(0, 0)
      const b = toScreen(size.width, size.height)
      index.prepare(toScreen, [a.x, a.y, b.x, b.y, box.width, box.height].map(v => v.toFixed(3)).join('|'))
      return index.find({ x: clientX - box.left, y: clientY - box.top })
    }
    const onDown = (event: PointerEvent) => {
      down = event.button === 0 ? { x: event.clientX, y: event.clientY } : null
      hideSquare()
    }
    const onMove = (event: PointerEvent) => {
      // Moving the view with the button down is not aiming
      if (event.buttons !== 0) return hideSquare()
      const { clientX, clientY } = event
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const square = snapSquare.current
        if (!square) return
        const found = snapAt(clientX, clientY)
        if (!found) return void (square.style.visibility = 'hidden')
        square.style.transform = `translate(${found.screen.x - SNAP_SQUARE / 2}px, ${found.screen.y - SNAP_SQUARE / 2}px)`
        square.style.visibility = 'visible'
      })
    }
    const onUp = (event: PointerEvent) => {
      const from = down
      down = null
      const info = planInfo.current
      const camera = context.ifcCamera?.activeCamera
      if (!from || !info || !camera || event.button !== 0 || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4) return
      // The same point the square shows (found again here, so a click with no move before it takes it too)
      const snapped = snapAt(event.clientX, event.clientY)
      let drawing: { x: number; y: number }
      if (snapped) drawing = { x: snapped.x, y: snapped.y }
      else {
        const box = element.getBoundingClientRect()
        ray.setFromCamera(new Vector2(((event.clientX - box.left) / box.width) * 2 - 1, -(((event.clientY - box.top) / box.height) * 2 - 1)), camera)
        if (!ray.ray.intersectPlane(floor, hit)) return
        // Metres east and north of 0,0 (north is the scene's -z), as a point of the drawing
        drawing = { x: (hit.x - info.offset.x) / info.scale, y: (-hit.z - info.offset.y) / info.scale }
      }
      if (tool === 'origin') {
        // The marked point of the plan becomes 0,0: the plan moves so that it lies there
        setPlacement({ scale: info.scale, offset: { x: -drawing.x * info.scale, y: -drawing.y * info.scale } })
        // Done: the row folds up and nothing stays switched on
        setTool(null)
        setPinned(null)
        setHovered(null)
        return
      }
      if (picksRef.current.length < 2) setPicks([...picksRef.current, { x: info.offset.x + drawing.x * info.scale, y: info.offset.y + drawing.y * info.scale }])
    }
    element.addEventListener('pointerdown', onDown)
    element.addEventListener('pointermove', onMove)
    element.addEventListener('pointerleave', hideSquare)
    element.addEventListener('wheel', hideSquare, { passive: true })
    element.addEventListener('pointerup', onUp)
    return () => {
      hideSquare()
      element.removeEventListener('pointerdown', onDown)
      element.removeEventListener('pointermove', onMove)
      element.removeEventListener('pointerleave', hideSquare)
      element.removeEventListener('wheel', hideSquare)
      element.removeEventListener('pointerup', onUp)
    }
  }, [viewer, mode, tool, elevation])

  // The real distance of the two marked points, typed in millimetres, sets the scale. The zero point stays: the plan grows or shrinks around the point 0,0, so whatever
  // point of the drawing lies on 0,0 keeps lying there.
  const applyScale = () => {
    const info = planInfo.current
    const [a, b] = picksRef.current
    const millimetres = Number(distance.replace(',', '.'))
    if (!info || !a || !b) return
    // The same as it measures now: nothing to change
    const done = () => {
      setTool(null)
      setPinned(null)
      setHovered(null)
    }
    if (millimetres === Number(measured.replace(',', '.'))) return done()
    const toDrawing = (p: { x: number; y: number }) => ({ x: (p.x - info.offset.x) / info.scale, y: (p.y - info.offset.y) / info.scale })
    const scale = scaleFromTwoPoints(toDrawing(a), toDrawing(b), millimetres / 1000)
    if (scale === null) return setDistanceInvalid(true)
    const ratio = scale / info.scale
    setPlacement({ scale, offset: { x: info.offset.x * ratio, y: info.offset.y * ratio } })
    done()
  }

  // The crosshair of the point 0,0 follows the camera (floor plan only)
  useEffect(() => {
    const marker = origin.current
    const context = (viewer as any)?.context
    if (mode !== 'plan' || !marker || !context) return
    let raf = 0
    const point = new Vector3()
    const tick = () => {
      const camera = context.ifcCamera?.activeCamera
      const element = host.current
      if (camera && element) {
        point.set(0, elevation, 0).project(camera)
        marker.style.transform = `translate(${((point.x + 1) / 2) * element.clientWidth - ORIGIN_SIZE / 2}px, ${((1 - point.y) / 2) * element.clientHeight - ORIGIN_SIZE / 2}px)`
        marker.style.visibility = 'visible'
        const screen = (p: { x: number; y: number }) => {
          point.set(p.x, elevation, -p.y).project(camera)
          return { x: ((point.x + 1) / 2) * element.clientWidth, y: ((1 - point.y) / 2) * element.clientHeight }
        }
        const marks = picksRef.current.map(screen)
        marks.forEach((m, i) => {
          const dot = pickDots.current[i]
          if (!dot) return
          dot.style.transform = `translate(${m.x - 7}px, ${m.y - 7}px)`
          dot.style.visibility = 'visible'
        })
        const line = pickLine.current
        if (line && marks.length === 2) {
          const [a, b] = marks
          line.style.transform = `translate(${a.x}px, ${a.y}px) rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)`
          line.style.width = `${Math.hypot(b.x - a.x, b.y - a.y)}px`
          line.style.visibility = 'visible'
        }
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => {
      cancelAnimationFrame(raf)
      marker.style.visibility = 'hidden'
    }
  }, [viewer, mode, elevation])

  useLayoutEffect(() => {
    const area = schemaArea.current
    const fit = schemaFit.current
    if (mode !== 'schema' || !area || !fit) return
    const measure = () => {
      const margin = 48
      const width = fit.offsetWidth
      const height = fit.offsetHeight
      if (width === 0 || height === 0) return
      setSchemaScale(Math.min(SCHEMA_MAX_SCALE, (area.clientWidth - margin) / width, (area.clientHeight - margin) / height))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(fit)
    return () => observer.disconnect()
  }, [mode, groups])

  // Zoom with the wheel around the pointer; leaving and entering the Schema starts from the fitted drawing again
  useEffect(() => {
    setSchemaView(null)
  }, [mode])
  useEffect(() => {
    const area = schemaArea.current
    if (mode !== 'schema' || !area) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = area.getBoundingClientRect()
      const px = event.clientX - box.left - box.width / 2
      const py = event.clientY - box.top - box.height / 2
      const now = schemaShownRef.current
      const scale = Math.min(SCHEMA_ZOOM_MAX, Math.max(SCHEMA_ZOOM_MIN, now.scale * Math.exp(-event.deltaY * 0.0015)))
      const ratio = scale / now.scale
      setSchemaView({ scale, x: px - (px - now.x) * ratio, y: py - (py - now.y) * ratio })
    }
    area.addEventListener('wheel', onWheel, { passive: false })
    return () => area.removeEventListener('wheel', onWheel)
  }, [mode])

  // In the page header, left of the save button; if that place is not there, they stay in the panel's own header so they never go missing
  const toolbar = (
    <>
      <div className="lv-title" data-testid="level-view-title">
        <span className="lv-name">{name}</span>
      </div>
      <span className="lv-sep" aria-hidden="true" />
      <div className="lv-modes" role="group" aria-label={tx.modes}>
        <button type="button" className={`lv-mode${mode === '3d' ? ' is-on' : ''}`} data-testid="level-view-3d" aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>
          {tx.view3d}
        </button>
        {!simple && (
          <button type="button" className={`lv-mode${mode === 'plan' ? ' is-on' : ''}`} data-testid="level-view-plan" aria-pressed={mode === 'plan'} onClick={() => setMode('plan')}>
            {tx.plan}
          </button>
        )}
        <button type="button" className={`lv-mode${mode === 'schema' ? ' is-on' : ''}`} data-testid="level-view-schema" aria-pressed={mode === 'schema'} onClick={() => setMode('schema')}>
          {tx.schema}
        </button>
      </div>
      <button type="button" className="anl-btn lv-back" data-testid="level-view-back" onClick={onClose}>
        {tx.back}
      </button>
    </>
  )

  const shown = groups.filter(group => group.rooms.length > 0)

  const attachButton = (
    <button
      type="button"
      className="lv-attach"
      data-testid="level-view-attach"
      data-tip={tx.attach}
      aria-label={tx.attach}
      onClick={() => {
        if (!simple && attached && !window.confirm(tx.replaceAsk)) return
        fileInput.current?.click()
      }}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
      </svg>
    </button>
  )

  // The eye menu: the categories this view draws (the plan and the Räume only in the floor plan; the Ebenen when there are several)
  const visLabels: VisLabels = { plan: tx.visPlan, rooms: tx.visRooms, perimeter: tx.visPerimeter, walls: tx.visWalls, exterior: tx.visExterior, interior: tx.visInterior, levels: tx.visLevels, instances: tx.visInstances }
  const levels = geometry ?? []
  // One bar for the plan and for 3D: what is hidden stays hidden when the view changes. The menu lists what the view in front draws; `universe` is what either of them can draw, so isolating hides the
  // rest in both
  // With a Raum isolated in 3D the menu is about that Raum: its kinds of wall, and the Kategorien that have Exemplare in it (no perimeter, plan or Ebenen)
  const inRoom = (ids: string[] | undefined) => !!isolatedId && (ids ?? []).includes(isolatedId)
  // A node of a Kategorie for the menu: present when it has Exemplare (in the Raum isolated, when there is one), everything under it likewise
  const visNode = (here: (rooms: string[] | undefined) => boolean) => function make(node: ViewCategoryNode): VisCategoryNode {
    return { id: node.id, label: node.name, present: node.present && here(node.rooms), ...(node.insertable ? { insertable: true } : {}), children: (node.children ?? []).map(make) }
  }
  // The Exemplare in the Räume of what is looked at (in the Raum isolated, when there is one), listed in Elemente
  const viewRooms = new Map(groups.flatMap(group => group.rooms.map(room => [room.id, room] as const)))
  const instancesHere = placed.filter(item => viewRooms.has(item.roomId) && (!isolatedId || item.roomId === isolatedId)).map(item => {
    const room = viewRooms.get(item.roomId)!
    return { id: item.id, label: `${item.label} · ${[room.number, room.name].filter(Boolean).join(' ') || room.id}` }
  })
  const entries = (view: 'plan' | '3d') => view === '3d' && around ? ({
    hasPlan: false,
    hasPerimeter: false,
    exteriorWalls: around.kinds.exterior,
    interiorWalls: around.kinds.interior,
    instances: instancesHere,
    rooms: [],
    levels: [],
    categories: categories.map(category => ({ id: category.id, label: category.name, color: category.color, present: category.present && inRoom(category.rooms), children: category.children.map(visNode(inRoom)) })),
  }) : ({
    hasPlan: view === 'plan' && !!attached,
    hasPerimeter: levels.some(level => (level.perimeter?.length ?? 0) >= 3),
    instances: instancesHere,
    exteriorWalls: levels.some(level => level.walls.some(wall => wall.exterior)),
    interiorWalls: levels.some(level => level.walls.some(wall => !wall.exterior)),
    rooms: view === 'plan' ? (rooms?.rooms ?? []).filter(room => (room.outline?.length ?? 0) >= 3).map(room => ({ id: room.id, label: [room.number, room.name].filter(Boolean).join(' · ') || room.id })) : [],
    categories: categories.map(category => ({ id: category.id, label: category.name, color: category.color, present: category.present, children: category.children.map(visNode(() => true)) })),
    levels: view === '3d' ? levels.filter(level => level.walls.length > 0 || (level.perimeter?.length ?? 0) >= 3).map(level => ({ id: level.id, label: groups.find(group => group.id === level.id)?.label ?? level.id })) : [],
  })
  // Inserting an Objekt into the view: it goes into a Raum of what is looked at. The Raum isolated in 3D is the one; otherwise the one chosen in the menu (the only Raum there is, when there is just one)
  const insertRooms = groups.flatMap(group => group.rooms.map(room => ({ id: room.id, label: `${group.label} / ${[room.number, room.name].filter(Boolean).join(' · ') || room.id}` })))
  // The Objekt armed by its «+» (a click in a room puts an Exemplar there; Esc ends it) and the message when a drop or click is not inside a room
  const [placing, setPlacing] = useState<{ id: string; label: string } | null>(null)
  const [placeNote, setPlaceNote] = useState(false)
  const insertCtx = useRef({ viewRoomList, insertRooms, isolatedId, onInsert, placing })
  insertCtx.current = { viewRoomList, insertRooms, isolatedId, onInsert, placing }
  const objectsApi = onRemoveInstances || onInsert ? { selected: new Set([...selectedInstances].map(id => `inst:${id}`)), onSelect: pickInstance, onRemove: onRemoveInstances ? (id: string) => onRemoveInstances([id]) : undefined } : undefined
  const insertApi = onInsert ? { placing: placing?.id ?? null, onPlacing: (id: string | null, label: string) => setPlacing(id ? { id, label } : null) } : undefined
  useEffect(() => {
    if (!placing) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setPlacing(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [placing])
  useEffect(() => {
    if (!placeNote) return
    const timer = setTimeout(() => setPlaceNote(false), 3500)
    return () => clearTimeout(timer)
  }, [placeNote])
  // Dragging an Objekt from the menu onto the view, or a click while one is armed: the Raum under the spot (the one isolated in 3D, whatever the spot) gets a new Exemplar there
  useEffect(() => {
    const element = host.current
    const context = (viewer as any)?.context
    if (!element || !context || mode === 'schema') return
    const ray = new Raycaster()
    // Where the pointer meets the floor of an Ebene (its height), in metres east and north of 0,0, and how far along the ray: an Ebene lies at its own height, so a Gebäude has several floors to hit
    const spotAt = (clientX: number, clientY: number, floorHeight: number): { x: number; y: number; far: number } | null => {
      const camera = context.ifcCamera?.activeCamera
      if (!camera) return null
      const box = element.getBoundingClientRect()
      ray.setFromCamera(new Vector2(((clientX - box.left) / box.width) * 2 - 1, -(((clientY - box.top) / box.height) * 2 - 1)), camera)
      const hit = new Vector3()
      return ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -floorHeight), hit) ? { x: hit.x, y: -hit.z, far: ray.ray.origin.distanceTo(hit) } : null
    }
    const put = (nodeId: string, clientX: number, clientY: number) => {
      const now = insertCtx.current
      if (!now.onInsert) return
      const pool = now.isolatedId ? now.viewRoomList.filter(room => room.id === now.isolatedId) : now.viewRoomList.filter(room => (room.outline?.length ?? 0) >= 3)
      // The Raum under the pointer: on each floor the pointer meets, the Raum that holds the point; the nearest to the eye wins. A Raum isolated is the target wherever the click lands on its floor
      let best: { room: (typeof pool)[number]; spot: { x: number; y: number }; far: number } | null = null
      for (const floorHeight of new Set(pool.map(room => room.floor))) {
        const spot = spotAt(clientX, clientY, floorHeight)
        if (!spot) continue
        const room = now.isolatedId ? pool[0] : pool.find(item => item.floor === floorHeight && pointInPolygon(spot, item.outline!))
        if (room && (!best || spot.far < best.far)) best = { room, spot, far: spot.far }
      }
      const label = best ? now.insertRooms.find(room => room.id === best!.room.id)?.label : undefined
      if (!best || label === undefined) return setPlaceNote(true)
      setPlaceNote(false)
      const outline = best.room.outline
      now.onInsert(nodeId, { id: best.room.id, label }, outline && pointInPolygon(best.spot, outline) ? { x: best.spot.x, y: best.spot.y } : undefined)
    }
    const onOver = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes(INSERT_MIME)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }
    const onDrop = (event: DragEvent) => {
      const nodeId = event.dataTransfer?.getData(INSERT_MIME)
      if (!nodeId) return
      event.preventDefault()
      put(nodeId, event.clientX, event.clientY)
    }
    let down: { x: number; y: number } | null = null
    const onDown = (event: PointerEvent) => {
      down = event.button === 0 ? { x: event.clientX, y: event.clientY } : null
    }
    const onUp = (event: PointerEvent) => {
      const from = down
      down = null
      const armed = insertCtx.current.placing
      if (!from || !armed || event.button !== 0 || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4) return
      put(armed.id, event.clientX, event.clientY)
    }
    element.addEventListener('dragover', onOver)
    element.addEventListener('drop', onDrop)
    element.addEventListener('pointerdown', onDown)
    element.addEventListener('pointerup', onUp)
    return () => {
      element.removeEventListener('dragover', onOver)
      element.removeEventListener('drop', onDrop)
      element.removeEventListener('pointerdown', onDown)
      element.removeEventListener('pointerup', onUp)
    }
  }, [viewer, mode, elevation])
  // The Exemplare in the Räume of this Ebene, as markers (where they were put; the middle of the Raum for one put without a spot), when their Kategorie and their Raum are shown
  const markers = useMemo<Marker[]>(() => {
    if (mode === 'schema') return []
    const list: Marker[] = []
    const counted = new Map<string, number>()
    // An Ebene has its Räume from the plan; a Gebäude or a Gelände has the Räume of every Ebene it shows, each standing at the height of its own floor
    const floors = new Map(groups.flatMap(group => group.rooms.map(room => [room.id, group.floor] as const)))
    for (const instance of placed) {
      const room = kind === 'storey' ? rooms?.rooms.find(item => item.id === instance.roomId) : groups.flatMap(group => group.rooms).find(item => item.id === instance.roomId)
      if (!room || hidden.has(instanceKey(instance.id)) || hidden.has(categoryKey(instance.nodeId)) || hidden.has(roomKey(room.id)) || (isolatedId && isolatedId !== room.id)) continue
      let spot = instance.position
      if (!spot && room.outline && room.outline.length >= 3) {
        const index = counted.get(room.id) ?? 0
        counted.set(room.id, index + 1)
        const sum = room.outline.reduce((total, p) => ({ x: total.x + p.x, y: total.y + p.y }), { x: 0, y: 0 })
        spot = { x: sum.x / room.outline.length + index * 0.4, y: sum.y / room.outline.length }
      }
      if (spot) list.push({ id: instance.id, label: instance.label, color: instance.color, mesh: instance.mesh, x: spot.x, y: spot.y, ...(kind !== 'storey' && floors.has(room.id) ? { z: floors.get(room.id) } : {}) })
    }
    return list
  }, [placed, rooms, groups, hidden, isolatedId, kind, mode])
  // The shapes of the Exemplare, standing in their Räume (floor plan and 3D): one mesh each, in the colour of its Kategorie, with its edges. The geometry of an Objekt is made once and shared by its Exemplare.
  const shapes = useRef(new Map<object, BufferGeometry>())
  useEffect(() => {
    const scene = (viewer as any)?.context?.scene?.scene
    if (!scene || mode === 'schema') return
    const group = new Group()
    const materials: (MeshLambertMaterial | LineBasicMaterial)[] = []
    const edges: EdgesGeometry[] = []
    for (const marker of markers) {
      if (!marker.mesh || marker.mesh.indices.length === 0) continue
      let geometry = shapes.current.get(marker.mesh)
      if (!geometry) {
        geometry = new BufferGeometry()
        geometry.setAttribute('position', new Float32BufferAttribute(marker.mesh.positions, 3))
        geometry.setIndex(new Uint32BufferAttribute(marker.mesh.indices, 1))
        geometry.computeVertexNormals()
        shapes.current.set(marker.mesh, geometry)
      }
      const solid = new ThreeMesh(geometry, new MeshLambertMaterial({ color: new Color(selectedInstances.has(marker.id) ? '#f97316' : (marker.color ?? '#2563eb')), side: DoubleSide }))
      materials.push(solid.material as MeshLambertMaterial)
      const outline = new EdgesGeometry(geometry, 30)
      edges.push(outline)
      const lines = new LineSegments(outline, new LineBasicMaterial({ color: 0x1f2937 }))
      materials.push(lines.material as LineBasicMaterial)
      const body = new Group()
      body.add(solid, lines)
      // The shape has Z up and its front at -y; the scene has Y up with north at -z: (x, y, z) goes to (x, z, -y)
      body.rotation.x = -Math.PI / 2
      body.position.set(marker.x, marker.z ?? elevation, -marker.y)
      group.add(body)
    }
    scene.add(group)
    return () => {
      scene.remove(group)
      for (const material of materials) material.dispose()
      for (const outline of edges) outline.dispose()
    }
  }, [viewer, mode, elevation, markers, selectedInstances])
  useEffect(() => {
    const kept = shapes.current
    return () => {
      for (const geometry of kept.values()) geometry.dispose()
      kept.clear()
    }
  }, [])

  const menu = buildMenu(entries(mode === 'plan' ? 'plan' : '3d'), visLabels)
  const universe = allLeaves({ elements: around ? buildMenu(entries('3d'), visLabels).elements : [...buildMenu(entries('plan'), visLabels).elements, ...buildMenu(entries('3d'), visLabels).elements], categories: menu.categories })
  // Isolating or hiding in the menu never clears the Räume that make the isolation
  const changeVisibility = (next: Set<string>) => setHidden(isolatedId ? new Set([...next].filter(key => !key.startsWith('room:')).concat([...hidden].filter(key => key.startsWith('room:')))) : next)

  // The roof and the Ebenen of one Gebäude (the top Ebene first): a Gelände draws one of these for each of its Gebäude, side by side
  // roof: the height written on the roof. Only when the Gebäude's last Ebene has no Räume (it then stands as the top height); null when the last Ebene has Räume: no height is made up above it
  const renderBuilding = (list: SchemaGroup[], roof: string | null = null) => (
    <>
              {simple && list.length > 0 && (
                <div className="lv-slab is-roof" data-testid="schema-roof" aria-hidden="true" style={{ height: SLAB_PX }}>
                  {/* Same room on the right as an Ebene has (its band and the line of its row), so this height lies right above the others */}
                  <div className="lv-roof-holder">
                  <div className="lv-level-mark" data-testid="schema-roof-height" style={{ visibility: roof === null ? 'hidden' : undefined }}>
                    <span className="lv-level-text">{roof ?? list[0].ceiling}</span>
                    <div className="lv-level-base">
                      <svg className="lv-level-rule" height="9">
                        <line x1="0" x2="100%" y1="1" y2="1" stroke="currentColor" strokeWidth="1.5" />
                      </svg>
                      <svg className="lv-level-tri" viewBox="0 0 10 9" width="10" height="9">
                        <path d="M1 1H9L5 8.25z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                      </svg>
                    </div>
                  </div>
                  </div>
                  <div className="lv-schema-band is-right" style={{ visibility: 'hidden' }}>
                    <span>&nbsp;</span>
                  </div>
                </div>
              )}
              {list.map(group => (
                <Fragment key={group.id}>
                <div className="lv-schema-group" style={simple ? { minHeight: group.span * SCHEMA_PX_PER_METRE - SLAB_PX } : undefined}>
                  <div className="lv-schema-band is-left" data-testid="schema-level-name">
                    <span>{group.label}</span>
                  </div>
                  <div className="lv-schema-row">
                    {group.rooms.map(room => (
                      <div key={room.id} className="lv-room" data-testid="schema-room">
                        {simple && (
                          <svg className="lv-room-outline" aria-hidden="true">
                            <rect x="1" y="1" width="100%" height="100%" rx="8" />
                          </svg>
                        )}
                        <span className="lv-room-number">{room.number || '–'}</span>
                        <span className="lv-room-name">{room.name}</span>
                        {placed.some(item => item.roomId === room.id) && (
                          <ul className="lv-room-items" data-testid="schema-room-items">
                            {placed.filter(item => item.roomId === room.id).map(item => (
                              <li key={item.id} data-testid="schema-room-item"><span className="lv-room-item-dot" style={{ background: item.color ?? '#2563eb' }} />{item.label}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                    <div className="lv-level-mark" data-testid="schema-level-height">
                      <span className="lv-level-text">{group.height}</span>
                      <div className="lv-level-base" aria-hidden="true">
                        {/* The line and the triangle share one row and one height: the line is the triangle's own top edge carried to the left */}
                        <svg className="lv-level-rule" height="9">
                          <line x1="0" x2="100%" y1="1" y2="1" stroke="currentColor" strokeWidth="1.5" />
                        </svg>
                        <svg className="lv-level-tri" viewBox="0 0 10 9" width="10" height="9">
                          <path d="M1 1H9L5 8.25z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                        </svg>
                      </div>
                    </div>
                  </div>
                  <div className="lv-schema-band is-right">
                    <span>{group.label}</span>
                  </div>
                </div>
                {/* The floor of the Ebene: a slab hatched as concrete, under its floor line */}
                {simple && <div className="lv-slab" data-testid="schema-slab" aria-hidden="true" style={{ height: SLAB_PX }} />}
                </Fragment>
              ))}
    </>
  )

  // A Gelände draws one Schema for each Gebäude, side by side, their floors on the same line (each Gebäude keeps its own roof, slabs and side lines)
  const columns = simple ? [...new Set(shown.map(group => group.buildingId))].map(id => { const list = shown.filter(group => group.buildingId === id); const last = groups.find(group => group.buildingId === id); return { id, name: list[0].buildingName, list, roof: last && last.rooms.length === 0 ? list[0].ceiling : null, floor: Math.min(...list.map(group => group.floor)) } }) : []
  const lowest = columns.length > 0 ? Math.min(...columns.map(column => column.floor)) : 0


  return (
    <div className="lv" data-testid="level-view">
      {headerSlot && createPortal(toolbar, headerSlot)}
      {!headerSlot && <header className="lv-head lv-fallback">{toolbar}</header>}
      <div className="lv-body">
        <div ref={host} className={`lv-canvas${tool ? ' is-picking' : ''}${placing ? ' is-placing' : ''}`} data-testid="level-view-canvas" data-mode={mode} data-tool={tool ?? ''} onMouseDown={event => event.button === 1 && event.preventDefault()} />
        {markers.length > 0 && <InstanceMarkers viewer={viewer} host={host} elevation={elevation} markers={markers} selected={selectedInstances} onPick={onRemoveInstances || onInsert ? pickInstance : undefined} />}
        {placing && mode !== 'schema' && <p className="lv-hint" data-testid="level-view-place-hint">{tx.placeHint.replace('{name}', placing.label)}</p>}
        {placeNote && <p className="lv-hint is-above" data-testid="level-view-place-note">{tx.placeOutside}</p>}
        {mode === 'plan' && !simple && attached && rooms && <PlanRooms viewer={viewer} host={host} elevation={elevation} attached={attached} planInfo={planInfo} placement={placement} hidden={hidden} onHiddenChange={setHidden} selectedWalls={new Set(selection.filter(key => key.startsWith(`${geometry?.[0]?.id}#`)).map(key => Number(key.slice(key.lastIndexOf('#') + 1))))} active={tool === 'rooms'} slot={archSlot} panelSlot={roomsSlot} api={rooms} />}
        {mode === 'plan' && (
          <div ref={origin} className="lv-origin" data-testid="level-view-origin" aria-label={tx.origin} style={{ width: ORIGIN_SIZE, height: ORIGIN_SIZE, visibility: 'hidden' }}>
            <svg viewBox="-22 -22 44 44" width={ORIGIN_SIZE} height={ORIGIN_SIZE} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <circle r="9" />
              <path d="M-21 0H-5M5 0H21M0 -21V-5M0 5V21" />
              <circle r="1.6" fill="currentColor" stroke="none" />
            </svg>
            <span className="lv-origin-label" data-testid="level-view-origin-label">{tx.origin}</span>
          </div>
        )}
        {mode === 'plan' && picks.length === 2 && <div ref={pickLine} className="lv-pick-line" style={{ visibility: 'hidden' }} />}
        {mode === 'plan' &&
          picks.map((_, i) => (
            <div key={i} ref={el => void (pickDots.current[i] = el)} className="lv-pick" data-testid="level-view-pick" style={{ visibility: 'hidden' }}>
              {i + 1}
            </div>
          ))}
        {mode === 'plan' && tool && tool !== 'rooms' && <div ref={snapSquare} className="lv-snap" data-testid="level-view-snap" style={{ width: SNAP_SQUARE, height: SNAP_SQUARE, visibility: 'hidden' }} />}
        {cropping && <p className="lv-hint is-above" data-testid="level-view-crop-hint">{tx.hintCrop}</p>}
        {mode === 'plan' && tool && tool !== 'rooms' && picks.length < 2 && (
          <p className="lv-hint" data-testid="level-view-hint">
            {tool === 'scale' ? tx.hintScale : tx.hintOrigin}
            {snapNote && <span className="lv-hint-note" data-testid="level-view-snap-note">{snapNote === 'none' ? tx.noSnap : tx.snapTooBig}</span>}
          </p>
        )}
        {mode === 'plan' && tool === 'scale' && picks.length === 2 && (
          <form
            className="lv-scale-form"
            data-testid="level-view-scale-form"
            onSubmit={event => {
              event.preventDefault()
              applyScale()
            }}>
            <span className="lv-scale-current" data-testid="level-view-scale-current">
              {tx.current}: <strong>{measured} mm</strong>
            </span>
            <label>
              {tx.distance}
              <input
                autoFocus
                onFocus={event => event.target.select()}
                inputMode="decimal"
                value={distance}
                data-testid="level-view-scale-distance"
                aria-invalid={distanceInvalid}
                onChange={event => {
                  setDistance(event.target.value)
                  setDistanceInvalid(false)
                }}
                onKeyDown={event => event.key === 'Escape' && setTool(null)}
              />
            </label>
            {distanceInvalid && <span className="lv-scale-invalid" role="alert">{tx.invalid}</span>}
            <button type="submit" className="anl-btn" data-testid="level-view-scale-apply">{tx.apply}</button>
            <button type="button" className="anl-btn" onClick={() => setTool(null)}>{tx.cancel}</button>
          </form>
        )}
        {mode === 'schema' && (
          <div
            ref={schemaArea}
            className="lv-schema"
            data-testid="level-view-schema-area"
            onPointerDown={event => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = { x: event.clientX, y: event.clientY }
            }}
            onPointerMove={event => {
              const from = drag.current
              if (!from) return
              const now = schemaShownRef.current
              drag.current = { x: event.clientX, y: event.clientY }
              setSchemaView({ ...now, x: now.x + event.clientX - from.x, y: now.y + event.clientY - from.y })
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}>
            <div ref={schemaFit} className={`lv-schema-fit${simple ? ' is-simple' : ''}`} style={{ transform: `translate(${schemaShown.x}px, ${schemaShown.y}px) scale(${schemaShown.scale})` }}>
              {groups.every(group => group.rooms.length === 0) && <p className="lv-schema-empty">{tx.noRooms}</p>}
              {!simple && renderBuilding(shown)}
              {columns.map(column => (
                <div key={column.id} className="lv-schema-col" data-testid="schema-building" style={{ marginBottom: (column.floor - lowest) * SCHEMA_PX_PER_METRE }}>
                  {kind === 'site' && <div className="lv-schema-title" data-testid="schema-building-name">{column.name}</div>}
                  <div className="lv-schema-building">{renderBuilding(column.list, column.roof)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
        {mode === '3d' && (
          <div className="lv-tools">
            <div className="lv-cube">
              <ViewCube context={(viewer as any)?.context} />
            </div>
            <SectionSlider min={elevation} max={top} value={slice} gap={SLICE_GAP} label={tx.cut} onChange={setSlice} />
          </div>
        )}
        {(simple ? mode === '3d' : mode === 'plan') && (
          <>
            {simple && (
              <div className="lv-attach-bar is-3d" data-testid="level-view-attach-bar">
                {attachButton}
              </div>
            )}
            {!simple && (
              <div
                className="lv-bar"
                ref={setBarEl}
                data-testid="level-view-attach-bar"
                onPointerDown={event => event.stopPropagation()}>
                <div className="lv-solo">{attachButton}</div>
                <div className="lv-group" data-group="view" data-open={isOpen('view')}>
                  <button type="button" className={`lv-attach${isOpen('view') ? ' is-open' : ''}`} data-testid="level-view-view" data-tip={tx.viewMenu} aria-label={tx.viewMenu} aria-expanded={isOpen('view')} onClick={() => toggleGroup('view')}>
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
                      <circle cx="12" cy="12" r="2.5" />
                    </svg>
                  </button>
                  <div className="lv-sub">
                    <button type="button" className={`lv-attach${tool === 'scale' ? ' is-on' : ''}`} data-testid="level-view-scale" data-tip={tx.scale} aria-label={tx.scale} aria-pressed={tool === 'scale'} disabled={!attached} onClick={() => setTool(tool === 'scale' ? null : 'scale')}>
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2" />
                      </svg>
                    </button>
                    <button type="button" className={`lv-attach${tool === 'origin' ? ' is-on' : ''}`} data-testid="level-view-pick-origin" data-tip={tx.pickOrigin} aria-label={tx.pickOrigin} aria-pressed={tool === 'origin'} disabled={!attached} onClick={() => setTool(tool === 'origin' ? null : 'origin')}>
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="4" />
                        <path d="M12 2v5M12 17v5M2 12h5M17 12h5" />
                      </svg>
                    </button>
                  </div>
                </div>
                <div className="lv-group" data-group="arch" data-open={isOpen('arch')}>
                  <button type="button" className={`lv-attach${isOpen('arch') ? ' is-open' : ''}`} data-testid="level-view-arch" data-tip={tx.arch} aria-label={tx.arch} aria-expanded={isOpen('arch')} disabled={!attached} onClick={() => toggleGroup('arch')}>
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3" />
                    </svg>
                  </button>
                  <div className="lv-sub" ref={setArchSlot} />
                </div>
              </div>
            )}
            {attachFailed && <p className={`lv-attach-error${mode === '3d' ? ' is-3d' : ''}`} role="alert" data-testid="level-view-attach-error">{tx.attachFailed}</p>}
            <input
              ref={fileInput}
              type="file"
              hidden
              accept={simple ? '.ifc' : '.pdf,.dwg,.dxf,application/pdf'}
              data-testid="level-view-attach-input"
              data-attached={attached?.name ?? ''}
              onChange={event => {
                setAttachFailed(false)
                const chosen = event.target.files?.[0] ?? null
                if (simple) {
                  // Another IFC file, drawn in the 3D view with the rest; any other kind of file is left out
                  if (chosen && /\.ifc$/i.test(chosen.name)) {
                    setAttached(chosen)
                    void Promise.resolve((viewer as any)?.IFC?.loadIfc(chosen, true)).catch((error: unknown) => {
                      console.error('Could not load the attached IFC:', error)
                      setAttachFailed(true)
                    })
                  }
                  setTool(null)
                  event.target.value = ''
                  return
                }
                setPlacement(null)
                setAttached(chosen)
                touched.current = true
                if (chosen && planKey) keep(() => saveConceptPlan(planKey, chosen, null))
                // Done: the row folds up
                setTool(null)
                event.target.value = ''
              }}
            />
          </>
        )}
        {mode === '3d' && <RoomIsolateList slot={roomsSlot} rooms={viewRoomList} hidden={hidden} onChange={setHidden} />}
        {mode !== 'schema' && <LevelVisibility menu={menu} universe={universe} hidden={hidden} onChange={changeVisibility} insert={insertApi} objects={objectsApi} rooms={{ available: mode === '3d' ? viewRoomList.length > 0 : !simple && !!rooms && mode === 'plan' && !!attached, listOnly: mode === '3d', active: tool === 'rooms', onActive: on => setTool(current => (on ? 'rooms' : current === 'rooms' ? null : current)), setSlot: setRoomsSlot }} />}
        {marquee && <div className="lv-marquee" data-testid="level-view-marquee" style={{ left: Math.min(marquee.x0, marquee.x1), top: Math.min(marquee.y0, marquee.y1), width: Math.abs(marquee.x1 - marquee.x0), height: Math.abs(marquee.y1 - marquee.y0) }} />}
        {selection.length > 0 && (onRemoveWalls || onRemoveInstances) && mode !== 'schema' && (
          <button type="button" className="lv-remove-walls" data-testid="level-view-remove-walls" onPointerDown={event => event.stopPropagation()} onClick={takeAway}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
            {tx.removeWalls.replace('{n}', String(selection.length))}
          </button>
        )}
        <div className="lv-bottom" data-testid="level-view-bottom">
        {mode === 'plan' && (
          <button
            type="button"
            className={`lv-zoom${cropping || crop ? ' is-on' : ''}`}
            data-testid="level-view-crop"
            data-tip={crop ? tx.cropOff : tx.crop}
            aria-label={crop ? tx.cropOff : tx.crop}
            aria-pressed={cropping || !!crop}
            onClick={() => {
              if (crop) return setCrop(null)
              setTool(null)
              setCropping(!cropping)
            }}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2" />
            </svg>
          </button>
        )}
          <button type="button" className="lv-zoom" data-testid="level-view-zoom-all" data-tip={t('viewer.zoomAll')} aria-label={t('viewer.zoomAll')} onClick={() => (mode === 'schema' ? setSchemaView(null) : zoomAll.current())}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}
