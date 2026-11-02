
import { useState } from 'react'
import * as WEBIFC from 'web-ifc'
import './App.css'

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

// Genera identificadores IFC GlobalId de 22 caracteres.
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
  const [status, setStatus] = useState('Ready')
  const [loadedLevels, setLoadedLevels] = useState<Level[]>([])

  async function createIFC() {
    setStatus('Creating IFC4 project...')

    const api = new WEBIFC.IfcAPI()
    let modelID = -1

    try {
      api.SetWasmPath('/wasm/')
      await api.Init()

      const ifcContent = generateIFC()
      const data = new TextEncoder().encode(ifcContent)

      // Reabrir el IFC generado para comprobar su contenido.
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

      const found: Level[] = []

      for (let i = 0; i < ids.size(); i++) {
        const storey = api.GetLine(modelID, ids.get(i))

        found.push({
          name: storey.Name?.value ?? 'Unnamed',
          elevation: Number(storey.Elevation?.value ?? 0)
        })
      }

      if (found.length !== levels.length) {
        throw new Error(
          `Expected ${levels.length} levels, found ${found.length}`
        )
      }

      setLoadedLevels(found)

      const blob = new Blob([ifcContent], {
        type: 'application/octet-stream'
      })

      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')

      link.href = url
      link.download = 'UniFC_Project.ifc'
      document.body.appendChild(link)
      link.click()
      link.remove()

      setTimeout(() => URL.revokeObjectURL(url), 1000)

      setStatus(`IFC4 created — ${found.length} levels verified`)

    } catch (error) {
      console.error('UniFC IFC error:', error)
      setStatus('Error creating IFC — check browser console')

    } finally {
      if (modelID >= 0) {
        api.CloseModel(modelID)
      }
    }
  }


  async function openIFC(file: File | undefined) {
    if (!file) return

    setStatus(`Opening ${file.name}...`)
    setLoadedLevels([])

    const api = new WEBIFC.IfcAPI()
    let modelID = -1

    try {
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

      const found: Level[] = []

      for (let i = 0; i < ids.size(); i++) {
        const storey = api.GetLine(modelID, ids.get(i))

        found.push({
          name: storey.Name?.value ?? 'Unnamed',
          elevation: Number(storey.Elevation?.value ?? 0)
        })
      }

      found.sort((a, b) => a.elevation - b.elevation)
      setLoadedLevels(found)

      setStatus(
        `${file.name} opened — ${found.length} levels found`
      )

    } catch (error) {
      console.error('Error opening IFC:', error)
      setStatus('Error opening IFC — check console')

    } finally {
      if (modelID >= 0) {
        api.CloseModel(modelID)
      }
    }
  }


  return (
    <div>
      <h1>UniFC</h1>
      <h2>Open BIM Platform</h2>

      <button onClick={createIFC}>
        Create IFC Project
      </button>


      <label style={{ display: 'inline-block', marginLeft: 12 }}>
        <span style={{ cursor: 'pointer' }}>
          Open IFC Project
        </span>
        <input
          type="file"
          accept=".ifc"
          style={{ display: 'none' }}
          onChange={event => {
            void openIFC(event.target.files?.[0])
            event.target.value = ''
          }}
        />
      </label>


      <p>{status}</p>

      {loadedLevels.length > 0 && (
        <div>
          <h3>Building Levels</h3>

          {loadedLevels.map(level => (
            <p key={level.name}>
              {level.name} — {level.elevation.toFixed(2)} m
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

export default App
