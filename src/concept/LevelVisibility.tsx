// The eye menu of the plan and of the 3D of an Ebene, a Gebäude or a Gelände: a button at the top left (level with «zoom all») that opens a panel, in the style of the Räume panel, with a
// list in three tabs side by side: Elemente (what the view draws), Kategorien (those of the project) and Räume (the Räume of the Ebene, drawn by PlanRooms; floor plan only). Each category and each thing in it can be hidden, shown or isolated. What the keys are and what each click does is levelVisibility.ts.
// One bar for the plan and for 3D: what is hidden stays hidden when the view changes. It opens while the pointer is on the button or on the panel and closes when the pointer leaves both; a click on the button pins it open until the next click on the button (or Escape).
// A Kategorie with nothing in the view is greyed out and its buttons are locked.
import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { isolate, stateOf, toggle, type Hidden, type VisMenu, type VisNode } from './levelVisibility.ts'

const TEXT = {
  de: { title: 'Sichtbarkeit', hide: 'Ausblenden', show: 'Einblenden', isolate: 'Isolieren', expand: 'Aufklappen', collapse: 'Zuklappen', empty: 'Nichts zu zeigen', elements: 'Elemente', categories: 'Kategorien', rooms: 'Räume', insert: 'In den Raum einfügen', insertIn: 'Einfügen in', noRoom: 'Kein Raum gewählt', chooseRoom: 'Raum wählen …', noRooms: 'Hier gibt es keine Räume zum Einfügen' },
  en: { title: 'Visibility', hide: 'Hide', show: 'Show', isolate: 'Isolate', expand: 'Expand', collapse: 'Collapse', empty: 'Nothing to show', elements: 'Elements', categories: 'Categories', rooms: 'Rooms', insert: 'Insert into the room', insertIn: 'Insert into', noRoom: 'No room chosen', chooseRoom: 'Choose a room …', noRooms: 'There are no rooms here to insert into' },
  es: { title: 'Visibilidad', hide: 'Ocultar', show: 'Mostrar', isolate: 'Aislar', expand: 'Desplegar', collapse: 'Plegar', empty: 'Nada que mostrar', elements: 'Elementos', categories: 'Categorías', rooms: 'Habitaciones', insert: 'Insertar en la habitación', insertIn: 'Insertar en', noRoom: 'Ninguna habitación elegida', chooseRoom: 'Elegir habitación …', noRooms: 'No hay habitaciones donde insertar' },
}

interface Props {
  menu: VisMenu
  // Every leaf either view can draw: isolating hides all the others, in the other view too
  universe: readonly string[]
  hidden: Hidden
  onChange: (next: Set<string>) => void
  // The third tab, Räume: the list of the Räume of the Ebene (drawn by PlanRooms into `setSlot`'s element). Only in the floor plan of an Ebene with a plan attached.
  // `listOnly` (3D): the tab is just the list to isolate a Raum, it switches no tool on. `active`: the tab is the one in use (the plan listens to clicks to find rooms), so the menu stays open until it is switched off
  // Inserting a new Exemplar of an Objekt of a Kategorie into the view: the Räume it can go into (those of what is looked at), the one chosen (null: none yet) and the insertion itself. Absent: the structure is locked
  insert?: { rooms: { id: string; label: string }[]; room: string | null; onRoom: (id: string | null) => void; onInsert: (nodeId: string) => void }
  rooms: { available: boolean; listOnly?: boolean; active: boolean; onActive: (on: boolean) => void; setSlot: (element: HTMLDivElement | null) => void }
}
type Tab = 'elements' | 'categories' | 'rooms'

const EYE = <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
const EYE_OFF = <path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.9M6.6 7.5A16.6 16.6 0 0 0 2 12s3.6 6 10 6a9.6 9.6 0 0 0 4-.9M9.9 9.9a3 3 0 0 0 4.2 4.2" />
const SOLO = <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3" />
const PLUS = <path d="M12 5v14M5 12h14" />
const icon = (path: React.ReactNode) => <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>

