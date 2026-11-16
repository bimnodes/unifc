import { useEffect, useMemo, useRef, useState } from 'react'
import { IfcViewerAPI } from 'web-ifc-viewer'
import { Box3, Color as ThreeColor, Plane, Vector3 } from 'three'
import { loadBigGeometry, type BigGeometryHandle } from './bigGeometry/loadBigGeometry'
import { IFCSPACE } from 'web-ifc'
import { useLanguage } from './hooks/useLanguage'
import { fitView, type Vec3 } from './fitCamera'
import { newGuid } from './ifcGuid'
import { safeFileName, type SetupValues } from './projectSetup/ifcSetup'
import { writeProject } from './projectSetup/ifcNativeWrite'
import { readCatalogSelection } from './projectSetup/ifcCatalog'
import { readPlanRefs, readProjectId, writePlanPlacements, type PlanPlacement, type PlanRef } from './projectSetup/ifcPlans'
import { PlanDialog } from './newProject/underlay/PlanDialog'
import { askLinked, noteHandle, recallLinked, recallPlan, rememberLinked, rememberPlan, type PlanHandle } from './newProject/underlay/planStore'
import './newProject/new-project-journey.css'
import { writeCatalog } from './projectSetup/ifcCatalogWrite'
import { toggleCatalogNode } from './newProject/catalog/hlsk'
import { readLinkedReference } from './newProject/linkedReference'
import type { ResolvedPlan } from './newProject/underlay/planMesh'
import { usePlanMeshes } from './newProject/underlay/usePlanMeshes'
import { PropertiesDock } from './projectSetup/PropertiesDock'
import type { PlanView } from './projectSetup/planSets'
import { EditableTitle } from './EditableTitle'
import { UniFCLogo } from './UniFCLogo'
import { ProgressForm, type ProgressStage } from './ProgressForm'
import { canUsePickers, pickIfcFile, pickSaveTarget, writeToHandle, type IfcFileHandle } from './fileAccess'

const NO_PLANS: ResolvedPlan[] = []

interface IFCViewerProps {
  // File name without extension; null for a project created in the app
  fileName: string | null
  // Where the opened file lives; null for new projects and browsers without the File System Access API
  fileHandle: IfcFileHandle | null
  ifcBytes: Uint8Array
  // Set for a file too big to hold in memory: ifcBytes is then only what the panels read (never save it)
  hugeFile: File | null
  initialSetup: SetupValues
  // What counts as already saved. A project just created in the journey passes an empty one, so what
  // the user answered is unsaved work until they download the file. Opened files leave it out.
  setupBaseline?: SetupValues
  // The IFC linked in the new-project journey: drawn beside the project's own model, read-only.
  // A reopened project has none until the user points at it again.
  reference?: File | null
  // Background plans from the journey, each lying on its floor (not saved anywhere)
  plans?: ResolvedPlan[]
  isNewProject: boolean
  onBack: () => void
  // Opens the file saved under another name, replacing the current session
  onReopen: (file: File, handle: IfcFileHandle) => void
}

const buttonStyle = {
  padding: '8px 16px',
  border: '1px solid var(--border)',
  borderRadius: '6px',
  background: 'var(--bg)',
  color: 'var(--text-primary)',
  cursor: 'pointer',
  fontSize: '14px'
} as const

/** Represents a selected IFC element with its properties */
interface SelectedElement {
  id: number
  modelID: number
  type: string
  name: string
}

/** Type and name of an element, read from its IFC properties */
async function describeElement(viewer: IfcViewerAPI, modelID: number, id: number): Promise<SelectedElement> {
  const props = await viewer.IFC.getProperties(modelID, id, true)

  let typeName = 'Unknown'
  if (props?.type) {
    const typeObj = Array.isArray(props.type) ? props.type[0] : props.type
    if (typeObj?.name) {
      typeName = typeObj.name.replace(/^Ifc/, '')
    } else if (typeof typeObj === 'string') {
      typeName = typeObj.replace(/^Ifc/, '')
    } else if (typeObj?.constructor?.name) {
      typeName = typeObj.constructor.name.replace(/^Ifc/, '')
    }
  }

  let elementName = 'Element'
  if (props?.Name?.value) {
    elementName = String(props.Name.value)
  } else if (props?.Name) {
    elementName = String(props.Name)
  }

  return { id, modelID, type: typeName, name: elementName }
}

/**
 * IFC 3D viewer component with element selection and space hiding.
 * - Loads IFC models using web-ifc-viewer
 * - Hides IFCSPACE entities to show only building elements
 * - Provides element selection with hover preview and multi-select (Shift/Ctrl)
 * - Manages project properties (name, custom fields) from the loaded model
 * - Supports save/download in browser and File System Access API
 */
