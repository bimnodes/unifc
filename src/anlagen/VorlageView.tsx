// P2.0 prototype: «Vorlage» from the home screen. Only the Anlagenstruktur: Kategorie > Untergruppe > Objekt (no Anlage / IfcDistributionSystem level),
// with none of the project editor's menu. It starts empty (the «Vorlage» half of the open card) or from a Vorlage IFC file opened from the home screen
// (App recognises it by its content, vorlagen/Vorlage-Anlagenstruktur-HLS.ifc). «Speichern» writes the IFC file; «Schließen» goes back to the home screen. Reached only with the prototype flag.
import { useState } from 'react'
import { canUsePickers, pickSaveTarget, writeToHandle, type IfcFileHandle } from '../fileAccess'
import { childrenOf, EMPTY_FLAT, foldableIds, type AnlState } from './model.ts'
import './anlagen.css'
import { useLanguage } from '../hooks/useLanguage'
import { AnlagenTree } from './AnlagenTree'
import { createMemoryStore } from './store.ts'
import { anlTexts } from './texts.ts'
import { readVorlageIfc, writeVorlageIfc } from './vorlageIfc.ts'

interface Props {
  // The structure a Vorlage file held (null: a new, empty Vorlage)
  initial: AnlState | null
  // The file it came from, and its handle when the browser gave one (null: «Speichern» asks where)
  fileName: string | null
  handle: IfcFileHandle | null
  // Entries of that file that did not fit Kategorie > Untergruppe > Objekt
  skipped: number
  onClose: () => void
}

const DEFAULT_NAME = 'Vorlage-Anlagenstruktur.ifc'

// The date written in the IFC header
const timestamp = () => new Date().toISOString().slice(0, 19)

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-step' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

export function VorlageView({ initial, fileName, handle, skipped, onClose }: Props) {
  const { language } = useLanguage()
  const tx = anlTexts(language)
  const [start] = useState(() => initial ?? EMPTY_FLAT)
  // Each open Vorlage has its own state, in memory: what is kept is the IFC file
  const [store] = useState(() => createMemoryStore(start))
  const state = store.use()
  // The state last written (or opened): the Vorlage has unsaved changes when the current one is another
  const [saved, setSaved] = useState(start)
  const dirty = state !== saved
  const [target, setTarget] = useState<{ name: string; handle: IfcFileHandle | null }>({ name: fileName ?? DEFAULT_NAME, handle })
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(skipped > 0 ? { kind: 'error', text: tx.openIfcSkipped.replace('{n}', String(skipped)) } : null)
  const [category, setCategory] = useState('')
  const categories = childrenOf(state, null)
  // '' is «all»; a Kategorie that was deleted since goes back to «all» by itself
  const selected = categories.some(node => node.id === category) ? category : ''
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  // «Expand all» / «collapse all» act on what the filter shows; each is off when there is nothing for it to do
  const foldable = foldableIds(state, (selected === '' ? categories : categories.filter(node => node.id === selected)).map(node => node.id))
  const allOpen = foldable.every(id => !closed.has(id))
  const allClosed = foldable.every(id => closed.has(id))

  async function save() {
    const snapshot = state
    const name = target.name
    const text = writeVorlageIfc(snapshot, name.replace(/[.]ifc$/i, ''), name, timestamp())
    try {
      // Nothing is written that does not read back as the same structure: a file that cannot be read again would damage the Vorlage it replaces
      if (childrenOf(snapshot, null).length > 0) {
        const back = readVorlageIfc(text)
        const objects = Object.values(snapshot.nodes).filter(node => node.kind === 'family').length
        const nodes = Object.keys(snapshot.nodes).length
        if (!back.ok || back.skipped > 0 || back.objects !== objects || Object.keys(back.state.nodes).length !== nodes) throw new Error('The structure does not read back from the IFC it was written to')
      }
      let file = target.handle
      // No handle (opened with the plain file input): ask once where, with the same name; saving over that file keeps its name, and the next saves go straight to it
      if (!file && canUsePickers()) {
        file = await pickSaveTarget(name)
        if (!file) return
      }
      if (file) {
        // writeToHandle writes into a swap file and the browser replaces the real one only when it closes: a write that fails leaves the original as it was
        await writeToHandle(file, new TextEncoder().encode(text))
        setTarget({ name: file.name, handle: file })
        setMessage({ kind: 'ok', text: tx.saved.replace('{file}', file.name) })
      } else {
        download(name, text)
        setMessage({ kind: 'ok', text: tx.savedDownload.replace('{file}', name) })
      }
      setSaved(snapshot)
    } catch (error) {
      console.error('Saving the Vorlage failed:', error)
      setMessage({ kind: 'error', text: tx.saveFailed })
    }
  }

  function close() {
    // what is built here is not lost without asking
    if (dirty && !window.confirm(tx.discardChanges)) return
    onClose()
  }

  return (
    <div className="vorlage-view" data-testid="vorlage-view">
      <div className="vorlage-head">
        <div>
          <h1 className="vorlage-title">{tx.vorlageTitle}</h1>
          <p className="vorlage-hint" data-testid="vorlage-hint">
            {fileName ?? tx.vorlageHint}
          </p>
        </div>
        <div className="vorlage-head-actions">
          {message && (
            <span className={`vorlage-message is-${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'} data-testid="vorlage-message">
              {message.text}
            </span>
          )}
          <button type="button" className="anl-btn vorlage-icon-btn" data-testid="vorlage-save" aria-label={tx.save} title={tx.save} disabled={!dirty} onClick={() => void save()}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 3h11l4 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
              <path d="M7 3v5h8V3" />
              <rect x="7" y="13" width="10" height="8" />
            </svg>
          </button>
          <button type="button" className="anl-btn vorlage-icon-btn" data-testid="vorlage-close" aria-label={tx.close} title={tx.close} onClick={close}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </div>
      <div className="vorlage-fold">
        <select className="vorlage-filter" aria-label={tx.categoryFilter} data-testid="vorlage-category-filter" value={selected} onChange={event => setCategory(event.target.value)}>
          <option value="">{tx.allCategories}</option>
          {categories.map(node => (
            <option key={node.id} value={node.id}>
              {node.name}
            </option>
          ))}
        </select>
        <span className="vorlage-fold-buttons">
          <button type="button" className="anl-btn" data-testid="vorlage-expand-all" disabled={allOpen} onClick={() => setClosed(new Set([...closed].filter(id => !foldable.includes(id))))}>
            {tx.expandAll}
          </button>
          <button type="button" className="anl-btn" data-testid="vorlage-collapse-all" disabled={allClosed} onClick={() => setClosed(new Set([...closed, ...foldable]))}>
            {tx.collapseAll}
          </button>
        </span>
      </div>
      <div className="vorlage-card">
        <AnlagenTree rooms={[]} testId="vorlage-anlagen" store={store} showAssignment={false} showPrototypeNote={false} closed={closed} onClosedChange={setClosed} onlyCategory={selected === '' ? null : selected} />
      </div>
    </div>
  )
}
