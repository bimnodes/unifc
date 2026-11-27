import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IfcViewerAPI } from 'web-ifc-viewer'
import { BufferGeometry, Box3, Matrix4, Color as ThreeColor, Float32BufferAttribute, Group, Line, LineBasicMaterial, Plane, Points, PointsMaterial, Raycaster, Vector2, Vector3, type Mesh } from 'three'
import { loadBigGeometry, type BigGeometryHandle } from './bigGeometry/loadBigGeometry'
import { IFCSPACE } from 'web-ifc'
import { useLanguage } from './hooks/useLanguage'
import { fitView, type Vec3 } from './fitCamera'
import { SectionSlider } from './SectionSlider'
import { ViewCube } from './ViewCube'
import { newGuid } from './ifcGuid'
import { condenseForReading, decodeForReading, safeFileName, type SetupValues } from './projectSetup/ifcSetup'
import { composeIfcBytes } from './projectSetup/composeIfc'
import { needsOriginalCopy, originalCopyName, sha256Hex } from './projectSetup/catalogBackup'
import { readCatalogSelection } from './projectSetup/ifcCatalog'
import { readPlanRefs, readProjectId, writePlanIdentity, type PlanPlacement, type PlanRef } from './projectSetup/ifcPlans'
import { PlanDialog } from './newProject/underlay/PlanDialog'
import { askLinked, noteHandle, recallLinked, rememberLinked, type PlanHandle } from './newProject/underlay/planStore'
import { PlanStatusPanel, type PlanEntryView } from './newProject/underlay/PlanStatusPanel'
import { adoptOffered, offerFile, persistLevel, resolveReference, usableFile, type PlanState } from './newProject/underlay/planPersistence'
import { createBackupGate, type GateStatus } from './newProject/underlay/backup/planGuarantee'
import { createIdbSource } from './newProject/underlay/backup/planBackupIdb'
import { browserStorage } from './newProject/underlay/backup/planBackupBrowser'
import './newProject/new-project-journey.css'
import { readUnits } from './projectSetup/ifcUnits'
import { readViews } from './projectSetup/ifcViews'
import { DEFAULT_UNITS, sameUnits, type ProjectUnits } from './projectSetup/units'
import { CATALOG_TREE, catalogLabel, catalogNode, toggleCatalogNode } from './newProject/catalog/hlsk'
import { readLinkedReference } from './newProject/linkedReference'
import { planKey, type ResolvedPlan } from './newProject/underlay/planMesh'
import { MAX_SCALE, MIN_SCALE } from './newProject/underlay/scale'
import { DistanceDialog, PdfBar } from './projectSetup/PdfScaleTools'
import { usePlanMeshes } from './newProject/underlay/usePlanMeshes'
import { nearestVertex, SnapIndex } from './newProject/underlay/snap'
import { getPdfSnapGeometry } from './newProject/underlay/pdfSnapGeometry'
import { isPdf } from './newProject/underlay/planRender'
import { PropertiesDock } from './projectSetup/PropertiesDock'
import type { VersionSource } from './projectSetup/versionSource'
import { levelsOf, type PlanView } from './projectSetup/planSets'
import { readStructure, type StructureNode } from './projectSetup/ifcStructure'
import { addStorey, removeStorey, renameSpatial } from './projectSetup/ifcStructureWrite'
import { lengthUnitToMetre } from './newProject/linkedLevels'
import { DEFAULT_VIEW_SETTINGS, configKey, defaultsFor, effectiveSettings, sameDefaults, sameSettings, settingsFromDefaults, viewRange, type ViewConfig } from './projectSetup/viewSettings'
import { ViewSettingsDialog } from './projectSetup/ViewSettingsDialog'
import { EditableTitle } from './EditableTitle'
import { UniFCLogo } from './UniFCLogo'
import { ProgressForm, type ProgressStage } from './ProgressForm'
import { canUsePickers, pickIfcFile, pickSaveTarget, type IfcFileHandle } from './fileAccess'
import { saveCoordinator, type Operation } from './saveCoordinator'
import { adoptAfterSave, decideAfterWrite, groupsToCompose, makeSrc, originOf, renameAfterSave, samePlans, type Physical, type Src } from './projectSetup/saveSession'
import { readStored } from './safeStorage'

const NO_PLANS: ResolvedPlan[] = []
// How much wider than the room itself a room is cut, in metres: enough for the walls, floor and ceiling around it
const ROOM_WALL = 0.3
// The two handles of the vertical cut stay at least this far apart, in metres
const SLICE_GAP = 0.3
// How far inside a room's floor the vertical cut starts, in metres (5 cm: the floor slab stays out)
const EDGE_INSET = 0.05
// How far below the underside of the ceiling (or the slab above) the top of the cut starts, in metres (5 cm)
const CEILING_INSET = 0.05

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
  // Identifies this editor session for the save coordinator (one per mount: App's `key`)
  sessionId: number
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

