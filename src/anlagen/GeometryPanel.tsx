// The shape of an Objekt of the Vorlage: a 3D preview, and the way to give it one (an IFC file, for example from the manufacturer), replace it or take it away.
// What is chosen or changed is only a candidate until the person applies it. In the preview the parts of the shape can be clicked and deleted (texts, fittings, anything that is not wanted):
// the parts of a file are its elements, and they can be cut into loose pieces.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AmbientLight, BufferGeometry, Color, DirectionalLight, DoubleSide, EdgesGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Mesh as ThreeMesh, MeshLambertMaterial, PerspectiveCamera, Raycaster, Scene, Uint32BufferAttribute, Vector2, Vector3, WebGLRenderer } from 'three'
import { createPortal } from 'react-dom'
import { ViewCubeBase, type Piece as CubePiece } from '../ViewCube'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { compressMesh } from './geometry/compress.ts'
import { boundsOf, MAX_TRIANGLES, meshId, mergeMeshes, prepareMesh, splitPieces, triangleCount, type Mesh, type Piece } from './geometry/mesh.ts'
import { groupPieces, pieceName } from './geometry/pieceGroups.ts'
import { DiscardDialog } from './DiscardDialog'
import { geometrySources } from './geometrySearch.ts'
import type { anlTexts } from './texts.ts'

type Tx = ReturnType<typeof anlTexts>

export type ReadOutcome = { ok: true; pieces: Piece[] } | { ok: false; reason: 'not-ifc' | 'no-geometry' | 'failed' }

// What the panel needs from the view that owns the shapes
export interface GeometryApi {
  meshOf(geometryId: string): Mesh | undefined
  read(file: File): Promise<ReadOutcome>
  // Keeps a shape beside the state and gives back the id the Objekt will carry
  attach(mesh: Mesh): string
}

const EDGES_UP_TO = 20_000
const NONE: Piece[] = []
const COLOR = '#9fb0c3'
const COLOR_SELECTED = '#e0533d'

