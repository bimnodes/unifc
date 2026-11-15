import { lazy, Suspense, useState } from 'react'
import { HomeScreen } from './HomeScreen'
import { LoadError, LoadErrorBoundary } from './LoadError'
import { LoadingScreen } from './LoadingScreen'
import { ProgressForm, type ProgressStage } from './ProgressForm'
import { readProjectValues } from './projectSetup/ifcNative'
import type { IfcFileHandle } from './fileAccess'
import { WHOLE_FILE_LIMIT, condenseForReading, encodeText, type SetupValues } from './projectSetup/ifcSetup'
import type { JourneyResult } from './newProject/NewProjectJourney'
import type { ResolvedPlan } from './newProject/underlay/planMesh'
import { SETUP_FIELD_IDS } from './projectSetup/fields'
import './App.css'

const IFCViewer = lazy(() =>
  import('./IFCViewer').then(m => ({ default: m.IFCViewer }))
)

const NewProjectJourney = lazy(() =>
  import('./newProject/NewProjectJourney').then(m => ({ default: m.NewProjectJourney }))
)

function App() {
  const [view, setView] = useState<'home' | 'journey' | 'editor'>('home')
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

  // The editor for what the journey produced: a generated IFC and the values the user answered
  function finishJourney(result: JourneyResult) {
    setFileName(null)
    setFileHandle(null)
    setHugeFile(null)
    setIsNewProject(true)
    setIfcBytes(encodeText(result.ifcText))
    setInitialSetup(result.setup)
    setSetupBaseline({})
    setReference(result.reference)
    setPlans(result.plans)
    setSession(n => n + 1)
    setView('editor')
  }

  function createProject() {
    setView('journey')
  }

  async function openProject(file: File, handle: IfcFileHandle | null) {
    setSetupBaseline(undefined)
    setReference(null)
    setPlans([])
    setSession(n => n + 1)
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

  if (progressStage) {
    return (
      <>
        <ProgressForm stage={progressStage} isVisible={true} />
        {view === 'home' && (
          <HomeScreen
            onCreateProject={createProject}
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
        onOpenProject={openProject}
      />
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
          onBack={() => setView('home')}
          onReopen={openProject}
        />
      </Suspense>
    </LoadErrorBoundary>
  )
}

export default App