// The pointer may cross the few pixels between the button and the panel without the menu closing
const CLOSE_DELAY = 150

export function LevelVisibility({ menu, universe, hidden, onChange, rooms, insert }: Props) {
  const { language } = useLanguage()
  const tx = TEXT[language as keyof typeof TEXT] ?? TEXT.de
  // pinned: opened by a click, stays until the next click; hovered: the pointer is on the button or the panel
  const [pinned, setPinned] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [tab, setTab] = useState<Tab>('elements')
  const open = pinned || hovered || rooms.active
  // The Räume tab is only the selected one while it is in use
  useEffect(() => {
    if (!rooms.active && !rooms.listOnly && tab === 'rooms') setTab('elements')
  }, [rooms.active, rooms.listOnly, tab])
  const pick = (next: Tab) => {
    setTab(next)
    // In 3D the tab is only a list (no tool is switched on)
    if (!rooms.listOnly) rooms.onActive(next === 'rooms')
  }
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
      rooms.onActive(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, rooms])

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
          {insert && node.insert && (
            <button type="button" className="lv-rooms-btn lv-vis-add" title={insert.room ? `${tx.insert}: ${insert.rooms.find(room => room.id === insert.room)?.label ?? ''}` : tx.noRoom} aria-label={tx.insert} disabled={!insert.room} data-testid="vis-insert" onClick={() => node.insert && insert.onInsert(node.insert)}>
              {icon(PLUS)}
            </button>
          )}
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
      <button type="button" className={`lv-vis-btn${open ? ' is-on' : ''}`} data-testid="level-view-visibility" title={tx.title} aria-label={tx.title} aria-expanded={open} aria-pressed={pinned} onClick={() => {
        if (rooms.active) {
          rooms.onActive(false)
          setPinned(false)
          setHovered(false)
          return
        }
        setPinned(!pinned)
      }}>
        {icon(EYE)}
      </button>
      {open && (
        <div className="lv-rooms lv-vis-panel" data-testid="level-view-visibility-panel">
          <div className="lv-vis-tabs" role="tablist" aria-label={tx.title}>
            {([['elements', tx.elements], ['categories', tx.categories], ['rooms', tx.rooms]] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" className={`lv-vis-tab${tab === id ? ' is-on' : ''}`} data-testid={`vis-tab-${id}`} aria-selected={tab === id} disabled={id === 'rooms' && !rooms.available} onClick={() => pick(id)}>
                {label}
              </button>
            ))}
          </div>
          <div className="lv-vis-body">
            {tab === 'elements' && (
              <section data-testid="vis-section-elements">
                {menu.elements.length === 0 && <p className="lv-rooms-empty">{tx.empty}</p>}
                <ul className="lv-rooms-list">{menu.elements.map(node => row(node, 0))}</ul>
              </section>
            )}
            {tab === 'categories' && (
              <section data-testid="vis-section-categories">
                {insert && (
                  <label className="lv-vis-target">
                    <span>{tx.insertIn}</span>
                    <select value={insert.room ?? ''} data-testid="vis-insert-room" onChange={event => insert.onRoom(event.target.value || null)}>
                      <option value="">{insert.rooms.length === 0 ? tx.noRooms : tx.chooseRoom}</option>
                      {insert.rooms.map(room => <option key={room.id} value={room.id}>{room.label}</option>)}
                    </select>
                  </label>
                )}
                {menu.categories.length === 0 && <p className="lv-rooms-empty">{tx.empty}</p>}
                <ul className="lv-rooms-list">{menu.categories.map(node => row(node, 0))}</ul>
              </section>
            )}
            {tab === 'rooms' && <div ref={rooms.setSlot} className="lv-vis-rooms" data-testid="level-view-rooms" />}
          </div>
        </div>
      )}
    </div>
  )
}
