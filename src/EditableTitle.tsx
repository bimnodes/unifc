import { useState } from 'react'

interface EditableTitleProps {
  value: string
  tooltip: string
  onCommit: (value: string) => void
}

const textStyle = {
  margin: 0,
  fontSize: '20px',
  fontWeight: 600,
  lineHeight: 1.3,
  fontFamily: 'inherit',
  color: 'inherit'
} as const

// Click the title to edit it; Enter or leaving the field saves, Escape cancels
export function EditableTitle({ value, tooltip, onCommit }: EditableTitleProps) {
  const [draft, setDraft] = useState<string | null>(null)

  function finish(save: boolean) {
    if (save && draft !== null) onCommit(draft.trim())
    setDraft(null)
  }

  if (draft === null) {
    return (
      <h1 style={textStyle}>
        <button
          type="button"
          title={tooltip}
          onClick={() => setDraft(value)}
          style={{ ...textStyle, padding: '0 4px', margin: '0 -4px', border: '1px solid transparent', borderRadius: '4px', background: 'none', cursor: 'text', textAlign: 'left' }}
        >
          {value}
        </button>
      </h1>
    )
  }

  return (
    <input
      autoFocus
      aria-label={tooltip}
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onFocus={e => e.currentTarget.select()}
      onBlur={() => finish(true)}
      onKeyDown={e => {
        if (e.key === 'Enter') finish(true)
        else if (e.key === 'Escape') finish(false)
      }}
      style={{ ...textStyle, padding: '0 4px', margin: '0 -4px', width: '100%', minWidth: '260px', boxSizing: 'border-box', border: '1px solid #2563eb', borderRadius: '4px', outline: 'none', background: 'white' }}
    />
  )
}
