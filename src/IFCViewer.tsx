import { useEffect, useRef } from 'react'
import { IfcViewerAPI } from 'web-ifc-viewer'
import { useLanguage } from './hooks/useLanguage'

interface IFCViewerProps {
  projectName: string
  onBack: () => void
}

export function IFCViewer({ projectName, onBack }: IFCViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<IfcViewerAPI | null>(null)
  const { t } = useLanguage()

  useEffect(() => {
    if (!containerRef.current) return

    const initViewer = async () => {
      try {
        const viewer = new IfcViewerAPI()
        viewerRef.current = viewer

        await viewer.IFC.setWasmPath('/wasm/')
        viewer.grid.setGrid()
        viewer.axes.setAxes()

        containerRef.current?.appendChild(viewer.WEBGL.canvas)
        window.addEventListener('resize', () => viewer.IFC.loader.ifcManager.setupThings())
      } catch (error) {
        console.error('Error initializing IFC Viewer:', error)
      }
    }

    initViewer()

    return () => {
      if (viewerRef.current?.WEBGL.canvas.parentNode === containerRef.current) {
        containerRef.current.removeChild(viewerRef.current.WEBGL.canvas)
      }
    }
  }, [])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <header style={{ padding: '16px 24px', borderBottom: '1px solid #e5e7eb', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ margin: '0 0 4px', fontSize: '20px', fontWeight: 600 }}>{projectName}</h1>
          <p style={{ margin: 0, fontSize: '13px', color: '#6b7280' }}>{t('appSubtitle')}</p>
        </div>
        <button
          onClick={onBack}
          style={{
            padding: '8px 16px',
            border: '1px solid #e5e7eb',
            borderRadius: '6px',
            background: 'white',
            cursor: 'pointer',
            fontSize: '14px'
          }}
        >
          {t('backHome')}
        </button>
      </header>

      <div ref={containerRef} style={{ flex: 1, overflow: 'hidden' }} />
    </div>
  )
}
