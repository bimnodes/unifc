// The screen for one background plan: which floor and page, the scale (two points and the real
// distance between them) and where it sits (dragged against the outline of the building).

import { useEffect, useRef, useState } from 'react'
import type { PlanEntry } from '../journeyState.ts'
import type { Level } from '../levels.ts'
import { FOOTPRINT } from './footprint.ts'
import { getPdfSnapGeometry } from './pdfSnapGeometry.ts'
import { isPdf, pdfPageCount, renderPlan, type PlanImage } from './planRender.ts'
import { distance, scaleFromTwoPoints, type Point } from './scale.ts'
import { SnapIndex } from './snap.ts'

export interface PlanDialogProps {
  plan: PlanEntry
  levels: Level[]
  t: (key: string) => string
  onChange: (patch: Partial<Pick<PlanEntry, 'levelName' | 'page' | 'scale' | 'offset'>>) => void
  onClose: () => void
}

const MEASURE_WIDTH = 520
const ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6, 8]
const PLACE = { width: 520, height: 340, pixelsPerMetre: 12 }
// The snap square, in screen pixels whatever the zoom is
const SNAP_SQUARE = 14

// What the pointer would take on the measuring picture: the snapped point of a vector PDF, if one is near. The picture is measured
// from its own corner, so scrolling does not make the lines be placed again.
function snapIn(index: SnapIndex | null, image: PlanImage | null, canvas: HTMLCanvasElement, clientX: number, clientY: number) {
  if (!image || !index) return null
  const rect = canvas.getBoundingClientRect()
  index.prepare(
    (x, y) => ({ x: (x / image.width) * rect.width, y: (1 - y / image.height) * rect.height }),
    `${rect.width},${rect.height}`
  )
  return index.find({ x: clientX - rect.left, y: clientY - rect.top })
}

