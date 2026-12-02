// P2.0 prototype: the project structure of a Konzept, defined by hand: Gelände > Gebäude > Ebene > Raum.
// Empty at first (one button starts it); each row adds only the level that comes next. The rows are held by the caller, which saves them with the concept.
import { useState, type ReactNode } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { collapseLevel, expandLevel } from '../anlagen/fold'
import type { SpatialKind, SpatialRow } from '../anlagen/spatialIfc'
import './StructurePanel.css'

type Kind = SpatialKind
type Row = SpatialRow
type Field = 'name' | 'elevation' | 'number'

const CHILD: Record<Kind, Kind | null> = { site: 'building', building: 'storey', storey: 'space', space: null }

const TEXT = {
  de: { title: 'Projektstruktur', empty: 'Noch keine Struktur', hint: 'Lege fest, aus welchen Geländen, Gebäuden, Ebenen und Räumen das Projekt besteht.', start: 'Gelände anlegen', site: 'Gelände', building: 'Gebäude', storey: 'Ebene', space: 'Raum', add: '{kind} hinzufügen', remove: 'Löschen', sure: 'Wirklich löschen?', rename: 'Doppelklick zum Umbenennen', height: 'Höhe ändern', number: 'Raumnummer ändern', rooms: '{n} Räume', levels: '{n} Ebenen', apply: 'Übernehmen', fold: 'Ein-/ausklappen', expandLevel: 'Ebene ausklappen', collapseLevel: 'Ebene einklappen' },
  en: { title: 'Project structure', empty: 'No structure yet', hint: 'Define which sites, buildings, levels and rooms make up the project.', start: 'Add site', site: 'Site', building: 'Building', storey: 'Level', space: 'Room', add: 'Add {kind}', remove: 'Delete', sure: 'Really delete?', rename: 'Double-click to rename', height: 'Change height', number: 'Change room number', rooms: '{n} rooms', levels: '{n} levels', apply: 'Apply', fold: 'Expand / collapse', expandLevel: 'Expand level', collapseLevel: 'Collapse level' },
  es: { title: 'Estructura del proyecto', empty: 'Aún no hay estructura', hint: 'Define de qué terrenos, edificios, plantas y espacios se compone el proyecto.', start: 'Crear terreno', site: 'Terreno', building: 'Edificio', storey: 'Planta', space: 'Espacio', add: 'Añadir {kind}', remove: 'Eliminar', sure: '¿Eliminar de verdad?', rename: 'Doble clic para renombrar', height: 'Cambiar altura', number: 'Cambiar número de espacio', rooms: '{n} espacios', levels: '{n} plantas', apply: 'Aplicar', fold: 'Desplegar / replegar', expandLevel: 'Desplegar nivel', collapseLevel: 'Replegar nivel' },
} as const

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