// A small three.js scene of its own: the pieces, turned with the mouse, picked with a click. It draws when something changes and frees the GPU when it goes away.
function MeshPreview({ pieces, selected, pickable, onPick, onBox, label, zoom = true, cube = false }: { pieces: readonly Piece[]; selected: ReadonlySet<number>; pickable: boolean; onPick: (id: number | null, additive: boolean) => void; onBox?: (ids: number[]) => void; label: string; zoom?: boolean; cube?: boolean }) {
  const host = useRef<HTMLDivElement | null>(null)
  const [hostElement, setHostElement] = useState<HTMLDivElement | null>(null)
  const hostRef = useCallback((element: HTMLDivElement | null) => {
    host.current = element
    setHostElement(element)
  }, [])
  // The view cube: drawn once the scene exists, as big as the window allows; it follows the camera and puts it on a side when pressed
  const [cubeSize, setCubeSize] = useState(0)
  const camera3d = useRef<PerspectiveCamera | null>(null)
  // The view when the scene was last taken down: kept when the pieces that come next are some of those (a deletion), so the person does not lose the angle
  const lastView = useRef<{ ids: Set<number>; position: Vector3; target: Vector3 } | null>(null)
  const lookAt = useRef<(direction: [number, number, number], kind: CubePiece['kind']) => void>(() => undefined)
  const sync = useRef<(ids: ReadonlySet<number>) => void>(() => undefined)
  // the latest handler, so that a click never needs the scene to be built again
  const picking = useRef({ pickable, onPick, onBox })
  useEffect(() => {
    picking.current = { pickable, onPick, onBox }
  })
  useEffect(() => {
    const element = host.current
    if (!element) return
    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      element.textContent = label
      return
    }
    element.appendChild(renderer.domElement)
    renderer.domElement.style.display = 'block'
    const scene = new Scene()
    const camera = new PerspectiveCamera(40, 1, 0.01, 1000)
    camera.up.set(0, 0, 1)
    scene.add(new AmbientLight(0xffffff, 0.7))
    const sun = new DirectionalLight(0xffffff, 0.8)
    sun.position.set(2, -3, 4)
    scene.add(sun)
    const plain = new MeshLambertMaterial({ color: new Color(COLOR), side: DoubleSide })
    const marked = new MeshLambertMaterial({ color: new Color(COLOR_SELECTED), side: DoubleSide })
    const solids: ThreeMesh[] = []
    const edgeMaterial = new LineBasicMaterial({ color: new Color('#44546a') })
    const disposables: { dispose(): void }[] = [plain, marked, edgeMaterial]
    const withEdges = pieces.reduce((sum, piece) => sum + triangleCount(piece.mesh), 0) <= EDGES_UP_TO
    for (const piece of pieces) {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new Float32BufferAttribute(piece.mesh.positions, 3))
      geometry.setIndex(new Uint32BufferAttribute(piece.mesh.indices, 1))
      geometry.computeVertexNormals()
      const solid = new ThreeMesh(geometry, plain)
      solid.userData.pieceId = piece.id
      scene.add(solid)
      solids.push(solid)
      disposables.push(geometry)
      if (withEdges) {
        const edges = new EdgesGeometry(geometry, 30)
        scene.add(new LineSegments(edges, edgeMaterial))
        disposables.push(edges)
      }
    }
    const whole = mergeMeshes(pieces.map(piece => piece.mesh))
    const { min, max } = pieces.length > 0 ? boundsOf(whole) : { min: [0, 0, 0], max: [1, 1, 1] }
    const center = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2)
    const radius = Math.max(0.05, new Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]).length() / 2)
    const controls = new OrbitControls(camera, renderer.domElement)
    camera3d.current = camera
    controls.enableZoom = zoom
    const render = () => renderer.render(scene, camera)
    // Frames the whole shape from the usual corner; the first view, and a double click on the wheel brings it back
    const fit = () => {
      controls.target.copy(center)
      camera.position.copy(center).add(new Vector3(1.4, -1.8, 1.1).normalize().multiplyScalar(radius * 3.2))
      controls.update()
      render()
    }
    fit()
    const before = lastView.current
    if (before && pieces.length > 0 && pieces.every(piece => before.ids.has(piece.id))) {
      camera.position.copy(before.position)
      controls.target.copy(before.target)
      controls.update()
      render()
    }
    // The cube's axes have y up and the front at +z; the shape has z up and its front at -y
    lookAt.current = (direction, kind) => {
      const [x, y, z] = [direction[0], -direction[2], direction[1]]
      const length = Math.hypot(x, y, z) || 1
      // Straight above or below a hair off the vertical keeps the turning well defined
      const away = new Vector3(x / length, y / length, z / length)
      if (Math.abs(away.z) > 0.999) away.set(0, -0.001, Math.sign(away.z)).normalize()
      const distance = Math.max(camera.position.distanceTo(controls.target), 0.01)
      void kind
      camera.position.copy(controls.target).addScaledVector(away, distance)
      controls.update()
      render()
    }
    controls.addEventListener('change', render)
    sync.current = ids => {
      for (const solid of solids) solid.material = ids.has(solid.userData.pieceId as number) ? marked : plain
      render()
    }
    // A click that does not move is a pick; a drag is the camera
    let down: { x: number; y: number } | null = null
    const raycaster = new Raycaster()
    const onMouseDown = (event: MouseEvent) => {
      if (event.button === 1) {
        // the wheel button would start the browser's auto-scroll
        event.preventDefault()
        if (event.detail === 2) fit()
      } else if (event.button === 0) down = { x: event.clientX, y: event.clientY }
    }
    const pickAt = (clientX: number, clientY: number, additive: boolean) => {
      const rect = renderer.domElement.getBoundingClientRect()
      raycaster.setFromCamera(new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), camera)
      const hit = raycaster.intersectObjects(solids, false)[0]
      picking.current.onPick(hit ? (hit.object.userData.pieceId as number) : null, additive)
    }
    const onMouseUp = (event: MouseEvent) => {
      if (event.button !== 0 || !down) return
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y)
      down = null
      if (moved > 4 || !picking.current.pickable) return
      pickAt(event.clientX, event.clientY, event.shiftKey || event.ctrlKey || event.metaKey)
    }
    renderer.domElement.addEventListener('mousedown', onMouseDown)
    renderer.domElement.addEventListener('mouseup', onMouseUp)
    // Shift + drag with the left button draws a rectangle and marks the pieces it takes in. Left to right: the pieces that are wholly inside; right to left: also those it only touches (as in CAD).
    // It runs before the camera controls see the press, so the view does not turn meanwhile.
    const frame = document.createElement('div')
    frame.className = 'anl-geom-marquee'
    frame.hidden = true
    element.appendChild(frame)
    let box: { x: number; y: number; pointer: number } | null = null
    const drawFrame = (x: number, y: number) => {
      if (!box) return
      const host = element.getBoundingClientRect()
      frame.hidden = Math.hypot(x - box.x, y - box.y) <= 4
      frame.dataset.mode = x < box.x ? 'touch' : 'inside'
      frame.style.left = `${Math.min(x, box.x) - host.left}px`
      frame.style.top = `${Math.min(y, box.y) - host.top}px`
      frame.style.width = `${Math.abs(x - box.x)}px`
      frame.style.height = `${Math.abs(y - box.y)}px`
    }
    const onBoxDown = (event: PointerEvent) => {
      if (event.button !== 0 || !event.shiftKey || !picking.current.pickable || !picking.current.onBox || (event.target as Element).closest('.anl-geom-cube')) return
      event.stopPropagation()
      box = { x: event.clientX, y: event.clientY, pointer: event.pointerId }
      element.setPointerCapture(event.pointerId)
    }
    const onBoxMove = (event: PointerEvent) => drawFrame(event.clientX, event.clientY)
    const endBox = (event: PointerEvent, apply: boolean) => {
      if (!box) return
      const start = box
      box = null
      frame.hidden = true
      if (element.hasPointerCapture(start.pointer)) element.releasePointerCapture(start.pointer)
      if (!apply) return
      // A Shift press that did not move is the additive click: the rectangle took the press, so the pick is made here
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 4) {
        pickAt(event.clientX, event.clientY, true)
        return
      }
      const area = renderer.domElement.getBoundingClientRect()
      const ndc = (x: number, y: number) => [((x - area.left) / area.width) * 2 - 1, -((y - area.top) / area.height) * 2 + 1]
      const [ax, ay] = ndc(start.x, start.y)
      const [bx, by] = ndc(event.clientX, event.clientY)
      const [left, right, bottom, top] = [Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by)]
      const whole = event.clientX >= start.x
      camera.updateMatrixWorld()
      const point = new Vector3()
      const ids: number[] = []
      for (const piece of pieces) {
        // The piece as the screen sees it: the box around its vertices (the ones behind the camera are left out)
        let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
        const positions = piece.mesh.positions
        for (let i = 0; i < positions.length; i += 3) {
          point.set(positions[i], positions[i + 1], positions[i + 2]).applyMatrix4(camera.matrixWorldInverse)
          if (point.z >= 0) continue
          point.applyMatrix4(camera.projectionMatrix)
          if (point.x < x0) x0 = point.x
          if (point.x > x1) x1 = point.x
          if (point.y < y0) y0 = point.y
          if (point.y > y1) y1 = point.y
        }
        if (x0 > x1) continue
        const inside = x0 >= left && x1 <= right && y0 >= bottom && y1 <= top
        const touches = x1 >= left && x0 <= right && y1 >= bottom && y0 <= top
        if (whole ? inside : touches) ids.push(piece.id)
      }
      picking.current.onBox?.(ids)
    }
    const onBoxUp = (event: PointerEvent) => endBox(event, true)
    const onBoxCancel = (event: PointerEvent) => endBox(event, false)
    element.addEventListener('pointerdown', onBoxDown, true)
    element.addEventListener('pointermove', onBoxMove)
    element.addEventListener('pointerup', onBoxUp)
    element.addEventListener('pointercancel', onBoxCancel)
    const resize = () => {
      const width = Math.max(1, element.clientWidth)
      const height = Math.max(1, element.clientHeight)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(width, height, false)
      setCubeSize(Math.round(Math.min(84, Math.max(33, Math.min(width, height) * 0.15))))
      renderer.domElement.style.width = '100%'
      renderer.domElement.style.height = '100%'
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      render()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    resize()
    return () => {
      sync.current = () => undefined
      lastView.current = { ids: new Set(pieces.map(piece => piece.id)), position: camera.position.clone(), target: controls.target.clone() }
      camera3d.current = null
      observer.disconnect()
      renderer.domElement.removeEventListener('mousedown', onMouseDown)
      renderer.domElement.removeEventListener('mouseup', onMouseUp)
      element.removeEventListener('pointerdown', onBoxDown, true)
      element.removeEventListener('pointermove', onBoxMove)
      element.removeEventListener('pointerup', onBoxUp)
      element.removeEventListener('pointercancel', onBoxCancel)
      frame.remove()
      controls.dispose()
      for (const item of disposables) item.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [pieces, label, zoom])
  // the marked pieces: after the scene is built, and again each time the marks change
  useEffect(() => sync.current(selected), [selected, pieces])
  // The camera's view matrix with the axes of the cube (y up): a vector of the cube's world is turned into the shape's (x, -z, y) before the camera's rotation
  const cubeMatrix = useCallback(() => {
    const camera = camera3d.current
    if (!camera) return null
    camera.updateMatrixWorld()
    const v = camera.matrixWorldInverse.elements
    return [v[0], v[1], v[2], 0, v[8], v[9], v[10], 0, -v[4], -v[5], -v[6], 0, 0, 0, 0, 1]
  }, [])
  return (
    <div ref={hostRef} className="anl-geom-view" role="img" aria-label={label} data-testid="geometry-preview">
      {cube && cubeSize > 0 && hostElement && createPortal(
        <div className="anl-geom-cube">
          <ViewCubeBase size={cubeSize} getMatrix={cubeMatrix} onLook={(direction, kind) => lookAt.current(direction, kind)} />
        </div>,
        hostElement,
      )}
    </div>
  )
}