export function PlanDialog({ plan, levels, t, onChange, onClose }: PlanDialogProps) {
  const file = plan.file as File
  const pdf = isPdf(file.name)
  const [pages, setPages] = useState(1)
  const [image, setImage] = useState<PlanImage | null>(null)
  const [failed, setFailed] = useState(false)
  const [points, setPoints] = useState<Point[]>([])
  const [metres, setMetres] = useState('')
  const [scaleError, setScaleError] = useState(false)
  // The measuring picture can be enlarged (and scrolled) to place the two points exactly
  const [zoomIndex, setZoomIndex] = useState(0)
  const zoom = ZOOM_STEPS[zoomIndex]
  // The snap of a vector PDF: the corner, end or point of a line under the pointer (in the drawing's units), the lines of the
  // page (read when the page is drawn) and why there are none
  // Both belong to the picture they were found for: a new picture (another page or file) makes them stale at once
  const [hoverOf, setHover] = useState<{ image: PlanImage; x: number; y: number; kind: 'vertex' | 'segment' } | null>(null)
  const [noteOf, setSnapNote] = useState<{ image: PlanImage; note: 'none' | 'tooComplex' } | null>(null)
  const hover = hoverOf?.image === image ? hoverOf : null
  const snapNote = noteOf?.image === image ? noteOf.note : null
  const snapIndex = useRef<SnapIndex | null>(null)
  const hoverFrame = useRef(0)
  // The last place the pointer was over the picture, to look again when the lines arrive after it stopped
  const pointerAt = useRef<{ canvas: HTMLCanvasElement; x: number; y: number } | null>(null)
  const measureRef = useRef<HTMLCanvasElement>(null)
  const placeRef = useRef<HTMLCanvasElement>(null)

  // How many pages a PDF has
  useEffect(() => {
    if (!pdf) return
    let alive = true
    pdfPageCount(file)
      .then(count => alive && setPages(count))
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [file, pdf])

  // The picture of the plan (again when the page changes)
  useEffect(() => {
    let alive = true
    renderPlan(file, plan.page)
      .then(result => {
        if (!alive) return
        setImage(result)
        setFailed(false)
        setPoints([])
      })
      .catch(error => {
        console.error('Could not draw the plan:', error)
        if (alive) {
          // The picture on screen must be the page chosen, not the one before it
          setImage(null)
          setPoints([])
          setFailed(true)
        }
      })
    return () => {
      alive = false
    }
  }, [file, plan.page])

  // The lines of the PDF page, read once the page is drawn (measuring is what this screen is for). A page change, another file
  // or closing the screen drops the old ones, so a late answer never snaps to the wrong page.
  useEffect(() => {
    snapIndex.current = null
    if (!pdf || !image) return
    let alive = true
    getPdfSnapGeometry(file, plan.page)
      .then(result => {
        if (!alive) return
        if (result.status === 'ready') {
          snapIndex.current = new SnapIndex(result.segments, result.vertices)
          // The pointer may already be resting on a line
          const resting = pointerAt.current
          const found = resting && snapIn(snapIndex.current, image, resting.canvas, resting.x, resting.y)
          if (found) setHover({ image, x: found.x, y: found.y, kind: found.kind })
        } else setSnapNote({ image, note: result.status })
      })
      .catch(error => console.error('Could not read the lines of the PDF:', error))
    return () => {
      alive = false
      cancelAnimationFrame(hoverFrame.current)
      snapIndex.current = null
    }
  }, [file, pdf, plan.page, image])

  // The measuring picture: the plan and the two points
  useEffect(() => {
    const canvas = measureRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context || !image) return

    const height = Math.round((MEASURE_WIDTH * image.height) / image.width)
    canvas.width = MEASURE_WIDTH * zoom
    canvas.height = Math.max(height * zoom, 1)
    context.drawImage(image.canvas, 0, 0, canvas.width, canvas.height)

    context.strokeStyle = '#dc2626'
    context.fillStyle = '#dc2626'
    context.lineWidth = 2
    const toPixel = (p: Point) => ({ x: (p.x / image.width) * canvas.width, y: (1 - p.y / image.height) * canvas.height })
    points.forEach(point => {
      const { x, y } = toPixel(point)
      context.beginPath()
      context.arc(x, y, 5, 0, Math.PI * 2)
      context.fill()
    })
    if (points.length === 2) {
      const [a, b] = points.map(toPixel)
      context.beginPath()
      context.moveTo(a.x, a.y)
      context.lineTo(b.x, b.y)
      context.stroke()
    }

    // The square of the snap, drawn here and not on the picture of the plan itself
    if (hover) {
      const { x, y } = toPixel(hover)
      const size = (SNAP_SQUARE * canvas.width) / (canvas.getBoundingClientRect().width || canvas.width)
      context.strokeStyle = '#ea580c'
      context.fillStyle = 'rgba(234, 88, 12, 0.12)'
      context.lineWidth = size / 7
      context.fillRect(x - size / 2, y - size / 2, size, size)
      context.strokeRect(x - size / 2, y - size / 2, size, size)
    }
  }, [image, points, zoom, hover])

  // The placing picture: the outline of the building, the floor origin, and the plan where it sits
  useEffect(() => {
    const canvas = placeRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return

    const ppm = PLACE.pixelsPerMetre
    const cx = PLACE.width / 2
    const cy = PLACE.height / 2
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#f1f5f9'
    context.fillRect(0, 0, canvas.width, canvas.height)

    if (image) {
      const w = image.width * plan.scale * ppm
      const h = image.height * plan.scale * ppm
      context.globalAlpha = 0.75
      context.drawImage(image.canvas, cx + plan.offset.x * ppm, cy - plan.offset.y * ppm - h, w, h)
      context.globalAlpha = 1
    }

    context.strokeStyle = '#2563eb'
    context.lineWidth = 2
    context.setLineDash([8, 5])
    context.strokeRect(cx - (FOOTPRINT.width * ppm) / 2, cy - (FOOTPRINT.depth * ppm) / 2, FOOTPRINT.width * ppm, FOOTPRINT.depth * ppm)
    context.setLineDash([])
    context.strokeStyle = '#0f172a'
    context.beginPath()
    context.moveTo(cx - 8, cy)
    context.lineTo(cx + 8, cy)
    context.moveTo(cx, cy - 8)
    context.lineTo(cx, cy + 8)
    context.stroke()
  }, [image, plan.scale, plan.offset.x, plan.offset.y])

  const snapAt = (canvas: HTMLCanvasElement, clientX: number, clientY: number) => snapIn(snapIndex.current, image, canvas, clientX, clientY)

  const moveOver = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const { currentTarget: canvas, clientX, clientY } = event
    pointerAt.current = { canvas, x: clientX, y: clientY }
    cancelAnimationFrame(hoverFrame.current)
    hoverFrame.current = requestAnimationFrame(() => {
      const found = snapAt(canvas, clientX, clientY)
      const next = found && image ? { image, x: found.x, y: found.y, kind: found.kind } : null
      setHover(current => (current?.x === next?.x && current?.y === next?.y && current?.kind === next?.kind ? current : next))
    })
  }

  const leave = () => {
    pointerAt.current = null
    cancelAnimationFrame(hoverFrame.current)
    setHover(null)
  }

  const measure = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!image) return
    const rect = event.currentTarget.getBoundingClientRect()
    // The same point the square shows (found again here, so a click with no move before it takes it too)
    const snapped = snapAt(event.currentTarget, event.clientX, event.clientY)
    const point = snapped ? { x: snapped.x, y: snapped.y } : {
      x: ((event.clientX - rect.left) / rect.width) * image.width,
      y: (1 - (event.clientY - rect.top) / rect.height) * image.height,
    }
    setScaleError(false)
    setPoints(current => (current.length >= 2 ? [point] : [...current, point]))
  }

  const apply = () => {
    // A plain number with a point or a comma ("12", "3,5"), nothing else
    const typed = /^\s*\d+([.,]\d+)?\s*$/.test(metres) ? Number.parseFloat(metres.replace(',', '.')) : Number.NaN
    const scale = points.length === 2 ? scaleFromTwoPoints(points[0], points[1], typed) : null
    if (scale === null) {
      setScaleError(true)
      return
    }
    setScaleError(false)
    onChange({ scale })
  }

  const drag = useRef<{ x: number; y: number } | null>(null)
  // Where the plan is during a drag, kept here so quick moves do not start from an old position
  const dragged = useRef(plan.offset)

  // Escape closes this screen wherever the focus is (clicking a picture leaves it on the page body),
  // and never reaches the journey behind, which would ask to leave
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }

    window.addEventListener('keydown', onEscape, true)
    return () => window.removeEventListener('keydown', onEscape, true)
  }, [onClose])

  const stopKeys = (event: React.KeyboardEvent) => {
    // Enter confirms inside this screen; it does not move the journey on
    if (event.key === 'Enter') {
      event.stopPropagation()
    } else if (event.key === 'Tab') {
      // Tab stays inside the screen
      const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), select, input'))
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  const measured = points.length === 2 ? distance(points[0], points[1]) : null

  return (
    <div className="journey-overlay">
      <div className="journey-dialog journey-plan-dialog" role="dialog" aria-modal="true" aria-labelledby="journey-plan-title" data-testid="plan-dialog" tabIndex={-1} onKeyDown={stopKeys}>
        <h2 id="journey-plan-title">{`${t('journey.plan.title')}: ${file.name}`}</h2>

        <div className="journey-two">
          <div className="journey-field">
            <label htmlFor="plan-level">{t('journey.plan.floor')}</label>
            <select id="plan-level" data-testid="plan-level" value={plan.levelName} onChange={event => onChange({ levelName: event.target.value })}>
              {!levels.some(level => level.name === plan.levelName) && (
                <option value={plan.levelName} disabled>
                  {`${plan.levelName} (${t('journey.plan.noFloor')})`}
                </option>
              )}
              {levels.map(level => (
                <option key={level.name} value={level.name}>
                  {level.name}
                </option>
              ))}
            </select>
          </div>
          {pdf && (
            <div className="journey-field">
              <label htmlFor="plan-page">{t('journey.plan.page')}</label>
              <select id="plan-page" data-testid="plan-page" value={plan.page ?? 1} onChange={event => onChange({ page: Number(event.target.value) })}>
                {Array.from({ length: pages }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {`${i + 1} / ${pages}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {failed && (
          <p className="journey-error" role="alert" data-testid="plan-error">
            {t('journey.plan.loadError')}
          </p>
        )}

        <h3>{t('journey.plan.measure')}</h3>
        <p className="journey-sub">{t('journey.plan.measureHint')}</p>
        <div className="journey-plan-zoom" role="group" aria-label={t('journey.plan.zoom')}>
          <button type="button" className="journey-round" data-testid="plan-zoom-out" aria-label={t('journey.plan.zoomOut')} disabled={zoomIndex === 0} onClick={() => setZoomIndex(index => Math.max(0, index - 1))}>
            −
          </button>
          <output data-testid="plan-zoom" data-zoom={zoom}>{`${Math.round(zoom * 100)} %`}</output>
          <button type="button" className="journey-round" data-testid="plan-zoom-in" aria-label={t('journey.plan.zoomIn')} disabled={zoomIndex === ZOOM_STEPS.length - 1} onClick={() => setZoomIndex(index => Math.min(ZOOM_STEPS.length - 1, index + 1))}>
            +
          </button>
        </div>
        {pdf && snapNote && (
          <p className="journey-sub" role="status" data-testid="plan-snap-note">
            {t(snapNote === 'none' ? 'journey.plan.noSnap' : 'journey.plan.snapTooBig')}
          </p>
        )}
        <div className="journey-plan-scroll">
          <canvas
            ref={measureRef}
            className="journey-plan-canvas journey-plan-measure"
            style={{ width: `${zoom * 100}%`, maxWidth: 'none' }}
            data-testid="plan-measure"
            data-points={points.length}
            data-snap={hover ? `${hover.x.toFixed(2)},${hover.y.toFixed(2)},${hover.kind}` : ''}
            onClick={measure}
            onMouseMove={moveOver}
            onMouseLeave={leave}
          />
        </div>
        <div className="journey-two">
          <div className="journey-field">
            <label htmlFor="plan-metres">{t('journey.plan.distance')}</label>
            <input id="plan-metres" data-testid="plan-metres" inputMode="decimal" value={metres} onChange={event => setMetres(event.target.value)} />
          </div>
          <button type="button" className="journey-primary" data-testid="plan-apply" disabled={points.length !== 2} onClick={apply}>
            {t('journey.plan.apply')}
          </button>
        </div>
        {measured !== null && <p className="journey-sub">{`${t('journey.plan.measured')}: ${measured.toFixed(2)}`}</p>}
        {scaleError && (
          <p className="journey-error" role="alert" data-testid="plan-scale-error">
            {t('journey.plan.scaleError')}
          </p>
        )}
        <p className="journey-sub" data-testid="plan-scale" data-scale={plan.scale}>
          {`${t('journey.plan.scale')}: ${plan.scale.toPrecision(4)}`}
        </p>

        <h3>{t('journey.plan.place')}</h3>
        <p className="journey-sub">{t('journey.plan.placeHint')}</p>
        <canvas
          ref={placeRef}
          width={PLACE.width}
          height={PLACE.height}
          className="journey-plan-canvas"
          data-testid="plan-place"
          data-offset={`${plan.offset.x.toFixed(3)},${plan.offset.y.toFixed(3)}`}
          onPointerDown={event => {
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { x: event.clientX, y: event.clientY }
            dragged.current = plan.offset
          }}
          onPointerMove={event => {
            if (!drag.current) return
            const rect = event.currentTarget.getBoundingClientRect()
            // Screen pixels to canvas pixels to metres; the screen's down is the plan's south
            const k = PLACE.width / rect.width / PLACE.pixelsPerMetre
            dragged.current = { x: dragged.current.x + (event.clientX - drag.current.x) * k, y: dragged.current.y - (event.clientY - drag.current.y) * k }
            onChange({ offset: dragged.current })
            drag.current = { x: event.clientX, y: event.clientY }
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        />

        <div className="journey-dialog-actions">
          <button type="button" className="journey-primary" data-testid="plan-done" autoFocus onClick={onClose}>
            {t('journey.plan.done')}
          </button>
        </div>
      </div>
    </div>
  )
}
