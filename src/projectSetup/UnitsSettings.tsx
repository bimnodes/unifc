import { useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { DEFAULT_UNITS, UNIT_DEFINITIONS, UNIT_KINDS, sameUnits, type ProjectUnits, type UnitKind } from './units'

interface UnitsSettingsProps {
  units: ProjectUnits
  // Undefined: the project cannot be edited here (a file too big to rewrite)
  onChange?: (kind: UnitKind, id: string) => void
  onReset?: () => void
}

// Body of the Settings section: the units the whole project is shown and edited in
export function UnitsSettings({ units, onChange, onReset }: UnitsSettingsProps) {
  const { t } = useLanguage()
  // Folded until the user opens it
  const [open, setOpen] = useState(false)

  return (
    <div className="ps-card ps-set-group" data-testid="settings-units">
      <button type="button" className="ps-set-head" aria-expanded={open} data-testid="settings-units-head" onClick={() => setOpen(current => !current)}>
        <svg className="ps-obj-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true" style={{ transform: open ? 'rotate(90deg)' : undefined, marginTop: 0 }}>
          <path d="M9 6l6 6-6 6" />
        </svg>
        {t('settings.units')}
      </button>
      {open && <div className="ps-set-body">
      <p className="ps-set-hint">{t('settings.units.desc')}</p>

      {UNIT_KINDS.map(kind => (
        <div className="ps-field" key={kind}>
          <label htmlFor={`unit-${kind}`}>{t(`settings.units.${kind}`)}</label>
          <select id={`unit-${kind}`} data-testid={`unit-${kind}`} value={units[kind]} disabled={!onChange} onChange={event => onChange?.(kind, event.target.value)}>
            {UNIT_DEFINITIONS[kind].map(unit => (
              <option key={unit.id} value={unit.id}>
                {unit.symbol}
              </option>
            ))}
          </select>
        </div>
      ))}

      <p className="ps-set-hint">{t('settings.units.ifc')}</p>
      {onReset && !sameUnits(units, DEFAULT_UNITS) && (
        <button type="button" className="ps-set-reset" data-testid="units-reset" onClick={onReset}>
          {t('settings.units.reset')}
        </button>
      )}
      </div>}
    </div>
  )
}
