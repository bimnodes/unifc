import { useEffect, type ReactNode } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { categoryLabel } from './objectLabels'
import {
  categoryKey,
  familyKey,
  typeKey,
  type ObjectCategory,
  type ObjectFamily,
  type ObjectType,
} from './ifcObjects'

// What the tree remembers while its section is folded away: the node whose objects are selected,
// the branches that are open, and a counter that asks the tree to scroll to the active node
export interface ObjectsUi {
  active: string | null
  open: ReadonlySet<string>
  scroll: number
}

export const EMPTY_OBJECTS_UI: ObjectsUi = { active: null, open: new Set(), scroll: 0 }

interface Tree {
  ui: ObjectsUi
  setUi: (update: (ui: ObjectsUi) => ObjectsUi) => void
  select: (key: string, label: string, ids: number[]) => void
}

function TypeRow({ type, selectable, tree }: { type: ObjectType; selectable: boolean; tree: Tree }) {
  const key = typeKey(type)
  const label = type.name || '—'

  return (
    <li>
      <button
        className={`ps-obj-row${tree.ui.active === key ? ' active' : ''}`}
        disabled={!selectable || type.instanceIds.length === 0}
        onClick={() => tree.select(key, label, type.instanceIds)}
      >
        <span className="ps-node-name">{label}</span>
        <span className="ps-obj-count">{type.instances}</span>
      </button>
    </li>
  )
}

interface BranchProps {
  nodeKey: string
  label: string
  ids: number[]
  selectable: boolean
  tree: Tree
  children: ReactNode
}

function Branch({ nodeKey, label, ids, selectable, tree, children }: BranchProps) {
  const { t } = useLanguage()

  const toggle = (open: boolean) =>
    tree.setUi(ui => {
      if (ui.open.has(nodeKey) === open) return ui
      const next = new Set(ui.open)
      if (open) next.add(nodeKey)
      else next.delete(nodeKey)
      return { ...ui, open: next }
    })

  return (
    <li>
      <details className="ps-obj" open={tree.ui.open.has(nodeKey)} onToggle={event => toggle(event.currentTarget.open)}>
        <summary className={tree.ui.active === nodeKey ? 'active' : undefined}>
          <svg className="ps-obj-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
          <span className="ps-node-name">{label}</span>
          <span className="ps-obj-count">{ids.length}</span>
          {selectable && ids.length > 0 && (
            <button
              className={`ps-obj-select${tree.ui.active === nodeKey ? ' active' : ''}`}
              title={t('objects.selectAll')}
              aria-label={`${t('objects.selectAll')}: ${label}`}
              onClick={() => tree.select(nodeKey, label, ids)}
            >
              {/* The classic pointing hand */}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 13v-8.5a1.5 1.5 0 0 1 3 0v7.5" />
                <path d="M11 11.5v-2a1.5 1.5 0 0 1 3 0v2.5" />
                <path d="M14 10.5a1.5 1.5 0 0 1 3 0v1.5" />
                <path d="M17 11.5a1.5 1.5 0 0 1 3 0v4.5a6 6 0 0 1-6 6h-2h.208a6 6 0 0 1-5.012-2.7a70 70 0 0 1-.196-.3c-.312-.479-1.407-2.388-3.286-5.728a1.5 1.5 0 0 1 .536-2.022a1.867 1.867 0 0 1 2.28.28l1.47 1.47" />
              </svg>
            </button>
          )}
        </summary>
        <ul className="ps-tree ps-obj-children">{children}</ul>
      </details>
    </li>
  )
}

function Family({ family, selectable, tree }: { family: ObjectFamily; selectable: boolean; tree: Tree }) {
  const types = family.types.map(type => <TypeRow key={type.id} type={type} selectable={selectable} tree={tree} />)

  // Without a "Family:Type" split the types hang straight from the category
  return family.name ? (
    <Branch nodeKey={familyKey(family)} label={family.name} ids={family.instanceIds} selectable={selectable} tree={tree}>
      {types}
    </Branch>
  ) : (
    <>{types}</>
  )
}

interface ObjectsViewProps {
  categories: ObjectCategory[]
  ui: ObjectsUi
  setUi: (update: (ui: ObjectsUi) => ObjectsUi) => void
  // Selects these express ids in the 3D view; label names what was selected
  onSelect: (ids: number[], label: string) => void
}

export function ObjectsView({ categories, ui, setUi, onSelect }: ObjectsViewProps) {
  const { t } = useLanguage()

  // A reveal from the viewer asks for the active node to be brought into sight
  useEffect(() => {
    if (ui.scroll > 0) document.querySelector('.ps-obj-row.active')?.scrollIntoView({ block: 'nearest' })
  }, [ui.scroll])

  if (categories.length === 0) return <p className="ps-empty">{t('objects.empty')}</p>

  const tree: Tree = {
    ui,
    setUi,
    select: (key, label, ids) => {
      setUi(current => ({ ...current, active: key }))
      onSelect(ids, label)
    },
  }

  return (
    <div className="ps-card">
      <ul className="ps-tree">
        {categories.map(category => {
          // Rooms are hidden in the 3D view, so there is nothing to select
          const selectable = category.className !== 'IFCSPACE'

          return (
            <Branch
              key={category.className}
              nodeKey={categoryKey(category)}
              label={categoryLabel(category.className, t)}
              ids={category.instanceIds}
              selectable={selectable}
              tree={tree}
            >
              {category.families.map(family => (
                <Family key={family.name} family={family} selectable={selectable} tree={tree} />
              ))}
            </Branch>
          )
        })}
      </ul>
    </div>
  )
}
