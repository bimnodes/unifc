// P2.0 prototype: the «Ansicht» of an Ebene. The whole panel becomes a blank viewer with no header of its own: the Ebene's name (only the name) and its buttons «3D», «Grundriss», «Schema» and
// the way back to the structure sit in the page header, left of the save button (`headerSlot`), the name apart from the buttons by a bar. In 3D the view cube and the vertical slider are the viewer's own, as the main viewer has them; the floor plan has neither
// (it is 2D, as in the main viewer). «Schema» is blank for now, seen from above like the floor plan, with neither. There is no geometry yet: the scene is empty and white.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IfcViewerAPI } from 'web-ifc-viewer'
import { Color } from 'three'
import { useLanguage } from '../hooks/useLanguage'
import { SectionSlider } from '../SectionSlider'
import { ViewCube } from '../ViewCube'
import './LevelView.css'

const TEXT = {
  de: { plan: 'Grundriss', schema: 'Schema', view3d: '3D', back: 'Zurück zur Struktur', cut: 'Vertikaler Schnitt', modes: 'Darstellung', noRooms: 'Keine Räume' },
  en: { plan: 'Floor plan', schema: 'Schematic', view3d: '3D', back: 'Back to the structure', cut: 'Vertical cut', modes: 'View', noRooms: 'No rooms' },
  es: { plan: 'Planta', schema: 'Esquema', view3d: '3D', back: 'Volver a la estructura', cut: 'Corte vertical', modes: 'Vista', noRooms: 'Sin habitaciones' },
}

const SLICE_GAP = 0.3
const NEXT_STOREY = 3
// The size of the empty floor plan on first sight, in metres
const PLAN_SPAN = 20
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

// The Räume the Schema shows: one group per Ebene (a Gebäude has several, each with its label; an Ebene has one without)
export interface SchemaGroup {
  id: string
  label: string
  // The height of the Ebene, written («+3000 mm»)
  height: string
  rooms: { id: string; name: string; number: string }[]
}

// The biggest the Schema is drawn at when there is room to spare
const SCHEMA_MAX_SCALE = 1.5
const SCHEMA_ZOOM_MIN = 0.05
const SCHEMA_ZOOM_MAX = 8

interface Props {
  name: string
  // The height of the Ebene and of the one above it (null: the last one), in metres
  elevation: number
  upper: number | null
  // A place in the page header, left of the save button: the buttons «3D», «Grundriss» and «Zurück zur Struktur» go there
  headerSlot: HTMLElement | null
  groups: SchemaGroup[]
  onClose: () => void
}

