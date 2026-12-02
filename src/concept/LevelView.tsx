// P2.0 prototype: the «Ansicht» of an Ebene. The whole panel becomes a blank viewer: the Ebene's name top left, the buttons «Grundriss» and «3D», and the
// way back to the structure. In 3D the view cube and the vertical slider are the viewer's own, as the main viewer has them; the floor plan has neither
// (it is 2D, as in the main viewer). There is no geometry yet: the scene is empty and white.
import { useEffect, useRef, useState } from 'react'
import { IfcViewerAPI } from 'web-ifc-viewer'
import { Color } from 'three'
import { useLanguage } from '../hooks/useLanguage'
import { SectionSlider } from '../SectionSlider'
import { ViewCube } from '../ViewCube'
import './LevelView.css'

const TEXT = {
  de: { plan: 'Grundriss', view3d: '3D', back: 'Zurück zur Struktur', cut: 'Vertikaler Schnitt', modes: 'Darstellung' },
  en: { plan: 'Floor plan', view3d: '3D', back: 'Back to the structure', cut: 'Vertical cut', modes: 'View' },
  es: { plan: 'Planta', view3d: '3D', back: 'Volver a la estructura', cut: 'Corte vertical', modes: 'Vista' },
}

const SLICE_GAP = 0.3
const NEXT_STOREY = 3
// The size of the empty floor plan on first sight, in metres
const PLAN_SPAN = 20
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

interface Props {
  // «Ebene | 00 | +0 mm» and its name, as the structure shows them
  kindLabel: string
  code: string
  height: string
  name: string
  // The height of the Ebene and of the one above it (null: the last one), in metres
  elevation: number
  upper: number | null
  onClose: () => void
}

export function LevelView({ kindLabel, code, height, name, elevation, upper, onClose }: Props) {
  const { language, t } = useLanguage()
  const tx = TEXT[language as keyof typeof TEXT] ?? TEXT.de
  const [mode, setMode] = useState<'plan' | '3d'>('3d')
  const host = useRef<HTMLDivElement>(null)
  const [viewer, setViewer] = useState<IfcViewerAPI | null>(null)
  const free = useRef<{ mouse: Record<string, number>; touch: Record<string, number> } | null>(null)
  const zoomAll = useRef<() => void>(() => undefined)

  // The slider goes from this Ebene up to the next one (3 m when it is the last)
  const top = upper !== null && upper > elevation ? upper : elevation + NEXT_STOREY
  const [slice, setSlice] = useState<[number, number]>([elevation, top])

  // The viewer: its own, white and with nothing in it (no grid, no axes)
  useEffect(() => {
    const element = host.current
    if (!element) return
    let alive = true
    let made: IfcViewerAPI | null = null
    try {
      made = new IfcViewerAPI({ container: element })
      const scene = (made as any).context?.scene?.scene
      if (scene) scene.background = new Color(0xffffff)
      element.style.backgroundColor = 'white'
    } catch (error) {
      console.error('Could not start the viewer:', error)
    }
    if (alive && made) setViewer(made)
    return () => {
      alive = false
      setViewer(null)
      // dispose() is async: a rejection must not escape
      void Promise.resolve()
        .then(() => (made as any)?.dispose?.())
        .catch(() => undefined)
      element.replaceChildren()
    }
  }, [])

  // 3D: free turning, perspective, looking at the Ebene from a corner. Floor plan: straight from above, orthographic, the mouse moves the view instead of turning it.
  useEffect(() => {
    const context = (viewer as any)?.context
    const camera = context?.ifcCamera
    const controls = camera?.cameraControls
    if (!camera || !controls) return
    let alive = true
    const saved = free.current ?? (free.current = { mouse: { ...controls.mouseButtons }, touch: { ...controls.touches } })

    const run = async () => {
      if (mode === '3d') {
        Object.assign(controls.mouseButtons, saved.mouse)
        Object.assign(controls.touches, saved.touch)
        camera.projection = 0
        await nextFrame()
        if (!alive) return
        const look = () => void controls.setLookAt(14, elevation + 10, 14, 0, elevation, 0, false)
        look()
        zoomAll.current = look
        return
      }
      controls.mouseButtons.left = 2 // TRUCK
      controls.mouseButtons.right = 2
      controls.touches.one = 64 // TOUCH_TRUCK
      controls.touches.two = 512 // TOUCH_ZOOM
      controls.touches.three = 0
      camera.projection = 1
      await nextFrame()
      if (!alive) return
      const frame = () => {
        void controls.setLookAt(0, elevation + 100, 0.001, 0, elevation, 0, false)
        const ortho = camera.orthographicCamera
        void controls.zoomTo(Math.min((ortho.top - ortho.bottom) / (PLAN_SPAN * 1.1), (ortho.right - ortho.left) / (PLAN_SPAN * 1.1)), false)
      }
      frame()
      zoomAll.current = frame
    }
    void run()
    return () => {
      alive = false
    }
  }, [viewer, mode, elevation])

  return (
    <div className="lv" data-testid="level-view">
      <header className="lv-head">
        <div className="lv-title" data-testid="level-view-title">
          <span className="lv-kind">
            {kindLabel}
            <span className="lv-bar" aria-hidden="true" />
            {code}
            <span className="lv-bar" aria-hidden="true" />
            <span className="lv-height">{height}</span>
          </span>
          <span className="lv-name">{name}</span>
        </div>
        <div className="lv-modes" role="group" aria-label={tx.modes}>
          <button type="button" className={`lv-mode${mode === 'plan' ? ' is-on' : ''}`} data-testid="level-view-plan" aria-pressed={mode === 'plan'} onClick={() => setMode('plan')}>
            {tx.plan}
          </button>
          <button type="button" className={`lv-mode${mode === '3d' ? ' is-on' : ''}`} data-testid="level-view-3d" aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>
            {tx.view3d}
          </button>
        </div>
        <button type="button" className="anl-btn lv-back" data-testid="level-view-back" onClick={onClose}>
          {tx.back}
        </button>
      </header>
      <div className="lv-body">
        <div ref={host} className="lv-canvas" data-testid="level-view-canvas" data-mode={mode} />
        {mode === '3d' && (
          <div className="lv-tools">
            <div className="lv-cube">
              <ViewCube context={(viewer as any)?.context} />
            </div>
            <SectionSlider min={elevation} max={top} value={slice} gap={SLICE_GAP} label={tx.cut} onChange={setSlice} />
          </div>
        )}
        {mode === 'plan' && (
          <button type="button" className="lv-zoom" data-testid="level-view-zoom-all" title={t('viewer.zoomAll')} onClick={() => zoomAll.current()}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            </svg>
            {t('viewer.zoomAll')}
          </button>
        )}
      </div>
    </div>
  )
}
