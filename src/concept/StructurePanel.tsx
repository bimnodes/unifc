// P2.0 prototype: the project structure of a Konzept, defined by hand: Gelände > Gebäude > Ebene > Raum.
// Empty at first (one button starts it); each row adds only the level that comes next. The rows are held by the caller, which saves them with the concept.
import type { PlacedInstance, ProjectCategory, ProjectNode } from '../anlagen/VorlageView'
import { useState, type ReactNode } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { collapseLevel, expandLevel } from '../anlagen/fold'
import { DEFAULT_UNITS, formatHeight, parseLength, plainLength, type LengthUnit, type Units } from '../anlagen/units'
import type { SpatialKind, SpatialRow } from '../anlagen/spatialIfc'
import { LevelView, type ViewCategoryNode } from './LevelView'
import type { RoomsApi } from './PlanRooms'
import { conceptPlanKey } from './conceptPlanStore'
import './StructurePanel.css'


type Kind = SpatialKind
type Row = SpatialRow
type Field = 'name' | 'elevation' | 'number' | 'altitude'

const CHILD: Record<Kind, Kind | null> = { site: 'building', building: 'storey', storey: 'space', space: null }

const TEXT = {
  de: { title: 'Projektstruktur', empty: 'Noch keine Struktur', hint: 'Lege fest, aus welchen Geländen, Gebäuden, Ebenen und Räumen das Projekt besteht.', start: 'Gelände anlegen', site: 'Gelände', building: 'Gebäude', storey: 'Ebene', space: 'Raum', add: '{kind} hinzufügen', remove: 'Löschen', rename: 'Doppelklick zum Umbenennen', height: 'Höhe ändern', altitude: 'Höhe über Normalnull ändern', orientation: 'Wahren Norden ändern', orientationTitle: 'Wahrer Norden', orientationText: 'Richtung, in die der wahre Norden in den Plänen zeigt (0° = Norden zeigt nach oben).', degrees: 'Grad', reset: 'Zurücksetzen', close: 'Schließen', unit: 'üNN', number: 'Raumnummer ändern', rooms: '{n} Räume', room1: '{n} Raum', levels: '{n} Ebenen', level1: '{n} Ebene', buildings: '{n} Gebäude', building1: '{n} Gebäude', apply: 'Übernehmen', fold: 'Ein-/ausklappen', expandLevel: 'Ebene ausklappen', collapseLevel: 'Ebene einklappen', view: 'Ebene anzeigen', roomsList: 'Räume der Ebene', addRoom: 'Raum hinzufügen', confirmTitle: 'Wirklich löschen?', confirmText: '{kind} „{name}“ wird gelöscht.', confirmContent: ' Damit wird auch alles gelöscht, was dazugehört: {content}.', confirmYes: 'Löschen', confirmNo: 'Abbrechen' },
  en: { title: 'Project structure', empty: 'No structure yet', hint: 'Define which sites, buildings, levels and rooms make up the project.', start: 'Add site', site: 'Site', building: 'Building', storey: 'Level', space: 'Room', add: 'Add {kind}', remove: 'Delete', rename: 'Double-click to rename', height: 'Change height', altitude: 'Change height above sea level', orientation: 'Change true north', orientationTitle: 'True north', orientationText: 'Direction true north points to in the plans (0° = north points up).', degrees: 'Degrees', reset: 'Reset', close: 'Close', unit: 'ASL', number: 'Change room number', rooms: '{n} rooms', room1: '{n} room', levels: '{n} levels', level1: '{n} level', buildings: '{n} buildings', building1: '{n} building', apply: 'Apply', fold: 'Expand / collapse', expandLevel: 'Expand level', collapseLevel: 'Collapse level', view: 'Show level', roomsList: 'Rooms of the level', addRoom: 'Add room', confirmTitle: 'Really delete?', confirmText: '{kind} “{name}” will be deleted.', confirmContent: ' Everything that belongs to it is deleted too: {content}.', confirmYes: 'Delete', confirmNo: 'Cancel' },
  es: { title: 'Estructura del proyecto', empty: 'Aún no hay estructura', hint: 'Define de qué terrenos, edificios, plantas y espacios se compone el proyecto.', start: 'Crear terreno', site: 'Terreno', building: 'Edificio', storey: 'Planta', space: 'Espacio', add: 'Añadir {kind}', remove: 'Eliminar', rename: 'Doble clic para renombrar', height: 'Cambiar altura', altitude: 'Cambiar altura sobre el nivel del mar', orientation: 'Cambiar el norte verdadero', orientationTitle: 'Norte verdadero', orientationText: 'Dirección hacia la que apunta el norte verdadero en los planos (0° = el norte apunta hacia arriba).', degrees: 'Grados', reset: 'Restablecer', close: 'Cerrar', unit: 's. n. m.', number: 'Cambiar número de espacio', rooms: '{n} espacios', room1: '{n} espacio', levels: '{n} plantas', level1: '{n} planta', buildings: '{n} edificios', building1: '{n} edificio', apply: 'Aplicar', fold: 'Desplegar / replegar', expandLevel: 'Desplegar nivel', collapseLevel: 'Replegar nivel', view: 'Ver nivel', roomsList: 'Habitaciones del nivel', addRoom: 'Añadir habitación', confirmTitle: '¿Eliminar de verdad?', confirmText: 'Se eliminará {kind} «{name}».', confirmContent: ' También se elimina todo lo que contiene: {content}.', confirmYes: 'Eliminar', confirmNo: 'Cancelar' },
} as const

