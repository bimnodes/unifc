import { useMemo, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { CatalogTree } from './CatalogTree'
import { readRetainedGroups } from './catalogRetained'
import { Tabs } from './Tabs'
import { readStructure, type StructureNode } from './ifcStructure'
import { decodeForReading } from './ifcSetup'
import { lengthUnitToMetre } from '../newProject/linkedLevels'
import { AnlagenTree } from '../anlagen/AnlagenTree'

// Prototype P2.0: the flag is read here, as a build-time constant, so a production build drops every use of it (and with it the prototype)
const FLAG_ON = import.meta.env.VITE_UNIFC_P2_ANLAGEN === '1'
import { DemoRooms, RoomInstances } from '../anlagen/RoomInstances'
import { roomsOf } from '../anlagen/rooms'
import { anlTexts } from '../anlagen/texts'

interface NodeProps {
  node: StructureNode
  // Id of the node on screen (null: none), and how to show another
  active: string | null
  onSelect: (node: StructureNode) => void
  // Nodes unfolded, and how to flip one
  opened: ReadonlySet<string>
  flip: (id: string) => void
  // Removes a level with all that belongs to it (left out: the tree is read-only)
  onRemove?: (node: StructureNode) => void
}

// One row of the tree, like a view in Plans: the whole row is a button. Pressing it shows the node in the viewer
// (the building, a level or a room); pressing the one on screen again folds or unfolds what is below it.
function Node({ node, active, onSelect, opened, flip, onRemove }: NodeProps) {
  const { t } = useLanguage()
  const typeLabel = t(`structure.type.${node.type}`)
  const open = opened.has(node.id)
  const selected = active === node.id
  const folds = node.children.length > 0

  return (
    <li data-testid={`structure-node-${node.id}`}>
      <div className={`ps-view-line${selected ? ' active' : ''}`}>
        <button
          className="ps-obj-row"
          aria-expanded={folds ? open : undefined}
          aria-current={selected || undefined}
          onClick={() => {
            if (selected) flip(node.id)
            else {
              onSelect(node)
              if (folds && !open) flip(node.id)
            }
          }}
        >
          {folds && (
            <svg className="ps-obj-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true" style={{ transform: open ? 'rotate(90deg)' : undefined }}>
              <path d="M9 6l6 6-6 6" />
            </svg>
          )}
          <span className={`ps-node-dot ps-node-${node.type.toLowerCase()}`} aria-hidden="true" />
          <span className="ps-node-name">{node.name || typeLabel}</span>
          {/* Levels and rooms are told apart by their icon and place; the type label only helps above them */}
          {node.name && node.type !== 'IFCBUILDINGSTOREY' && node.type !== 'IFCSPACE' && <span className="ps-node-type">{typeLabel}</span>}
          {node.type === 'IFCBUILDINGSTOREY' && node.number !== null && <span className="ps-level-number">{node.number}</span>}
          {folds && node.rooms > 0 && <span className="ps-obj-count" title={t('structure.rooms')}>{node.rooms}</span>}
        </button>
        {onRemove && node.type === 'IFCBUILDINGSTOREY' && (
          <button
            className="ps-view-gear ps-level-remove"
            data-testid={`structure-remove-${node.id}`}
            title={t('structure.removeLevel')}
            aria-label={t('structure.removeLevel')}
            onClick={() => onRemove(node)}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
            </svg>
          </button>
        )}
      </div>
      {FLAG_ON && node.type === 'IFCSPACE' && <RoomInstances roomId={`ifc:${node.id}`} depth={1} />}
      {open && folds && (
        <ul className="ps-tree ps-obj-children">
          {node.children.map(child => (
            <Node key={child.id} node={child} active={active} onSelect={onSelect} opened={opened} flip={flip} onRemove={onRemove} />
          ))}
        </ul>
      )}
    </li>
  )
}

// The nodes above the levels (project, site, building)
function openAbove(roots: StructureNode[]): ReadonlySet<string> {
  const found = new Set<string>()
  const walk = (node: StructureNode) => {
    if (node.type === 'IFCBUILDINGSTOREY' || node.type === 'IFCSPACE') return
    found.add(node.id)
    node.children.forEach(walk)
  }
  roots.forEach(walk)
  return found
}

interface StructureViewProps {
  ifcBytes: Uint8Array
  // The ticked service lines of the HLSK catalog, and how to tick one (left out: shown only)
  catalog: string[]
  onCatalogToggle?: (id: string) => void
  // The node shown in the viewer (null: none), and how to show another
  active: string | null
  onSelect: (node: StructureNode) => void
  // Adds a level (name, elevation in metres) and removes one with its rooms and elements (left out: not editable)
  onAddLevel?: (name: string, elevation: number) => void
  onRemoveLevel?: (node: StructureNode) => void
}

// The form that adds a level: a name and an elevation, starting one storey (3 m) above the highest level
function AddLevel({ top, count, onAdd }: { top: number; count: number; onAdd: (name: string, elevation: number) => void }) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [elevation, setElevation] = useState('')
  const start = () => {
    setName(t('structure.newLevelName').replace('{n}', String(count + 1)))
    setElevation(String(Number((top + 3).toFixed(3))))
    setOpen(true)
  }
  const value = Number.parseFloat(elevation.replace(',', '.'))
  const valid = name.trim() !== '' && Number.isFinite(value)

  if (!open) {
    return (
      <button className="ps-add-level" data-testid="structure-add-level" onClick={start}>
        + {t('structure.addLevel')}
      </button>
    )
  }
  return (
    <form
      className="ps-add-level-form"
      data-testid="structure-add-level-form"
      onSubmit={event => {
        event.preventDefault()
        if (!valid) return
        onAdd(name.trim(), value)
        setOpen(false)
      }}
    >
      <label className="ps-field">
        <span>{t('structure.levelName')}</span>
        <input data-testid="structure-level-name" value={name} onChange={event => setName(event.target.value)} autoFocus />
      </label>
      <label className="ps-field">
        <span>{t('structure.levelElevation')}</span>
        <input data-testid="structure-level-elevation" value={elevation} inputMode="decimal" onChange={event => setElevation(event.target.value)} />
      </label>
      <div className="ps-add-level-actions">
        <button type="submit" className="ps-add-level" data-testid="structure-level-confirm" disabled={!valid}>
          {t('structure.addConfirm')}
        </button>
        <button type="button" className="ps-add-level secondary" onClick={() => setOpen(false)}>
          {t('structure.cancel')}
        </button>
      </div>
    </form>
  )
}

