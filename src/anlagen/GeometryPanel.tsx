// The shape of an Objekt of the Vorlage: a 3D preview, and the way to give it one (an IFC file, for example from the manufacturer), replace it or take it away.
// What is chosen or changed is only a candidate until the person applies it. In the preview the parts of the shape can be clicked and deleted (texts, fittings, anything that is not wanted):
// the parts of a file are its elements, and they can be cut into loose pieces.
import { useEffect, useMemo, useRef, useState } from 'react'
import { AmbientLight, BufferGeometry, Color, DirectionalLight, DoubleSide, EdgesGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Mesh as ThreeMesh, MeshLambertMaterial, PerspectiveCamera, Raycaster, Scene, Uint32BufferAttribute, Vector2, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { boundsOf, MAX_TRIANGLES, mergeMeshes, prepareMesh, splitPieces, triangleCount, type Mesh, type Piece } from './geometry/mesh.ts'
import { groupPieces, pieceName } from './geometry/pieceGroups.ts'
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
function MeshPreview({ pieces, selected, pickable, onPick, label, zoom = true }: { pieces: readonly Piece[]; selected: ReadonlySet<number>; pickable: boolean; onPick: (id: number | null, additive: boolean) => void; label: string; zoom?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const sync = useRef<(ids: ReadonlySet<number>) => void>(() => undefined)
  // the latest handler, so that a click never needs the scene to be built again
  const picking = useRef({ pickable, onPick })
  useEffect(() => {
    picking.current = { pickable, onPick }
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
    const onMouseUp = (event: MouseEvent) => {
      if (event.button !== 0 || !down) return
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y)
      down = null
      if (moved > 4 || !picking.current.pickable) return
      const rect = renderer.domElement.getBoundingClientRect()
      raycaster.setFromCamera(new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1), camera)
      const hit = raycaster.intersectObjects(solids, false)[0]
      picking.current.onPick(hit ? (hit.object.userData.pieceId as number) : null, event.shiftKey || event.ctrlKey || event.metaKey)
    }
    renderer.domElement.addEventListener('mousedown', onMouseDown)
    renderer.domElement.addEventListener('mouseup', onMouseUp)
    const resize = () => {
      const width = Math.max(1, element.clientWidth)
      const height = Math.max(1, element.clientHeight)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(width, height, false)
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
      observer.disconnect()
      renderer.domElement.removeEventListener('mousedown', onMouseDown)
      renderer.domElement.removeEventListener('mouseup', onMouseUp)
      controls.dispose()
      for (const item of disposables) item.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [pieces, label, zoom])
  // the marked pieces: after the scene is built, and again each time the marks change
  useEffect(() => sync.current(selected), [selected, pieces])
  return <div ref={host} className="anl-geom-view" role="img" aria-label={label} data-testid="geometry-preview"></div>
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

interface Edit {
  pieces: Piece[]
  // The pieces as they were read, to go back to
  initial: Piece[]
  // Read from a file just now (not given to the Objekt yet)
  fromFile: boolean
  deleted: boolean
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

export function GeometryPanel({ name, tx, testId, current, readOnly, api, onApply, onRemove, onClose }: Props) {
  const pieceLabel = (n: number) => tx.geomPieceN.replace('{n}', String(n))
  const piecesOf = (mesh: Mesh): Piece[] => splitPieces([{ id: 0, label: '', mesh }], pieceLabel)
  const [edit, setEdit] = useState<Edit | null>(() => {
    if (!current) return null
    const pieces = piecesOf(current)
    return { pieces, initial: pieces, fromFile: false, deleted: false }
  })
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // What to look for online when the Objekt has no shape: it starts as the name of the Objekt
  const [query, setQuery] = useState(name)
  const input = useRef<HTMLInputElement>(null)
  // The groups of elements that are open in the list (a kind, '' for the loose pieces)
  const [openKinds, setOpenKinds] = useState<ReadonlySet<string>>(new Set())
  // a shape that was taken away is not shown any more (what was read from a file still is)
  const shown = edit && (edit.fromFile || current) ? edit.pieces : NONE
  const changed = !!edit && (edit.fromFile || edit.deleted) && shown.length > 0
  const groups = useMemo(() => groupPieces(shown), [shown])
  const total = useMemo(() => shown.reduce((sum, piece) => sum + triangleCount(piece.mesh), 0), [shown])
  const box = useMemo(() => (shown.length > 0 ? boundsOf(mergeMeshes(shown.map(piece => piece.mesh))) : null), [shown])

  async function choose(file: File) {
    setBusy(true)
    setError('')
    const result = await api.read(file)
    setBusy(false)
    if (result.ok) {
      setEdit({ pieces: result.pieces, initial: result.pieces, fromFile: true, deleted: false })
      setSelected(new Set())
    } else setError(result.reason === 'not-ifc' ? tx.geomNotIfc : result.reason === 'no-geometry' ? tx.geomNoGeometry : tx.geomFailed)
  }

  const deleteSelected = () => {
    if (!edit || selected.size === 0) return
    setEdit({ ...edit, pieces: edit.pieces.filter(piece => !selected.has(piece.id)), deleted: true })
    setSelected(new Set())
  }
  const split = () => {
    if (!edit) return
    setEdit({ ...edit, pieces: splitPieces(edit.pieces, pieceLabel) })
    setSelected(new Set())
  }
  const restore = () => {
    if (!edit) return
    setEdit({ ...edit, pieces: edit.initial, deleted: false })
    setSelected(new Set())
  }
  const apply = () => {
    if (!edit || shown.length === 0) return
    const { mesh } = prepareMesh(mergeMeshes(shown.map(piece => piece.mesh)))
    onApply(mesh)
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
  const press = useRef({ deleteSelected, editable: !readOnly })
  useEffect(() => {
    press.current = { deleteSelected, editable: !readOnly }
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' || isTyping(event.target)) return
      event.preventDefault()
      if (press.current.editable) press.current.deleteSelected()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const title = tx.geomTitle.replace('{name}', name)
  const info = box ? tx.geomInfo.replace('{tris}', String(total)).replace('{w}', meters(box.max[0] - box.min[0])).replace('{d}', meters(box.max[1] - box.min[1])).replace('{h}', meters(box.max[2] - box.min[2])) : ''
  const modified = !!edit && (edit.deleted || edit.pieces !== edit.initial)

  return (
    <div className="anl-panel anl-geom" role="dialog" aria-label={title} data-testid={`${testId}-geometry-panel`}>
      <strong>{title}</strong>
      {shown.length > 0 ? (
        // The 3D view at the left (three quarters) and the list of the elements the shape is made of at the right (one quarter)
        <div className={`anl-geom-body${shown.length > 1 && !readOnly ? ' has-pieces' : ''}`}>
          <MeshPreview pieces={shown} selected={selected} pickable={!readOnly} onPick={pick} label={title} />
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
      {info && (
        <p className="anl-note" data-testid="geometry-info">
          {info}
        </p>
      )}
      {shown.length > 0 && !readOnly && <p className="anl-note">{tx.geomEditHint}</p>}
      {!readOnly && shown.length === 0 && (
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
      {changed && <p className="anl-note">{tx.geomCandidate}</p>}
      {total > MAX_TRIANGLES && (
        <p className="anl-note" data-testid="geometry-simplified">
          {tx.geomWillSimplify.replace('{from}', String(total)).replace('{to}', String(MAX_TRIANGLES))}
        </p>
      )}
      {busy && <p className="anl-note">{tx.geomReading}</p>}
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
      <div className="anl-actions">
        {!readOnly && shown.length > 0 && (
          <>
            <button type="button" className="anl-btn anl-btn-danger" data-testid="geometry-delete" disabled={selected.size === 0} onClick={deleteSelected}>
              {tx.geomDeleteSel.replace('{n}', String(selected.size))}
            </button>
            <button type="button" className="anl-btn" data-testid="geometry-split" onClick={split}>
              {tx.geomSplit}
            </button>
            {modified && (
              <button type="button" className="anl-btn" data-testid="geometry-restore" onClick={restore}>
                {tx.geomRestore}
              </button>
            )}
          </>
        )}
        {!readOnly && changed && (
          <button type="button" className="anl-btn" data-testid="geometry-apply" onClick={apply}>
            {tx.geomApply}
          </button>
        )}
        {!readOnly && (
          <button type="button" className="anl-btn" data-testid="geometry-add" disabled={busy} onClick={() => input.current?.click()}>
            {current || edit?.fromFile ? tx.geomReplace : tx.geomAdd}
          </button>
        )}
        {!readOnly && current && !changed && (
          <button type="button" className="anl-btn anl-btn-danger" data-testid="geometry-remove" onClick={onRemove}>
            {tx.geomRemove}
          </button>
        )}
        <button type="button" className="anl-btn" data-testid="geometry-close" onClick={onClose}>
          {changed ? tx.cancel : tx.geomClose}
        </button>
      </div>
    </div>
  )
}