export function LevelView({ name, elevation, upper, headerSlot, groups, onClose }: Props) {
  const { language, t } = useLanguage()
  const tx = TEXT[language as keyof typeof TEXT] ?? TEXT.de
  const [mode, setMode] = useState<'plan' | 'schema' | '3d'>('plan')
  const host = useRef<HTMLDivElement>(null)
  const [viewer, setViewer] = useState<IfcViewerAPI | null>(null)
  const free = useRef<{ mouse: Record<string, number>; touch: Record<string, number> } | null>(null)
  const zoomAll = useRef<() => void>(() => undefined)
  // Schema: the cards are drawn at their natural size and scaled as one to fit the whole area, centred
  const schemaArea = useRef<HTMLDivElement>(null)
  const schemaFit = useRef<HTMLDivElement>(null)
  const [schemaScale, setSchemaScale] = useState(1)
  // What the person did with the Schema (zoom with the wheel, move by dragging): null = still the fitted, centred drawing. x and y are the offset from the centre, in pixels
  const [schemaView, setSchemaView] = useState<{ scale: number; x: number; y: number } | null>(null)
  const schemaShown = schemaView ?? { scale: schemaScale, x: 0, y: 0 }
  const schemaShownRef = useRef(schemaShown)
  schemaShownRef.current = schemaShown
  const drag = useRef<{ x: number; y: number } | null>(null)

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

  useLayoutEffect(() => {
    const area = schemaArea.current
    const fit = schemaFit.current
    if (mode !== 'schema' || !area || !fit) return
    const measure = () => {
      const margin = 48
      const width = fit.offsetWidth
      const height = fit.offsetHeight
      if (width === 0 || height === 0) return
      setSchemaScale(Math.min(SCHEMA_MAX_SCALE, (area.clientWidth - margin) / width, (area.clientHeight - margin) / height))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(fit)
    return () => observer.disconnect()
  }, [mode, groups])

  // Zoom with the wheel around the pointer; leaving and entering the Schema starts from the fitted drawing again
  useEffect(() => {
    setSchemaView(null)
  }, [mode])
  useEffect(() => {
    const area = schemaArea.current
    if (mode !== 'schema' || !area) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = area.getBoundingClientRect()
      const px = event.clientX - box.left - box.width / 2
      const py = event.clientY - box.top - box.height / 2
      const now = schemaShownRef.current
      const scale = Math.min(SCHEMA_ZOOM_MAX, Math.max(SCHEMA_ZOOM_MIN, now.scale * Math.exp(-event.deltaY * 0.0015)))
      const ratio = scale / now.scale
      setSchemaView({ scale, x: px - (px - now.x) * ratio, y: py - (py - now.y) * ratio })
    }
    area.addEventListener('wheel', onWheel, { passive: false })
    return () => area.removeEventListener('wheel', onWheel)
  }, [mode])

  // In the page header, left of the save button; if that place is not there, they stay in the panel's own header so they never go missing
  const toolbar = (
    <>
      <div className="lv-title" data-testid="level-view-title">
        <span className="lv-name">{name}</span>
      </div>
      <span className="lv-sep" aria-hidden="true" />
      <div className="lv-modes" role="group" aria-label={tx.modes}>
        <button type="button" className={`lv-mode${mode === '3d' ? ' is-on' : ''}`} data-testid="level-view-3d" aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>
          {tx.view3d}
        </button>
        <button type="button" className={`lv-mode${mode === 'plan' ? ' is-on' : ''}`} data-testid="level-view-plan" aria-pressed={mode === 'plan'} onClick={() => setMode('plan')}>
          {tx.plan}
        </button>
        <button type="button" className={`lv-mode${mode === 'schema' ? ' is-on' : ''}`} data-testid="level-view-schema" aria-pressed={mode === 'schema'} onClick={() => setMode('schema')}>
          {tx.schema}
        </button>
      </div>
      <button type="button" className="anl-btn lv-back" data-testid="level-view-back" onClick={onClose}>
        {tx.back}
      </button>
    </>
  )

  return (
    <div className="lv" data-testid="level-view">
      {headerSlot && createPortal(toolbar, headerSlot)}
      {!headerSlot && <header className="lv-head lv-fallback">{toolbar}</header>}
      <div className="lv-body">
        <div ref={host} className="lv-canvas" data-testid="level-view-canvas" data-mode={mode} />
        {mode === 'schema' && (
          <div
            ref={schemaArea}
            className="lv-schema"
            data-testid="level-view-schema-area"
            onPointerDown={event => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = { x: event.clientX, y: event.clientY }
            }}
            onPointerMove={event => {
              const from = drag.current
              if (!from) return
              const now = schemaShownRef.current
              drag.current = { x: event.clientX, y: event.clientY }
              setSchemaView({ ...now, x: now.x + event.clientX - from.x, y: now.y + event.clientY - from.y })
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}>
            <div ref={schemaFit} className="lv-schema-fit" style={{ transform: `translate(${schemaShown.x}px, ${schemaShown.y}px) scale(${schemaShown.scale})` }}>
              {groups.every(group => group.rooms.length === 0) && <p className="lv-schema-empty">{tx.noRooms}</p>}
              {groups.filter(group => group.rooms.length > 0).map(group => (
                <div key={group.id} className="lv-schema-group">
                  <div className="lv-schema-band is-left" data-testid="schema-level-name">
                    <span>{group.label}</span>
                  </div>
                  <div className="lv-schema-row">
                    {group.rooms.map(room => (
                      <div key={room.id} className="lv-room" data-testid="schema-room">
                        <span className="lv-room-number">{room.number || '–'}</span>
                        <span className="lv-room-name">{room.name}</span>
                      </div>
                    ))}
                    <div className="lv-level-mark" data-testid="schema-level-height">
                      <span className="lv-level-text">{group.height}</span>
                      <div className="lv-level-base" aria-hidden="true">
                        {/* The line and the triangle share one row and one height: the line is the triangle's own top edge carried to the left */}
                        <svg className="lv-level-rule" height="9">
                          <line x1="0" x2="100%" y1="1" y2="1" stroke="currentColor" strokeWidth="1.5" />
                        </svg>
                        <svg className="lv-level-tri" viewBox="0 0 10 9" width="10" height="9">
                          <path d="M1 1H9L5 8.25z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                        </svg>
                      </div>
                    </div>
                  </div>
                  <div className="lv-schema-band is-right">
                    <span>{group.label}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {mode === '3d' && (
          <div className="lv-tools">
            <div className="lv-cube">
              <ViewCube context={(viewer as any)?.context} />
            </div>
            <SectionSlider min={elevation} max={top} value={slice} gap={SLICE_GAP} label={tx.cut} onChange={setSlice} />
          </div>
        )}
        {(mode === 'plan' || mode === 'schema') && (
          <button type="button" className="lv-zoom" data-testid="level-view-zoom-all" title={t('viewer.zoomAll')} onClick={() => (mode === 'schema' ? setSchemaView(null) : zoomAll.current())}>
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
