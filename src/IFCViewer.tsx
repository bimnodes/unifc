import { useEffect, useRef, useState } from 'react'
import { IfcViewerAPI } from 'web-ifc-viewer'
import { Color as ThreeColor, Raycaster, Vector2 } from 'three'
import { IFCSPACE } from 'web-ifc'
import { useLanguage } from './hooks/useLanguage'
import { newGuid } from './ifcGuid'
import { safeFileName, type SetupValues } from './projectSetup/ifcSetup'
import { writeProject } from './projectSetup/ifcNativeWrite'
import { PropertiesDock } from './projectSetup/PropertiesDock'
import { EditableTitle } from './EditableTitle'
import { UniFCLogo } from './UniFCLogo'
import { ProgressForm, type ProgressStage } from './ProgressForm'
import { canUsePickers, pickSaveTarget, writeToHandle, type IfcFileHandle } from './fileAccess'

interface IFCViewerProps {
  // File name without extension; null for a project created in the app
  fileName: string | null
  // Where the opened file lives; null for new projects and browsers without the File System Access API
  fileHandle: IfcFileHandle | null
  ifcBytes: Uint8Array
  initialSetup: SetupValues
  isNewProject: boolean
  onBack: () => void
  // Opens the file saved under another name, replacing the current session
  onReopen: (file: File, handle: IfcFileHandle) => void
}

const buttonStyle = {
  padding: '8px 16px',
  border: '1px solid #e5e7eb',
  borderRadius: '6px',
  background: 'white',
  cursor: 'pointer',
  fontSize: '14px'
} as const

interface SelectedElement {
  id: number
  modelID: number
  type: string
  name: string
  mesh?: any
  originalMaterial?: any
  outlineBox?: any
}