// What the editor composes from at the start: the bytes and what they already hold (P1-04f-1b: the ORIGIN baseline)
function freshSrc(bytes: Uint8Array): Src {
  return makeSrc(bytes, { catalog: readCatalogSelection(bytes), units: readUnits(bytes), viewsKey: configKey(readViews(bytes)) })
}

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
export function IFCViewer({ fileName, fileHandle, ifcBytes: sourceBytes, hugeFile, initialSetup, setupBaseline, reference = null, plans = NO_PLANS, isNewProject, sessionId, onBack, onReopen }: IFCViewerProps) {
  // Viewer and DOM references
  const containerRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<IfcViewerAPI | null>(null)
  const spacesHiddenRef = useRef(false)
  // Where each room (IfcSpace) lies, measured before the rooms are taken out of the drawing
  const spaceBoxesRef = useRef<Map<number, Box3>>(new Map())

  // Element selection state
  const hoveredElementRef = useRef<SelectedElement | null>(null)
  const selectedElementsRef = useRef<Map<string, SelectedElement>>(new Map())
  // Who made the current selection: a selection from the Objects tree stays until the user makes another
  const selectionSourceRef = useRef<'tree' | 'viewer' | null>(null)
  // The 3D view of a huge file (selection works through it, not through web-ifc-viewer)
  const bigRef = useRef<BigGeometryHandle | null>(null)

  const { t } = useLanguage()
  // The file as the editor holds it: levels added or removed in Structure change it right away, and saving writes it.
  // The 3D view keeps its own copy (viewBytes), which only changes when something that has geometry is removed.
  // `src` is what the editor composes a save FROM: the bytes, what they already hold (the origin baseline) and the bytes the last written file came from. A confirmed save
  // adopts what it wrote as the new origin (P1-04f-1b), so the next one cannot lose what an earlier one wrote.
  const [src, setSrc] = useState<Src>(() => freshSrc(sourceBytes))
  const ifcBytes = src.bytes
  const [viewBytes, setViewBytes] = useState(sourceBytes)
  const [lastSource, setLastSource] = useState(sourceBytes)
  if (lastSource !== sourceBytes) {
    setLastSource(sourceBytes)
    setSrc(freshSrc(sourceBytes))
    setViewBytes(sourceBytes)
  }
  // Structure edits since the last written file (the bytes differ from the ones that file came from)
  const structureDirty = src.bytes !== src.diskBytes
  // The viewer once it exists (the linked model needs its scene), and the linked model's own state
  const [viewerReady, setViewerReady] = useState<IfcViewerAPI | null>(null)
  const [referenceFile, setReferenceFile] = useState<File | null>(reference)
  // The linked model's geometry once built (its rooms and where it sits), and what its structure says: when a model
  // is linked, Structure shows that one, not the new project's own (which has levels but no rooms)
  const linkedRef = useRef<BigGeometryHandle | null>(null)
  const [linkedReady, setLinkedReady] = useState(0)
  const [linkedBytes, setLinkedBytes] = useState<{ file: File; bytes: Uint8Array } | null>(null)
  const linkedStructure = linkedBytes?.file === referenceFile ? linkedBytes?.bytes ?? null : null
  const structureBytes = linkedStructure ?? ifcBytes
  const structureFromLinked = linkedStructure !== null
  useEffect(() => {
    if (!referenceFile) return
    let alive = true
    const file = referenceFile
    void condenseForReading(file)
      .then(bytes => alive && setLinkedBytes({ file, bytes }))
      .catch(error => console.error('Could not read the linked model structure:', error))
    return () => {
      alive = false
    }
  }, [referenceFile])
  const [referenceResult, setReferenceResult] = useState<{ file: File; viewer: IfcViewerAPI; ok: boolean } | null>(null)
  const referenceInputRef = useRef<HTMLInputElement>(null)
  // The background plans the file remembers: the floor and where each one lies, never the file itself. The
  // files come back by themselves (the ones in hand from the journey, or the ones the browser remembers for this
  // project); the ones it cannot find get a notice to point at them. Scale and position are set here, afterwards.
  const projectId = useMemo(() => (hugeFile ? '' : readProjectId(ifcBytes)), [ifcBytes, hugeFile])
  const planRefs = useMemo(() => (hugeFile ? [] : readPlanRefs(ifcBytes)), [ifcBytes, hugeFile])
  // D-C1: what became of each plan reference (by reference id): shown from verified bytes, used for the session only, missing, damaged, or only OFFERED until the person confirms it. A plan is
  // matched to its reference by Identification and hash, never by file name.
  const [planStates, setPlanStates] = useState<Record<string, PlanState>>({})
  // Placements changed here (by plan id), and whether they still have to be saved
  const [planChanges, setPlanChanges] = useState<Record<string, PlanPlacement>>({})
  // The placements the last written file holds: a placement edited since then (or during the write) is still pending
  const [savedPlans, setSavedPlans] = useState<Record<string, PlanPlacement>>({})
  const planDirty = !samePlans(planChanges, savedPlans)
  const [adjusting, setAdjusting] = useState<string | null>(null)
  const triedPlans = useRef(new Set<string>())
  const planFile = (planRef: PlanRef): File | undefined => usableFile(planStates[planRef.id])
  const placementOf = (planRef: PlanRef): PlanPlacement => planChanges[planRef.id] ?? planRef
  // The view of the Plans section on screen: a floor plan of one level, or 3D (null is plain 3D too)
  const [planView, setPlanView] = useState<PlanView | null>(null)
  // Cut height and scale chosen for each view, and the view whose settings window is open
  // What every set of views starts with, and the views the user changed: a view not changed follows its set
  const fileViews = useMemo(() => readViews(ifcBytes), [ifcBytes])
  const [viewConfig, setViewConfig] = useState<ViewConfig>(fileViews)
  const [savedViewsKey, setSavedViewsKey] = useState(() => configKey(fileViews))
  const viewsChanged = configKey(viewConfig) !== savedViewsKey
  const [configuring, setConfiguring] = useState<PlanView | null>(null)
  // What the Structure section shows in 3D: the whole model, one level (cut between its floor and the next one's, in
  // metres, null for no top) or one room (by express id). `n` tells repeats apart.
  // The vertical cut of the Structure view: the heights it can move in and where the two handles are (metres, world)
  const [slice, setSlice] = useState<{ min: number; max: number; value: [number, number] } | null>(null)
  const [structureScope, setStructureScope] = useState<{ node: string; kind: 'all' | 'level' | 'room'; id: number; range: [number, number | null]; n: number } | null>(null)
  // The cost group whose starting settings for views are being edited (Settings > Views)
  const [configuringGroup, setConfiguringGroup] = useState<string | null>(null)
  const levels = useMemo(() => levelsOf(readStructure(ifcBytes)), [ifcBytes])
  // The levels of the structure on show, in metres, lowest first: a level reaches up to the next one
  const structureLevels = useMemo(() => {
    const unit = lengthUnitToMetre(decodeForReading(structureBytes))
    const found: number[] = []
    const walk = (node: StructureNode) => {
      if (node.type === 'IFCBUILDINGSTOREY' && node.elevation !== null) found.push(node.elevation * unit)
      node.children.forEach(walk)
    }
    readStructure(structureBytes).forEach(walk)
    return { unit, elevations: found.sort((a, b) => a - b) }
  }, [structureBytes])
  // A plan (PDF, DXF) clicked in a floor plan view: its id, the view it was clicked in and, while it is being
  // scaled, the points picked so far (null: not scaling; two points: waiting for the real distance)
  const [pdf, setPdf] = useState<{ id: string; name: string; view: string; points: Vector3[] | null } | null>(null)
  const shownPdf = pdf && pdf.view === planView?.id ? pdf : null
  // The corner or end of a line the cursor is on while the two points of a scale are being picked: where it shows on screen
  // (px, inside the viewer) and where it lies in the scene, so the click takes exactly that point
  const [snap, setSnap] = useState<{ x: number; y: number; kind?: 'vertex' | 'segment' } | null>(null)
  // Why a PDF has no snap (no vector lines, or too many of them): the points are then marked by hand
  const [snapNote, setSnapNote] = useState<'none' | 'tooComplex' | null>(null)
  const snapPoint = useRef<Vector3 | null>(null)
  const lockedViews = useMemo(() => new Set(Object.entries(viewConfig.views).filter(([, value]) => value.locked).map(([id]) => id)), [viewConfig])
  // Memoised: the floor plan frames the building again whenever this changes
  const activeSettings = useMemo(() => (planView ? effectiveSettings(viewConfig, planView.id) : DEFAULT_VIEW_SETTINGS), [viewConfig, planView])
  // Counts the models that finished loading: a floor plan frames the building again once it is there
  const [modelsLoaded, setModelsLoaded] = useState(0)
  // The files under the floors never show in the 3D view: only in the floor plan of their own level
  const allPlans = useMemo(
    () =>
      planView?.kind !== 'plan'
        ? NO_PLANS
        : planRefs.flatMap(planRef => {
            if (planRef.levelName !== planView.level.name || Math.abs(planRef.elevation - planView.level.elevation) > 1e-6) return []
            const file = usableFile(planStates[planRef.id])
            const { page, scale, offset } = planChanges[planRef.id] ?? planRef
            return file ? [{ id: planRef.id, file, page, scale, offset, elevation: planRef.elevation }] : []
          }),
    [planRefs, planStates, planChanges, planView]
  )
  // D-C1: the backup gate of the older plans (a closed gate keeps new plans in the session), checked when the editor opens and again whenever the page is activated after being hidden
  const planGate = useMemo(() => createBackupGate({ source: createIdbSource(), storage: browserStorage() }), [])
  const persistDeps = useMemo(() => ({ projectId, gate: planGate }), [projectId, planGate])
  const [gateStatus, setGateStatus] = useState<GateStatus | null>(null)
  const refreshGate = useCallback(async () => setGateStatus(await planGate.check({ deep: true })), [planGate])
  useEffect(() => {
    if (hugeFile) return
    void refreshGate()
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      planGate.markStale()
      void refreshGate()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [hugeFile, planGate, refreshGate])
  // Each reference is resolved once: the file the journey has in hand for it (matched by Identification), or what the browser stores for its Identification and hash
  useEffect(() => {
    if (!projectId) return
    for (const planRef of planRefs) {
      if (triedPlans.current.has(planRef.id)) continue
      triedPlans.current.add(planRef.id)
      const sessionFile = planRef.identification ? plans.find(plan => plan.identification === planRef.identification)?.file : undefined
      setPlanStates(current => ({ ...current, [planRef.id]: { kind: 'checking' } }))
      void resolveReference(persistDeps, { ...planRef, sharedName: planRefs.some(other => other.id !== planRef.id && other.name === planRef.name) }, sessionFile).then(state => setPlanStates(current => ({ ...current, [planRef.id]: state })))
    }
  }, [planRefs, plans, projectId, persistDeps])
  const choosePlanFile = (id: string, file: File) => {
    const planRef = planRefs.find(item => item.id === id)
    if (!planRef) return
    setPlanStates(current => ({ ...current, [id]: { kind: 'checking' } }))
    void offerFile(persistDeps, planRef, file).then(state => setPlanStates(current => ({ ...current, [id]: state })))
  }
  // The person confirmed an offered file: its bytes are stored FIRST; only then does the file say which bytes it means (an unsaved edit of the IFC, written by the next save)
  // Makes the IFC (in memory) declare the hash (and the Identification, if it had none) of a reference; true only if the declaration is really there afterwards
  const srcRef = useRef(src)
  srcRef.current = src
  const applyIdentityFix = (id: string, fix: { sha256: string; identification?: string }): boolean => {
    const base = srcRef.current.bytes
    const next = writePlanIdentity(base, { [id]: fix })
    if (readPlanRefs(next).find(item => item.id === id)?.sha256 !== fix.sha256) return false
    setSrc(current => ({ ...current, bytes: current.bytes === base ? next : writePlanIdentity(current.bytes, { [id]: fix }) }))
    return true
  }
  const confirmPlanFile = (id: string) => {
    const planRef = planRefs.find(item => item.id === id)
    const state = planStates[id]
    if (!planRef || !state || (state.kind !== 'legacy-candidate' && state.kind !== 'different')) return
    setPlanStates(current => ({ ...current, [id]: { kind: 'checking' } }))
    void adoptOffered(persistDeps, planRef, { kind: state.kind, file: state.file, sha256: state.sha256 }).then(result => {
      // The bytes are stored; the IFC may refer to them only if the edit really took (an IFC written by another tool can have a form the edit does not find): if not, it is SAID and the file
      // stays in the session — never «saved», never a plan that looks fine and is not
      if (result.ok && !applyIdentityFix(id, result.fix)) return setPlanStates(current => ({ ...current, [id]: { kind: 'session', file: state.file, reason: 'ifc-fix-failed' } }))
      setPlanStates(current => ({ ...current, [id]: result.state }))
    })
  }
  // The backup was verified: the gate is looked at again and the plans that waited in the session are stored
  const backupVerified = () => {
    void refreshGate().then(() => {
      for (const planRef of planRefs) {
        const state = planStates[planRef.id]
        if (state?.kind !== 'session' || state.reason !== 'gate-closed') continue
        void resolveReference(persistDeps, planRef, state.file).then(next => setPlanStates(current => ({ ...current, [planRef.id]: next })))
      }
    })
  }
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
  // P1-05c (D-5 b): an old file about to be rewritten in place waits for the answer here. `answeredCopy` is the disk content the person already answered for: asked once, not again.
  const [copyOffer, setCopyOffer] = useState<{ hash: string; name: string; bytes: Uint8Array } | null>(null)
  const answeredCopy = useRef<Uint8Array | null>(null)
  // Progress of the 3D view of a huge file: elements built so far; null when not building
  const [bigProgress, setBigProgress] = useState<{ done: number; total: number } | null>(hugeFile ? { done: 0, total: 0 } : null)
  const [bigFailed, setBigFailed] = useState(false)
  const [downloadPartial, setDownloadPartial] = useState(false)
  const [target, setTarget] = useState<IfcFileHandle | null>(fileHandle)
  const [savedOnce, setSavedOnce] = useState(false)
  // «Saved» is said only when the bytes are verified, are THE hash the reference declares, AND an IFC KNOWN to be on disk declares that hash. What is known to be on disk: the file as it was
  // opened, and after that only what a write the browser confirmed wrote — a download is a copy handed to the browser, and nobody knows whether it was kept or where
  const [diskKnown, setDiskKnown] = useState<{ source: Uint8Array; bytes: Uint8Array } | null>(null)
  const knownOnDisk = diskKnown && diskKnown.source === sourceBytes ? diskKnown.bytes : isNewProject ? null : sourceBytes
  const diskPlanShas = useMemo(() => new Map(knownOnDisk ? readPlanRefs(knownOnDisk).map(item => [item.id, item.sha256]) : []), [knownOnDisk])
  const planEntries: PlanEntryView[] = planRefs.map(planRef => {
    const state = planStates[planRef.id]
    const ifcSaved = state?.kind === 'verified' && planRef.sha256 !== '' && state.sha256 === planRef.sha256 && diskPlanShas.get(planRef.id) === planRef.sha256
    return { id: planRef.id, name: planRef.name, levelName: planRef.levelName, state, level: persistLevel(state, ifcSaved) }
  })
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

  // The project units (Projekteinheiten): what the file holds and what is saved
  const fileUnits = useMemo(() => readUnits(ifcBytes), [ifcBytes])
  const [units, setUnits] = useState<ProjectUnits>(fileUnits)
  const [savedUnits, setSavedUnits] = useState<ProjectUnits>(fileUnits)
  const unitsChanged = !sameUnits(units, savedUnits)

  const catalogChanged = catalog.length !== savedCatalog.length || catalog.some(id => !savedCatalog.includes(id))
  const hasUnsaved =
    catalogChanged ||
    structureDirty ||
    unitsChanged ||
    viewsChanged ||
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

  // The save in flight (its operation in the coordinator), what the screen says about it, and the file a blocked save was aimed at
  const opRef = useRef<Operation | null>(null)
  const [blockedHandle, setBlockedHandle] = useState<IfcFileHandle | null>(null)
  const [saving, setSaving] = useState(false)
  // Goes up with every edit of what a save composes (panel values, catalog, units, views, plan placements, the bytes): the witness of «edited since the snapshot»
  const edition = useRef(0)
  useEffect(() => {
    edition.current += 1
  }, [setup, catalog, units, viewConfig, planChanges, src.bytes])
  const [waitingBarrier, setWaitingBarrier] = useState(false)
  const [saveNotice, setSaveNotice] = useState<string | null>(null)

  // The coordinator knows which session is the current one (P7/P11: an operation of another session, or of another project, changes nothing here)
  useEffect(() => {
    saveCoordinator.activate(sessionId, projectId)
    return () => saveCoordinator.deactivate(sessionId)
  }, [sessionId, projectId])
  useEffect(() => saveCoordinator.subscribe(() => setWaitingBarrier(saveCoordinator.isWaiting(sessionId))), [sessionId])

  // P1-04f-3: what the editor hands over to save VERSIONS of the project in a folder (experimental card; plan §5.1). `compose()` reads the values of the LAST render through a reference (never
  // a stale closure), composes with the same function «Save IFC» uses, and changes nothing here: nothing is adopted, nothing is marked saved, `hasUnsaved` is not touched (D22). The edition goes up
  // with any input of the composition, so a version saved from an earlier edition is told apart from one saved from this edition.
  const composeInputs = { src, setup, catalog, units, viewConfig, planChanges }
  const composeLatest = useRef({ inputs: composeInputs, edition: 0 })
  const lastInputs = composeLatest.current.inputs
  if (lastInputs.src !== src || lastInputs.setup !== setup || lastInputs.catalog !== catalog || lastInputs.units !== units || lastInputs.viewConfig !== viewConfig || lastInputs.planChanges !== planChanges) {
    composeLatest.current = { inputs: composeInputs, edition: composeLatest.current.edition + 1 }
  }
  const versionEdition = composeLatest.current.edition
  const versionSource = useMemo<VersionSource>(
    () => ({
      sessionId: String(sessionId),
      projectId,
      canCompose: !hugeFile && projectId !== '',
      edition: versionEdition,
      sourceSize: () => (hugeFile ? 0 : composeLatest.current.inputs.src.bytes.length),
      compose: () => {
        // A huge file's bytes are only what the panels read: never composed, never a condensed view
        if (hugeFile) return null
        const { inputs, edition } = composeLatest.current
        const originPlans = Object.fromEntries(planRefs.map(ref => [ref.id, { page: ref.page, scale: ref.scale, offset: ref.offset }])) as Record<string, PlanPlacement>
        const { data, native } = composeIfcBytes({
          ifcBytes: inputs.src.bytes,
          values: inputs.setup,
          ...groupsToCompose({ catalog: inputs.catalog, units: inputs.units, viewConfig: inputs.viewConfig, planChanges: inputs.planChanges }, inputs.src.origin, originPlans),
          newGuid,
        })
        return { data, native, edition }
      },
    }),
    [sessionId, projectId, hugeFile, versionEdition, planRefs]
  )

  function downloadBytes(data: Uint8Array, fileName: string) {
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
  }

  // P1-05c: the person answered the offer. With the copy, the original is downloaded first (it is on disk and untouched until the write below); either way the save then goes on.
  function answerCopyOffer(withCopy: boolean) {
    const offer = copyOffer
    if (!offer) return
    if (withCopy) downloadBytes(offer.bytes, offer.name)
    answeredCopy.current = offer.bytes
    setCopyOffer(null)
    void saveIfc('overwrite')
  }

  // The whole save, from the click to the end of what comes after the write (P1-04f-1b §4.1, §4.2, §4.5): the snapshot is taken at the click; every wait (the selector, the
  // destination's barrier) is followed by a check that this operation is still the current one; the physical write and what comes after it are told apart.
  async function saveIfc(mode: 'overwrite' | 'saveAs' | 'download') {
    // One save in flight per session, counted from the click: with the selector open, a second click is ignored (P2)
    const op = saveCoordinator.begin(edition.current)
    if (!op) return
    opRef.current = op
    setSaving(true)
    // A copy downloaded from a blocked save does not clear that block: the file is still not writable from here (the reopen action stays)
    if (mode !== 'download') {
      setBlockedHandle(null)
      setSaveNotice(null)
    }
    // P1: everything this save composes from, read once, now
    const snap = {
      src,
      setup,
      groups: { catalog, units, viewConfig, planChanges },
      originPlans: Object.fromEntries(planRefs.map(ref => [ref.id, { page: ref.page, scale: ref.scale, offset: ref.offset }])) as Record<string, PlanPlacement>,
    }
    try {
      const fileName = `${safeFileName(title)}.ifc`
      let values = setup
      let saved: IfcFileHandle | null = null

      // P1-05c (D-5 b, AC-04): an old file whose catalog is about to be rewritten IN PLACE keeps nothing but this write between it and the new content. Nothing is written until the
      // person answers; «save as» and «download» never touch the original, so they ask nothing. What is offered is the file as it is on disk (`diskBytes`), not as it is edited.
      if (mode === 'overwrite' && answeredCopy.current !== snap.src.diskBytes && needsOriginalCopy(snap.src.diskBytes, groupsToCompose(snap.groups, snap.src.origin, snap.originPlans).catalog !== undefined)) {
        const hash = await sha256Hex(snap.src.diskBytes)
        if (saveCoordinator.isCurrent(op)) setCopyOffer({ hash, name: originalCopyName(fileName, hash, new Date()), bytes: snap.src.diskBytes })
        return
      }

      if (mode === 'saveAs') {
        try {
          saved = await pickSaveTarget(fileName, target ?? undefined)
        } catch (error) {
          // A selector that fails after the session changed must not download the file of a session nobody is in
          if (!saveCoordinator.isCurrent(op)) return
          // The browser refused its save dialog: an ordinary download still saves the file
          console.error('Save dialog failed, downloading instead:', error)
          mode = 'download'
        }
        // The selector may have stayed open while the session changed or the wait was cancelled: an old selector starts no write (P11)
        if (!saveCoordinator.isCurrent(op)) return
        if (mode === 'saveAs' && !saved) return
      }

      if (mode === 'saveAs' && saved) {
        // The new file name becomes the project name, so the reopened file shows it as its title
        const base = saved.name.replace(/[.]ifc$/i, '')
        if (base !== safeFileName(title)) values = { ...setup, projectName: base }
      }

      // The same bytes wherever they are needed: the composition lives in projectSetup/composeIfc.ts (P1-04f-1). Only the groups the ORIGIN does not hold yet are composed.
      const { data, native } = composeIfcBytes({
        ifcBytes: snap.src.bytes,
        values,
        ...groupsToCompose(snap.groups, snap.src.origin, snap.originPlans),
        newGuid,
      })

      let physical: Physical
      let current = true
      let handle: IfcFileHandle | null = null
      if (mode === 'download') {
        downloadBytes(data, fileName)
        // Handed to the browser: whether it reached the disk cannot be known from here
        physical = 'delivered'
      } else {
        // "Save as" opens in the folder of the opened file
        handle = saved ?? target
        if (!handle) return
        const result = await saveCoordinator.write(op, handle, data)
        current = result.current
        physical =
          result.status === 'confirmed'
            ? 'confirmed'
            : result.status === 'unknown'
              ? 'unknown-close'
              : result.status === 'failed'
                ? result.stage === 'create'
                  ? 'failed-create'
                  : 'failed-write'
                : result.status === 'blocked'
                  ? result.reason === 'stale'
                    ? 'blocked-stale'
                    : result.reason === 'uncertain'
                      ? 'blocked-uncertain'
                      : 'blocked-known'
                  : 'cancelled'
        if (result.status === 'failed') console.error('Could not write IFC:', result.error)
      }

      const decision = decideAfterWrite({ physical, current })
      if (!decision.clean) {
        // Nothing is marked saved, nothing is adopted, the unsaved-work warning stays. An obsolete operation says nothing at all (it is only «written»).
        if (current) {
          if (decision.notice === 'saveFailed') setDownloadFailed(true)
          else if (decision.notice) setSaveNotice(decision.notice)
          if (decision.notice?.startsWith('blocked')) setBlockedHandle(handle)
        }
        return
      }

      // Confirmed (or handed over): what was written becomes the baseline of the file and the new origin; whatever was edited after the snapshot stays pending
      if (handle) setTarget(handle)
      setDownloadFailed(false)
      setDownloadPartial(!native)
      setSetup(prev => renameAfterSave(prev, snap.setup, values))
      setSavedSetup(values)
      setSavedCatalog(snap.groups.catalog)
      setSavedUnits(snap.groups.units)
      setSavedViewsKey(configKey(snap.groups.viewConfig))
      setSavedPlans(snap.groups.planChanges)
      setSrc(cur => adoptAfterSave(cur, { bytes: snap.src.bytes, origin: originOf(snap.groups) }, data))
      setSavedOnce(true)
      if (physical === 'confirmed') setDiskKnown({ source: sourceBytes, bytes: data })

      // Saved under another name or place: continue working on that file, not on the old one. A failure here does NOT make the write a write that never happened.
      if (saved && target) {
        try {
          const file = await saved.getFile()
          if (saveCoordinator.isCurrent(op)) onReopen(file, saved)
        } catch (error) {
          console.error('Saved, but the saved file could not be reopened:', error)
          if (saveCoordinator.isCurrent(op)) setSaveNotice(decideAfterWrite({ physical, current, postError: true }).notice)
        }
      }
    } catch (error) {
      console.error('Could not write IFC:', error)
      if (saveCoordinator.isCurrent(op)) setDownloadFailed(true)
    } finally {
      saveCoordinator.end(op)
      if (opRef.current === op) opRef.current = null
      setSaving(false)
    }
  }

  // The file a blocked save was aimed at, read again: this session then holds a fresh base of it (its unsaved edits are lost, so the person is asked first)
  async function reopenBlocked() {
    const handle = blockedHandle
    if (!handle || !window.confirm(t('save.reopenConfirm'))) return
    try {
      onReopen(await handle.getFile(), handle)
    } catch (error) {
      console.error('Could not reopen the file:', error)
    }
  }

  // Structure: a new level, or one removed with its rooms and everything in it. Only the editor's own file changes (a
  // linked model's structure is read-only); the 3D view starts over when what it shows lost elements.
  function addLevel(name: string, elevation: number) {
    const unit = lengthUnitToMetre(decodeForReading(ifcBytes))
    const next = addStorey(ifcBytes, name, elevation / unit)
    if (next === ifcBytes) return
    setSrc(current => ({ ...current, bytes: next }))
  }

  function renameNode(node: StructureNode, name: string) {
    const next = renameSpatial(ifcBytes, node.id, name)
    if (next === ifcBytes) return
    setSrc(current => ({ ...current, bytes: next }))
  }

  function removeLevel(node: StructureNode) {
    const message = t('structure.removeConfirm').replace('{name}', node.name || node.id).replace('{rooms}', String(node.rooms)).replace('{elements}', String(node.elements))
    if (!window.confirm(message)) return
    const next = removeStorey(ifcBytes, node.id)
    if (next === ifcBytes) return
    setSrc(current => ({ ...current, bytes: next }))
    setViewBytes(next)
    setStructureScope(scope => (scope?.node === node.id ? null : scope))
    setPlanView(null)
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
    await frameBox(context, controls, box, marginFactor)
  }

  async function frameBox(context: any, controls: any, box: Box3, marginFactor: number) {
    const camera = context.getCamera()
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

      const panelWidth = Math.max(360, Number.parseFloat(readStored('unifc-panel-width') ?? '') || 360)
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


  // The camera-controls bindings of the free 3D view, kept to give them back when a floor plan closes
  const freeControls = useRef<{ mouse: Record<string, number>; touch: Record<string, number> } | null>(null)

  // Double click on the mouse wheel: zoom to everything, in 2D and in 3D
  const zoomAll = useRef<() => void>(() => {})
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    let last = 0
    const onDown = (event: MouseEvent) => {
      if (event.button !== 1) return
      event.preventDefault()
      if (event.timeStamp - last < 400) {
        last = 0
        zoomAll.current()
      } else last = event.timeStamp
    }
    element.addEventListener('mousedown', onDown, true)
    return () => element.removeEventListener('mousedown', onDown, true)
  }, [])

  // The floor plan of a level, drawn on its floor
  const [planProblem, setPlanProblem] = useState<string | null>(null)
  // Each view starts without the notice: its plans are drawn again and bring their own
  useEffect(() => setPlanProblem(null), [planView])
  const plansDrawn = usePlanMeshes(
    () => (viewerReady as any)?.context?.getScene() ?? null,
    viewerReady,
    allPlans,
    () => {},
    (plan, error) => setPlanProblem(t('viewer.planFailed').replace('{name}', plan.file.name).replace('{reason}', error instanceof Error ? error.message : String(error)))
  )

  // A floor plan looks straight down at its level (orthographic, the building cut just above the floor);
  // any other view is the free 3D one again
  useEffect(() => {
    const context = (viewerReady as any)?.context
    const renderer = context?.getRenderer?.()
    const camera = context?.ifcCamera
    const controls = camera?.cameraControls
    if (!renderer || !camera || !controls) return

    // Free orbit for 3D; a floor plan is 2D, so the left button and one finger pan instead of rotating
    const free = freeControls.current ?? (freeControls.current = { mouse: { ...controls.mouseButtons }, touch: { ...controls.touches } })
    if (planView?.kind !== 'plan') {
      renderer.clippingPlanes = []
      camera.projection = 0
      Object.assign(controls.mouseButtons, free.mouse)
      Object.assign(controls.touches, free.touch)
      zoomAll.current = () => {
        const box = new Box3()
        context.getScene().traverse((object: any) => {
          if (object.isMesh && object.visible) box.expandByObject(object)
        })
        // A cut view (level, room): what is left of the model is what is fitted, the slider's heights included
        const planes = renderer.clippingPlanes
        if (planes?.length === 6 && !box.isEmpty()) {
          box.intersect(new Box3(new Vector3(-planes[0].constant, -planes[2].constant, -planes[4].constant), new Vector3(planes[1].constant, planes[3].constant, planes[5].constant)))
        }
        // The orientation stays as it is (fitToBox turns the camera): only the centre and the distance, or the zoom in
        // orthographic, change
        if (box.isEmpty()) return
        const active = context.getCamera()
        if (active.isOrthographicCamera) {
          const centre = box.getCenter(new Vector3())
          const inverse = active.quaternion.clone().invert()
          const extent = new Box3()
          for (const x of [box.min.x, box.max.x])
            for (const y of [box.min.y, box.max.y])
              for (const z of [box.min.z, box.max.z]) extent.expandByPoint(new Vector3(x - centre.x, y - centre.y, z - centre.z).applyQuaternion(inverse))
          const size = extent.getSize(new Vector3())
          const ortho = camera.orthographicCamera
          const zoom = Math.min((ortho.right - ortho.left) / Math.max(size.x * 1.1, 0.5), (ortho.top - ortho.bottom) / Math.max(size.y * 1.1, 0.5))
          const target = controls.getTarget(new Vector3()) as Vector3
          const position = controls.getPosition(new Vector3()) as Vector3
          const offset = position.clone().sub(target)
          void controls.setLookAt(centre.x + offset.x, centre.y + offset.y, centre.z + offset.z, centre.x, centre.y, centre.z, true)
          void controls.zoomTo(zoom, true)
        } else void frameBox(context, controls, box, 0.4)
      }
      return
    }
    controls.mouseButtons.left = 2 // TRUCK
    controls.mouseButtons.right = 2
    controls.touches.one = 64 // TOUCH_TRUCK
    controls.touches.two = 512 // TOUCH_ZOOM
    controls.touches.three = 0

    const range = viewRange(activeSettings, planView.level, levels)
    const floor = range.base.elevation
    renderer.clippingPlanes = [new Plane(new Vector3(0, -1, 0), range.top), new Plane(new Vector3(0, 1, 0), -range.bottom)]

    // Everything that is on screen, the drawn plans (PDF, DXF) included
    const visibleBox = () => {
      const box = new Box3()
      context.getScene().traverse((object: any) => {
        if (object.isMesh && object.visible) box.expandByObject(object)
      })
      return box
    }
    const height = containerRef.current?.clientHeight ?? 0
    // The size of the orthographic frustum at zoom 1 comes from the perspective view it was switched from, so it is read
    const frustum = () => {
      const ortho = camera.orthographicCamera
      return { width: ortho.right - ortho.left, height: ortho.top - ortho.bottom }
    }
    const fitZoom = (size: Vector3) => {
      const { width: frustumWidth, height: frustumHeight } = frustum()
      return Math.min(frustumHeight / Math.max(size.z * 1.1, 1), frustumWidth / Math.max(size.x * 1.1, 1))
    }
    const frame = (scaled: boolean) => {
      const box = visibleBox()
      const size = box.isEmpty() ? new Vector3(20, 0, 20) : box.getSize(new Vector3())
      const center = box.isEmpty() ? new Vector3(0, floor, 0) : box.getCenter(new Vector3())
      camera.projection = 1
      // Straight above, far enough over the building but inside the camera's depth range, whatever the size of the plans
      void controls.setLookAt(center.x, floor + 100, center.z + 0.001, center.x, floor, center.z, false)
      // 1:N on a 96 dpi screen: pixels per metre times the metres the frustum shows per pixel of the canvas
      const zoom = scaled && activeSettings.scale && height > 0 ? ((1000 / activeSettings.scale) * (96 / 25.4) * frustum().height) / height : fitZoom(size)
      void controls.zoomTo(zoom, false)
    }
    frame(true)
    zoomAll.current = () => frame(false)
  }, [planView, viewerReady, modelsLoaded, activeSettings, plansDrawn])

  // The Structure section picked a node: the viewer goes 3D and the model is cut to it. A level keeps everything from its
  // floor to the next level's; a room keeps what lies in its box (a little wider, so the walls around it show), every
  // element cut at that box; the building shows whole. The camera goes over what is left.
  useEffect(() => {
    if (!structureScope || planView !== null) return
    const context = (viewerReady as any)?.context
    const renderer = context?.getRenderer?.()
    const controls = context?.ifcCamera?.cameraControls
    if (!context || !renderer || !controls) return

    clearSelection()
    renderer.clippingPlanes = []
    // The model where it lies; a floor's elevation is in the model's own units and own coordinates
    const whole = new Box3()
    context.getScene().traverse((object: any) => {
      if (object.isMesh && object.visible) whole.expandByObject(object)
    })
    const linked = structureFromLinked ? linkedRef.current : null
    const big = linked ?? bigRef.current
    const offsetY = big?.offset.y ?? 0

    let cut: Box3 | null = null
    if (structureScope.kind === 'level' && !whole.isEmpty()) {
      const [bottom, top] = structureScope.range
      cut = new Box3(new Vector3(whole.min.x, bottom + offsetY, whole.min.z), new Vector3(whole.max.x, top === null ? whole.max.y : top + offsetY, whole.max.z))
    } else if (structureScope.kind === 'room') {
      const room = big ? big.spaces.get(structureScope.id) : spaceBoxesRef.current.get(structureScope.id)
      if (room) {
        cut = room.clone().expandByScalar(ROOM_WALL)
        // Never beyond the level the room is in: from its floor level up to the next level, where a room's own box may reach higher
        const middle = (room.min.y + room.max.y) / 2 - offsetY
        const elevations = structureLevels.elevations
        const own = elevations.filter(elevation => elevation <= middle).pop()
        if (own !== undefined) {
          const above = elevations.find(elevation => elevation > own + 1e-6)
          cut.min.y = Math.max(cut.min.y, own + offsetY)
          if (above !== undefined) cut.max.y = Math.min(cut.max.y, above + offsetY)
        }
      }
    }

    if (!cut || cut.isEmpty()) {
      setSlice(null)
      zoomAll.current()
      return
    }

    // Where the cut starts: a room's own box runs from the top of its floor to the underside of its ceiling, so the cut
    // goes 5 cm inside those (the floor slab / Geschossdecke / foundation below and the ceiling or slab above stay out);
    // a level takes the rooms that lie in it. Without rooms, the cut keeps the whole range.
    const rooms = big ? big.spaces : spaceBoxesRef.current
    let low = cut.min.y
    let high = cut.max.y
    if (structureScope.kind === 'room') {
      const room = rooms.get(structureScope.id)
      if (room) {
        // The ceiling (a ceiling, or the slab of the room above, or the roof) is found by shooting rays up from inside the
        // room: the lowest thing they meet is its underside, and the cut goes CEILING_INSET below it
        const meshes: any[] = []
        context.getScene().traverse((object: any) => object.isMesh && object.visible && meshes.push(object))
        const caster = new Raycaster()
        const up = new Vector3(0, 1, 0)
        const startY = room.min.y + Math.min(1, (room.max.y - room.min.y) / 2)
        const centre = room.getCenter(new Vector3())
        const dx = (room.max.x - room.min.x) / 4
        const dz = (room.max.z - room.min.z) / 4
        let ceiling = Infinity
        for (const [ox, oz] of [[0, 0], [dx, 0], [-dx, 0], [0, dz], [0, -dz]]) {
          caster.set(new Vector3(centre.x + ox, startY, centre.z + oz), up)
          const hit = caster.intersectObjects(meshes, false).find(h => h.point.y > startY + 0.05)
          if (hit) ceiling = Math.min(ceiling, hit.point.y)
        }
        low = room.min.y + EDGE_INSET
        high = (Number.isFinite(ceiling) ? ceiling : room.max.y) - CEILING_INSET
      }
    } else if (cut.max.y > cut.min.y) {
      let floor = Infinity
      let ceiling = -Infinity
      for (const room of rooms.values()) {
        const middle = (room.min.y + room.max.y) / 2
        if (middle < cut.min.y || middle > cut.max.y) continue
        floor = Math.min(floor, room.min.y)
        ceiling = Math.max(ceiling, Math.min(room.max.y, cut.max.y))
      }
      if (floor < ceiling) [low, high] = [floor + EDGE_INSET, ceiling - CEILING_INSET]
    }
    low = Math.max(low, cut.min.y)
    high = Math.min(Math.max(high, low + SLICE_GAP), cut.max.y)
    renderer.clippingPlanes = [
      new Plane(new Vector3(1, 0, 0), -cut.min.x),
      new Plane(new Vector3(-1, 0, 0), cut.max.x),
      new Plane(new Vector3(0, 1, 0), -low),
      new Plane(new Vector3(0, -1, 0), high),
      new Plane(new Vector3(0, 0, 1), -cut.min.z),
      new Plane(new Vector3(0, 0, -1), cut.max.z),
    ]
    setSlice({ min: cut.min.y, max: cut.max.y, value: [low, high] })
    const framed = cut.clone()
    framed.min.y = low
    framed.max.y = high
    void frameBox(context, controls, framed, 0.2)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureScope, viewerReady, modelsLoaded, linkedReady])

  // The slider shortens the cut box vertically: the two horizontal planes follow its handles
  useEffect(() => {
    const renderer = (viewerReady as any)?.context?.getRenderer?.()
    if (!slice || !structureScope || planView !== null || !renderer || renderer.clippingPlanes.length !== 6) return
    const [low, high] = slice.value
    renderer.clippingPlanes[2].constant = -low
    renderer.clippingPlanes[3].constant = high
  }, [slice, structureScope, planView, viewerReady])
  useEffect(() => {
    if (!structureScope || planView !== null) setSlice(null)
  }, [structureScope, planView])

  // Click on a plan (PDF, DXF) in a floor plan view: it is picked; with "scale with two points" the next two clicks
  // mark the points, whatever lies under them, and the real distance between them sets the scale of the plan
  useEffect(() => {
    const context = (viewerReady as any)?.context
    const element = containerRef.current
    if (!context || !element || !shownPdf || planView?.kind !== 'plan') return

    const scene = context.getScene()
    const planMeshes = () => {
      const found: Mesh[] = []
      scene.traverse((object: any) => object.name === 'unifc-plan' && found.push(object))
      return found
    }
    const own = allPlans.find(plan => plan.id === shownPdf.id)
    const ownKey = own ? planKey(own) : null
    // The picked plan is tinted
    for (const mesh of planMeshes()) (mesh.material as any).color.set(mesh.userData.key === ownKey ? 0xfff3c4 : 0xffffff)

    return () => {
      for (const mesh of planMeshes()) (mesh.material as any).color.set(0xffffff)
    }
  }, [viewerReady, shownPdf, allPlans, planView, plansDrawn])

  useEffect(() => {
    const context = (viewerReady as any)?.context
    const element = containerRef.current
    if (!context || !element || planView?.kind !== 'plan') return

    const view = planView.id
    let down: { x: number; y: number } | null = null
    const onDown = (event: MouseEvent) => (down = { x: event.clientX, y: event.clientY })

    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4)) return
      const canvas = context.getRenderer().domElement as HTMLCanvasElement
      const rect = canvas.getBoundingClientRect()
      // Only clicks on the drawing itself, not on the windows laid over it
      if (event.target !== canvas) return
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return

      const ray = new Raycaster()
      ray.setFromCamera(new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1), context.getCamera())

      // Marking the points: the click is for the measure, not for the model under it
      if (shownPdf?.points && shownPdf.points.length < 2) {
        event.stopPropagation()
        const elevation = planRefs.find(planRef => planRef.id === shownPdf.id)?.elevation ?? planView.level.elevation
        const at = snapPoint.current?.clone() ?? ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -(elevation + 0.03)), new Vector3())
        if (at) setPdf({ ...shownPdf, points: [...shownPdf.points, at] })
        snapPoint.current = null
        setSnap(null)
        return
      }
      if (shownPdf?.points) return

      const meshes: Mesh[] = []
      context.getScene().traverse((object: any) => object.name === 'unifc-plan' && meshes.push(object))
      const hit = ray.intersectObjects(meshes, false)[0]
      const plan = hit ? allPlans.find(item => planKey(item) === hit.object.userData.key) : undefined
      setPdf(plan?.id ? { id: plan.id, name: plan.file.name, view, points: null } : null)
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setPdf(current => (current?.points ? { ...current, points: null } : null))
    }

    element.addEventListener('mousedown', onDown, true)
    element.addEventListener('click', onClick, true)
    window.addEventListener('keydown', onKey)
    return () => {
      element.removeEventListener('mousedown', onDown, true)
      element.removeEventListener('click', onClick, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [viewerReady, planView, shownPdf, allPlans, planRefs])

  // Like the object snap of a CAD program: while the two points are picked, a small square shows on the corner or end of
  // a line of the plan (a DXF or DWG) that is near the cursor, and the click takes that exact point
  useEffect(() => {
    const context = (viewerReady as any)?.context
    const element = containerRef.current
    snapPoint.current = null
    if (!context || !element || !shownPdf?.points || shownPdf.points.length >= 2 || planView?.kind !== 'plan') return

    const plan = allPlans.find(item => item.id === shownPdf.id)
    const key = plan ? planKey(plan) : null
    let mesh: Mesh | undefined
    context.getScene().traverse((object: any) => {
      if (object.name === 'unifc-plan' && object.userData.key === key) mesh = object
    })
    const lines = mesh?.children.find(child => child.name === 'unifc-plan-lines') as { geometry: BufferGeometry; matrixWorld: Matrix4 } | undefined
    if (!mesh || !lines) return
    mesh.updateMatrixWorld(true)

    // The vertices in the scene, once
    const local = lines.geometry.getAttribute('position')
    const world = new Float32Array(local.count * 3)
    const point = new Vector3()
    for (let i = 0; i < local.count; i++) {
      point.fromBufferAttribute(local, i).applyMatrix4(lines.matrixWorld)
      world.set([point.x, point.y, point.z], i * 3)
    }

    const REACH = 14
    let frame = 0
    const onMove = (event: MouseEvent) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const canvas = context.getRenderer().domElement as HTMLCanvasElement
        const rect = canvas.getBoundingClientRect()
        const box = element.getBoundingClientRect()
        const camera = context.getCamera()
        camera.updateMatrixWorld()
        const probe = new Vector3()
        const found = nearestVertex(
          world,
          (x, y, z) => {
            probe.set(x, y, z).project(camera)
            if (probe.z > 1) return null
            return { x: rect.left + (probe.x * 0.5 + 0.5) * rect.width, y: rect.top + (-probe.y * 0.5 + 0.5) * rect.height }
          },
          { x: event.clientX, y: event.clientY },
          REACH
        )
        if (!found) {
          snapPoint.current = null
          setSnap(null)
        } else {
          snapPoint.current = new Vector3(world[found.index * 3], world[found.index * 3 + 1], world[found.index * 3 + 2])
          setSnap({ x: found.x - box.left, y: found.y - box.top })
        }
      })
    }
    // The view moved under a still cursor: the square would be out of place
    const clear = () => {
      cancelAnimationFrame(frame)
      snapPoint.current = null
      setSnap(null)
    }

    element.addEventListener('mousemove', onMove)
    element.addEventListener('wheel', clear, { passive: true })
    element.addEventListener('mouseleave', clear)
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener('mousemove', onMove)
      element.removeEventListener('wheel', clear)
      element.removeEventListener('mouseleave', clear)
      snapPoint.current = null
      setSnap(null)
    }
  }, [viewerReady, planView, shownPdf, allPlans])

  // The same for a PDF: its lines are not drawn as vectors (the picture stays as it is), so they are read from the page when the
  // measure starts. Corners and ends first (14 px); with none near, the point of a line under the cursor (8 px).
  useEffect(() => {
    const context = (viewerReady as any)?.context
    const element = containerRef.current
    if (!context || !element || !shownPdf?.points || shownPdf.points.length >= 2 || planView?.kind !== 'plan') return

    const plan = allPlans.find(item => item.id === shownPdf.id)
    if (!plan || !isPdf(plan.file.name)) return
    const key = planKey(plan)
    let mesh: Mesh | undefined
    context.getScene().traverse((object: any) => {
      if (object.name === 'unifc-plan' && object.userData.key === key) mesh = object
    })
    if (!mesh || mesh.children.some(child => child.name === 'unifc-plan-lines')) return
    const sheet = mesh
    const { width, height } = sheet.userData as { width: number; height: number }

    // Everything async or per-frame checks this: a change of plan, page or mode ends it
    let alive = true
    let frame = 0
    let index: SnapIndex | null = null
    snapPoint.current = null
    setSnapNote(null)
    // Where the pointer last was: the lines may arrive after it has already stopped over one
    let pointer: { x: number; y: number } | null = null
    const probe = new Vector3()
    const search = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!alive || !index || !pointer) return
        const canvas = context.getRenderer().domElement as HTMLCanvasElement
        const rect = canvas.getBoundingClientRect()
        const box = element.getBoundingClientRect()
        const camera = context.getCamera()
        camera.updateMatrixWorld()
        sheet.updateMatrixWorld(true)

        // PDF units to the scene: the plane is centred, the page's lower-left corner is its own
        const toWorld = (x: number, y: number) => probe.set(x - width / 2, y - height / 2, 0).applyMatrix4(sheet.matrixWorld)
        const viewKey = [camera.matrixWorldInverse.elements, camera.projectionMatrix.elements, sheet.matrixWorld.elements, [rect.left, rect.top, rect.width, rect.height]].flat().join(',')
        index.prepare((x, y) => {
          toWorld(x, y).project(camera)
          if (probe.z > 1) return null
          return { x: rect.left + (probe.x * 0.5 + 0.5) * rect.width, y: rect.top + (-probe.y * 0.5 + 0.5) * rect.height }
        }, viewKey)

        const found = index.find(pointer)
        if (!found) {
          snapPoint.current = null
          setSnap(null)
        } else {
          snapPoint.current = toWorld(found.x, found.y).clone()
          setSnap({ x: found.screen.x - box.left, y: found.screen.y - box.top, kind: found.kind })
        }
      })
    }
    const onMove = (event: MouseEvent) => {
      pointer = { x: event.clientX, y: event.clientY }
      search()
    }
    getPdfSnapGeometry(plan.file, plan.page)
      .then(result => {
        if (!alive) return
        if (result.status === 'ready') {
          index = new SnapIndex(result.segments, result.vertices)
          search()
        } else setSnapNote(result.status)
      })
      .catch(error => console.error('Could not read the lines of the PDF:', error))
    const clear = () => {
      cancelAnimationFrame(frame)
      pointer = null
      snapPoint.current = null
      setSnap(null)
    }

    element.addEventListener('mousemove', onMove)
    element.addEventListener('wheel', clear, { passive: true })
    element.addEventListener('mouseleave', clear)
    return () => {
      alive = false
      cancelAnimationFrame(frame)
      element.removeEventListener('mousemove', onMove)
      element.removeEventListener('wheel', clear)
      element.removeEventListener('mouseleave', clear)
      snapPoint.current = null
      setSnap(null)
      setSnapNote(null)
    }
  }, [viewerReady, planView, shownPdf, allPlans])

  // The two points, and the line between them, drawn over the plan
  useEffect(() => {
    const scene = (viewerReady as any)?.context?.getScene()
    const points = shownPdf?.points
    if (!scene || !points || points.length === 0) return

    const group = new Group()
    group.name = 'unifc-measure'
    const lift = (point: Vector3) => [point.x, point.y + 0.02, point.z]
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(points.flatMap(lift), 3))
    const dots = new Points(geometry, new PointsMaterial({ color: 0xea580c, size: 12, sizeAttenuation: false, depthTest: false, transparent: true }))
    dots.renderOrder = 999
    group.add(dots)
    if (points.length === 2) {
      const line = new Line(geometry, new LineBasicMaterial({ color: 0xea580c, depthTest: false, transparent: true }))
      line.renderOrder = 998
      group.add(line)
    }
    scene.add(group)

    return () => {
      scene.remove(group)
      geometry.dispose()
    }
  }, [viewerReady, shownPdf?.points])

  // The real distance is known: the plan takes the new scale, growing or shrinking around the first point, so that
  // point stays where it is. It is the placement of the plan itself, so every view that shows it follows.
  const scalePdf = (realMetres: number): boolean => {
    const points = shownPdf?.points
    const planRef = planRefs.find(item => item.id === shownPdf?.id)
    if (!shownPdf || !points || points.length < 2 || !planRef) return false

    const [a, b] = points
    const measured = Math.hypot(b.x - a.x, b.z - a.z)
    if (!(measured > 0)) return false

    const current = { ...placementOf(planRef), ...planChanges[planRef.id] }
    const factor = realMetres / measured
    const scale = current.scale * factor
    if (!(scale >= MIN_SCALE && scale <= MAX_SCALE)) return false

    // Floor coordinates: x east, y north (the scene's -z)
    const offset = { x: a.x - (a.x - current.offset.x) * factor, y: -a.z - (-a.z - current.offset.y) * factor }
    setPlanChanges(changes => ({ ...changes, [planRef.id]: { ...current, scale, offset } }))
    setPdf({ ...shownPdf, points: null })
    return true
  }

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

    linkedRef.current = handle
    handle.done
      .then(() => {
        if (!alive) return
        setReferenceResult({ file, viewer: viewerReady, ok: true })
        setLinkedReady(count => count + 1)
      })
      .catch(error => {
        console.error('Could not draw the linked model:', error)
        handle.cancel()
        if (alive) setReferenceResult({ file, viewer: viewerReady, ok: false })
      })

    return () => {
      alive = false
      if (linkedRef.current === handle) linkedRef.current = null
      handle.cancel()
    }
  }, [viewerReady, referenceFile])

  useEffect(() => {
    if (!containerRef.current) return

    spacesHiddenRef.current = false
    spaceBoxesRef.current = new Map()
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
          const whole = viewBytes.byteOffset === 0 && viewBytes.byteLength === viewBytes.buffer.byteLength
          const model = await (viewer as any).IFC.loader.parse(whole ? viewBytes.buffer : viewBytes.slice().buffer)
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
                    child.updateWorldMatrix(true, false)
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
                          let box = spaceBoxesRef.current.get(expressId)
                          if (!box) spaceBoxesRef.current.set(expressId, (box = new Box3()))
                          for (let corner = 0; corner < 3; corner++) box.expandByPoint(new Vector3().fromBufferAttribute(geometry.attributes.position, indices[i + corner]).applyMatrix4(child.matrixWorld))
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
  }, [t, viewBytes])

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
          {saving && (
            <span role="status" data-testid="save-status" style={{ fontSize: '13px', color: '#6b7280' }}>
              {t(waitingBarrier ? 'save.waitingOther' : 'save.inProgress')}
            </span>
          )}
          {saving && waitingBarrier && (
            <button data-testid="save-cancel-wait" onClick={() => opRef.current && saveCoordinator.cancel(opRef.current)} style={buttonStyle}>
              {t('save.cancelWait')}
            </button>
          )}
          {copyOffer && (
            <span role="alert" data-testid="copy-offer" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#b45309' }}>
              <span>
                {t('save.copyOffer')} <code data-testid="copy-offer-hash">SHA-256 {copyOffer.hash}</code>
              </span>
              <button data-testid="copy-offer-yes" onClick={() => answerCopyOffer(true)} style={buttonStyle}>
                {t('save.copyOfferYes')}
              </button>
              <button data-testid="copy-offer-no" onClick={() => answerCopyOffer(false)} style={buttonStyle}>
                {t('save.copyOfferNo')}
              </button>
              <button data-testid="copy-offer-cancel" onClick={() => setCopyOffer(null)} style={buttonStyle}>
                {t('save.copyOfferCancel')}
              </button>
            </span>
          )}
          {saveNotice && (
            <span role="alert" data-testid="save-notice" data-notice={saveNotice} style={{ fontSize: '13px', color: '#b45309' }}>
              {t(`save.notice.${saveNotice}`)}
            </span>
          )}
          {saveNotice?.startsWith('blocked') && (
            <>
              <button data-testid="save-download-copy" onClick={() => void saveIfc('download')} style={buttonStyle}>
                {t('save.downloadCopy')}
              </button>
              {blockedHandle && (
                <button data-testid="save-reopen" onClick={() => void reopenBlocked()} style={buttonStyle}>
                  {t('save.reopenSaved')}
                </button>
              )}
            </>
          )}
          <button onClick={downloadIfc} disabled={saving} style={buttonStyle}>
            {t('downloadIfc')}
          </button>
          {target && !hugeFile && canUsePickers() && (
            <button data-testid="save-as" disabled={saving} onClick={() => void saveIfc('saveAs')} style={buttonStyle}>
              {t('saveAs')}
            </button>
          )}
          <button onClick={goBack} style={buttonStyle}>
            {t('backHome')}
          </button>
        </div>
      </header>

      <span hidden data-testid="plan-states" data-states={planEntries.map(entry => `${entry.state?.kind ?? 'none'}:${entry.level ?? ''}:${entry.state && 'sha256' in entry.state ? entry.state.sha256.slice(0, 8) : ''}`).join(',')} />
      <PlanStatusPanel entries={planEntries} gate={gateStatus} t={t} onChoose={choosePlanFile} onConfirm={confirmPlanFile} onBackupVerified={backupVerified} />

      <ProgressForm stage={modelLoadStage || 'preparing'} isVisible={modelLoadStage !== null} />

      {adjusting && (() => {
        const planRef = planRefs.find(item => item.id === adjusting)
        const file = planRef && planFile(planRef)
        if (!planRef || !file) return null
        const placement = placementOf(planRef)

        return (
          <PlanDialog
            plan={{ id: planRef.identification, file, levelName: planRef.levelName, page: placement.page, scale: placement.scale, offset: placement.offset, sha256: planRef.sha256 || null, hashed: true }}
            // The plan stays on its floor here: only its page, scale and position change
            levels={[{ name: planRef.levelName, elevation: planRef.elevation, height: 3 }]}
            t={t}
            onChange={patch => {
              const { levelName: _floor, ...rest } = patch
              setPlanChanges(current => ({ ...current, [planRef.id]: { ...placementOf(planRef), ...current[planRef.id], ...rest } }))
            }}
            onClose={() => setAdjusting(null)}
          />
        )
      })()}

      <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
        <PropertiesDock
          ifcBytes={ifcBytes}
          versionSource={versionSource}
          values={setup}
          onChange={(id, value) => setSetup(prev => ({ ...prev, [id]: value }))}
          isNewProject={isNewProject}
          catalog={catalog}
          onCatalogToggle={hugeFile ? undefined : id => setCatalog(current => toggleCatalogNode(current, id))}
          onSelectObjects={(ids, label) => void selectObjects(ids, label)}
          reveal={reveal}
          hasSelection={selectedElements.length > 0}
          planView={planView?.id ?? null}
          onPlanView={view => {
            setPlanView(view)
            setStructureScope(null)
          }}
          onConfigureView={setConfiguring}
          structureBytes={structureBytes}
          structureView={structureScope?.node ?? null}
          onStructureView={node => {
            setPlanView(null)
            const bottom = (node.elevation ?? 0) * structureLevels.unit
            const above = structureLevels.elevations.find(elevation => elevation > bottom + 1e-6)
            setStructureScope(previous => ({
              node: node.id,
              kind: node.type === 'IFCBUILDINGSTOREY' && node.elevation !== null ? 'level' : node.type === 'IFCSPACE' ? 'room' : 'all',
              id: Number(node.id),
              range: [bottom, above ?? null],
              n: (previous?.n ?? 0) + 1,
            }))
          }}
          onAddLevel={hugeFile || structureFromLinked ? undefined : addLevel}
          onRemoveLevel={hugeFile || structureFromLinked ? undefined : removeLevel}
          onRenameNode={hugeFile || structureFromLinked ? undefined : renameNode}
          lockedViews={lockedViews}
          units={units}
          onUnitChange={hugeFile ? undefined : (kind, id) => setUnits(current => ({ ...current, [kind]: id }))}
          onUnitsReset={hugeFile ? undefined : () => setUnits(DEFAULT_UNITS)}
          viewDefaults={viewConfig.defaults}
          onConfigureDefaults={hugeFile ? undefined : setConfiguringGroup}
        />
        <div ref={containerRef} data-testid="viewer-container" data-plans={plansDrawn} style={{ flex: 1, minWidth: 0, overflow: 'hidden', position: 'relative' }}>
          {planView?.kind !== 'plan' && (
            <div style={{ position: 'absolute', right: 34, top: 34, bottom: 34, zIndex: 5, pointerEvents: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
              <div style={{ pointerEvents: 'auto', padding: 12 }}>
                <ViewCube context={(viewerReady as any)?.context} />
              </div>
              {slice && structureScope && structureScope.kind !== 'all' && (
                <SectionSlider
                  min={slice.min}
                  max={slice.max}
                  value={slice.value}
                  gap={SLICE_GAP}
                  label="Vertical cut"
                  onChange={value => setSlice(current => current && { ...current, value })}
                />
              )}
            </div>
          )}
          {planProblem && planView?.kind === 'plan' && (
            <p className="viewer-plan-problem" role="alert" data-testid="plan-problem">
              {planProblem}
            </p>
          )}
          {snap && <div className="viewer-snap" data-testid="snap-marker" data-kind={snap.kind} style={{ left: snap.x, top: snap.y }} />}
          {snapNote && shownPdf?.points && (
            <p className="viewer-snap-note" role="status" data-testid="snap-note">
              {t(snapNote === 'none' ? 'plans.pdf.noSnap' : 'plans.pdf.snapTooBig')}
            </p>
          )}
          {planView?.kind === 'plan' && (
            <button className="viewer-zoom-all" data-testid="zoom-all" title={t('viewer.zoomAll')} onClick={() => zoomAll.current()}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
              </svg>
              {t('viewer.zoomAll')}
            </button>
          )}
          {shownPdf && (
            <PdfBar
              name={shownPdf.name}
              point={!shownPdf.points ? 0 : shownPdf.points.length === 0 ? 1 : 2}
              onStart={() => setPdf({ ...shownPdf, points: [] })}
              onCancel={() => setPdf(shownPdf.points ? { ...shownPdf, points: null } : null)}
            />
          )}
          {shownPdf?.points?.length === 2 && (
            <DistanceDialog
              measured={Math.hypot(shownPdf.points[1].x - shownPdf.points[0].x, shownPdf.points[1].z - shownPdf.points[0].z)}
              units={units}
              onApply={scalePdf}
              onCancel={() => setPdf({ ...shownPdf, points: null })}
            />
          )}
          {configuringGroup && (
            <ViewSettingsDialog
              key={`group-${configuringGroup}`}
              defaultsMode
              title={catalogLabel(catalogNode(configuringGroup) ?? CATALOG_TREE)}
              is2D
              own={null}
              levels={[]}
              units={units}
              value={settingsFromDefaults(defaultsFor(viewConfig.defaults, configuringGroup))}
              onReset={configuringGroup in viewConfig.defaults ? () => {
                setViewConfig(config => {
                  const { [configuringGroup]: _dropped, ...rest } = config.defaults
                  return { ...config, defaults: rest }
                })
                setConfiguringGroup(null)
              } : undefined}
              onApply={value => {
                // Only a real change gives the group defaults of its own; until then it takes its parent's
                const { cut, bottomOffset, topOffset, scale } = value
                const next = { cut, bottomOffset, topOffset, scale }
                if (configuringGroup in viewConfig.defaults || !sameDefaults(next, defaultsFor(viewConfig.defaults, configuringGroup)))
                  setViewConfig(config => ({ ...config, defaults: { ...config.defaults, [configuringGroup]: next } }))
                setConfiguringGroup(null)
              }}
            />
          )}
          {configuring && (
            <ViewSettingsDialog
              key={configuring.id}
              title={configuring.kind === '3d' ? t('plans.view3d') : `${t('plans.viewPlan')} ${configuring.level.name}`}
              is2D={configuring.kind === 'plan'}
              own={configuring.kind === 'plan' ? configuring.level : null}
              levels={levels}
              units={units}
              value={effectiveSettings(viewConfig, configuring.id)}
              onApply={value => {
                // Only a real change marks the view as the user's own; until then it follows the settings of its set
                const current = effectiveSettings(viewConfig, configuring.id)
                if (viewConfig.views[configuring.id] || !sameSettings(value, current)) setViewConfig(config => ({ ...config, views: { ...config.views, [configuring.id]: value } }))
                setConfiguring(null)
              }}
            />
          )}
          <div style={{ position: 'absolute', inset: '16px 24px auto', display: 'flex', flexDirection: 'column', gap: '8px', zIndex: 5 }}>
            {linkedName && referenceStatus !== 'ready' && (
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