// «1 Raum» / «2 Räume»: the singular text when there is exactly one
const counted = (tx: (typeof TEXT)[keyof typeof TEXT], key: 'rooms' | 'levels' | 'buildings', n: number) => (n === 1 ? tx[{ rooms: 'room1', levels: 'level1', buildings: 'building1' }[key] as 'room1' | 'level1' | 'building1'] : tx[key]).replace('{n}', String(n))

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

const ICONS: Record<Kind, ReactNode> = {
  site: (
    <Icon>
      <path d="M3 18l5-9 4 6 3-4 6 7z" />
      <path d="M3 21h18" />
    </Icon>
  ),
  building: (
    <Icon>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4" />
    </Icon>
  ),
  storey: (
    <Icon>
      <path d="M12 3l9 5-9 5-9-5z" />
      <path d="M3 13l9 5 9-5" />
    </Icon>
  ),
  space: (
    <Icon>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M4 12h6v8" />
    </Icon>
  ),
}

// The number of each Ebene inside its Gebäude, from its height: 00 is the Ebene at 0 (or the nearest to it, the upper one when two are equally near),
// the ones above go 01, 02 ... and the ones below -1, -2 ...
function levelCodes(rows: Row[]): Map<string, string> {
  const groups = new Map<string | null, Row[]>()
  for (const row of rows) if (row.kind === 'storey') groups.set(row.parentId, [...(groups.get(row.parentId) ?? []), row])
  const codes = new Map<string, string>()
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => (a.elevation ?? 0) - (b.elevation ?? 0))
    let zero = 0
    sorted.forEach((row, index) => {
      const distance = Math.abs(row.elevation ?? 0)
      const best = Math.abs(sorted[zero].elevation ?? 0)
      // Nearer wins; equally near goes to the upper one (two Ebenen at the same height: the first stays 00)
      if (distance < best || (distance === best && (row.elevation ?? 0) > (sorted[zero].elevation ?? 0))) zero = index
    })
    sorted.forEach((row, index) => codes.set(row.id, index < zero ? `-${zero - index}` : String(index - zero).padStart(2, '0')))
  }
  return codes
}

// A plain number (the degrees of the compass rose); null when it does not start with a number
function parseAltitude(value: string): number | null {
  const match = /^\s*([+\-−]?\d+(?:[.,]\d+)?)/.exec(value)
  return match ? Number(match[1].replace('−', '-').replace(',', '.')) : null
}

const Arrow = ({ degrees }: { degrees: number }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: `rotate(${degrees}deg)` }}>
    <path d="M12 20V5M6 11l6-6 6 6" />
  </svg>
)

interface Props {
  rows: Row[]
  onChange: (rows: Row[]) => void
  // Locked Vorlage: the structure can be read but not changed
  readOnly?: boolean
  // «Übernehmen»: the caller takes the structure as it is and hides this panel
  onApply?: () => void
  // A place in the header (left of the save button) for the buttons of the Ebene's view
  headerSlot?: HTMLElement | null
  // The units heights and the altitude are written and typed in (Einstellungen › Einheiten)
  units?: Units
  // The Kategorien of the project (its Anlagenstruktur): the eye menu of the views lists them
  categories?: ProjectCategory[]
  // A new Exemplar of an Objekt, in a Raum (the Konzept's structure puts it there)
  onInsert?: (nodeId: string, room: { id: string; label: string }, position?: { x: number; y: number }) => void
  // The Exemplare in rooms, for the markers and the Schema
  placed?: PlacedInstance[]
  // Deletes Exemplare by id
  onRemoveInstances?: (ids: string[]) => void
  // The file name of the Konzept: the Grundrisse of its Ebenen are kept in this browser under it
  conceptName?: string
}

