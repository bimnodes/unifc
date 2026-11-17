import { useMemo, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { CatalogTree } from './CatalogTree'
import { Tabs } from './Tabs'
import { readStructure, type StructureNode } from './ifcStructure'

interface NodeProps {
  node: StructureNode
  // Id of the node on screen (null: none), and how to show another
  active: string | null
  onSelect: (node: StructureNode) => void
  // Nodes unfolded, and how to flip one
  opened: ReadonlySet<string>
  flip: (id: string) => void
}

// One row of the tree, like a view in Plans: the whole row is a button. Pressing it shows the node in the viewer
// (the building, a level or a room); pressing the one on screen again folds or unfolds what is below it.
function Node({ node, active, onSelect, opened, flip }: NodeProps) {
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
      </div>
      {open && folds && (
        <ul className="ps-tree ps-obj-children">
          {node.children.map(child => (
            <Node key={child.id} node={child} active={active} onSelect={onSelect} opened={opened} flip={flip} />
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
}

export function StructureView({ ifcBytes, catalog, onCatalogToggle, active, onSelect }: StructureViewProps) {
  const { t } = useLanguage()
  const roots = useMemo(() => readStructure(ifcBytes), [ifcBytes])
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
  const tabs = [
    { id: 'levels', label: t('structure.tab.levels') },
    { id: 'catalog', label: t('structure.catalog') },
  ] as const

  return (
    <div className="ps-tabbed">
      <Tabs tabs={tabs} active={tab} onChange={setTab} testId="structure-tab" />
      {tab === 'levels' ? (
        roots.length > 0 ? (
          <div className="ps-card ps-full" data-testid="structure-levels">
            <ul className="ps-tree">
              {roots.map(root => (
                <Node key={root.id} node={root} active={active} onSelect={onSelect} opened={opened} flip={flip} />
              ))}
            </ul>
          </div>
        ) : (
          <p className="ps-empty">{t('structure.empty')}</p>
        )
      ) : (
        <div className="ps-card ps-full" data-testid="structure-catalog">
          <CatalogTree selected={catalog} onToggle={onCatalogToggle} t={t} testId="structure-catalog-tree" compact />
        </div>
      )}
    </div>
  )
}
