import { useRef, useState } from 'react'
import './SectionSlider.css'

interface SectionSliderProps {
  // Height range the handles can move in, in metres (the lower level's height up to the upper level's)
  min: number
  max: number
  // The two handles: lower and upper height
  value: [number, number]
  // The handles never come closer than this
  gap: number
  onChange: (value: [number, number]) => void
  label: string
}

// A vertical slider with two handles at the left edge of the viewer: it shortens vertically the box the 3D view is cut to
export function SectionSlider({ min, max, value, gap, onChange, label }: SectionSliderProps) {
  const track = useRef<HTMLDivElement>(null)
  // Faint until the pointer is over it; it stays lit while a handle is being dragged
  const [dragging, setDragging] = useState(false)
  const span = Math.max(max - min, 1e-6)
  const pct = (height: number) => ((height - min) / span) * 100
  const minGap = Math.min(gap, span)

  const drag = (which: 0 | 1) => (event: React.PointerEvent<HTMLButtonElement>) => {
    const element = track.current
    if (!element) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
    const rect = element.getBoundingClientRect()
    const move = (clientY: number) => {
      const height = min + (1 - Math.min(1, Math.max(0, (clientY - rect.top) / rect.height))) * span
      if (which === 0) onChange([Math.min(Math.max(height, min), value[1] - minGap), value[1]])
      else onChange([value[0], Math.max(Math.min(height, max), value[0] + minGap)])
    }
    const onMove = (e: PointerEvent) => move(e.clientY)
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      setDragging(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
  }

  const key = (which: 0 | 1) => (event: React.KeyboardEvent) => {
    const step = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 0.1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -0.1 : 0
    if (!step) return
    event.preventDefault()
    if (which === 0) onChange([Math.min(Math.max(value[0] + step, min), value[1] - minGap), value[1]])
    else onChange([value[0], Math.max(Math.min(value[1] + step, max), value[0] + minGap)])
  }

  return (
    <div className={`section-slider${dragging ? ' dragging' : ''}`} data-testid="section-slider" aria-label={label}>
      <span className="section-slider-value">{(value[1] - min).toFixed(2)} m</span>
      <div className="section-slider-track" ref={track}>
        <div className="section-slider-fill" style={{ bottom: `${pct(value[0])}%`, top: `${100 - pct(value[1])}%` }} />
        {([0, 1] as const).map(which => (
          <button
            key={which}
            type="button"
            className="section-slider-handle"
            data-testid={which === 0 ? 'section-slider-low' : 'section-slider-high'}
            role="slider"
            aria-orientation="vertical"
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={value[which]}
            style={{ bottom: `${pct(value[which])}%` }}
            onPointerDown={drag(which)}
            onKeyDown={key(which)}
          />
        ))}
      </div>
      <span className="section-slider-value">{(value[0] - min).toFixed(2)} m</span>
    </div>
  )
}
