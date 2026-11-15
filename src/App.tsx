import { lazy, Suspense, useState } from 'react'
import { HomeScreen } from './HomeScreen'
import { LoadError, LoadErrorBoundary } from './LoadError'
import { LoadingScreen } from './LoadingScreen'
import { ProgressForm, type ProgressStage } from './ProgressForm'
import { newGuid } from './ifcGuid'
import { readProjectValues } from './projectSetup/ifcNative'
import type { IfcFileHandle } from './fileAccess'
import { WHOLE_FILE_LIMIT, condenseForReading, encodeText, type SetupValues } from './projectSetup/ifcSetup'
import type { JourneyResult } from './newProject/NewProjectJourney'
import { SETUP_FIELD_IDS } from './projectSetup/fields'
import './App.css'

const IFCViewer = lazy(() =>
  import('./IFCViewer').then(m => ({ default: m.IFCViewer }))
)

const NewProjectJourney = lazy(() =>
  import('./newProject/NewProjectJourney').then(m => ({ default: m.NewProjectJourney }))
)

type Level = {
  name: string
  elevation: number
}

const levels: Level[] = [
  { name: 'EG', elevation: 0 },
  { name: '1.OG', elevation: 3 },
  { name: '2.OG', elevation: 6 },
  { name: 'DG', elevation: 9 },
]

function generateIFC(): string {
  const entities: string[] = []
  let id = 0

  function add(entity: string): number {
    id++
    entities.push(`#${id}=${entity};`)
    return id
  }

  const unitLength = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')
  const unitArea = add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')
  const unitVolume = add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')

  const units = add(
    `IFCUNITASSIGNMENT((#${unitLength},#${unitArea},#${unitVolume}))`
  )

  const origin = add('IFCCARTESIANPOINT((0.,0.,0.))')
  const axis = add(`IFCAXIS2PLACEMENT3D(#${origin},$,$)`)

  const context = add(
    `IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#${axis},$)`
  )

  const project = add(
    `IFCPROJECT('${newGuid()}',$,'UniFC Project',$,$,$,$,(#${context}),#${units})`
  )

  const sitePlacement = add(
    `IFCLOCALPLACEMENT($,#${axis})`
  )

  const site = add(
    `IFCSITE('${newGuid()}',$,'Grundstück',$,$,#${sitePlacement},$,$,.ELEMENT.,$,$,$,$,$)`
  )

  const buildingPlacement = add(
    `IFCLOCALPLACEMENT(#${sitePlacement},#${axis})`
  )

  const building = add(
    `IFCBUILDING('${newGuid()}',$,'Gebäude',$,$,#${buildingPlacement},$,$,.ELEMENT.,$,$,$)`
  )

  const storeys: number[] = []

  for (const level of levels) {
    const point = add(
      `IFCCARTESIANPOINT((0.,0.,${level.elevation.toFixed(2)}))`
    )

    const position = add(
      `IFCAXIS2PLACEMENT3D(#${point},$,$)`
    )

    const placement = add(
      `IFCLOCALPLACEMENT(#${buildingPlacement},#${position})`
    )

    const storey = add(
      `IFCBUILDINGSTOREY('${newGuid()}',$,'${level.name}',$,$,#${placement},$,$,.ELEMENT.,${level.elevation.toFixed(2)})`
    )

    storeys.push(storey)
  }

  add(
    `IFCRELAGGREGATES('${newGuid()}',$,$,$,#${project},(#${site}))`
  )

  add(
    `IFCRELAGGREGATES('${newGuid()}',$,$,$,#${site},(#${building}))`
  )

  add(
    `IFCRELAGGREGATES('${newGuid()}',$,$,$,#${building},(${storeys.map(n => `#${n}`).join(',')}))`
  )

  const date = new Date().toISOString().slice(0, 19)

  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('UniFC Open BIM Project'),'2;1');
FILE_NAME('UniFC_Project.ifc','${date}',('UniFC'),('UniFC'),'UniFC','UniFC',$);
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${entities.join('\n')}
ENDSEC;
END-ISO-10303-21;
`
}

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

  // The editor for what the journey produced: a generated IFC and the values the user answered
  function finishJourney(result: JourneyResult) {
    setFileName(null)
    setFileHandle(null)
    setHugeFile(null)
    setIsNewProject(true)
    setIfcBytes(encodeText(result.ifcText))
    setInitialSetup(result.setup)
    setView('editor')
  }

  async function createProject() {
    // Until the journey replaces the old flow it opens only with ?journey=1 in the address
    if (new URLSearchParams(window.location.search).has('journey')) {
      setView('journey')
      return
    }

    setFileName(null)
    setFileHandle(null)
    setHugeFile(null)
    setIsNewProject(true)

    setProgressStage('preparing')
    setLoadFailed(false)
    let api: import('web-ifc').IfcAPI | undefined
    let modelID = -1

    try {
      const WEBIFC = await import('web-ifc')
      api = new WEBIFC.IfcAPI()
      api.SetWasmPath('/wasm/')
      await api.Init()

      setProgressStage('loading-geometry')
      const ifcContent = generateIFC()
      const data = new TextEncoder().encode(ifcContent)

      modelID = api.OpenModel(data, {
        COORDINATE_TO_ORIGIN: false
      })

      if (modelID < 0) {
        throw new Error('Could not open generated IFC')
      }

      const ids = api.GetLineIDsWithType(
        modelID,
        WEBIFC.IFCBUILDINGSTOREY
      )

      for (let i = 0; i < ids.size(); i++) {
        const storey = api.GetLine(modelID, ids.get(i))
        void storey.Name?.value
        void storey.Elevation?.value
      }

      setIfcBytes(data)
      setInitialSetup({})
      setProgressStage(null)
      setView('editor')

    } catch (error) {
      console.error('UniFC IFC error:', error)
      setLoadFailed(true)
      setProgressStage(null)

    } finally {
      if (api && modelID >= 0) {
        api.CloseModel(modelID)
      }
    }
  }

  async function openProject(file: File, handle: IfcFileHandle | null) {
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
          fileName={fileName}
          fileHandle={fileHandle}
          ifcBytes={ifcBytes}
          hugeFile={hugeFile}
          initialSetup={initialSetup}
          isNewProject={isNewProject}
          onBack={() => setView('home')}
          onReopen={openProject}
        />
      </Suspense>
    </LoadErrorBoundary>
  )
}

export default App
