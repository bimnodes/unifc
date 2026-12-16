import { lazy, Suspense, useRef, useState } from 'react'
import { HomeScreen } from './HomeScreen'
import { LoadError, LoadErrorBoundary } from './LoadError'
import { LoadingScreen } from './LoadingScreen'
import { ProgressForm, type ProgressStage } from './ProgressForm'
import { readProjectValues } from './projectSetup/ifcNative'
import type { IfcFileHandle } from './fileAccess'
import type { AnlState } from './anlagen/model'
import type { Inspection } from './anlagen/protection'
import { useLanguage } from './hooks/useLanguage'
import { saveCoordinator } from './saveCoordinator'
import { WHOLE_FILE_LIMIT, condenseForReading, encodeText, type SetupValues } from './projectSetup/ifcSetup'
import type { JourneyResult } from './newProject/NewProjectJourney'
import type { SavedConcept } from './concept/ConceptScreen'
import type { ResolvedPlan } from './newProject/underlay/planMesh'
import { SETUP_FIELD_IDS } from './projectSetup/fields'
import './App.css'

const IFCViewer = lazy(() =>
  import('./IFCViewer').then(m => ({ default: m.IFCViewer }))
)

// The Anlagenstruktur prototype is only in the bundle with the dev:p2 flag; check-dist rejects a build that holds it
const P2_ANLAGEN = import.meta.env.VITE_UNIFC_P2_ANLAGEN === '1'
const VorlageView = P2_ANLAGEN ? lazy(() => import('./anlagen/VorlageView').then(m => ({ default: m.VorlageView }))) : null
const ConceptScreen = P2_ANLAGEN ? lazy(() => import('./concept/ConceptScreen').then(m => ({ default: m.ConceptScreen }))) : null

// A Vorlage IFC is small (a structure, no geometry): a bigger file is never read to look for one
const VORLAGE_FILE_LIMIT = 4 * 1024 * 1024
const VORLAGE_WITH_SHAPES_LIMIT = 200 * 1024 * 1024

const NewProjectJourney = lazy(() =>
  import('./newProject/NewProjectJourney').then(m => ({ default: m.NewProjectJourney }))
)