export function StructurePanel({ rows, onChange, readOnly = false, onApply, headerSlot = null, units = DEFAULT_UNITS, conceptName, categories = [], onInsert, placed = [], onRemoveInstances }: Props) {
  const { language } = useLanguage()
  const tx = TEXT[language as keyof typeof TEXT] ?? TEXT.de
  const heightText = (metres: number) => formatHeight(metres, units.height, language)
  const [editing, setEditing] = useState<{ id: string; field: Field } | null>(null)
  // The row the person pressed the bin of: it is deleted only after the question is answered
  const [deleting, setDeleting] = useState<Row | null>(null)
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  // The Ebenen whose Räume are shown (only the «Räume» icon opens them) and the one being looked at (the «Ansicht» icon)
  const [listed, setListed] = useState<ReadonlySet<string>>(new Set())
  const [viewing, setViewing] = useState<string | null>(null)
  // The Gelände whose true north (compass rose) is being chosen
  const [orienting, setOrienting] = useState<string | null>(null)

  // Ebenen are listed from the lowest up; everything else as it was made
  const childrenOf = (id: string | null) => {
    const found = rows.filter(row => row.parentId === id)
    return found.some(row => row.kind === 'storey') ? found.map((row, index) => ({ row, index })).sort((a, b) => (a.row.elevation ?? 0) - (b.row.elevation ?? 0) || a.index - b.index).map(item => item.row) : found
  }
  const below = (id: string): Row[] => childrenOf(id).flatMap(child => [child, ...below(child.id)])

  // A new Raum is numbered with the number of its Ebene and its own, the first free one: 00.01, 00.02 ... or -1.01 below the ground floor
  function nextRoomNumber(parentId: string | null): string {
    const code = (parentId && levelCodes(rows).get(parentId)) || '00'
    // No number is repeated anywhere in the structure, even after the numbers of the Ebenen moved
    const taken = new Set(rows.filter(item => item.kind === 'space').map(item => item.number))
    let own = 1
    while (taken.has(`${code}.${String(own).padStart(2, '0')}`)) own += 1
    return `${code}.${String(own).padStart(2, '0')}`
  }

  // What the Grundriss of an Ebene may do with its Räume: the same rows as this list (a Raum made, renamed, given an outline or deleted there is that here)
  const gridRoomsApi = (storey: Row): RoomsApi => ({
    readOnly,
    rooms: childrenOf(storey.id).filter(row => row.kind === 'space').map(row => ({ id: row.id, name: row.name, number: row.number ?? '', outline: row.outline })),
    add: outline => {
      const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      onChange([...rows, { id, kind: 'space', parentId: storey.id, name: `${tx.space} ${rows.filter(item => item.kind === 'space').length + 1}`, number: nextRoomNumber(storey.id), ...(outline ? { outline } : {}) }])
      setClosed(current => new Set([...current].filter(item => item !== storey.id)))
      setListed(current => new Set(current).add(storey.id))
      return id
    },
    patch: (id, change) =>
      onChange(
        rows.map(row => {
          if (row.id !== id) return row
          const { outline, ...rest } = change
          const next: Row = { ...row, ...rest }
          if (outline === null) delete next.outline
          else if (outline) next.outline = outline
          return next
        })
      ),
    remove: id => onChange(rows.filter(row => row.id !== id)),
    // Several Räume become the first of them (its name and number), with the outline of the whole; the others go, in one change
    perimeter: storey.outline,
    walls: storey.walls,
    setWalls: walls => onChange(rows.map(row => { if (row.id !== storey.id) return row; const { walls: _old, ...rest } = row; return walls && walls.length > 0 ? { ...rest, walls } : rest })),
    setPerimeter: outline => onChange(rows.map(row => { if (row.id !== storey.id) return row; const { outline: _old, ...rest } = row; return outline ? { ...rest, outline } : rest })),
    merge: (keep, others, outline) => onChange(rows.filter(row => !others.includes(row.id)).map(row => (row.id === keep ? { ...row, outline } : row)))
  })

  function add(parentId: string | null, kind: Kind) {
    const sameParent = rows.filter(row => row.parentId === parentId)
    const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    let row: Row = { id, kind, parentId, name: `${tx[kind]} ${rows.filter(item => item.kind === kind).length + 1}` }
    // A new Ebene proposes the height 3 m above the last one of its Gebäude
    if (kind === 'storey') row = { ...row, elevation: sameParent.length === 0 ? 0 : Math.max(...sameParent.map(item => item.elevation ?? 0)) + 3 }
    if (kind === 'space') row = { ...row, number: nextRoomNumber(parentId) }
    onChange([...rows, row])
    setClosed(current => new Set([...current].filter(item => item !== parentId)))
    if (kind === 'space' && parentId) setListed(current => new Set(current).add(parentId))
    setEditing({ id, field: 'name' })
  }

  function remove(row: Row) {
    const gone = new Set([row.id, ...below(row.id).map(child => child.id)])
    onChange(rows.filter(item => !gone.has(item.id)))
    setDeleting(null)
  }

  const orient = (id: string, orientation: number | undefined) => onChange(rows.map(row => (row.id === id ? { ...row, orientation } : row)))

  function commit(id: string, field: Field, value: string) {
    setEditing(null)
    const next = value.trim()
    // A value that reads the same as the one already kept is left alone: opening a box and leaving it must not round what was kept (a height in mm shown in feet has fewer decimals than it holds)
    const unchanged = (metresValue: number | null, unit: LengthUnit) => {
      const kept = rows.find(row => row.id === id)?.elevation
      return metresValue !== null && kept !== undefined && plainLength(metresValue, unit, language) === plainLength(kept, unit, language)
    }
    if (field === 'altitude') {
      const metresValue = parseLength(next, units.altitude, false)
      if (unchanged(metresValue, units.altitude)) return
      if (metresValue !== null) onChange(rows.map(row => (row.id === id ? { ...row, elevation: metresValue } : row)))
    } else if (field === 'elevation') {
      const metresValue = parseLength(next, units.height, true)
      if (unchanged(metresValue, units.height)) return
      if (metresValue !== null) onChange(rows.map(row => (row.id === id ? { ...row, elevation: metresValue } : row)))
    } else if (field === 'number' || next !== '') {
      onChange(rows.map(row => (row.id === id ? { ...row, [field]: next } : row)))
    }
  }

  const toggle = (id: string) =>
    setClosed(current => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })

  function editor(row: Row, field: Field, initial: string, className: string, label: string) {
    return (
      <input
        className={className}
        autoFocus
        defaultValue={initial}
        aria-label={label}
        inputMode={field === 'elevation' ? 'numeric' : field === 'altitude' ? 'decimal' : undefined}
        onFocus={event => event.target.select()}
        onBlur={event => commit(row.id, field, event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') setEditing(null)
        }}
      />
    )
  }

  const toggleList = (id: string) =>
    setListed(current => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const levelNumbers = levelCodes(rows)
  // The longest height written in the structure: every height box is as wide as it, so they all match with no blank space beyond it
  const widestHeight = rows.filter(row => row.kind === 'storey').map(row => heightText(row.elevation ?? 0)).reduce((longest, text) => (text.length > longest.length ? text : longest), '')

  function renderRow(row: Row): ReactNode {
    const next = CHILD[row.kind]
    const kids = childrenOf(row.id)
    // An Ebene is not folded: its Räume show only when its «Räume» icon is pressed
    const folds = kids.length > 0 && row.kind !== 'storey'
    const open = row.kind === 'storey' ? listed.has(row.id) : !closed.has(row.id)
    const levels = row.kind === 'building' ? below(row.id).filter(item => item.kind === 'storey').length : 0
    const buildings = row.kind === 'site' ? below(row.id).filter(item => item.kind === 'building').length : 0
    const rooms = row.kind === 'storey' ? kids.length : 0
    const editingHere = (field: Field) => editing?.id === row.id && editing.field === field
    return (
      <li key={row.id} className={`sp-node is-${row.kind}`}>
        <div
          className={`sp-row${folds || row.kind === 'storey' ? ' is-foldable' : ''}`}
          data-testid={`structure-${row.kind}`}
          onClick={event => !(event.target as HTMLElement).closest('button, input') && (folds ? toggle(row.id) : row.kind === 'storey' && toggleList(row.id))}
        >
          <span className="sp-icon">{ICONS[row.kind]}</span>
          <span className="sp-text">
            <span className="sp-kind">
              {tx[row.kind]}
              {row.kind === 'space' && (
                <>
                  <span className="sp-dash" aria-hidden="true" />
                  {editingHere('number') ? (
                    editor(row, 'number', row.number ?? '', 'sp-input is-chip is-inline', tx.number)
                  ) : (
                    <button type="button" className="sp-number" data-testid="structure-number" title={readOnly ? undefined : tx.number} disabled={readOnly} onClick={() => setEditing({ id: row.id, field: 'number' })}>
                      {row.number || '–'}
                    </button>
                  )}
                </>
              )}
              {row.kind === 'site' && (
                <>
                  <span className="sp-dash" aria-hidden="true" />
                  <input
                    key={`${row.elevation ?? 'none'}-${units.altitude}`}
                    className="sp-altitude"
                    size={Math.max(plainLength(112.7, units.altitude, language).length, 1)}
                    data-testid="structure-altitude"
                    inputMode="decimal"
                    defaultValue={row.elevation === undefined ? '' : plainLength(row.elevation, units.altitude, language)}
                    placeholder={plainLength(112.7, units.altitude, language)}
                    aria-label={tx.altitude}
                    title={tx.altitude}
                    disabled={readOnly}
                    onBlur={event => commit(row.id, 'altitude', event.target.value)}
                    onKeyDown={event => event.key === 'Enter' && event.currentTarget.blur()}
                  />
                  <span className="sp-unit">{units.altitude} {tx.unit}</span>
                </>
              )}
              {row.kind === 'site' && (
                <>
                  <span className="sp-dash" aria-hidden="true" />
                  <button type="button" className="sp-number is-orient" data-testid="structure-orientation" title={`${readOnly ? tx.orientationTitle : tx.orientation}${row.orientation === undefined ? '' : ` · ${row.orientation}°`}`} aria-label={tx.orientation} style={{ opacity: row.orientation === undefined ? 0.5 : 1 }} onClick={() => setOrienting(row.id)}>
                    <Arrow degrees={row.orientation ?? 0} />
                    <span>N</span>
                  </button>
                  {buildings > 0 && (
                    <>
                      <span className="sp-dash" aria-hidden="true" />
                      <span className="sp-levelno" data-testid="structure-buildings">
                        {counted(tx, 'buildings', buildings)}
                      </span>
                    </>
                  )}
                </>
              )}
              {row.kind === 'building' && levels > 0 && (
                <>
                  <span className="sp-dash" aria-hidden="true" />
                  <span className="sp-levelno" data-testid="structure-levels">
                    {counted(tx, 'levels', levels)}
                  </span>
                </>
              )}
              {row.kind === 'storey' && (
                <>
                  <span className="sp-dash" aria-hidden="true" />
                  <span className="sp-levelno" data-testid="structure-level-code">
                    {levelNumbers.get(row.id)}
                  </span>
                  <span className="sp-dash" aria-hidden="true" />
                  {editingHere('elevation') ? (
                    editor(row, 'elevation', plainLength(row.elevation ?? 0, units.height, language), 'sp-input is-chip is-inline', tx.height)
                  ) : (
                    <button type="button" className="sp-number is-height" data-testid="structure-height" title={readOnly ? undefined : tx.height} disabled={readOnly} onClick={() => setEditing({ id: row.id, field: 'elevation' })}>
                      <span className="sp-sizer" aria-hidden="true">
                        {widestHeight}
                      </span>
                      <span className="sp-val">{heightText(row.elevation ?? 0)}</span>
                    </button>
                  )}
                  <span className="sp-dash" aria-hidden="true" />
                  <span className="sp-levelno" data-testid="structure-rooms">
                    {counted(tx, 'rooms', rooms)}
                  </span>
                </>
              )}
            </span>
            <span className="sp-nameline">
              {(row.kind === 'storey' || row.kind === 'building' || row.kind === 'site') && (
                <>
                <span className="sp-tools">
                  <button type="button" className={`sp-ico${viewing === row.id ? ' is-on' : ''}`} data-testid="structure-view" aria-pressed={viewing === row.id} title={tx.view} aria-label={tx.view} onClick={() => setViewing(current => (current === row.id ? null : row.id))}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  </button>
                  {row.kind === 'storey' && (
                  <button type="button" className={`sp-ico${listed.has(row.id) ? ' is-on' : ''}`} data-testid="structure-rooms-toggle" aria-expanded={listed.has(row.id)} title={tx.roomsList} aria-label={tx.roomsList} onClick={() => toggleList(row.id)}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M9 6h11M9 12h11M9 18h11" />
                      <circle cx="4.5" cy="6" r="1" />
                      <circle cx="4.5" cy="12" r="1" />
                      <circle cx="4.5" cy="18" r="1" />
                    </svg>
                  </button>
                  )}
                </span>
                  <span className={`sp-dash${row.kind === 'storey' ? ' is-after-list' : ''}`} aria-hidden="true" />
                </>
              )}
              {editingHere('name') ? (
                editor(row, 'name', row.name, 'sp-input', tx.rename)
              ) : (
                <span className={`sp-name${readOnly ? ' is-static' : ''}`} title={readOnly ? undefined : tx.rename} onDoubleClick={() => !readOnly && setEditing({ id: row.id, field: 'name' })}>
                  {row.name}
                </span>
              )}
            </span>
          </span>
          {row.kind !== 'storey' && rooms > 0 && <span className="sp-chip is-soft">{counted(tx, 'rooms', rooms)}</span>}
          {!readOnly && (
            <span className="sp-actions">
              {/* An Ebene adds its Räume from its own list (the «Räume» icon) */}
              {next && row.kind !== 'storey' && (
                <button type="button" className="sp-add" data-testid={`structure-add-${next}`} onClick={() => add(row.id, next)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  {tx.add.replace('{kind}', tx[next])}
                </button>
              )}
              <button type="button" className="sp-remove" data-testid="structure-remove" aria-label={tx.remove} title={tx.remove} onClick={() => setDeleting(row)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                </svg>
              </button>
            </span>
          )}
          {/* The fold arrow sits at the right end of every row, centred, in the same place whatever the level; a row with nothing to fold keeps the gap */}
          {folds || row.kind === 'storey' ? (
            <button type="button" className={`sp-fold${open ? ' is-open' : ''}`} aria-label={tx.fold} aria-expanded={open} data-testid="structure-fold" onClick={() => (row.kind === 'storey' ? toggleList(row.id) : toggle(row.id))}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          ) : (
            <span className="sp-fold-gap" />
          )}
        </div>
        {open && (kids.length > 0 || row.kind === 'storey') && (
          <ul className="sp-children">
            {kids.map(renderRow)}
            {row.kind === 'storey' && !readOnly && (
              <li>
                <button type="button" className="sp-room-add" data-testid="structure-room-add" onClick={() => add(row.id, 'space')}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  {tx.addRoom}
                </button>
              </li>
            )}
          </ul>
        )}
      </li>
    )
  }

  const roots = childrenOf(null)
  // The rows that can be folded are those holding others; the buttons go one level at a time, like the Anlagenstruktur's
  const foldable = rows.filter(row => row.kind !== 'storey' && rows.some(item => item.parentId === row.id)).map(row => row.id)
  const parentOf = (id: string) => rows.find(row => row.id === id)?.parentId ?? null
  const opened = expandLevel(parentOf, foldable, closed)
  const closedOne = collapseLevel(parentOf, foldable, closed)
  // «Ansicht» of an Ebene: the whole panel is its viewer until the person goes back
  const looked = viewing ? rows.find(row => row.id === viewing && (row.kind === 'storey' || row.kind === 'building' || row.kind === 'site')) : undefined
  if (looked) {
    // A Gebäude shows the whole building, a Gelände all its buildings: from the lowest Ebene up to 3 m above the highest one
    const buildingsHere = looked.kind === 'site' ? childrenOf(looked.id).filter(row => row.kind === 'building') : []
    const storeysHere = looked.kind === 'site' ? buildingsHere.flatMap(building => childrenOf(building.id).filter(row => row.kind === 'storey')) : looked.kind === 'building' ? childrenOf(looked.id).filter(row => row.kind === 'storey') : []
    const own = storeysHere.map(row => row.elevation ?? 0)
    const above = rows.filter(row => row.kind === 'storey' && row.parentId === looked.parentId && (row.elevation ?? 0) > (looked.elevation ?? 0)).map(row => row.elevation ?? 0)
    const roomsOf = (storey: Row) => childrenOf(storey.id).filter(row => row.kind === 'space').map(row => ({ id: row.id, name: row.name, number: row.number ?? '', outline: row.outline }))
    // A Gelände lists its Gebäude one after the other (as in the tree), each with its Ebenen from the top down: every Gebäude gets its own Schema
    const topDown = (list: Row[]) => [...list].sort((a, b) => (b.elevation ?? 0) - (a.elevation ?? 0))
    const storeys = looked.kind === 'storey' ? [looked] : looked.kind === 'site' ? buildingsHere.flatMap(building => topDown(childrenOf(building.id).filter(row => row.kind === 'storey'))) : topDown(storeysHere)
    // The height of an Ebene: up to the next one above it in its Gebäude, 3 m when it is the top one
    const spanOf = (storey: Row) => {
      const above = rows.filter(row => row.kind === 'storey' && row.parentId === storey.parentId && (row.elevation ?? 0) > (storey.elevation ?? 0)).map(row => row.elevation ?? 0)
      return above.length > 0 ? Math.min(...above) - (storey.elevation ?? 0) : 3
    }
    // Gelände / Gebäude / Ebene by name: the row ids are renumbered whenever an IFC is read, the names are what the file keeps
    const pathOf = (row: Row): string[] => {
      const path: string[] = []
      for (let at: Row | undefined = row; at; at = rows.find(other => other.id === at!.parentId)) path.unshift(at.name)
      return path
    }
    const buildingName = (storey: Row) => rows.find(row => row.id === storey.parentId)?.name ?? ''
    const groups = storeys.map(storey => ({ id: storey.id, label: storey.name, buildingId: storey.parentId ?? '', buildingName: buildingName(storey), floor: storey.elevation ?? 0, height: heightText(storey.elevation ?? 0), span: spanOf(storey), ceiling: heightText((storey.elevation ?? 0) + spanOf(storey)), rooms: roomsOf(storey) }))
    // What the 3D view draws of each Ebene looked at (one for an Ebene, all of them for a Gebäude or a Gelände): its walls and its perimeter. The Räume are not drawn in 3D
    // The Kategorien and systems with Exemplare in the rooms of what is looked at (the eye menu greys out the others)
    const hereRooms = new Set(storeys.flatMap(storey => roomsOf(storey).map(room => room.id)))
    const holds = (rooms: string[]) => rooms.some(id => hereRooms.has(id))
    const viewCategories = categories.map(category => ({ id: category.id, name: category.name, color: category.color, present: holds(category.rooms), rooms: category.rooms, children: category.children.map(function make(child: ProjectNode): ViewCategoryNode { return { id: child.id, name: child.name, present: holds(child.rooms), rooms: child.rooms, insertable: child.insertable, children: child.children.map(make) } }) }))
    const geometry = storeys.map(storey => ({ id: storey.id, elevation: storey.elevation ?? 0, height: spanOf(storey), walls: storey.walls ?? [], perimeter: storey.outline }))
    return (
      <LevelView
        geometry={geometry}
        categories={viewCategories}
        onInsert={readOnly ? undefined : onInsert}
        placed={placed}
        onRemoveInstances={readOnly ? undefined : onRemoveInstances}
        onRemoveWalls={readOnly ? undefined : picks => onChange(rows.map(row => {
          const gone = new Set(picks.filter(pick => pick.level === row.id).map(pick => pick.index))
          if (gone.size === 0 || !row.walls) return row
          const { walls: _old, ...rest } = row
          const left = row.walls.filter((_, index) => !gone.has(index))
          return left.length > 0 ? { ...rest, walls: left } : rest
        }))}
        key={looked.id}
        name={looked.name}
        rooms={looked.kind === 'storey' ? gridRoomsApi(looked) : undefined}
        planKey={conceptName && looked.kind === 'storey' ? conceptPlanKey(conceptName, pathOf(looked)) : undefined}
        kind={looked.kind as 'storey' | 'building' | 'site'}
        elevation={looked.kind !== 'storey' ? (own.length > 0 ? Math.min(...own) : 0) : (looked.elevation ?? 0)}
        upper={looked.kind !== 'storey' ? (own.length > 0 ? Math.max(...own) + 3 : null) : above.length > 0 ? Math.min(...above) : null}
        headerSlot={headerSlot}
        groups={groups}
        onClose={() => setViewing(null)}
      />
    )
  }
  return (
    <div className="sp" data-testid="structure-panel">
      {orienting && (() => {
        const target = rows.find(row => row.id === orienting)
        if (!target) return null
        const angle = target.orientation
        const selected = angle !== undefined && angle % 45 === 0 ? angle / 45 : -1
        return (
          <div className="vl-backdrop" onMouseDown={event => event.target === event.currentTarget && setOrienting(null)} onKeyDown={event => event.key === 'Escape' && setOrienting(null)}>
            <div className="vl-dialog" role="dialog" aria-modal="true" aria-label={tx.orientationTitle} data-testid="structure-orientation-dialog">
              <div className="vl-head">
                <span className="vl-badge">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M15.5 8.5l-2 5-5 2 2-5z" />
                  </svg>
                </span>
                <div className="vl-head-text">
                  <h2 className="vl-title">
                    {tx.orientationTitle} · {target.name}
                  </h2>
                  <p className="vl-text">{tx.orientationText}</p>
                </div>
              </div>
              <div className="vl-form">
                <div className="sp-rose" data-testid="structure-rose">
                  <span className="sp-rose-ring" aria-hidden="true" />
                  <span className="sp-rose-needle" aria-hidden="true" style={{ transform: `rotate(${angle ?? 0}deg)`, opacity: angle === undefined ? 0.25 : 1 }}>
                    <Arrow degrees={0} />
                  </span>
                  {Array.from({ length: 8 }, (_, index) => `${index * 45}°`).map((label, index) => (
                    <button
                      key={label}
                      type="button"
                      className={`sp-rose-point${selected === index ? ' is-on' : ''}`}
                      data-testid={`structure-rose-${label}`}
                      aria-pressed={selected === index}
                      disabled={readOnly}
                      style={{ left: `${50 + 42 * Math.sin((index * Math.PI) / 4)}%`, top: `${50 - 42 * Math.cos((index * Math.PI) / 4)}%` }}
                      onClick={() => orient(target.id, index * 45)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="sp-rose-degrees">
                  {tx.degrees}
                  <input
                    key={angle ?? 'none'}
                    inputMode="decimal"
                    data-testid="structure-rose-degrees"
                    defaultValue={angle === undefined ? '' : String(angle)}
                    disabled={readOnly}
                    onBlur={event => {
                      const value = parseAltitude(event.target.value)
                      if (value !== null) orient(target.id, ((Math.round(value) % 360) + 360) % 360)
                    }}
                    onKeyDown={event => event.key === 'Enter' && event.currentTarget.blur()}
                  />
                  °
                </label>
                <div className="vl-actions">
                  {!readOnly && (
                    <button type="button" className="vl-btn" data-testid="structure-rose-reset" disabled={angle === undefined} onClick={() => orient(target.id, undefined)}>
                      {tx.reset}
                    </button>
                  )}
                  <button type="button" className="vl-btn is-primary" autoFocus data-testid="structure-rose-close" onClick={() => setOrienting(null)}>
                    {tx.close}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}
      {deleting && (() => {
        const inside = below(deleting.id)
        const levelCount = inside.filter(item => item.kind === 'storey').length
        const roomCount = inside.filter(item => item.kind === 'space').length
        const content = [levelCount > 0 && counted(tx, 'levels', levelCount), roomCount > 0 && counted(tx, 'rooms', roomCount)].filter(Boolean).join(', ')
        return (
          <div className="vl-backdrop" onMouseDown={event => event.target === event.currentTarget && setDeleting(null)} onKeyDown={event => event.key === 'Escape' && setDeleting(null)}>
            <div className="vl-dialog" role="alertdialog" aria-modal="true" aria-label={tx.confirmTitle} data-testid="structure-remove-dialog">
              <div className="vl-head">
                <span className="vl-badge is-warn">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 8v5M12 16.5v.01" />
                  </svg>
                </span>
                <div className="vl-head-text">
                  <h2 className="vl-title">{tx.confirmTitle}</h2>
                  <p className="vl-text">
                    {tx.confirmText.replace('{kind}', tx[deleting.kind]).replace('{name}', deleting.name)}
                    {content && tx.confirmContent.replace('{content}', content)}
                  </p>
                </div>
              </div>
              <div className="vl-form">
                <div className="vl-actions">
                  <button type="button" className="vl-btn is-primary" autoFocus data-testid="structure-remove-cancel" onClick={() => setDeleting(null)}>
                    {tx.confirmNo}
                  </button>
                  <button type="button" className="vl-btn is-danger" data-testid="structure-remove-confirm" onClick={() => remove(deleting)}>
                    {tx.confirmYes}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}
      <div className="sp-head">
        <h2 className="sp-title">{tx.title}</h2>
        {roots.length > 0 && (
          <div className="sp-head-actions">
            <button type="button" className="anl-btn" data-testid="structure-expand-level" disabled={!opened} onClick={() => opened && setClosed(opened)}>
              {tx.expandLevel}
            </button>
            <button type="button" className="anl-btn" data-testid="structure-collapse-level" disabled={!closedOne} onClick={() => closedOne && setClosed(closedOne)}>
              {tx.collapseLevel}
            </button>
            {onApply && (
              <button type="button" className="anl-btn is-primary" data-testid="structure-apply" onClick={onApply}>
                {tx.apply}
              </button>
            )}
          </div>
        )}
      </div>
      {roots.length === 0 ? (
        <div className="sp-empty">
          <span className="sp-empty-icon">{ICONS.site}</span>
          <h3>{tx.empty}</h3>
          <p>{tx.hint}</p>
          {!readOnly && (
            <button type="button" className="sp-start" data-testid="structure-start" onClick={() => add(null, 'site')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              {tx.start}
            </button>
          )}
        </div>
      ) : (
        <>
          <ul className="sp-tree">{roots.map(renderRow)}</ul>
        </>
      )}
    </div>
  )
}
