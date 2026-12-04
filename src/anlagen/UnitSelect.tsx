// A list to choose a length unit from. Closed, it shows only the unit («ft»); open, each unit has its full name in brackets («ft (Foot)»), in two groups (metric, imperial).
// A native <select> writes the same text closed and open, which is why this one is made by hand: it is a button and a list of options, with the keyboard of a select (arrows, Enter, Escape).
import { useEffect, useRef, useState } from 'react'
import { IMPERIAL_UNITS, METRIC_UNITS, type LengthUnit } from './units.ts'

interface Props {
  value: LengthUnit
  onChange: (unit: LengthUnit) => void
  label: string
  // The full name of each unit, and the names of the two groups
  names: Record<LengthUnit, string>
  metricLabel: string
  imperialLabel: string
  testId: string
}

export function UnitSelect({ value, onChange, label, names, metricLabel, imperialLabel, testId }: Props) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLSpanElement>(null)
  const groups = [
    { name: metricLabel, units: METRIC_UNITS as readonly LengthUnit[] },
    { name: imperialLabel, units: IMPERIAL_UNITS as readonly LengthUnit[] },
  ]

  // Opening puts the focus on the unit now chosen
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
  }, [open])

  // A press outside closes it
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const choose = (unit: LengthUnit) => {
    onChange(unit)
    setOpen(false)
    trigger.current?.focus()
  }

  const move = (from: HTMLElement, step: number) => {
    const options = [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
    options[Math.min(options.length - 1, Math.max(0, options.indexOf(from) + step))]?.focus()
  }

  return (
    <span className="unit-select" ref={box} onBlur={event => !box.current?.contains(event.relatedTarget as Node | null) && setOpen(false)}>
      <button
        type="button"
        ref={trigger}
        className="unit-select-btn"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={names[value]}
        data-testid={testId}
        onClick={() => setOpen(current => !current)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <span>{value}</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <span className="unit-select-list" role="listbox" aria-label={label} ref={list}>
          {groups.map(group => (
            <span key={group.name} className="unit-select-group" role="group" aria-label={group.name}>
              <span className="unit-select-head" aria-hidden="true">
                {group.name}
              </span>
              {group.units.map(unit => (
                <button
                  key={unit}
                  type="button"
                  role="option"
                  aria-selected={unit === value}
                  className={`unit-select-option${unit === value ? ' is-on' : ''}`}
                  data-testid={`${testId}-${unit}`}
                  onClick={() => choose(unit)}
                  onKeyDown={event => {
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault()
                      move(event.currentTarget, event.key === 'ArrowDown' ? 1 : -1)
                    } else if (event.key === 'Escape') {
                      event.preventDefault()
                      setOpen(false)
                      trigger.current?.focus()
                    }
                  }}
                >
                  {unit} ({names[unit]})
                </button>
              ))}
            </span>
          ))}
        </span>
      )}
    </span>
  )
}
