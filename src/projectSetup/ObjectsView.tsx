import { useEffect, type ReactNode } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import {
  KNOWN_CATEGORIES,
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

// 'IFCBUILDINGELEMENTPROXY' -> 'Buildingelementproxy' for classes without a translation
const plainName = (className: string) => className.slice(3).charAt(0) + className.slice(4).toLowerCase()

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
          {selectable && ids.length > 0 && (
            <button
              className="ps-obj-select"
              title={t('objects.selectAll')}
              aria-label={`${t('objects.selectAll')}: ${label}`}
              onClick={() => tree.select(nodeKey, label, ids)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M5 3l14 8-6 2-2 6z" />
              </svg>
            </button>
          )}
          <span className="ps-obj-count">{ids.length}</span>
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
              label={KNOWN_CATEGORIES.has(category.className) ? t(`objects.cat.${category.className}`) : plainName(category.className)}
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
