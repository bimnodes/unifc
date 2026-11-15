// The screen for one background plan: which floor and page, the scale (two points and the real
// distance between them) and where it sits (dragged against the outline of the building).

import { useEffect, useRef, useState } from 'react'
import type { PlanEntry } from '../journeyState.ts'
import type { Level } from '../levels.ts'
import { FOOTPRINT } from './footprint.ts'
import { isPdf, pdfPageCount, renderPlan, type PlanImage } from './planRender.ts'
import { distance, scaleFromTwoPoints, type Point } from './scale.ts'

export interface PlanDialogProps {
  plan: PlanEntry
  levels: Level[]
  t: (key: string) => string
  onChange: (patch: Partial<Pick<PlanEntry, 'levelName' | 'page' | 'scale' | 'offset'>>) => void
  onClose: () => void
}

const MEASURE_WIDTH = 520
const PLACE = { width: 520, height: 340, pixelsPerMetre: 12 }

export function PlanDialog({ plan, levels, t, onChange, onClose }: PlanDialogProps) {
  const file = plan.file as File
  const pdf = isPdf(file.name)
  const [pages, setPages] = useState(1)
  const [image, setImage] = useState<PlanImage | null>(null)
  const [failed, setFailed] = useState(false)
  const [points, setPoints] = useState<Point[]>([])
  const [metres, setMetres] = useState('')
  const [scaleError, setScaleError] = useState(false)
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
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [file, plan.page])

  // The measuring picture: the plan and the two points
  useEffect(() => {
    const canvas = measureRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context || !image) return

    const height = Math.round((MEASURE_WIDTH * image.height) / image.width)
    canvas.width = MEASURE_WIDTH
    canvas.height = Math.max(height, 1)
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
  }, [image, points])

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

  const measure = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!image) return
    const rect = event.currentTarget.getBoundingClientRect()
    const point = {
      x: ((event.clientX - rect.left) / rect.width) * image.width,
      y: (1 - (event.clientY - rect.top) / rect.height) * image.height,
    }
    setScaleError(false)
    setPoints(current => (current.length >= 2 ? [point] : [...current, point]))
  }

  const apply = () => {
    const scale = points.length === 2 ? scaleFromTwoPoints(points[0], points[1], Number.parseFloat(metres.replace(',', '.'))) : null
    if (scale === null) {
      setScaleError(true)
      return
    }
    setScaleError(false)
    onChange({ scale })
  }

  const drag = useRef<{ x: number; y: number } | null>(null)

  const stopKeys = (event: React.KeyboardEvent) => {
    // Escape and Enter belong to this screen, not to the journey behind it
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Enter') {
      event.stopPropagation()
    }
  }

  const measured = points.length === 2 ? distance(points[0], points[1]) : null

  return (
    <div className="journey-overlay">
      <div className="journey-dialog journey-plan-dialog" role="dialog" aria-modal="true" aria-labelledby="journey-plan-title" data-testid="plan-dialog" onKeyDown={stopKeys}>
        <h2 id="journey-plan-title">{`${t('journey.plan.title')}: ${file.name}`}</h2>

        <div className="journey-two">
          <div className="journey-field">
            <label htmlFor="plan-level">{t('journey.plan.floor')}</label>
            <select id="plan-level" data-testid="plan-level" value={plan.levelName} onChange={event => onChange({ levelName: event.target.value })}>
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
        <canvas ref={measureRef} className="journey-plan-canvas" data-testid="plan-measure" data-points={points.length} onClick={measure} />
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
          }}
          onPointerMove={event => {
            if (!drag.current) return
            const rect = event.currentTarget.getBoundingClientRect()
            // Screen pixels to canvas pixels to metres; the screen's down is the plan's south
            const k = PLACE.width / rect.width / PLACE.pixelsPerMetre
            onChange({ offset: { x: plan.offset.x + (event.clientX - drag.current.x) * k, y: plan.offset.y - (event.clientY - drag.current.y) * k } })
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