export function StructureView({ ifcBytes, catalog, onCatalogToggle, active, onSelect, onAddLevel, onRemoveLevel }: StructureViewProps) {
  const { t, language } = useLanguage()
  const roots = useMemo(() => readStructure(ifcBytes), [ifcBytes])
  const rooms = useMemo(() => roomsOf(roots), [roots])
  // Two tabs on top, one body below that takes all the room there is
  const [tab, setTab] = useState<'levels' | 'catalog'>('levels')
  // Everything above the levels starts unfolded; the levels fold their rooms away. A different structure (the linked
  // model's arrives after the editor opens) starts over.
  const [unfolded, setUnfolded] = useState(() => ({ roots, opened: openAbove(roots) }))
  if (unfolded.roots !== roots) setUnfolded({ roots, opened: openAbove(roots) })
  const opened = unfolded.roots === roots ? unfolded.opened : openAbove(roots)
  const flip = (id: string) =>
    setUnfolded(current => {
      const next = new Set(current.opened)
      if (!next.delete(id)) next.add(id)
      return { ...current, opened: next }
    })
  // Elevations in metres, for the one the next level starts from
  const levelInfo = useMemo(() => {
    const unit = lengthUnitToMetre(decodeForReading(ifcBytes))
    const found: number[] = []
    const walk = (node: StructureNode) => {
      if (node.type === 'IFCBUILDINGSTOREY' && node.elevation !== null) found.push(node.elevation * unit)
      node.children.forEach(walk)
    }
    roots.forEach(walk)
    return { top: found.length > 0 ? Math.max(...found) : -3, count: found.length }
  }, [ifcBytes, roots])
  // P1-05d (D-6): catalog groups the file keeps although they are not ticked, because something else in the file still refers to them
  const retained = useMemo(() => readRetainedGroups(ifcBytes, catalog), [ifcBytes, catalog])
  const tabs = [
    { id: 'levels', label: t('structure.tab.levels') },
    { id: 'catalog', label: FLAG_ON ? anlTexts(language).tab : t('structure.catalog') },
  ] as const

  return (
    <div className="ps-tabbed">
      <Tabs tabs={tabs} active={tab} onChange={setTab} testId="structure-tab" />
      {tab === 'levels' ? (
        roots.length > 0 ? (
          <div className="ps-card ps-full" data-testid="structure-levels">
            <ul className="ps-tree">
              {roots.map(root => (
                <Node key={root.id} node={root} active={active} onSelect={onSelect} opened={opened} flip={flip} onRemove={onRemoveLevel} />
              ))}
            </ul>
            {onAddLevel && <AddLevel top={levelInfo.top} count={levelInfo.count} onAdd={onAddLevel} />}
            {FLAG_ON && <DemoRooms rooms={rooms} />}
          </div>
        ) : (
          <p className="ps-empty">{t('structure.empty')}</p>
        )
      ) : FLAG_ON ? (
        <div className="ps-card ps-full" data-testid="structure-anlagen">
          <AnlagenTree rooms={rooms} canPlace testId="anlagen" />
        </div>
      ) : (
        <div className="ps-card ps-full" data-testid="structure-catalog">
          {retained.length > 0 && (
            <p role="note" data-testid="structure-catalog-retained" style={{ margin: '0 0 8px', fontSize: '13px', color: '#b45309' }}>
              {t('structure.catalogRetained').replace('{names}', retained.map(group => group.name || group.id).join(', '))}
            </p>
          )}
          <CatalogTree selected={catalog} onToggle={onCatalogToggle} t={t} testId="structure-catalog-tree" compact />
        </div>
      )}
    </div>
  )
}
