import { useEffect, useRef, useState } from 'react'
import { IfcViewerAPI } from 'web-ifc-viewer'
import { Color } from 'three'
import { useLanguage } from './hooks/useLanguage'
import { newGuid } from './ifcGuid'
import { safeFileName, type SetupValues } from './projectSetup/ifcSetup'
import { writeProject } from './projectSetup/ifcNativeWrite'
import { ProjectSetupPanel } from './projectSetup/ProjectSetupPanel'
import { EditableTitle } from './EditableTitle'
import { UniFCLogo } from './UniFCLogo'

interface IFCViewerProps {
  // File name without extension; null for a project created in the app
  fileName: string | null
  ifcBytes: Uint8Array
  initialSetup: SetupValues
  isNewProject: boolean
  onBack: () => void
}

const buttonStyle = {
  padding: '8px 16px',
  border: '1px solid #e5e7eb',
  borderRadius: '6px',
  background: 'white',
  cursor: 'pointer',
  fontSize: '14px'
} as const

export function IFCViewer({ fileName, ifcBytes, initialSetup, isNewProject, onBack }: IFCViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<IfcViewerAPI | null>(null)
  const { t } = useLanguage()
  const [setup, setSetup] = useState<SetupValues>(initialSetup)
  const [downloadFailed, setDownloadFailed] = useState(false)
  const [downloadPartial, setDownloadPartial] = useState(false)
  // What the last downloaded (or opened) file contains: anything else is unsaved work
  const [savedSetup, setSavedSetup] = useState<SetupValues>(initialSetup)

  const hasUnsaved = Object.keys({ ...setup, ...savedSetup }).some(
    id => (setup[id] ?? '').trim() !== (savedSetup[id] ?? '').trim()
  )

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

  function downloadIfc() {
    try {
      const { data, native } = writeProject(ifcBytes, setup, newGuid)
      const blob = new Blob([data as BlobPart], { type: 'application/x-step' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${safeFileName(title)}.ifc`
      link.click()
      // Not right away: some browsers start fetching the blob after click() returns
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setDownloadFailed(false)
      setDownloadPartial(!native)
      setSavedSetup(setup)
    } catch (error) {
      console.error('Could not write IFC:', error)
      setDownloadFailed(true)
    }
  }

  useEffect(() => {
    if (!containerRef.current) return

    const initViewer = async () => {
      try {
        const viewer = new IfcViewerAPI({
          container: containerRef.current as HTMLDivElement
        })
        viewerRef.current = viewer

        await viewer.IFC.setWasmPath('/wasm/')
        viewer.grid.setGrid()
        viewer.axes.setAxes()

        const context = (viewer as any).context
        const scene = context?.scene

        if (scene) {
          const threeScene = (scene as any)?.scene
          if (threeScene) {
            threeScene.background = new Color(0xffffff)
          }
        }

        if (containerRef.current) {
          containerRef.current.style.backgroundColor = 'white'
        }

        const handleResize = () => {
          const canvas = (viewer as any).context?.canvas
          if (canvas) {
            canvas.width = containerRef.current?.clientWidth ?? 0
            canvas.height = containerRef.current?.clientHeight ?? 0
          }
        }

        window.addEventListener('resize', handleResize)
        return () => window.removeEventListener('resize', handleResize)
      } catch (error) {
        console.error('Error initializing IFC Viewer:', error)
      }
    }

    const cleanup = initViewer().then(cleanupFn => cleanupFn)
    return () => {
      cleanup.then(fn => fn?.())
    }
  }, [t])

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

      <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
        <ProjectSetupPanel
          values={setup}
          onChange={(id, value) => setSetup(prev => ({ ...prev, [id]: value }))}
          isNewProject={isNewProject}
        />
        <div ref={containerRef} style={{ flex: 1, minWidth: 0, overflow: 'hidden' }} />
      </div>
    </div>
  )
}