export function IFCViewer({ fileName, fileHandle, ifcBytes, hugeFile, initialSetup, setupBaseline, reference = null, plans = NO_PLANS, isNewProject, onBack, onReopen }: IFCViewerProps) {
  // Viewer and DOM references
  const containerRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<IfcViewerAPI | null>(null)
  const spacesHiddenRef = useRef(false)

  // Element selection state
  const hoveredElementRef = useRef<SelectedElement | null>(null)
  const selectedElementsRef = useRef<Map<string, SelectedElement>>(new Map())
  // Who made the current selection: a selection from the Objects tree stays until the user makes another
  const selectionSourceRef = useRef<'tree' | 'viewer' | null>(null)
  // The 3D view of a huge file (selection works through it, not through web-ifc-viewer)
  const bigRef = useRef<BigGeometryHandle | null>(null)

  const { t } = useLanguage()
  // The viewer once it exists (the linked model needs its scene), and the linked model's own state
  const [viewerReady, setViewerReady] = useState<IfcViewerAPI | null>(null)
  const [referenceFile, setReferenceFile] = useState<File | null>(reference)
  const [referenceResult, setReferenceResult] = useState<{ file: File; viewer: IfcViewerAPI; ok: boolean } | null>(null)
  const referenceInputRef = useRef<HTMLInputElement>(null)
  // The background plans the file remembers: the floor and where each one lies, never the file itself. The
  // files come back by themselves (the ones in hand from the journey, or the ones the browser remembers for this
  // project); the ones it cannot find get a notice to point at them. Scale and position are set here, afterwards.
  const projectId = useMemo(() => (hugeFile ? '' : readProjectId(ifcBytes)), [ifcBytes, hugeFile])
  const planRefs = useMemo(() => (hugeFile ? [] : readPlanRefs(ifcBytes)), [ifcBytes, hugeFile])
  const [loadedPlans, setLoadedPlans] = useState<Record<string, File>>({})
  // Placements changed here (by plan id), and whether they still have to be saved
  const [planChanges, setPlanChanges] = useState<Record<string, PlanPlacement>>({})
  const [planDirty, setPlanDirty] = useState(false)
  const [adjusting, setAdjusting] = useState<string | null>(null)
  const triedPlans = useRef(new Set<string>())
  const planFile = (planRef: PlanRef): File | undefined => plans.find(plan => plan.file.name === planRef.name)?.file ?? loadedPlans[planRef.id]
  const placementOf = (planRef: PlanRef): PlanPlacement => planChanges[planRef.id] ?? planRef
  // The view of the Plans section on screen: a floor plan of one level, or 3D (null is plain 3D too)
  const [planView, setPlanView] = useState<PlanView | null>(null)
  // Counts the models that finished loading: a floor plan frames the building again once it is there
  const [modelsLoaded, setModelsLoaded] = useState(0)
  // The files under the floors never show in the 3D view: only in the floor plan of their own level
  const allPlans = useMemo(
    () =>
      planView?.kind !== 'plan'
        ? NO_PLANS
        : planRefs.flatMap(planRef => {
            if (planRef.levelName !== planView.level.name || Math.abs(planRef.elevation - planView.level.elevation) > 1e-6) return []
            const file = plans.find(plan => plan.file.name === planRef.name)?.file ?? loadedPlans[planRef.id]
            const { page, scale, offset } = planChanges[planRef.id] ?? planRef
            return file ? [{ file, page, scale, offset, elevation: planRef.elevation }] : []
          }),
    [plans, planRefs, loadedPlans, planChanges, planView]
  )
  useEffect(() => {
    for (const plan of plans) void rememberPlan(projectId, plan.file)
  }, [plans, projectId])
  useEffect(() => {
    for (const planRef of planRefs) {
      if (triedPlans.current.has(planRef.id) || plans.some(plan => plan.file.name === planRef.name)) continue
      triedPlans.current.add(planRef.id)
      void recallPlan(projectId, planRef.name).then(file => file && setLoadedPlans(current => ({ ...current, [planRef.id]: file })))
    }
  }, [planRefs, plans, projectId])
  // The linked model's name: the file in hand, or the one the project says it was linked to
  const linkedName = useMemo(() => referenceFile?.name ?? readLinkedReference(ifcBytes), [referenceFile, ifcBytes])
  // The linked model is remembered by where it lies; a reopened project looks for it there by itself. If the
  // browser wants a go-ahead first, the banner offers a single button for it.
  const [pendingLinked, setPendingLinked] = useState<PlanHandle | null>(null)
  useEffect(() => {
    if (referenceFile) void rememberLinked(projectId, referenceFile)
  }, [referenceFile, projectId])
  useEffect(() => {
    if (referenceFile || !linkedName || !projectId) return
    let alive = true
    void recallLinked(projectId, linkedName).then(({ file, handle }) => {
      if (!alive) return
      if (file) setReferenceFile(current => current ?? file)
      else if (handle) setPendingLinked(handle)
    })
    return () => {
      alive = false
    }
    // Only when the project (or the name it links to) changes: picking a file by hand must not trigger a search
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, linkedName])
  async function chooseLinked() {
    if (pendingLinked) {
      const file = await askLinked(pendingLinked)
      if (file) {
        setReferenceFile(file)
        setPendingLinked(null)
        return
      }
    }
    if (!canUsePickers()) {
      referenceInputRef.current?.click()
      return
    }
    const picked = await pickIfcFile()
    if (picked) {
      noteHandle(picked.file, picked.handle)
      setPendingLinked(null)
      setReferenceFile(picked.file)
    }
  }
  const referenceStatus = !referenceFile ? 'missing' : referenceResult?.file !== referenceFile || referenceResult.viewer !== viewerReady ? 'loading' : referenceResult.ok ? 'ready' : 'failed'
  const [setup, setSetup] = useState<SetupValues>(initialSetup)
  const [downloadFailed, setDownloadFailed] = useState(false)
  // Progress of the 3D view of a huge file: elements built so far; null when not building
  const [bigProgress, setBigProgress] = useState<{ done: number; total: number } | null>(hugeFile ? { done: 0, total: 0 } : null)
  const [bigFailed, setBigFailed] = useState(false)
  const [downloadPartial, setDownloadPartial] = useState(false)
  const [target, setTarget] = useState<IfcFileHandle | null>(fileHandle)
  const [savedOnce, setSavedOnce] = useState(false)
  const [noChanges, setNoChanges] = useState(false)
  const [selectedElements, setSelectedElements] = useState<SelectedElement[]>([])
  // Last element picked in the 3D view, for the Objects section to show
  const [reveal, setReveal] = useState<{ id: number; n: number } | null>(null)
  const [hoveredElement, setHoveredElement] = useState<SelectedElement | null>(null)
  const [modelLoadStage, setModelLoadStage] = useState<ProgressStage | null>('preparing')
  // What the last downloaded (or opened) file contains: anything else is unsaved work
  const [savedSetup, setSavedSetup] = useState<SetupValues>(setupBaseline ?? initialSetup)
  // The HLSK catalog choice (service lines of newProject/catalog/hlsk.ts): what the file holds and what is saved
  const fileCatalog = useMemo(() => readCatalogSelection(ifcBytes), [ifcBytes])
  const [catalog, setCatalog] = useState<string[]>(fileCatalog)
  const [savedCatalog, setSavedCatalog] = useState<string[]>(fileCatalog)

  const catalogChanged = catalog.length !== savedCatalog.length || catalog.some(id => !savedCatalog.includes(id))
  const hasUnsaved =
    catalogChanged ||
    planDirty || Object.keys({ ...setup, ...savedSetup }).some(id => (setup[id] ?? '').trim() !== (savedSetup[id] ?? '').trim())

  useEffect(() => {
    if (!noChanges) return
    const timer = setTimeout(() => setNoChanges(false), 3000)
    return () => clearTimeout(timer)
  }, [noChanges])


  useEffect(() => {
    if (!hasUnsaved) return

    // The browser shows its own generic prompt; the text itself cannot be customised
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsaved])

  function goBack() {
    if (!hasUnsaved || window.confirm(t('unsavedConfirm'))) onBack()
  }

  // The title follows the "Projektname" field; it is also the name of the downloaded file
  const title = (setup.projectName ?? '').trim() || fileName || t('newProjectName')

  async function saveIfc(mode: 'overwrite' | 'saveAs' | 'download') {
    try {
      const fileName = `${safeFileName(title)}.ifc`
      let values = setup
      let saved: IfcFileHandle | null = null

      if (mode === 'saveAs') {
        try {
          saved = await pickSaveTarget(fileName, target ?? undefined)
        } catch (error) {
          // The browser refused its save dialog: an ordinary download still saves the file
          console.error('Save dialog failed, downloading instead:', error)
          mode = 'download'
        }
        if (mode === 'saveAs' && !saved) return
      }

      if (mode === 'saveAs' && saved) {
        // The new file name becomes the project name, so the reopened file shows it as its title
        const base = saved.name.replace(/[.]ifc$/i, '')
        if (base !== safeFileName(title)) values = { ...setup, projectName: base }
      }

      const written = writeProject(ifcBytes, values, newGuid)
      const native = written.native
      // The catalog groups are rewritten only when the choice changed, so other files are left as they are
      const withCatalog = catalogChanged ? writeCatalog(written.data, catalog) : written.data
      // The scale and position set in the viewer are written into the plan references
      const data = planDirty ? writePlanPlacements(withCatalog, planChanges) : withCatalog

      if (mode === 'download') {
        const blob = new Blob([data as BlobPart], { type: 'application/x-step' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = fileName
        // Attached to the page: Safari and Firefox ignore the click of a loose link
        document.body.appendChild(link)
        link.click()
        link.remove()
        // Not right away: some browsers start fetching the blob after click() returns
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
      } else {
        // "Save as" opens in the folder of the opened file
        const handle = saved ?? target
        if (!handle) return
        await writeToHandle(handle, data)
        setTarget(handle)
      }

      setDownloadFailed(false)
      setDownloadPartial(!native)
      setSetup(values)
      setSavedSetup(values)
      setSavedCatalog(catalog)
      setPlanDirty(false)
      setSavedOnce(true)

      // Saved under another name or place: continue working on that file, not on the old one
      if (saved && target) onReopen(await saved.getFile(), saved)
    } catch (error) {
      console.error('Could not write IFC:', error)
      setDownloadFailed(true)
    }
  }

  // Removes the selection: the marking in the viewer and the list
  function clearSelection() {
    viewerRef.current?.IFC.selector.unpickIfcItems()
    bigRef.current?.select([])
    selectionSourceRef.current = null
    selectedElementsRef.current.clear()
    setSelectedElements([])
  }

  // Moves the camera over the selection, looking the same way, so it sits in the middle of the
  // viewer with the same free margin on every side whatever the zoom was: a third of the width
  // of the sections panel (the limiting side gets exactly that margin)
  async function frameSelection(context: any, controls: any, subset: any, marginFactor: number) {
    const camera = context.getCamera()
    // A subset shares the vertices of the whole model and only lists its own triangles in the
    // index, so Box3.setFromObject would measure the entire model: use the indexed vertices only
    const box = new Box3()
    const positions = subset.geometry?.attributes?.position
    const index = subset.geometry?.index?.array as ArrayLike<number> | undefined
    subset.updateWorldMatrix(true, false)
    if (positions && index) {
      const point = new Vector3()
      for (let i = 0; i < index.length; i++) {
        box.expandByPoint(point.fromBufferAttribute(positions, index[i]).applyMatrix4(subset.matrixWorld))
      }
    }
    const container = containerRef.current
    if (box.isEmpty() || !container) return

    const center = box.getCenter(new Vector3())
    const target = controls.getTarget(new Vector3()) as Vector3
    const position = controls.getPosition(new Vector3()) as Vector3
    const forward = target.clone().sub(position).normalize()
    let eye = position.clone().add(center.clone().sub(target))
    let look = center.clone()

    if (camera.isPerspectiveCamera) {
      const axis = (x: number, y: number, z: number): Vec3 => {
        const v = new Vector3(x, y, z).applyQuaternion(camera.quaternion)
        return [v.x, v.y, v.z]
      }
      const corners: Vec3[] = []
      for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
          for (const z of [box.min.z, box.max.z]) corners.push([x - center.x, y - center.y, z - center.z])

      const panelWidth = Math.max(360, Number.parseFloat(localStorage.getItem('unifc-panel-width') ?? '') || 360)
      const view = fitView({
        corners,
        right: axis(1, 0, 0),
        up: axis(0, 1, 0),
        forward: [forward.x, forward.y, forward.z],
        fov: camera.fov,
        width: container.clientWidth,
        height: container.clientHeight,
        margin: (panelWidth / 3) * marginFactor,
      })
      eye = center.clone().add(new Vector3(...view.eye))
      look = eye.clone().add(forward.multiplyScalar(Math.max(view.distance, camera.near * 2)))
    }

    await controls.setLookAt(eye.x, eye.y, eye.z, look.x, look.y, look.z, true)
  }

  // Selection coming from the Objects tree: marks the ids like a click in the viewer does (the
  // rest of the model stays as it is) and moves the camera over them without turning or zooming
  async function selectObjects(ids: number[], label: string) {
    const big = bigRef.current
    if (big) {
      const marking = big.select(ids)
      const context = (viewerRef.current as any)?.context
      const controls = context?.ifcCamera?.cameraControls
      if (marking && controls) await frameSelection(context, controls, marking, ids.length === 1 ? 2 : 1)

      selectionSourceRef.current = 'tree'
      selectedElementsRef.current.clear()
      ids.forEach(id => selectedElementsRef.current.set(`0-${id}`, { id, modelID: 0, type: label, name: `#${id}` }))
      setSelectedElements(Array.from(selectedElementsRef.current.values()))
      return
    }

    const viewer = viewerRef.current
    // Not IFC.getModelID(): that one is the model under the mouse cursor, which is the dock here
    const modelID: number | undefined = (viewer as any)?.context?.items?.ifcModels?.[0]?.modelID
    if (!viewer || modelID === undefined || ids.length === 0) return

    try {
      const selector = viewer.IFC.selector
      await selector.pickIfcItemsByID(modelID, ids, false)

      const context = (viewer as any).context
      const controls = context?.ifcCamera?.cameraControls
      const subset = [...selector.selection.meshes][0]

      if (controls && subset) {
        // One element alone is framed with twice the margin: filling the view makes it look washed out
        await frameSelection(context, controls, subset, ids.length === 1 ? 2 : 1)
      }

      selectionSourceRef.current = 'tree'
      selectedElementsRef.current.clear()
      ids.forEach(id => selectedElementsRef.current.set(`${modelID}-${id}`, { id, modelID, type: label, name: `#${id}` }))
      setSelectedElements(Array.from(selectedElementsRef.current.values()))
    } catch (err) {
      console.error('Error selecting objects:', err)
    }
  }

  function downloadIfc() {
    // ifcBytes of a huge file is only what the panels read: saving it would write a truncated IFC
    if (hugeFile) {
      setDownloadFailed(true)
      return
    }
    // Nothing to save when the file is unchanged; a new project still needs its first save
    if (!hasUnsaved && (!isNewProject || savedOnce)) {
      setNoChanges(true)
      return
    }
    if (!canUsePickers()) void saveIfc('download')
    // A file that already lives somewhere (opened, or saved once) is saved in place, without asking
    else if (target) void saveIfc('overwrite')
    else void saveIfc('saveAs')
  }


  // The floor plan of a level, drawn on its floor
  const plansDrawn = usePlanMeshes(() => (viewerReady as any)?.context?.getScene() ?? null, viewerReady, allPlans, () => {})

  // A floor plan looks straight down at its level (orthographic, the building cut just above the floor);
  // any other view is the free 3D one again
  useEffect(() => {
    const context = (viewerReady as any)?.context
    const renderer = context?.getRenderer?.()
    const camera = context?.ifcCamera
    const controls = camera?.cameraControls
    if (!renderer || !camera || !controls) return

    if (planView?.kind !== 'plan') {
      renderer.clippingPlanes = []
      camera.projection = 0
      return
    }

    const floor = planView.level.elevation
    renderer.clippingPlanes = [new Plane(new Vector3(0, -1, 0), floor + 1.5), new Plane(new Vector3(0, 1, 0), -(floor - 0.2))]

    const box = new Box3()
    context.getScene().traverse((object: any) => {
      if (object.isMesh && object.name !== 'unifc-plan' && object.visible) box.expandByObject(object)
    })
    const center = box.isEmpty() ? new Vector3(0, floor, 0) : box.getCenter(new Vector3())
    const extent = box.isEmpty() ? 20 : Math.max(box.getSize(new Vector3()).x, box.getSize(new Vector3()).z, 1)
    camera.projection = 1
    void controls.setLookAt(center.x, floor + extent * 1.5, center.z + 0.001, center.x, floor, center.z, false)
  }, [planView, viewerReady, modelsLoaded])

  // The linked model: a worker reads it from disk and its geometry fills in next to the project's own
  useEffect(() => {
    if (!viewerReady || !referenceFile) return

    let alive = true
    const context = (viewerReady as any).context
    const controls = context?.ifcCamera?.cameraControls
    const file = referenceFile

    const handle = loadBigGeometry({
      file,
      scene: context.getScene(),
      renderer: context.getRenderer(),
      camera: () => context.getCamera(),
      onProgress: () => {},
      onGrow: (box, frame) => {
        if (!alive || !frame || !controls || box.isEmpty()) return
        const center = box.getCenter(new Vector3())
        const radius = Math.max(box.getSize(new Vector3()).length() / 2, 1)
        const eye = center.clone().add(new Vector3(1, 0.8, 1).normalize().multiplyScalar(radius * 2.6))
        void controls.setLookAt(eye.x, eye.y, eye.z, center.x, center.y, center.z, false)
      },
    })

    handle.done
      .then(() => alive && setReferenceResult({ file, viewer: viewerReady, ok: true }))
      .catch(error => {
        console.error('Could not draw the linked model:', error)
        handle.cancel()
        if (alive) setReferenceResult({ file, viewer: viewerReady, ok: false })
      })

    return () => {
      alive = false
      handle.cancel()
    }
  }, [viewerReady, referenceFile])

  useEffect(() => {
    if (!containerRef.current) return

    spacesHiddenRef.current = false
    const listeners: Array<{ elem: HTMLElement; type: string; handler: any }> = []

    const initViewer = async () => {
      // The old viewer is going; the linked model waits for the new one
      setViewerReady(null)
      try {
        // Dispose previous viewer if it exists
        if (viewerRef.current && (viewerRef.current as any).dispose) {
          (viewerRef.current as any).dispose()
        }

        const viewer = new IfcViewerAPI({
          container: containerRef.current as HTMLDivElement
        })
        viewerRef.current = viewer

        const wasmPath = '/node_modules/web-ifc-viewer/node_modules/web-ifc/'
        await viewer.IFC.setWasmPath(wasmPath)
        viewer.grid.setGrid()
        viewer.axes.setAxes()

        const context = (viewer as any).context
        const scene = context?.scene

        if (scene) {
          const threeScene = (scene as any)?.scene
          if (threeScene) {
            threeScene.background = new ThreeColor(0xffffff)
          }
        }

        if (containerRef.current) {
          containerRef.current.style.backgroundColor = 'white'
        }

        setViewerReady(viewer)

        // A model this big is not held in memory: a worker reads the file from disk and streams the
        // geometry in, so the model fills in while it is computed
        if (hugeFile) {
          setModelLoadStage(null)
          setBigFailed(false)
          setBigProgress({ done: 0, total: 0 })
          const context = (viewer as any).context
          const controls = context?.ifcCamera?.cameraControls
          const threeScene = context.getScene()

          const renderer = context.getRenderer()
          const handle = loadBigGeometry({
            file: hugeFile,
            scene: threeScene,
            renderer,
            camera: () => context.getCamera(),
            onProgress: (done, total) => setBigProgress({ done, total }),
            onGrow: (box, frame) => {
              if (!frame || !controls || box.isEmpty()) return
              const center = box.getCenter(new Vector3())
              const radius = Math.max(box.getSize(new Vector3()).length() / 2, 1)
              const eye = center.clone().add(new Vector3(1, 0.8, 1).normalize().multiplyScalar(radius * 2.6))
              void controls.setLookAt(eye.x, eye.y, eye.z, center.x, center.y, center.z, false)
            },
          })
          bigRef.current = handle
          handle.done
            .then(() => setBigProgress(null))
            .catch(error => {
              console.error('Failed to build the 3D view:', error)
              setBigProgress(null)
              setBigFailed(true)
            })

          // Moving the camera draws only the biggest elements; letting go draws everything again
          const startMoving = () => handle.setMoving(true)
          const stopMoving = () => handle.setMoving(false)
          controls?.addEventListener('controlstart', startMoving)
          controls?.addEventListener('controlend', stopMoving)

          // Selection: click picks on the GPU; shift/ctrl adds; click on nothing, double click on
          // nothing or Escape deselects (a selection made in the tree stays on a plain click)
          const canvas = renderer.domElement as HTMLCanvasElement
          const idAt = (event: MouseEvent) => {
            const rect = canvas.getBoundingClientRect()
            return handle.pick(event.clientX - rect.left, event.clientY - rect.top)
          }

          let pressed: { x: number; y: number } | null = null
          const onDown = (event: MouseEvent) => (pressed = { x: event.clientX, y: event.clientY })

          const onClick = (event: MouseEvent) => {
            if (pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 4) return

            const id = idAt(event)
            const multi = event.shiftKey || event.ctrlKey || event.metaKey

            if (!id) {
              if (!multi && selectionSourceRef.current !== 'tree') clearSelection()
              return
            }

            const picked = selectionSourceRef.current === 'viewer' ? selectedElementsRef.current : new Map<string, SelectedElement>()
            const key = `0-${id}`

            if (multi && picked.has(key)) {
              picked.delete(key)
            } else {
              if (!multi) picked.clear()
              picked.set(key, { id, modelID: 0, type: '…', name: `#${id}` })
              // Type and name come from the model in the worker (ready once the geometry is built)
              void handle.describe(id).then(info => {
                const current = selectedElementsRef.current.get(key)
                if (!current) return
                selectedElementsRef.current.set(key, { ...current, type: info.type, name: info.name })
                setSelectedElements(Array.from(selectedElementsRef.current.values()))
              })
            }

            selectedElementsRef.current = picked
            selectionSourceRef.current = picked.size > 0 ? 'viewer' : null
            handle.select(Array.from(picked.values(), element => element.id))
            setSelectedElements(Array.from(picked.values()))
          }

          const onDoubleClick = (event: MouseEvent) => {
            const id = idAt(event)
            if (id) setReveal(previous => ({ id, n: (previous?.n ?? 0) + 1 }))
            else clearSelection()
          }

          const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') clearSelection()
          }

          canvas.addEventListener('mousedown', onDown)
          canvas.addEventListener('click', onClick)
          canvas.addEventListener('dblclick', onDoubleClick)
          window.addEventListener('keydown', onKey)

          return () => {
            controls?.removeEventListener('controlstart', startMoving)
            controls?.removeEventListener('controlend', stopMoving)
            canvas.removeEventListener('mousedown', onDown)
            canvas.removeEventListener('click', onClick)
            canvas.removeEventListener('dblclick', onDoubleClick)
            window.removeEventListener('keydown', onKey)
            bigRef.current = null
            handle.cancel()
          }
        }

        try {
          setModelLoadStage('loading-geometry')
          // Parse straight from the bytes we already hold. Going through a Blob URL (loadIfcUrl)
          // made two more copies of the file, which a 1+ GB project cannot afford.
          const loaderManager = (viewer as any).IFC.loader.ifcManager
          await loaderManager.applyWebIfcConfig({ COORDINATE_TO_ORIGIN: false, USE_FAST_BOOLS: true })
          const whole = ifcBytes.byteOffset === 0 && ifcBytes.byteLength === ifcBytes.buffer.byteLength
          const model = await (viewer as any).IFC.loader.parse(whole ? ifcBytes.buffer : ifcBytes.slice().buffer)
          ;(viewer as any).IFC.addIfcModel(model)
          ;(viewer as any).context.fitToFrame()
          setModelsLoaded(count => count + 1)

          if (!spacesHiddenRef.current) {
            spacesHiddenRef.current = true
            setModelLoadStage('processing-spaces')
            const modelID = viewer.IFC.getModelID()
            if (modelID !== null) {
              try {
                const spaces = await viewer.IFC.getAllItemsOfType(modelID, IFCSPACE)
                ;(viewer as any).__hiddenSpaceIds = new Set(spaces)

              // Use selector's pickIfcItemsByID to remove spaces from visibility
              const context = (viewer as any).context
              const scene = context?.scene?.scene as any

              if (scene && spaces.length > 0) {
                const spaceSet = new Set(spaces)
                let hiddenCount = 0

                // Find all meshes and hide space geometry
                scene.traverse((child: any) => {
                  if (child.isMesh && child.geometry?.attributes?.expressID) {
                    const geometry = child.geometry
                    const expressIds = geometry.attributes.expressID.array as Uint32Array

                    // Create an indices array excluding space faces
                    const indices = geometry.index?.array as Uint32Array | undefined
                    if (indices) {
                      const newIndices: number[] = []

                      // Process indices in groups of 3 (triangles)
                      for (let i = 0; i < indices.length; i += 3) {
                        const expressId = expressIds[indices[i]]
                        if (!spaceSet.has(expressId)) {
                          newIndices.push(indices[i], indices[i + 1], indices[i + 2])
                        } else {
                          hiddenCount++
                        }
                      }

                      // Update geometry with filtered indices
                      geometry.setIndex(newIndices)
                      geometry.index!.needsUpdate = true
                      geometry.computeBoundingSphere()
                    }
                  }
                })
              }
              } catch (err) {
                console.error('Error hiding spaces:', err)
              }
            }
          }

          setModelLoadStage(null)

          const context = (viewer as any).context
          const ifcManager = (viewer as any).IFC.loader.ifcManager
          const hiddenSpaces = () => (viewer as any).__hiddenSpaceIds as Set<number> | undefined

          // The element under the mouse, found with the viewer's own raycast but WITHOUT selecting it:
          // IFC.selector.pickIfcItem() selects as a side effect, which would replace the user's selection
          // on every mouse move (and returns null for a face that is already selected)
          const elementUnderCursor = (): { modelID: number; id: number; found: any } | null => {
            const found = context.castRayIfc()
            if (!found || found.faceIndex === undefined) return null

            const id = ifcManager.getExpressId(found.object.geometry, found.faceIndex)
            if (id === undefined || hiddenSpaces()?.has(id)) return null
            return { modelID: found.object.modelID, id, found }
          }

          const describe = (modelID: number, id: number) => describeElement(viewer, modelID, id)

          // Hover: marks the element under the mouse on the preselection layer, which does not
          // touch the selection, and fills the preview tooltip. It is kept cheap because mouse
          // moves arrive all the time: nothing while a button is down (orbiting and panning move
          // the scene under the cursor on every frame), one raycast, and one run at a time.
          let hoverBusy = false
          const clearHover = () => {
            viewer.IFC.selector.preselection.toggleVisibility(false)
            if (hoveredElementRef.current) {
              hoveredElementRef.current = null
              setHoveredElement(null)
            }
          }

          const handleMouseMove = async (event: MouseEvent) => {
            if (event.buttons !== 0 || hoverBusy) return

            hoverBusy = true
            try {
              const hit = elementUnderCursor()

              if (!hit) {
                clearHover()
              } else {
                await viewer.IFC.selector.preselection.pick(hit.found)
                // The tooltip only shows while nothing is selected: skip the property lookup otherwise
                if (selectedElementsRef.current.size > 0) {
                  if (hoveredElementRef.current) {
                    hoveredElementRef.current = null
                    setHoveredElement(null)
                  }
                } else if (hoveredElementRef.current?.id !== hit.id) {
                  hoveredElementRef.current = await describe(hit.modelID, hit.id)
                  setHoveredElement(hoveredElementRef.current)
                }
              }
            } catch {
              // Silent fail on hover - don't block interaction
            } finally {
              hoverBusy = false
            }
          }

          // A drag (orbiting the camera) also ends in a click: it must not change the selection
          let pressedAt: { x: number; y: number } | null = null
          const handleMouseDown = (event: MouseEvent) => {
            pressedAt = { x: event.clientX, y: event.clientY }
          }

          const handleCanvasClick = async (event: MouseEvent) => {
            if (pressedAt && Math.hypot(event.clientX - pressedAt.x, event.clientY - pressedAt.y) > 4) return

            try {
              const hit = elementUnderCursor()

              if (!hit) {
                // Click on empty space - clear the selection unless multi-selecting; a selection
                // made from the Objects tree stays
                if (!event.shiftKey && !event.ctrlKey && !event.metaKey && selectionSourceRef.current !== 'tree') {
                  clearSelection()
                }
                return
              }

              const { modelID, id } = hit
              const key = `${modelID}-${id}`
              const multi = event.shiftKey || event.ctrlKey || event.metaKey
              const picked = selectionSourceRef.current === 'viewer' ? selectedElementsRef.current : new Map<string, SelectedElement>()

              if (multi && picked.has(key)) {
                picked.delete(key)
              } else {
                const element = await describe(modelID, id)
                if (!multi) picked.clear()
                picked.set(key, element)
              }

              selectedElementsRef.current = picked
              selectionSourceRef.current = picked.size > 0 ? 'viewer' : null

              if (picked.size > 0) {
                await viewer.IFC.selector.pickIfcItemsByID(modelID, Array.from(picked.values(), element => element.id), false)
              } else {
                viewer.IFC.selector.unpickIfcItems()
              }
              setSelectedElements(Array.from(picked.values()))
            } catch (err) {
              console.error('Error picking element:', err)
            }
          }

          // Double click on an element: show it in the Objects section; on empty space: deselect
          // (whoever made the selection, the tree included)
          const handleDoubleClick = () => {
            const hit = elementUnderCursor()
            if (hit) setReveal(previous => ({ id: hit.id, n: (previous?.n ?? 0) + 1 }))
            else clearSelection()
          }

          // Escape is the only key that deselects (typing elsewhere must not)
          const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') clearSelection()
          }

          const canvas = (containerRef.current?.querySelector('canvas') ?? context?.domElement) as HTMLCanvasElement | null
          if (canvas instanceof HTMLCanvasElement) {
            const handlers: Array<[string, (event: any) => void]> = [
              ['mousedown', handleMouseDown],
              ['click', handleCanvasClick],
              ['dblclick', handleDoubleClick],
              ['mousemove', handleMouseMove],
            ]
            for (const [type, handler] of handlers) {
              canvas.addEventListener(type, handler)
              listeners.push({ elem: canvas, type, handler })
            }
          }

          window.addEventListener('keydown', handleKeyDown as any)
          listeners.push({ elem: window as any, type: 'keydown', handler: handleKeyDown })

        } catch (loadError) {
          console.error('Failed to load IFC:', loadError)
          // A model with no geometry (a new project) makes the loader fail: the editor stays usable
          // on its empty grid instead of showing "loading" forever
          setModelLoadStage(null)
        }

        const handleResize = () => {
          const canvas = (viewer as any).context?.canvas
          if (canvas) {
            canvas.width = containerRef.current?.clientWidth ?? 0
            canvas.height = containerRef.current?.clientHeight ?? 0
          }
        }

        window.addEventListener('resize', handleResize)
        return () => {
          window.removeEventListener('resize', handleResize)
          listeners.forEach(({ elem, type, handler }) => {
            elem.removeEventListener(type, handler)
          })
          listeners.length = 0
        }
      } catch (error) {
        console.error('Error initializing IFC Viewer:', error)
        return () => {
          listeners.forEach(({ elem, type, handler }) => {
            elem.removeEventListener(type, handler)
          })
          listeners.length = 0
        }
      }
    }

    const cleanup = initViewer().then(cleanupFn => cleanupFn)
    return () => {
      cleanup.then(fn => fn?.())
      listeners.forEach(({ elem, type, handler }) => {
        elem.removeEventListener(type, handler)
      })
      listeners.length = 0
    }
  }, [t, ifcBytes])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <header style={{ padding: '16px 24px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
          <UniFCLogo size={40} />
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px', minWidth: 0 }}>
            <EditableTitle
              value={title}
              tooltip={t('editTitle')}
              onCommit={name => setSetup(prev => ({ ...prev, projectName: name }))}
            />
            <p style={{ margin: 0, fontSize: '13px', color: '#6b7280' }}>{t('appSubtitle')}</p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {noChanges && (
            <span role="status" style={{ fontSize: '13px', color: '#6b7280' }}>
              {t('noChanges')}
            </span>
          )}
          {(downloadFailed || downloadPartial) && (
            <span role="alert" style={{ fontSize: '13px', color: '#b45309' }}>
              {t(downloadFailed ? 'downloadError' : 'downloadPartial')}
            </span>
          )}
          <button onClick={downloadIfc} style={buttonStyle}>
            {t('downloadIfc')}
          </button>
          {target && !hugeFile && canUsePickers() && (
            <button data-testid="save-as" onClick={() => void saveIfc('saveAs')} style={buttonStyle}>
              {t('saveAs')}
            </button>
          )}
          <button onClick={goBack} style={buttonStyle}>
            {t('backHome')}
          </button>
        </div>
      </header>

      <ProgressForm stage={modelLoadStage || 'preparing'} isVisible={modelLoadStage !== null} />

      {adjusting && (() => {
        const planRef = planRefs.find(item => item.id === adjusting)
        const file = planRef && planFile(planRef)
        if (!planRef || !file) return null
        const placement = placementOf(planRef)

        return (
          <PlanDialog
            plan={{ file, levelName: planRef.levelName, page: placement.page, scale: placement.scale, offset: placement.offset }}
            // The plan stays on its floor here: only its page, scale and position change
            levels={[{ name: planRef.levelName, elevation: planRef.elevation, height: 3 }]}
            t={t}
            onChange={patch => {
              const { levelName: _floor, ...rest } = patch
              setPlanChanges(current => ({ ...current, [planRef.id]: { ...placementOf(planRef), ...current[planRef.id], ...rest } }))
              setPlanDirty(true)
            }}
            onClose={() => setAdjusting(null)}
          />
        )
      })()}

      <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
        <PropertiesDock
          ifcBytes={ifcBytes}
          values={setup}
          onChange={(id, value) => setSetup(prev => ({ ...prev, [id]: value }))}
          isNewProject={isNewProject}
          catalog={catalog}
          onCatalogToggle={hugeFile ? undefined : id => setCatalog(current => toggleCatalogNode(current, id))}
          onSelectObjects={(ids, label) => void selectObjects(ids, label)}
          reveal={reveal}
          hasSelection={selectedElements.length > 0}
          planView={planView?.id ?? null}
          onPlanView={setPlanView}
        />
        <div ref={containerRef} data-testid="viewer-container" data-plans={plansDrawn} style={{ flex: 1, minWidth: 0, overflow: 'hidden', position: 'relative' }}>
          <div style={{ position: 'absolute', inset: '16px 24px auto', display: 'flex', flexDirection: 'column', gap: '8px', zIndex: 5 }}>
            {linkedName && (
              <div
                role="status"
                data-testid="linked-banner"
                data-state={referenceStatus}
                style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', borderRadius: '8px', background: 'white', border: '1px solid #e5e7eb', color: '#374151', fontSize: '14px', zIndex: 5 }}
              >
                <span>
                  {t('viewer.linked.name')} <strong>{linkedName}</strong>
                  {referenceStatus === 'missing' && ` · ${t('viewer.linked.missing')}`}
                  {referenceStatus === 'loading' && ` · ${t('viewer.linked.loading')}`}
                  {referenceStatus === 'failed' && ` · ${t('viewer.linked.failed')}`}
                </span>
                {(referenceStatus === 'missing' || referenceStatus === 'failed') && (
                  <>
                    <button data-testid="linked-pick" onClick={() => void chooseLinked()} style={buttonStyle}>
                      {pendingLinked ? t('viewer.linked.allow') : t('viewer.linked.pick')}
                    </button>
                    <input
                      ref={referenceInputRef}
                      type="file"
                      accept=".ifc"
                      hidden
                      data-testid="linked-input"
                      onChange={event => {
                        const file = event.target.files?.[0]
                        if (file) setReferenceFile(file)
                        event.target.value = ''
                      }}
                    />
                  </>
                )}
              </div>
            )}
          </div>
          {hugeFile && (
            <p role="status" style={{ position: 'absolute', inset: 'auto 24px 24px', margin: 0, padding: '12px 16px', borderRadius: '8px', background: 'white', border: '1px solid #e5e7eb', color: '#374151', fontSize: '14px', zIndex: 5 }}>
              {bigFailed
                ? t('hugeFileGeometryError')
                : bigProgress
                  ? `${t('hugeFileLoading')} ${bigProgress.done.toLocaleString()} / ${bigProgress.total.toLocaleString()}`
                  : t('hugeFileNoSave')}
            </p>
          )}
        </div>
        {hoveredElement && !selectedElements.length && (
          <div
            style={{
              position: 'fixed',
              right: 20,
              top: 100,
              background: 'rgba(0,0,0,0.9)',
              color: 'white',
              padding: '12px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              pointerEvents: 'none',
              zIndex: 40,
              border: '1px solid rgba(255,165,0,0.5)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
            }}
          >
            <div style={{ fontSize: '11px', color: '#999', marginBottom: '4px' }}>Hover Preview</div>
            <div style={{ fontWeight: 600, color: '#ffaa00' }}>{hoveredElement.type}</div>
            <div style={{ fontSize: '12px', color: '#ccc', marginTop: '2px' }}>{hoveredElement.name}</div>
          </div>
        )}

        {selectedElements.length > 0 && (
          <div
            style={{
              position: 'fixed',
              right: 20,
              top: 100,
              background: 'rgba(0,0,0,0.95)',
              color: 'white',
              padding: '12px 16px',
              borderRadius: '8px',
              fontSize: '12px',
              pointerEvents: 'auto',
              zIndex: 40,
              border: '1px solid rgba(0,136,255,0.5)',
              boxShadow: '0 4px 16px rgba(0,0,0,0.6)',
              maxWidth: '280px',
              maxHeight: '400px',
              overflowY: 'auto',
            }}
          >
            <div style={{ fontSize: '11px', color: '#999', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Selected: {selectedElements.length}</span>
              <button onClick={clearSelection} style={{ background: 'none', border: 'none', color: '#999', cursor: 'pointer', fontSize: '12px', padding: '0' }}>
                Clear
              </button>
            </div>
            {selectedElements.map((el, idx) => (
              <div key={idx} style={{ paddingBottom: '8px', borderBottom: idx < selectedElements.length - 1 ? '1px solid rgba(255,255,255,0.1)' : 'none', marginBottom: '8px' }}>
                <div style={{ fontWeight: 600, color: '#0088ff', fontSize: '12px' }}>{el.type}</div>
                <div style={{ fontSize: '11px', color: '#bbb', marginTop: '2px' }}>{el.name}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
