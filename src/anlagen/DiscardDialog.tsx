// The «unsaved changes» question when leaving the Vorlage (the X or «Zurück»): same look as the password dialogs
import type { anlTexts } from './texts.ts'

export function DiscardDialog({ tx, onStay, onLeave, stayLabel, testId = 'vorlage-discard' }: { tx: ReturnType<typeof anlTexts>; onStay: () => void; onLeave: () => void; stayLabel?: string; testId?: string }) {
  return (
    <div className="vl-backdrop" onMouseDown={event => event.target === event.currentTarget && onStay()} onKeyDown={event => event.key === 'Escape' && onStay()}>
      <div className="vl-dialog" role="alertdialog" aria-modal="true" aria-label={tx.discardTitle} data-testid={`${testId}-dialog`}>
        <div className="vl-head">
          <span className="vl-badge is-warn">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v5M12 16.5v.01" />
            </svg>
          </span>
          <div className="vl-head-text">
            <h2 className="vl-title">{tx.discardTitle}</h2>
            <p className="vl-text">{tx.discardText}</p>
          </div>
        </div>
        <div className="vl-form">
          <div className="vl-actions">
            <button type="button" className="vl-btn is-primary" autoFocus data-testid={`${testId}-stay`} onClick={onStay}>
              {stayLabel ?? tx.discardStay}
            </button>
            <button type="button" className="vl-btn is-danger" data-testid={`${testId}-leave`} onClick={onLeave}>
              {tx.discardLeave}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
