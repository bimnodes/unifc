import { lazy, Suspense, useState } from 'react'
import { HomeScreen } from './HomeScreen'
import { LoadError, LoadErrorBoundary } from './LoadError'
import { LoadingScreen } from './LoadingScreen'
import { useLanguage } from './hooks/useLanguage'
import { clearProjectSetup } from './projectSetup/useProjectSetup'
import './App.css'

const IFCViewer = lazy(() =>
  import('./IFCViewer').then(m => ({ default: m.IFCViewer }))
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

function newGuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const chars =
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'

  let value = 0n

  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte)
  }

  let result = ''

  for (let i = 0; i < 22; i++) {
    result = chars[Number(value & 63n)] + result
    value >>= 6n
  }

  return result
}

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
  const { t } = useLanguage()
  const [view, setView] = useState<'home' | 'editor'>('home')
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [projectName, setProjectName] = useState('')
  const [isNewProject, setIsNewProject] = useState(false)

  async function createProject() {
    setProjectName(t('newProjectName'))
    setIsNewProject(true)

    setLoading(true)
    setLoadFailed(false)
    let api: import('web-ifc').IfcAPI | undefined
    let modelID = -1

    try {
      const WEBIFC = await import('web-ifc')
      api = new WEBIFC.IfcAPI()
      api.SetWasmPath('/wasm/')
      await api.Init()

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
        // Verify structure
        void storey.Name?.value
        void storey.Elevation?.value
      }

      // Only now is the previous project's setup discarded, so a failed load keeps it
      clearProjectSetup()
      setView('editor')

    } catch (error) {
      console.error('UniFC IFC error:', error)
      setLoadFailed(true)

    } finally {
      setLoading(false)
      if (api && modelID >= 0) {
        api.CloseModel(modelID)
      }
    }
  }

  async function openProject(file: File) {
    setProjectName(file.name)
    setIsNewProject(false)

    setLoading(true)
    setLoadFailed(false)
    let api: import('web-ifc').IfcAPI | undefined
    let modelID = -1

    try {
      const WEBIFC = await import('web-ifc')
      api = new WEBIFC.IfcAPI()
      api.SetWasmPath('/wasm/')
      await api.Init()

      const buffer = await file.arrayBuffer()
      const data = new Uint8Array(buffer)

      modelID = api.OpenModel(data, {
        COORDINATE_TO_ORIGIN: false
      })

      if (modelID < 0) {
        throw new Error('Could not open IFC file')
      }

      const ids = api.GetLineIDsWithType(
        modelID,
        WEBIFC.IFCBUILDINGSTOREY
      )

      for (let i = 0; i < ids.size(); i++) {
        const storey = api.GetLine(modelID, ids.get(i))
        // Verify structure
        void storey.Name?.value
        void storey.Elevation?.value
      }

      // Only now is the previous project's setup discarded, so a failed load keeps it
      clearProjectSetup()
      setView('editor')

    } catch (error) {
      console.error('Error opening IFC:', error)
      setLoadFailed(true)

    } finally {
      setLoading(false)
      if (api && modelID >= 0) {
        api.CloseModel(modelID)
      }
    }
  }

  if (loading) {
    return <LoadingScreen />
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

  return (
    <LoadErrorBoundary>
      <Suspense fallback={<LoadingScreen />}>
        <IFCViewer
          projectName={projectName}
          isNewProject={isNewProject}
          onBack={() => setView('home')}
        />
      </Suspense>
    </LoadErrorBoundary>
  )
}

export default App