const metres = (value: number, language: string) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toLocaleString(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`

// «-3,5», «+3.50» or «−3 m» (what a person types) as a number; null when it is not one
function parseMetres(value: string): number | null {
  const number = Number(value.replace(/[m\s]/gi, '').replace('−', '-').replace(',', '.'))
  return value.trim() !== '' && Number.isFinite(number) ? Math.round(number * 1000) / 1000 : null
}

interface Props {
  rows: Row[]
  onChange: (rows: Row[]) => void
  // Locked Vorlage: the structure can be read but not changed
  readOnly?: boolean
  // «Übernehmen»: the caller takes the structure as it is and hides this panel
  onApply?: () => void
}

export function StructurePanel({ rows, onChange, readOnly = false, onApply }: Props) {
  const { language } = useLanguage()
  const tx = TEXT[language as keyof typeof TEXT] ?? TEXT.de
  const [editing, setEditing] = useState<{ id: string; field: Field } | null>(null)
  const [sure, setSure] = useState<string | null>(null)
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())

  // Ebenen are listed from the lowest up; everything else as it was made
  const childrenOf = (id: string | null) => {
    const found = rows.filter(row => row.parentId === id)
    return found.some(row => row.kind === 'storey') ? found.map((row, index) => ({ row, index })).sort((a, b) => (a.row.elevation ?? 0) - (b.row.elevation ?? 0) || a.index - b.index).map(item => item.row) : found
  }
  const below = (id: string): Row[] => childrenOf(id).flatMap(child => [child, ...below(child.id)])

  function add(parentId: string | null, kind: Kind) {
    const sameParent = rows.filter(row => row.parentId === parentId)
    const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    let row: Row = { id, kind, parentId, name: `${tx[kind]} ${rows.filter(item => item.kind === kind).length + 1}` }
    // A new Ebene proposes the height 3 m above the last one of its Gebäude
    if (kind === 'storey') row = { ...row, elevation: sameParent.length === 0 ? 0 : Math.max(...sameParent.map(item => item.elevation ?? 0)) + 3 }
    // A new Raum is numbered with the number of its Ebene (counted from the lowest) and its own, 1.01, 1.02 ...
    if (kind === 'space') {
      const storey = rows.find(item => item.id === parentId)
      const level = storey ? childrenOf(storey.parentId).findIndex(item => item.id === storey.id) + 1 : 1
      row = { ...row, number: `${level}.${String(sameParent.length + 1).padStart(2, '0')}` }
    }
    onChange([...rows, row])
    setClosed(current => new Set([...current].filter(item => item !== parentId)))
    setEditing({ id, field: 'name' })
  }

  function remove(row: Row) {
    if (below(row.id).length > 0 && sure !== row.id) return setSure(row.id)
    const gone = new Set([row.id, ...below(row.id).map(child => child.id)])
    onChange(rows.filter(item => !gone.has(item.id)))
    setSure(null)
  }

  function commit(id: string, field: Field, value: string) {
    setEditing(null)
    const next = value.trim()
    if (field === 'elevation') {
      const metresValue = parseMetres(next)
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
        inputMode={field === 'elevation' ? 'decimal' : undefined}
        onFocus={event => event.target.select()}
        onBlur={event => commit(row.id, field, event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') setEditing(null)
        }}
      />
    )
  }

  function renderRow(row: Row): ReactNode {
    const next = CHILD[row.kind]
    const kids = childrenOf(row.id)
    const open = !closed.has(row.id)
    const levels = row.kind === 'building' ? below(row.id).filter(item => item.kind === 'storey').length : 0
    const rooms = row.kind === 'storey' ? kids.length : 0
    const editingHere = (field: Field) => editing?.id === row.id && editing.field === field
    return (
      <li key={row.id} className={`sp-node is-${row.kind}`}>
        <div
          className={`sp-row${kids.length > 0 ? ' is-foldable' : ''}`}
          data-testid={`structure-${row.kind}`}
          onClick={event => kids.length > 0 && !(event.target as HTMLElement).closest('button, input') && toggle(row.id)}
        >
          {kids.length > 0 ? (
            <button type="button" className={`sp-fold${open ? ' is-open' : ''}`} aria-label={tx.fold} aria-expanded={open} data-testid="structure-fold" onClick={() => toggle(row.id)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          ) : (
            <span className="sp-fold-gap" />
          )}
          <span className="sp-icon">{ICONS[row.kind]}</span>
          <span className="sp-text">
            <span className="sp-kind">
              {tx[row.kind]}
              {row.kind === 'space' && (
                <>
                  <span className="sp-dash"> - </span>
                  {editingHere('number') ? (
                    editor(row, 'number', row.number ?? '', 'sp-input is-chip is-inline', tx.number)
                  ) : (
                    <button type="button" className="sp-number" data-testid="structure-number" title={readOnly ? undefined : tx.number} disabled={readOnly} onClick={() => setEditing({ id: row.id, field: 'number' })}>
                      {row.number || '–'}
                    </button>
                  )}
                </>
              )}
            </span>
            {editingHere('name') ? (
              editor(row, 'name', row.name, 'sp-input', tx.rename)
            ) : (
              <span className={`sp-name${readOnly ? ' is-static' : ''}`} title={readOnly ? undefined : tx.rename} onDoubleClick={() => !readOnly && setEditing({ id: row.id, field: 'name' })}>
                {row.name}
              </span>
            )}
          </span>
          {row.kind === 'storey' &&
            (editingHere('elevation') ? (
              editor(row, 'elevation', String(row.elevation ?? 0).replace('.', ','), 'sp-input is-chip', tx.height)
            ) : (
              <button type="button" className="sp-chip is-edit" data-testid="structure-height" title={readOnly ? undefined : tx.height} disabled={readOnly} onClick={() => setEditing({ id: row.id, field: 'elevation' })}>
                {metres(row.elevation ?? 0, language)}
              </button>
            ))}
          {levels > 0 && <span className="sp-chip">{tx.levels.replace('{n}', String(levels))}</span>}
          {rooms > 0 && <span className="sp-chip is-soft">{tx.rooms.replace('{n}', String(rooms))}</span>}
          {!readOnly && (
            <span className="sp-actions">
              {next && (
                <button type="button" className="sp-add" data-testid={`structure-add-${next}`} onClick={() => add(row.id, next)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  {tx.add.replace('{kind}', tx[next])}
                </button>
              )}
              <button type="button" className={`sp-remove${sure === row.id ? ' is-sure' : ''}`} aria-label={tx.remove} title={sure === row.id ? tx.sure : tx.remove} onClick={() => remove(row)} onBlur={() => setSure(null)}>
                {sure === row.id ? (
                  tx.sure
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                  </svg>
                )}
              </button>
            </span>
          )}
        </div>
        {kids.length > 0 && open && <ul className="sp-children">{kids.map(renderRow)}</ul>}
      </li>
    )
  }

  const roots = childrenOf(null)
  // The rows that can be folded are those holding others; the buttons go one level at a time, like the Anlagenstruktur's
  const foldable = rows.filter(row => rows.some(item => item.parentId === row.id)).map(row => row.id)
  const parentOf = (id: string) => rows.find(row => row.id === id)?.parentId ?? null
  const opened = expandLevel(parentOf, foldable, closed)
  const closedOne = collapseLevel(parentOf, foldable, closed)
  return (
    <div className="sp" data-testid="structure-panel">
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