const NO_PIECES_SELECTED: ReadonlySet<number> = new Set()
const NO_PICK = () => undefined

// Only a look at the shape of an Objekt (turn it with the mouse): nothing is picked, changed or placed. The wheel scrolls the page instead of zooming.
export function GeometryThumb({ mesh, label }: { mesh: Mesh; label: string }) {
  const pieces = useMemo<Piece[]>(() => [{ id: 0, label: '', mesh }], [mesh])
  return <MeshPreview pieces={pieces} selected={NO_PIECES_SELECTED} pickable={false} onPick={NO_PICK} label={label} zoom={false} />
}

const meters = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })
const isTyping = (target: EventTarget | null) => {
  const element = target as HTMLElement | null
  return !!element && (element.isContentEditable || (/^(INPUT|SELECT|TEXTAREA)$/.test(element.tagName) && (element as HTMLInputElement).type !== 'checkbox'))
}

// Shapes the person fused with «compress»: they are shown as one part when opened again, not cut into loose pieces
const FUSED = new Set<string>()

interface Edit {
  pieces: Piece[]
  // The pieces as they were read, to go back to
  initial: Piece[]
  // Read from a file just now (not given to the Objekt yet)
  fromFile: boolean
  deleted: boolean
  // Fused with «compress»: the shape stays one part
  fused?: boolean
}

