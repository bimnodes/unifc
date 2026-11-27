import { useRef, useState } from 'react'
import './NameInline.css'

// The name of a node edited where it stands: Enter or leaving the field saves, Escape cancels
export function NameInline({ initial, label, testId, onSubmit, onCancel }: { initial: string; label: string; testId: string; onSubmit: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial)
  const done = useRef(false)
  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    if (save && name.trim() !== '' && name.trim() !== initial) onSubmit(name)
    else onCancel()
  }
  return (
    <input
      className="name-edit"
      aria-label={label}
      data-testid={testId}
      value={name}
      autoFocus
      onFocus={event => event.currentTarget.select()}
      onChange={event => setName(event.target.value)}
      onBlur={() => finish(true)}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.key === 'Enter') finish(true)
        if (event.key === 'Escape') finish(false)
      }}
    />
  )
}
