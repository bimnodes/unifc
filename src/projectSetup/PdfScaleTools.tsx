import { useEffect, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { formatUnit, parseUnit, unitOf, type ProjectUnits } from './units'

// What the viewer shows over a plan (PDF, DXF) that was clicked: its name and the way into scaling it

interface PdfBarProps {
  name: string
  // 0: only picked; 1 and 2: waiting for that point
  point: 0 | 1 | 2
  onStart: () => void
  onCancel: () => void
}

export function PdfBar({ name, point, onStart, onCancel }: PdfBarProps) {
  const { t } = useLanguage()

  return (
    <div className="ps-pdfbar" data-testid="pdf-bar" onMouseDown={event => event.stopPropagation()}>
      <span className="ps-pdfbar-name" title={name}>
        {name}
      </span>
      {point === 0 ? (
        <button type="button" data-testid="pdf-scale-start" onClick={onStart}>
          {t('plans.pdf.scale')}
        </button>
      ) : (
        <span className="ps-pdfbar-step" data-testid="pdf-step">
          {t(`plans.pdf.point${point}`)}
        </span>
      )}
      <button type="button" className="ps-pdfbar-close" aria-label={t('plans.pdf.close')} title={t('plans.pdf.close')} onClick={onCancel}>
        ×
      </button>
    </div>
  )
}

interface DistanceDialogProps {
  // Distance between the two points on the plan as it is now, in metres
  measured: number
  units: ProjectUnits
  // The real distance in metres; false when it gives a scale that cannot be right
  onApply: (metres: number) => boolean
  onCancel: () => void
}

// Asks the real distance between the two points; pressing outside it or Escape drops the measure
export function DistanceDialog({ measured, units, onApply, onCancel }: DistanceDialogProps) {
  const { t } = useLanguage()
  const symbol = unitOf(units, 'length').symbol
  const [text, setText] = useState('')
  const metres = parseUnit(text, units, 'length')
  const valid = metres !== null && metres > 0

  const [error, setError] = useState(false)
  const apply = () => {
    if (valid) setError(!onApply(metres))
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="ps-vd-backdrop" data-testid="distance-backdrop" onMouseDown={onCancel}>
      <div className="ps-vd" role="dialog" aria-label={t('plans.pdf.distance')} data-testid="distance-dialog" onMouseDown={event => event.stopPropagation()}>
        <header className="ps-vd-head">
          <span className="ps-vd-badge">PDF</span>
          <div>
            <h3>{t('plans.pdf.distance')}</h3>
            <p>{t('plans.pdf.scale')}</p>
          </div>
        </header>
        <div className="ps-vd-body">
          <div className="ps-vd-field">
            <span className="ps-vd-dot" style={{ background: '#ea580c', borderColor: '#ea580c' }} />
            <span className="ps-vd-label">{t('plans.pdf.measured')}</span>
            <span className="ps-vd-input">
              <strong data-testid="distance-measured">{formatUnit(measured, units, 'length')}</strong>
              <em>{symbol}</em>
            </span>
          </div>
          <div className="ps-vd-field">
            <span className="ps-vd-dot" style={{ background: '#65a30d', borderColor: '#65a30d' }} />
            <span className="ps-vd-label">{t('plans.pdf.real')}</span>
            <span className="ps-vd-input">
              <input
                autoFocus
                type="text"
                inputMode="decimal"
                value={text}
                data-testid="distance-input"
                onChange={event => {
                  setText(event.target.value)
                  setError(false)
                }}
                onKeyDown={event => event.key === 'Enter' && apply()}
              />
              <em>{symbol}</em>
            </span>
          </div>
          {error && <p className="ps-vd-error">{t('plans.pdf.invalid')}</p>}
          <p className="ps-vd-lockinfo">{t('plans.pdf.allViews')}</p>
        </div>
        <footer className="ps-vd-foot">
          <button className="ps-vd-apply" data-testid="distance-apply" disabled={!valid} onClick={apply}>
            {t('plans.apply')}
          </button>
        </footer>
      </div>
    </div>
  )
}