interface Props {
  name: string
  tx: Tx
  testId: string
  // The shape the Objekt has now (undefined: none)
  current: Mesh | undefined
  readOnly: boolean
  api: GeometryApi
  onApply(mesh: Mesh): void
  onRemove(): void
  onClose(): void
}

function IconButton({ label, testId, disabled, onClick, children }: { label: string; testId: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="anl-btn anl-geom-icon" title={label} aria-label={label} data-testid={testId} disabled={disabled} onClick={onClick}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  )
}

function DeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="anl-geom-del" title={label} aria-label={label} data-testid="geometry-delete" onClick={onClick}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 6h18" />
        <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
        <path d="M10 11v6M14 11v6" />
      </svg>
    </button>
  )
}

export function GeometryPanel({ name, tx, testId, current, readOnly, api, onApply, onRemove, onClose }: Props) {
  const pieceLabel = (n: number) => tx.geomPieceN.replace('{n}', String(n))
  const piecesOf = (mesh: Mesh): Piece[] => (FUSED.has(meshId(mesh)) ? [{ id: 1, label: pieceLabel(1), mesh }] : splitPieces([{ id: 0, label: '', mesh }], pieceLabel))
  const [edit, setEdit] = useState<Edit | null>(() => {
    if (!current) return null
    const pieces = piecesOf(current)
    return { pieces, initial: pieces, fromFile: false, deleted: false }
  })
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const [busy, setBusy] = useState(false)
  // The «unsaved changes» question, asked when the window is closed with changes not saved
  const [asking, setAsking] = useState(false)
  // The search / import screen: it takes the place of the 3D view and the list of elements (an Objekt with or without a shape gets there with the folder button)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  // What to look for online when the Objekt has no shape: it starts as the name of the Objekt
  const [query, setQuery] = useState(name)
  const input = useRef<HTMLInputElement>(null)
  // The groups of elements that are open in the list (a kind, '' for the loose pieces)
  const [openKinds, setOpenKinds] = useState<ReadonlySet<string>>(new Set())
  // a shape that was taken away is not shown any more (what was read from a file still is)
  const shown = edit && (edit.fromFile || current) ? edit.pieces : NONE
  // Something to save: a shape read from a file, or pieces taken away (all of them taken away saves as «no shape»)
  const changed = !!edit && (edit.fromFile || edit.deleted)
  const groups = useMemo(() => groupPieces(shown), [shown])
  const total = useMemo(() => shown.reduce((sum, piece) => sum + triangleCount(piece.mesh), 0), [shown])
  const box = useMemo(() => (shown.length > 0 ? boundsOf(mergeMeshes(shown.map(piece => piece.mesh))) : null), [shown])

  async function choose(file: File) {
    setBusy(true)
    setError('')
    const result = await api.read(file)
    setBusy(false)
    if (result.ok) {
      setCompressed(null)
      setEdit({ pieces: result.pieces, initial: result.pieces, fromFile: true, deleted: false })
      setSearching(false)
      setSelected(new Set())
    } else setError(result.reason === 'not-ifc' ? tx.geomNotIfc : result.reason === 'no-geometry' ? tx.geomNoGeometry : tx.geomFailed)
  }

  // Taking pieces away is immediate; it is only given to the Objekt with Save
  const deletePieces = (ids: ReadonlySet<number>) => {
    if (!edit || ids.size === 0) return
    setEdit({ ...edit, pieces: edit.pieces.filter(piece => !ids.has(piece.id)), deleted: true })
    setSelected(now => new Set([...now].filter(id => !ids.has(id))))
  }
  const deleteSelected = () => deletePieces(selected)
  const restore = () => {
    if (!edit) return
    setEdit({ ...edit, pieces: edit.initial, deleted: false })
    setSelected(new Set())
    setCompressed(null)
  }
  // All the parts fused into one, with only what can be seen from outside; like a deletion it is a candidate until Save
  const [compressed, setCompressed] = useState<{ from: number; to: number } | null>(null)
  const compress = async () => {
    if (!edit || shown.length === 0) return
    setBusy(true)
    // let the «reading» note paint before the work holds the page
    await new Promise(resolve => setTimeout(resolve, 30))
    const { mesh, before, after } = compressMesh(mergeMeshes(shown.map(piece => piece.mesh)))
    setBusy(false)
    setEdit({ ...edit, pieces: after > 0 ? [{ id: 1, label: pieceLabel(1), mesh }] : [], deleted: true, fused: after > 0 })
    setSelected(new Set())
    setCompressed({ from: before, to: after })
  }
  const apply = () => {
    if (!edit) return
    if (shown.length === 0) {
      // Nothing left: a shape the Objekt had is taken away; what was only read from a file is dropped
      if (current && !edit.fromFile) onRemove()
      setEdit(current && edit.fromFile ? { pieces: piecesOf(current), initial: piecesOf(current), fromFile: false, deleted: false } : null)
      setSelected(new Set())
      return
    }
    const { mesh } = prepareMesh(mergeMeshes(shown.map(piece => piece.mesh)))
    onApply(mesh)
    setCompressed(null)
    if (edit.fused) FUSED.add(meshId(mesh))
    const pieces = piecesOf(mesh)
    setEdit({ pieces, initial: pieces, fromFile: false, deleted: false })
    setSelected(new Set())
  }
  const pick = (id: number | null, additive: boolean) => {
    // A piece picked in the 3D view opens its group, so it is seen in the list
    const kind = id === null ? undefined : shown.find(piece => piece.id === id)?.kind
    if (id !== null) setOpenKinds(now => (now.has(kind ?? '') ? now : new Set([...now, kind ?? ''])))
    setSelected(now => {
      if (id === null) return additive ? now : new Set()
      const next = new Set(additive ? now : [])
      if (now.has(id) && (additive || now.size === 1)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // The pieces a rectangle took in are added to the marked ones, and their groups open so they are seen in the list
  const boxSelect = (ids: number[]) => {
    if (ids.length === 0) return
    const kinds = new Set(shown.filter(piece => ids.includes(piece.id)).map(piece => piece.kind ?? ''))
    setOpenKinds(now => (kinds.size === 0 || [...kinds].every(kind => now.has(kind)) ? now : new Set([...now, ...kinds])))
    setSelected(now => new Set([...now, ...ids]))
  }
  const toggleKind = (key: string) =>
    setOpenKinds(now => {
      const next = new Set(now)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const selectGroup = (pieces: readonly Piece[], on: boolean) =>
    setSelected(now => {
      const next = new Set(now)
      for (const piece of pieces) {
        if (on) next.add(piece.id)
        else next.delete(piece.id)
      }
      return next
    })
  // Delete removes the pieces that are selected (unless the person is typing)
  // (not while the discard question or the search screen is on, and Backspace is left alone when nothing is marked)
  const press = useRef({ deleteSelected, active: false })
  useEffect(() => {
    press.current = { deleteSelected, active: !readOnly && !asking && !searching && selected.size > 0 }
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Delete, and Backspace (the delete key of a Mac keyboard)
      if ((event.key !== 'Delete' && event.key !== 'Backspace') || isTyping(event.target)) return
      if (!press.current.active) return
      event.preventDefault()
      press.current.deleteSelected()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const title = tx.geomTitle.replace('{name}', name)
  const info = box ? tx.geomInfo.replace('{tris}', String(total)).replace('{w}', meters(box.max[0] - box.min[0])).replace('{d}', meters(box.max[1] - box.min[1])).replace('{h}', meters(box.max[2] - box.min[2])) : ''
  const modified = !!edit && (edit.deleted || edit.pieces !== edit.initial)

  return (
    <div className="anl-panel anl-geom" role="dialog" aria-label={title} data-testid={`${testId}-geometry-panel`}>
      <div className="anl-geom-head">
        <div className="anl-geom-head-text">
          <strong>
            {title}
            {info && !searching && (
              <span className="anl-geom-info" data-testid="geometry-info">
                {' '}
                ({info})
              </span>
            )}
          </strong>
          {changed && !searching && <span className="anl-geom-info anl-geom-head-note">{tx.geomCandidate}</span>}
        </div>
        <div className="anl-geom-head-actions">
          {!readOnly && !searching && (
            <IconButton label={tx.geomSearchOpen} testId="geometry-search-open" onClick={() => setSearching(true)}>
              <path d="M6 14l1.5-2.9A2 2 0 0 1 9.3 10H20a2 2 0 0 1 1.9 2.6l-1.6 5A2 2 0 0 1 18.4 19H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.7.9l.8 1.2a2 2 0 0 0 1.6.9H18a2 2 0 0 1 2 2v2" />
            </IconButton>
          )}
          {!readOnly && searching && (
            <>
              <IconButton label={tx.geomAdd} testId="geometry-add" disabled={busy} onClick={() => input.current?.click()}>
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <path d="M17 8l-5-5-5 5" />
                <path d="M12 3v12" />
              </IconButton>
              <IconButton label={tx.geomDiscardStay} testId="geometry-search-back" onClick={() => setSearching(false)}>
                <path d="M19 12H5M12 19l-7-7 7-7" />
              </IconButton>
            </>
          )}
          {!readOnly && !searching && selected.size > 0 && (
            <IconButton label={`${tx.geomDeletePiece} (${selected.size})`} testId="geometry-delete-selected" onClick={deleteSelected}>
              <path d="M3 6h18" />
              <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              <path d="M10 11v6M14 11v6" />
            </IconButton>
          )}
          {!readOnly && modified && (
            <IconButton label={tx.geomRestore} testId="geometry-restore" onClick={restore}>
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </IconButton>
          )}
          {!readOnly && changed && (
            <IconButton label={tx.save} testId="geometry-apply" onClick={apply}>
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
              <path d="M17 21v-8H7v8" />
              <path d="M7 3v5h8" />
            </IconButton>
          )}
          {!readOnly && !searching && shown.length > 0 && (
            <IconButton label={tx.geomCompress} testId="geometry-compress" disabled={busy} onClick={() => void compress()}>
              <path d="M2 12h8" />
              <path d="M6 8l4 4-4 4" />
              <path d="M22 12h-8" />
              <path d="M18 8l-4 4 4 4" />
            </IconButton>
          )}
          <IconButton label={tx.geomClose} testId="geometry-close" onClick={() => (changed ? setAsking(true) : onClose())}>
            <path d="M18 6 6 18M6 6l12 12" />
          </IconButton>
        </div>
      </div>
      {searching ? null : shown.length > 0 ? (
        // The 3D view at the left (three quarters) and the list of the elements the shape is made of at the right (one quarter)
        <div className={`anl-geom-body${shown.length > 1 && !readOnly ? ' has-pieces' : ''}`}>
          <MeshPreview pieces={shown} selected={selected} pickable={!readOnly} onPick={pick} onBox={boxSelect} label={title} cube />
          {shown.length > 1 && !readOnly && (
            <div className="anl-geom-pieces" data-testid="geometry-pieces">
              {groups.map(group => {
                const key = group.kind ?? ''
                const open = openKinds.has(key)
                const marked = group.pieces.filter(piece => selected.has(piece.id)).length
                return (
                  <div key={key} className="anl-geom-group" data-testid="geometry-group" data-kind={key}>
                    <div className="anl-geom-group-head">
                      <input
                        type="checkbox"
                        aria-label={group.kind ?? tx.geomGroupLoose}
                        checked={marked === group.pieces.length}
                        ref={element => {
                          if (element) element.indeterminate = marked > 0 && marked < group.pieces.length
                        }}
                        onChange={() => selectGroup(group.pieces, marked !== group.pieces.length)}
                      />
                      <button type="button" className="anl-geom-group-toggle" aria-expanded={open} onClick={() => toggleKind(key)}>
                        <span className="anl-geom-chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
                        <span className="anl-geom-group-name">{group.kind ?? tx.geomGroupLoose}</span>
                        <span className="anl-ifc">{group.pieces.length}</span>
                      </button>
                      {!readOnly && <DeleteButton label={`${tx.geomDeletePiece}: ${group.kind ?? tx.geomGroupLoose}`} onClick={() => deletePieces(new Set(group.pieces.map(piece => piece.id)))} />}
                    </div>
                    {open && (
                      <ul>
                        {group.pieces.map(piece => (
                          <li key={piece.id}>
                            <label>
                              <input type="checkbox" checked={selected.has(piece.id)} onChange={() => pick(piece.id, true)} />
                              <span>{pieceName(piece)}</span>
                              <span className="anl-ifc">{triangleCount(piece.mesh)}</span>
                            </label>
                            <DeleteButton label={`${tx.geomDeletePiece}: ${pieceName(piece)}`} onClick={() => deletePieces(new Set([piece.id]))} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        <p className="anl-note">{edit && edit.fromFile ? tx.geomNothingLeft : tx.geomNone}</p>
      )}
      {!readOnly && searching && (
        <section className="anl-geom-search" aria-label={tx.geomSearchTitle} data-testid="geometry-search">
          <strong>{tx.geomSearchTitle}</strong>
          <input type="search" value={query} aria-label={tx.geomSearchTitle} data-testid="geometry-search-input" onChange={event => setQuery(event.target.value)} />
          <div className="anl-geom-sources">
            {geometrySources(query).map(source => (
              <a key={source.id} className="anl-btn" href={source.url} target="_blank" rel="noopener noreferrer" data-testid={`geometry-search-${source.id}`}>
                {source.label ?? (source.id === 'maker' ? tx.geomSearchMaker : tx.geomSearchWeb)} ↗
              </a>
            ))}
          </div>
          <p className="anl-note">{tx.geomSearchHint}</p>
        </section>
      )}
      {total > MAX_TRIANGLES && (
        <p className="anl-note" data-testid="geometry-simplified">
          {tx.geomWillSimplify.replace('{from}', String(total)).replace('{to}', String(MAX_TRIANGLES))}
        </p>
      )}
      {busy && <p className="anl-note">{tx.geomReading}</p>}
      {compressed && !searching && !busy && changed && (
        <p className="anl-note" data-testid="geometry-compressed">
          {tx.geomCompressed.replace('{from}', String(compressed.from)).replace('{to}', String(compressed.to))}
        </p>
      )}
      {error && (
        <p className="anl-error" role="alert" data-testid="geometry-error">
          {error}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept=".ifc"
        hidden
        data-testid="geometry-file"
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void choose(file)
        }}
      />
      {asking && <DiscardDialog tx={tx} stayLabel={tx.geomDiscardStay} testId="geometry-discard" onStay={() => setAsking(false)} onLeave={onClose} />}
    </div>
  )
}
