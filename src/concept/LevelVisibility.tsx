// The eye menu of the plan and of the 3D of an Ebene, a Gebäude or a Gelände: a button at the top left (level with «zoom all») that opens a panel, in the style of the Räume panel, with a
// drop-down for every category drawn in the view. Each category and each thing in it can be hidden, shown or isolated. What the keys are and what each click does is levelVisibility.ts.
// One bar for the plan and for 3D: what is hidden stays hidden when the view changes. It opens while the pointer is on the button or on the panel and closes when the pointer leaves both; a click on the button pins it open until the next click on the button (or Escape).
// A Kategorie with nothing in the view is greyed out and its buttons are locked.
import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { isolate, stateOf, toggle, type Hidden, type VisMenu, type VisNode } from './levelVisibility.ts'

const TEXT = {
  de: { title: 'Sichtbarkeit', hide: 'Ausblenden', show: 'Einblenden', isolate: 'Isolieren', expand: 'Aufklappen', collapse: 'Zuklappen', empty: 'Nichts zu zeigen', elements: 'Elemente', categories: 'Kategorien' },
  en: { title: 'Visibility', hide: 'Hide', show: 'Show', isolate: 'Isolate', expand: 'Expand', collapse: 'Collapse', empty: 'Nothing to show', elements: 'Elements', categories: 'Categories' },
  es: { title: 'Visibilidad', hide: 'Ocultar', show: 'Mostrar', isolate: 'Aislar', expand: 'Desplegar', collapse: 'Plegar', empty: 'Nada que mostrar', elements: 'Elementos', categories: 'Categorías' },
}

interface Props {
  menu: VisMenu
  // Every leaf either view can draw: isolating hides all the others, in the other view too
  universe: readonly string[]
  hidden: Hidden
  onChange: (next: Set<string>) => void
}

const EYE = <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
const EYE_OFF = <path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.9M6.6 7.5A16.6 16.6 0 0 0 2 12s3.6 6 10 6a9.6 9.6 0 0 0 4-.9M9.9 9.9a3 3 0 0 0 4.2 4.2" />
const SOLO = <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3" />
const icon = (path: React.ReactNode) => <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>

// The pointer may cross the few pixels between the button and the panel without the menu closing
const CLOSE_DELAY = 150

export function LevelVisibility({ menu, universe, hidden, onChange }: Props) {
  const { language } = useLanguage()
  const tx = TEXT[language as keyof typeof TEXT] ?? TEXT.de
  // pinned: opened by a click, stays until the next click; hovered: the pointer is on the button or the panel
  const [pinned, setPinned] = useState(false)
  const [hovered, setHovered] = useState(false)
  const open = pinned || hovered
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null)
  const enter = () => {
    if (leaving.current) clearTimeout(leaving.current)
    leaving.current = null
    setHovered(true)
  }
  const leave = () => {
    if (leaving.current) clearTimeout(leaving.current)
    leaving.current = setTimeout(() => setHovered(false), CLOSE_DELAY)
  }
  useEffect(() => () => { if (leaving.current) clearTimeout(leaving.current) }, [])
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const root = useRef<HTMLDivElement>(null)
  const everything = universe

  // Escape closes it, pinned or not
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setPinned(false)
      setHovered(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const row = (node: VisNode, depth: number) => {
    const state = stateOf(hidden, node.leaves)
    const isOpen = expanded.has(node.id)
    return (
      <li key={node.id} data-testid="vis-node" data-node={node.id}>
        <div className={`lv-rooms-item lv-vis-row${state === 'hidden' ? ' is-off' : ''}${node.disabled ? ' is-locked' : ''}`} data-locked={node.disabled ? 'true' : undefined} style={{ paddingLeft: depth * 18 }}>
          {node.children.length > 0 ? (
            <button type="button" className="lv-rooms-btn" aria-label={isOpen ? tx.collapse : tx.expand} aria-expanded={isOpen} data-testid="vis-expand" onClick={() => setExpanded(current => { const next = new Set(current); if (isOpen) next.delete(node.id); else next.add(node.id); return next })}>
              {icon(<path d={isOpen ? 'M6 9l6 6 6-6' : 'M9 6l6 6-6 6'} />)}
            </button>
          ) : (
            <span className="lv-vis-gap" aria-hidden="true" />
          )}
          {node.color && <span className="lv-vis-color" style={{ background: node.color }} aria-hidden="true" />}
          <span className="lv-rooms-name lv-vis-name">{node.label}</span>
          {state === 'mixed' && <span className="lv-vis-mixed" aria-hidden="true" />}
          <button type="button" className="lv-rooms-btn" data-tip={state === 'hidden' ? tx.show : tx.hide} title={state === 'hidden' ? tx.show : tx.hide} aria-label={state === 'hidden' ? tx.show : tx.hide} aria-pressed={state === 'hidden'} disabled={node.disabled} data-testid="vis-eye" onClick={() => onChange(toggle(hidden, node.leaves))}>
            {icon(state === 'hidden' ? EYE_OFF : EYE)}
          </button>
          <button type="button" className="lv-rooms-btn" title={tx.isolate} aria-label={tx.isolate} disabled={node.disabled} data-testid="vis-isolate" onClick={() => onChange(isolate(hidden, node.leaves, everything))}>
            {icon(SOLO)}
          </button>
        </div>
        {isOpen && node.children.length > 0 && <ul className="lv-rooms-list lv-vis-children">{node.children.map(child => row(child, depth + 1))}</ul>}
      </li>
    )
  }

  return (
    <div ref={root} onPointerDown={event => event.stopPropagation()} onPointerEnter={enter} onPointerLeave={leave}>
      <button type="button" className={`lv-vis-btn${open ? ' is-on' : ''}`} data-testid="level-view-visibility" title={tx.title} aria-label={tx.title} aria-expanded={open} aria-pressed={pinned} onClick={() => setPinned(!pinned)}>
        {icon(EYE)}
      </button>
      {open && (
        <div className="lv-rooms lv-vis-panel" data-testid="level-view-visibility-panel">
          <div className="lv-rooms-head"><strong>{tx.title}</strong></div>
          {menu.elements.length === 0 && menu.categories.length === 0 && <p className="lv-rooms-empty">{tx.empty}</p>}
          {menu.elements.length > 0 && (
            <section data-testid="vis-section-elements">
              <h4 className="lv-vis-section">{tx.elements}</h4>
              <ul className="lv-rooms-list">{menu.elements.map(node => row(node, 0))}</ul>
            </section>
          )}
          {menu.categories.length > 0 && (
            <section data-testid="vis-section-categories">
              <h4 className="lv-vis-section">{tx.categories}</h4>
              <ul className="lv-rooms-list">{menu.categories.map(node => row(node, 0))}</ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
