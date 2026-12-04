// A list to choose one of a few options from (Einstellungen › Aussehen), in the style of the unit lists: a button that shows the choice, and a list under it with the keyboard of a select (arrows, Enter, Escape).
import { useEffect, useRef, useState } from 'react'

interface Props<T extends string> {
  value: T
  options: readonly { value: T; text: string }[]
  onChange: (value: T) => void
  label: string
  testId: string
}

export function OptionSelect<T extends string>({ value, options, onChange, label, testId }: Props<T>) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const choose = (next: T) => {
    onChange(next)
    setOpen(false)
    trigger.current?.focus()
  }

  const move = (from: HTMLElement, step: number) => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
    items[Math.min(items.length - 1, Math.max(0, items.indexOf(from) + step))]?.focus()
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
        data-testid={testId}
        onClick={() => setOpen(current => !current)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <span>{options.find(option => option.value === value)?.text ?? value}</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <span className="unit-select-list" role="listbox" aria-label={label} ref={list}>
          {options.map(option => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={`unit-select-option${option.value === value ? ' is-on' : ''}`}
              data-testid={`${testId}-${option.value}`}
              onClick={() => choose(option.value)}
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
              {option.text}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}