function App() {
  const { t } = useLanguage()
  const [view, setView] = useState<'home' | 'concept' | 'journey' | 'editor' | 'vorlage'>('home')
  const [progressStage, setProgressStage] = useState<ProgressStage | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [fileName, setFileName] = useState<string | null>(null)
  const [isNewProject, setIsNewProject] = useState(false)
  const [fileHandle, setFileHandle] = useState<IfcFileHandle | null>(null)
  const [ifcBytes, setIfcBytes] = useState<Uint8Array>(new Uint8Array())
  // Set for files too big to hold in memory: ifcBytes then only carries what the panels read
  const [hugeFile, setHugeFile] = useState<File | null>(null)
  const [initialSetup, setInitialSetup] = useState<SetupValues>({})
  // Set for a project just made in the journey: nothing it holds is saved yet
  const [setupBaseline, setSetupBaseline] = useState<SetupValues | undefined>(undefined)
  // The IFC linked in the journey, drawn beside the new project (a reopened project has none)
  const [reference, setReference] = useState<File | null>(null)
  // Each project opened or created is a new editor session: nothing of the last one is kept
  const [plans, setPlans] = useState<ResolvedPlan[]>([])
  const [session, setSession] = useState(0)
  // The Vorlage view (prototype): a new one (initial null) or the one a Vorlage IFC held; `key` makes each opening a fresh view
  const [vorlage, setVorlage] = useState<{ key: number; initial: AnlState | null; meshes?: ReadonlyMap<string, import('./anlagen/geometry/mesh').Mesh>; name: string | null; handle: IfcFileHandle | null; skipped: number; modified: number | null; protection: Inspection }>({ key: 0, initial: null, name: null, handle: null, skipped: 0, modified: null, protection: { status: 'none' } })
  // The Konzept flow (prototype): a new one (saved null) or a saved concept opened from a file; `key` makes each opening a fresh flow
  const [concept, setConcept] = useState<{ key: number; saved: SavedConcept | null }>({ key: 0, saved: null })
  // The number of the editor session about to start: it must be known at once (the save coordinator keeps each session's bases by it)
  const sessionCounter = useRef(0)
  // A change of session (back, opening, reopening, a new project) waits while an IFC file is being written (P1-04f-1b §4.4: the gate). It is an AID, not the guarantee:
  // «leave anyway» always works, and the coordinator's barrier and bases keep an old write from overwriting a newer one.
  const held = useRef<(() => void) | null>(null)
  const [holding, setHolding] = useState(false)

  function gated(run: () => void) {
    if (!saveCoordinator.isWriting()) {
      run()
      return
    }
    held.current = run
    setHolding(true)
    void saveCoordinator.whenIdle().then(() => {
      if (held.current !== run) return
      held.current = null
      setHolding(false)
      run()
    })
  }
  const leaveNow = () => {
    const run = held.current
    held.current = null
    setHolding(false)
    run?.()
  }
  const stay = () => {
    held.current = null
    setHolding(false)
  }

  // The editor for what the journey produced: a generated IFC and the values the user answered
  function finishJourney(result: JourneyResult) {
    gated(() => finishJourneyNow(result))
  }

  function finishJourneyNow(result: JourneyResult) {
    setFileName(null)
    setFileHandle(null)
    setHugeFile(null)
    setIsNewProject(true)
    setIfcBytes(encodeText(result.ifcText))
    setInitialSetup(result.setup)
    setSetupBaseline({})
    setReference(result.reference)
    setPlans(result.plans)
    sessionCounter.current += 1
    setSession(sessionCounter.current)
    setView('editor')
  }

  function createProject() {
    setView('journey')
  }

  // «New Vorlage» on the home screen (with the prototype only): an empty Anlagenstruktur
  function createVorlage() {
    setVorlage(current => ({ key: current.key + 1, initial: null, name: null, handle: null, skipped: 0, modified: null, protection: { status: 'none' } }))
    setView('vorlage')
  }

  // Opening a file from the home screen: a Vorlage IFC (recognised by its content, with the prototype) opens as a Vorlage; any other IFC is a project
  // What a Vorlage IFC holds, or null when the file is not one
  async function readVorlageFile(file: File) {
    if (!P2_ANLAGEN) return null
    // A Vorlage that holds shapes is larger than the old limit: one that says so in its header (the first lines) is read whatever its size; any other file keeps the old limit
    const head = await file.slice(0, 2048).text()
    if (file.size > VORLAGE_FILE_LIMIT && !(head.includes('UniFC Vorlage') && file.size <= VORLAGE_WITH_SHAPES_LIMIT)) return null
    const { KATEGORIE_TYPE, readVorlageIfc } = await import('./anlagen/vorlageIfc')
    const { inspectProtection } = await import('./anlagen/protection')
    const text = await file.text()
    if (!text.includes(KATEGORIE_TYPE)) return null
    const result = readVorlageIfc(text)
    if (!result.ok) return null
    const { readSpatialIfc } = await import('./anlagen/spatialIfc')
    const { withFileInstances } = await import('./anlagen/instanceFile')
    // The Exemplare in the Räume of the structure come back with it
    return { result, protection: await inspectProtection(text), spatial: readSpatialIfc(text), state: withFileInstances(result.state, text) }
  }

  async function openAsVorlage(file: File, handle: IfcFileHandle | null): Promise<boolean> {
    const read = await readVorlageFile(file)
    if (!read) return false
    const { result, protection } = read
    setVorlage(current => ({ key: current.key + 1, initial: result.state, meshes: result.meshes, name: file.name, handle, skipped: result.skipped, modified: file.lastModified, protection }))
    setView('vorlage')
    return true
  }

  // «Open saved concept» (with the prototype): the same file as a Vorlage, shown on the last screen of the Konzept flow
  async function openAsConcept(file: File, handle: IfcFileHandle | null): Promise<boolean> {
    const read = await readVorlageFile(file)
    if (!read) return false
    const { result, protection, spatial, state } = read
    setConcept(current => ({ key: current.key + 1, saved: { initial: state, meshes: result.meshes, name: file.name, handle, skipped: result.skipped, modified: file.lastModified, protection, spatial } }))
    setView('concept')
    return true
  }

  function createConcept() {
    setConcept(current => ({ key: current.key + 1, saved: null }))
    setView('concept')
  }

  function openProject(file: File, handle: IfcFileHandle | null) {
    gated(() => void openProjectNow(file, handle))
  }

  async function openProjectNow(file: File, handle: IfcFileHandle | null) {
    if (await openAsVorlage(file, handle)) return
    setSetupBaseline(undefined)
    setReference(null)
    setPlans([])
    sessionCounter.current += 1
    const sessionId = sessionCounter.current
    setSession(sessionId)
    // This session is about to READ the file: what it reads is the base of everything it saves there, and a write to that file in flight or finished since makes the base obsolete
    if (handle) saveCoordinator.recordBase(sessionId, handle, file)
    setFileName(file.name.replace(/[.]ifc$/i, ''))
    setFileHandle(handle)
    setIsNewProject(false)

    setProgressStage('preparing')
    setLoadFailed(false)
    let api: import('web-ifc').IfcAPI | undefined
    let modelID = -1

    try {
      setProgressStage('loading-geometry')
      let data: Uint8Array

      if (file.size > WHOLE_FILE_LIMIT) {
        // Never read whole: the panels get the statements they use, the 3D view reads the File itself
        data = await condenseForReading(file)
        setHugeFile(file)
      } else {
        data = new Uint8Array(await file.arrayBuffer())
        setHugeFile(null)

        // A first parse here is only a sanity check
        const WEBIFC = await import('web-ifc')
        api = new WEBIFC.IfcAPI()
        api.SetWasmPath('/wasm/')
        await api.Init()

        modelID = api.OpenModel(data, {
          COORDINATE_TO_ORIGIN: false
        })

        if (modelID < 0) {
          throw new Error('Could not open IFC file')
        }
      }

      setProgressStage('processing-spaces')
      setIfcBytes(data)
      setInitialSetup(readProjectValues(data, SETUP_FIELD_IDS))
      setProgressStage(null)
      setView('editor')

    } catch (error) {
      console.error('Error opening IFC:', error)
      setLoadFailed(true)
      setProgressStage(null)

    } finally {
      if (api && modelID >= 0) {
        api.CloseModel(modelID)
      }
    }
  }

  const body = (() => {
  if (progressStage) {
    return (
      <>
        <ProgressForm stage={progressStage} isVisible={true} />
        {view === 'home' && (
          <HomeScreen
            onCreateProject={createProject}
            onCreateVorlage={P2_ANLAGEN ? createVorlage : undefined}
            onOpenVorlageFile={P2_ANLAGEN ? openAsVorlage : undefined}
            onOpenConcept={P2_ANLAGEN ? createConcept : undefined}
            onOpenConceptFile={P2_ANLAGEN ? openAsConcept : undefined}
            onOpenProject={openProject}
          />
        )}
      </>
    )
  }

  if (loadFailed) {
    return <LoadError />
  }

  if (view === 'home') {
    return (
      <HomeScreen
        onCreateProject={createProject}
        onCreateVorlage={P2_ANLAGEN ? createVorlage : undefined}
        onOpenVorlageFile={P2_ANLAGEN ? openAsVorlage : undefined}
        onOpenConcept={P2_ANLAGEN ? createConcept : undefined}
            onOpenConceptFile={P2_ANLAGEN ? openAsConcept : undefined}
        onOpenProject={openProject}
      />
    )
  }

  if (view === 'concept' && ConceptScreen) {
    return (
      <LoadErrorBoundary>
        <Suspense fallback={<LoadingScreen />}>
          <ConceptScreen key={concept.key} saved={concept.saved ?? undefined} onBack={() => setView('home')} />
        </Suspense>
      </LoadErrorBoundary>
    )
  }

  if (view === 'vorlage' && VorlageView) {
    return (
      <LoadErrorBoundary>
        <Suspense fallback={<LoadingScreen />}>
          <VorlageView key={vorlage.key} initial={vorlage.initial} initialMeshes={vorlage.meshes} fileName={vorlage.name} handle={vorlage.handle} skipped={vorlage.skipped} modified={vorlage.modified} protection={vorlage.protection} onClose={() => setView('home')} />
        </Suspense>
      </LoadErrorBoundary>
    )
  }

  if (view === 'journey') {
    return (
      <LoadErrorBoundary>
        <Suspense fallback={<LoadingScreen />}>
          <NewProjectJourney onFinish={finishJourney} onExit={() => setView('home')} />
        </Suspense>
      </LoadErrorBoundary>
    )
  }

  return (
    <LoadErrorBoundary>
      <Suspense fallback={<LoadingScreen />}>
        <IFCViewer
          key={session}
          fileName={fileName}
          fileHandle={fileHandle}
          ifcBytes={ifcBytes}
          hugeFile={hugeFile}
          initialSetup={initialSetup}
          setupBaseline={setupBaseline}
          reference={reference}
          plans={plans}
          isNewProject={isNewProject}
          sessionId={session}
          onBack={() => gated(() => setView('home'))}
          onReopen={openProject}
        />
      </Suspense>
    </LoadErrorBoundary>
  )
  })()

  return (
    <>
      {body}
      {holding && (
        <div role="alertdialog" aria-label={t('save.leaveWaiting')} data-testid="save-gate" style={{ position: 'fixed', left: '50%', bottom: '24px', transform: 'translateX(-50%)', zIndex: 1000, display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', background: 'var(--bg, #fff)', color: 'var(--text-primary, #111)', border: '1px solid #b45309', borderRadius: '8px', boxShadow: '0 4px 16px rgba(0,0,0,.2)' }}>
          <span>{t('save.leaveWaiting')}</span>
          <button data-testid="save-gate-stay" onClick={stay}>
            {t('save.leaveStay')}
          </button>
          <button data-testid="save-gate-leave" onClick={leaveNow}>
            {t('save.leaveAnyway')}
          </button>
        </div>
      )}
    </>
  )
}

export default App
