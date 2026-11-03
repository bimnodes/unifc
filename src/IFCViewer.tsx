import { useEffect, useRef } from 'react'
import { IfcViewerAPI } from 'web-ifc-viewer'
import { Color } from 'three'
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
        const viewer = new IfcViewerAPI({
          container: containerRef.current as HTMLDivElement
        })
        viewerRef.current = viewer

        await viewer.IFC.setWasmPath('/wasm/')
        viewer.grid.setGrid()
        viewer.axes.setAxes()

        console.log('Initializing IFC viewer')
        const context = (viewer as any).context
        const renderer = context?.renderer
        const canvas = context?.canvas

        console.log('renderer exists:', !!renderer)
        console.log('canvas exists:', !!canvas)
        console.log('renderer type:', typeof renderer)
        console.log('renderer.domElement:', (renderer as any)?.domElement)
        console.log('renderer.context:', (renderer as any)?.context)

        if (canvas) {
          canvas.style.backgroundColor = 'white'
          console.log('Canvas background style set')
        }

        if (renderer) {
          const gl = (renderer as any).context
          if (gl) {
            gl.clearColor(1, 1, 1, 1)
            console.log('Set WebGL clear color via renderer.context')
          }
        }

        containerRef.current!.style.backgroundColor = 'white'
        console.log('Container background set')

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