export function IFCViewer({ fileName, fileHandle, ifcBytes, initialSetup, isNewProject, onBack, onReopen }: IFCViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<IfcViewerAPI | null>(null)
  const spacesHiddenRef = useRef(false)
  const raycasterRef = useRef<Raycaster | null>(null)
  const mouseRef = useRef<Vector2>(new Vector2())
  const hoveredElementRef = useRef<SelectedElement | null>(null)
  const selectedElementsRef = useRef<Map<string, SelectedElement>>(new Map())
  const { t } = useLanguage()
  const [setup, setSetup] = useState<SetupValues>(initialSetup)
  const [downloadFailed, setDownloadFailed] = useState(false)
  const [downloadPartial, setDownloadPartial] = useState(false)
  const [target, setTarget] = useState<IfcFileHandle | null>(fileHandle)
  const [askOverwrite, setAskOverwrite] = useState(false)
  const [savedOnce, setSavedOnce] = useState(false)
  const [noChanges, setNoChanges] = useState(false)
  const [selectedElement] = useState<{ type: string; name: string; x: number; y: number } | null>(null)
  const [selectedElements, setSelectedElements] = useState<SelectedElement[]>([])
  const [hoveredElement, setHoveredElement] = useState<SelectedElement | null>(null)
  const [modelLoadStage, setModelLoadStage] = useState<ProgressStage | null>('preparing')
  // What the last downloaded (or opened) file contains: anything else is unsaved work
  const [savedSetup, setSavedSetup] = useState<SetupValues>(initialSetup)

  const hasUnsaved = Object.keys({ ...setup, ...savedSetup }).some(
    id => (setup[id] ?? '').trim() !== (savedSetup[id] ?? '').trim()
  )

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
    setAskOverwrite(false)
    try {
      const fileName = `${safeFileName(title)}.ifc`
      let values = setup
      let saved: IfcFileHandle | null = null

      if (mode === 'saveAs') {
        saved = await pickSaveTarget(fileName, target ?? undefined)
        if (!saved) return
        // The new file name becomes the project name, so the reopened file shows it as its title
        const base = saved.name.replace(/[.]ifc$/i, '')
        if (base !== safeFileName(title)) values = { ...setup, projectName: base }
      }

      const { data, native } = writeProject(ifcBytes, values, newGuid)

      if (mode === 'download') {
        const blob = new Blob([data as BlobPart], { type: 'application/x-step' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = fileName
        link.click()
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
      setSavedOnce(true)

      // Saved under another name or place: continue working on that file, not on the old one
      if (saved && target) onReopen(await saved.getFile(), saved)
    } catch (error) {
      console.error('Could not write IFC:', error)
      setDownloadFailed(true)
    }
  }

  function downloadIfc() {
    // Nothing to save when the file is unchanged; a new project still needs its first save
    if (!hasUnsaved && (!isNewProject || savedOnce)) {
      setNoChanges(true)
      return
    }
    if (!canUsePickers()) void saveIfc('download')
    // A file that already lives somewhere is overwritten only after asking
    else if (target) setAskOverwrite(true)
    else void saveIfc('saveAs')
  }

  const applyHoverHighlight = (mesh: any) => {
    if (!mesh?.material) return
    const mat = mesh.material as any
    mat.emissive = new ThreeColor(0xffaa00)
    mat.emissiveIntensity = 0.4
    mat.needsUpdate = true
  }

  const clearHoverHighlight = (mesh: any) => {
    if (!mesh?.material) return
    const mat = mesh.material as any
    mat.emissive = new ThreeColor(0x000000)
    mat.emissiveIntensity = 0
    mat.needsUpdate = true
  }

  const applySelectionHighlight = (mesh: any) => {
    if (!mesh?.material) return
    const mat = mesh.material as any
    mat.emissive = new ThreeColor(0x0088ff)
    mat.emissiveIntensity = 0.6
    mat.needsUpdate = true
  }

  const clearSelectionHighlight = (mesh: any) => {
    if (!mesh?.material) return
    const mat = mesh.material as any
    mat.emissive = new ThreeColor(0x000000)
    mat.emissiveIntensity = 0
    mat.needsUpdate = true
  }

  useEffect(() => {
    if (!containerRef.current) return

    spacesHiddenRef.current = false
    const listeners: Array<{ elem: HTMLElement; type: string; handler: any }> = []

    const initViewer = async () => {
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
        console.log('Setting wasm path to:', wasmPath)
        await viewer.IFC.setWasmPath(wasmPath)
        console.log('Wasm path set. Adding grid and axes.')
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

        console.log('Loading IFC bytes:', ifcBytes.length, 'bytes')
        const blob = new Blob([ifcBytes as any], { type: 'application/x-step' })
        const blobUrl = URL.createObjectURL(blob)
        console.log('Blob URL created:', blobUrl)
        try {
          setModelLoadStage('loading-geometry')
          console.log('Calling loadIfcUrl with fitToFrame=true')
          const result = await viewer.IFC.loadIfcUrl(blobUrl, true)
          console.log('IFC loaded successfully. Result:', result)

          if (!spacesHiddenRef.current) {
            spacesHiddenRef.current = true
            setModelLoadStage('processing-spaces')
            const modelID = viewer.IFC.getModelID()
            if (modelID !== null) {
              try {
                const spaces = await viewer.IFC.getAllItemsOfType(modelID, IFCSPACE)
                ;(viewer as any).__hiddenSpaceIds = new Set(spaces)
                console.log('Found', spaces.length, 'spaces to hide')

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
                      console.log('Removed', hiddenCount, 'triangles, kept', newIndices.length / 3)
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

          // Setup raycaster
          raycasterRef.current = new Raycaster()
          const context = (viewer as any).context
          const scene = context?.scene?.scene as any
          const camera = context?.camera

          const handleMouseMove = (event: MouseEvent) => {
            if (!raycasterRef.current || !camera || !scene) return
            const canvas = (viewer as any).context?.domElement as HTMLCanvasElement
            if (!canvas) return

            const rect = canvas.getBoundingClientRect()
            mouseRef.current.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
            mouseRef.current.y = -((event.clientY - rect.top) / rect.height) * 2 + 1

            raycasterRef.current.setFromCamera(mouseRef.current, camera)
            const intersects = raycasterRef.current.intersectObjects(scene.children, true)

            const hiddenSpaces = (viewer as any).__hiddenSpaceIds as Set<number> | undefined
            let found: any = null

            for (const intersection of intersects) {
              const obj = intersection.object as any
              if (obj.isMesh && obj.geometry?.attributes?.expressID) {
                const expressIds = obj.geometry.attributes.expressID.array as Uint32Array
                // Get first vertex's express ID
                const expressId = expressIds[0]
                if (!hiddenSpaces?.has(expressId)) {
                  found = { mesh: obj, expressId }
                  break
                }
              }
            }

            // Update hovered element
            if (found && (!hoveredElementRef.current || hoveredElementRef.current.mesh !== found.mesh)) {
              // Remove previous hover
              if (hoveredElementRef.current?.mesh) {
                clearHoverHighlight(hoveredElementRef.current.mesh)
              }
              // Apply new hover
              hoveredElementRef.current = { ...found, id: found.expressId, modelID: 0, type: '', name: '' }
              applyHoverHighlight(found.mesh)
              setHoveredElement(hoveredElementRef.current)
            } else if (!found && hoveredElementRef.current?.mesh) {
              clearHoverHighlight(hoveredElementRef.current.mesh)
              hoveredElementRef.current = null
              setHoveredElement(null)
            }
          }

          const handleCanvasClick = async (event: MouseEvent) => {
            try {
              const hiddenSpaces = (viewer as any).__hiddenSpaceIds as Set<number> | undefined
              const pickResult = await viewer.IFC.selector.pickIfcItem()

              if (pickResult && hiddenSpaces?.has(pickResult.id)) {
                return
              }

              if (!pickResult) {
                // Click on empty space
                if (!event.shiftKey && !event.ctrlKey && !event.metaKey) {
                  selectedElementsRef.current.forEach(el => {
                    if (el.mesh) clearSelectionHighlight(el.mesh)
                  })
                  selectedElementsRef.current.clear()
                  setSelectedElements([])
                }
                return
              }

              const { modelID, id } = pickResult
              const key = `${modelID}-${id}`
              const props = await viewer.IFC.getProperties(modelID, id, true)

              let typeName = 'Unknown'
              if (props?.type) {
                const typeObj = Array.isArray(props.type) ? props.type[0] : props.type
                if (typeObj && typeObj.name) {
                  typeName = typeObj.name.replace(/^Ifc/, '')
                } else if (typeObj && typeof typeObj === 'string') {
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

              // Handle multi-select with Shift/Ctrl
              if (event.shiftKey || event.ctrlKey || event.metaKey) {
                // Toggle selection
                if (selectedElementsRef.current.has(key)) {
                  const el = selectedElementsRef.current.get(key)!
                  if (el.mesh) clearSelectionHighlight(el.mesh)
                  selectedElementsRef.current.delete(key)
                } else {
                  const el: SelectedElement = { id, modelID, type: typeName, name: elementName }
                  selectedElementsRef.current.set(key, el)
                  // Try to highlight if we have mesh from hover
                  if (hoveredElementRef.current?.mesh) {
                    applySelectionHighlight(hoveredElementRef.current.mesh)
                    el.mesh = hoveredElementRef.current.mesh
                  }
                }
              } else {
                // Single selection
                selectedElementsRef.current.forEach(el => {
                  if (el.mesh) clearSelectionHighlight(el.mesh)
                })
                selectedElementsRef.current.clear()

                const el: SelectedElement = { id, modelID, type: typeName, name: elementName }
                if (hoveredElementRef.current?.mesh) {
                  applySelectionHighlight(hoveredElementRef.current.mesh)
                  el.mesh = hoveredElementRef.current.mesh
                }
                selectedElementsRef.current.set(key, el)
              }

              const selected = Array.from(selectedElementsRef.current.values())
              setSelectedElements(selected)
            } catch (err) {
              console.error('Error picking element:', err)
            }
          }

          const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
              selectedElementsRef.current.forEach(el => {
                if (el.mesh) clearSelectionHighlight(el.mesh)
              })
              selectedElementsRef.current.clear()
              setSelectedElements([])
            }
          }

          const canvas = containerRef.current?.querySelector('canvas') as HTMLCanvasElement | null
          if (canvas) {
            canvas.addEventListener('click', handleCanvasClick as any)
            canvas.addEventListener('mousemove', handleMouseMove as any)
            listeners.push({ elem: canvas, type: 'click', handler: handleCanvasClick })
            listeners.push({ elem: canvas, type: 'mousemove', handler: handleMouseMove })
          } else {
            const domElement = (viewer as any).context?.domElement
            if (domElement && domElement instanceof HTMLCanvasElement) {
              domElement.addEventListener('click', handleCanvasClick as any)
              domElement.addEventListener('mousemove', handleMouseMove as any)
              listeners.push({ elem: domElement, type: 'click', handler: handleCanvasClick })
              listeners.push({ elem: domElement, type: 'mousemove', handler: handleMouseMove })
            }
          }

          window.addEventListener('keydown', handleKeyDown as any)
          listeners.push({ elem: window as any, type: 'keydown', handler: handleKeyDown })

        } catch (loadError) {
          console.error('Failed to load IFC via loadIfcUrl:', loadError)
        } finally {
          URL.revokeObjectURL(blobUrl)
          console.log('Blob URL revoked')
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
      <header style={{ padding: '16px 24px', borderBottom: '1px solid #e5e7eb', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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
          <button onClick={goBack} style={buttonStyle}>
            {t('backHome')}
          </button>
        </div>
      </header>

      <ProgressForm stage={modelLoadStage || 'preparing'} isVisible={modelLoadStage !== null} />

      {askOverwrite && target && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10 }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="overwrite-title" style={{ background: 'white', borderRadius: '10px', padding: '24px', maxWidth: '420px', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <h2 id="overwrite-title" style={{ margin: '0 0 8px', fontSize: '17px' }}>{t('overwriteTitle')}</h2>
            <p style={{ margin: '0 0 4px', fontWeight: 600, wordBreak: 'break-all' }}>{target.name}</p>
            <p style={{ margin: '0 0 20px', fontSize: '14px', color: '#6b7280' }}>{t('overwriteBody')}</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button onClick={() => setAskOverwrite(false)} style={buttonStyle}>{t('cancel')}</button>
              <button onClick={() => void saveIfc('saveAs')} style={buttonStyle}>{t('saveAs')}</button>
              <button autoFocus onClick={() => void saveIfc('overwrite')} style={{ ...buttonStyle, background: '#2563eb', borderColor: '#2563eb', color: 'white' }}>{t('overwrite')}</button>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
        <PropertiesDock
          ifcBytes={ifcBytes}
          values={setup}
          onChange={(id, value) => setSetup(prev => ({ ...prev, [id]: value }))}
          isNewProject={isNewProject}
        />
        <div ref={containerRef} style={{ flex: 1, minWidth: 0, overflow: 'hidden' }} />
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
              <button onClick={() => {
                selectedElementsRef.current.forEach(el => {
                  if (el.mesh) clearSelectionHighlight(el.mesh)
                })
                selectedElementsRef.current.clear()
                setSelectedElements([])
              }} style={{ background: 'none', border: 'none', color: '#999', cursor: 'pointer', fontSize: '12px', padding: '0' }}>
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

        {selectedElement && (
          <div
            style={{
              position: 'fixed',
              left: selectedElement.x + 10,
              top: selectedElement.y + 10,
              background: 'rgba(0,0,0,0.8)',
              color: 'white',
              padding: '8px 12px',
              borderRadius: '6px',
              fontSize: '13px',
              pointerEvents: 'none',
              zIndex: 50,
              whiteSpace: 'nowrap',
              boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
            }}
          >
            <div style={{ fontWeight: 600 }}>{selectedElement.type}</div>
            <div style={{ fontSize: '12px', color: '#ccc' }}>{selectedElement.name}</div>
          </div>
        )}
      </div>
    </div>
  )
}
