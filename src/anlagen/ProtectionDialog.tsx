// The password dialogs of a protected Vorlage: protect it, unlock it, and (when unlocked) lock it again or take the protection off
import { useState, type FormEvent, type ReactNode } from 'react'
import type { anlTexts } from './texts.ts'

export type DialogKind = 'protect' | 'unlock' | 'manage' | 'broken'

interface Props {
  kind: DialogKind
  tx: ReturnType<typeof anlTexts>
  // Pending changes: the Vorlage cannot be locked again until they are saved (it could not sign them any more)
  dirty: boolean
  onProtect: (password: string) => Promise<void>
  // false: wrong password
  onUnlock: (password: string) => Promise<boolean>
  onLock: () => void
  onRemove: () => void
  onClose: () => void
}

const MIN_LENGTH = 4

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

const LockedIcon = () => (
  <Icon>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </Icon>
)
const OpenIcon = () => (
  <Icon>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 7.5-2" />
  </Icon>
)
const EyeIcon = ({ off }: { off: boolean }) => (
  <Icon>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
    {off && <path d="M4 4l16 16" />}
  </Icon>
)
const TrashIcon = () => (
  <Icon>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </Icon>
)
const AlertIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5M12 16.5v.01" />
  </Icon>
)

function PasswordField({ label, value, onChange, testId, autoFocus, tx }: { label: string; value: string; onChange: (value: string) => void; testId: string; autoFocus?: boolean; tx: Props['tx'] }) {
  const [visible, setVisible] = useState(false)
  return (
    <label className="vl-field">
      <span className="vl-label">{label}</span>
      <span className="vl-input">
        <input type={visible ? 'text' : 'password'} autoFocus={autoFocus} autoComplete="off" spellCheck={false} data-testid={testId} value={value} onChange={event => onChange(event.target.value)} />
        <button type="button" className="vl-eye" aria-label={visible ? tx.hidePassword : tx.showPassword} aria-pressed={visible} onClick={() => setVisible(!visible)}>
          <EyeIcon off={visible} />
        </button>
      </span>
    </label>
  )
}

export function ProtectionDialog({ kind, tx, dirty, onProtect, onUnlock, onLock, onRemove, onClose }: Props) {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (kind === 'protect') {
      if (password.length < MIN_LENGTH) return setError(`${tx.password}: ${tx.passwordShort.replace('{n}', String(MIN_LENGTH))}`)
      if (password !== repeat) return setError(tx.passwordMismatch)
    }
    setBusy(true)
    setError(null)
    try {
      if (kind === 'protect') {
        await onProtect(password)
      } else if (!(await onUnlock(password))) {
        setError(tx.passwordWrong)
        setBusy(false)
      }
    } catch (failure) {
      console.error('Protecting or unlocking the Vorlage failed:', failure)
      setError(tx.protectFailed)
      setBusy(false)
    }
  }

  const title = kind === 'protect' ? tx.protectTitle : kind === 'unlock' ? tx.unlockTitle : kind === 'manage' ? tx.manageTitle : tx.brokenTitle
  const text = kind === 'protect' ? tx.protectText : kind === 'unlock' ? tx.unlockText : kind === 'manage' ? tx.manageText : null

  return (
    <div className="vl-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()} onKeyDown={event => event.key === 'Escape' && onClose()}>
      <div className="vl-dialog" role="dialog" aria-modal="true" aria-label={title} data-testid="vorlage-lock-dialog">
        <div className="vl-head">
          <span className={`vl-badge${kind === 'manage' ? ' is-open' : ''}${kind === 'broken' ? ' is-warn' : ''}`}>{kind === 'manage' ? <OpenIcon /> : <LockedIcon />}</span>
          <div className="vl-head-text">
            <h2 className="vl-title">{title}</h2>
            {text && <p className="vl-text">{text}</p>}
            {kind === 'broken' && <p className="vl-text">{tx.protectionBroken}</p>}
          </div>
        </div>

        {(kind === 'protect' || kind === 'unlock') && (
          <form onSubmit={event => void submit(event)} className="vl-form" noValidate>
            <PasswordField label={tx.password} value={password} onChange={setPassword} testId="vorlage-lock-password" autoFocus tx={tx} />
            {kind === 'protect' && <PasswordField label={tx.passwordRepeat} value={repeat} onChange={setRepeat} testId="vorlage-lock-repeat" tx={tx} />}
            {kind === 'protect' && (
              <p className="vl-callout">
                <AlertIcon />
                <span>{tx.noRecovery}</span>
              </p>
            )}
            {error && (
              <p className="vl-error" role="alert" data-testid="vorlage-lock-error">
                {error}
              </p>
            )}
            <div className="vl-actions">
              <button type="button" className="vl-btn" onClick={onClose}>
                {tx.cancel}
              </button>
              <button type="submit" className="vl-btn is-primary" data-testid="vorlage-lock-submit" disabled={busy || password === ''}>
                {kind === 'protect' ? tx.protectAction : tx.unlockAction}
              </button>
            </div>
          </form>
        )}

        {kind === 'manage' && (
          <div className="vl-form">
            <button type="button" className="vl-option" data-testid="vorlage-lock-again" disabled={dirty} onClick={onLock}>
              <span className="vl-option-icon">
                <LockedIcon />
              </span>
              <span className="vl-option-text">
                <strong>{tx.lockAgain}</strong>
                <span>{dirty ? tx.lockNeedsSave : tx.lockAgainText}</span>
              </span>
            </button>
            <button type="button" className="vl-option is-danger" data-testid="vorlage-lock-remove" onClick={onRemove}>
              <span className="vl-option-icon">
                <TrashIcon />
              </span>
              <span className="vl-option-text">
                <strong>{tx.removeProtection}</strong>
                <span>{tx.removeText}</span>
              </span>
            </button>
            <div className="vl-actions">
              <button type="button" className="vl-btn" autoFocus onClick={onClose}>
                {tx.cancel}
              </button>
            </div>
          </div>
        )}

        {kind === 'broken' && (
          <div className="vl-form">
            <button type="button" className="vl-option is-danger" data-testid="vorlage-lock-remove" onClick={onRemove}>
              <span className="vl-option-icon">
                <TrashIcon />
              </span>
              <span className="vl-option-text">
                <strong>{tx.removeProtection}</strong>
                <span>{tx.removeText}</span>
              </span>
            </button>
            <div className="vl-actions">
              <button type="button" className="vl-btn" autoFocus onClick={onClose}>
                {tx.cancel}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
