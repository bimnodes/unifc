import { useEffect, type ReactNode } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import type { ProjectFile } from './projectFiles'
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

// The element count. Where something can be selected it turns into the select button while the
// mouse is over it, and reads "selected" once that node is the selection. Inside a row that is
// itself a button the badge is only a label (the row takes the click).
function CountBadge({ count, selectable, active, onSelect }: { count: number; selectable: boolean; active: boolean; onSelect?: () => void }) {
  const { t } = useLanguage()
  if (!selectable) return <span className="ps-obj-count">{count}</span>

  const content = (
    <>
      <span className="ps-obj-num">{count}</span>
      <span className="ps-obj-pick">{t(active ? 'objects.selected' : 'objects.select')}</span>
    </>
  )
  const className = `ps-obj-count pick${active ? ' active' : ''}`

  return onSelect ? (
    <button className={className} onClick={onSelect}>
      {content}
    </button>
  ) : (
    <span className={className}>{content}</span>
  )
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
        <CountBadge count={type.instances} selectable={selectable && type.instanceIds.length > 0} active={tree.ui.active === key} />
      </button>
    </li>
  )
}

interface BranchProps {
  nodeKey: string
  label: string
  ids: number[]
  // Shown instead of the number of ids (a branch of files has no 3D elements)
  count?: number
  selectable: boolean
  tree: Tree
  children: ReactNode
}

function Branch({ nodeKey, label, ids, count, selectable, tree, children }: BranchProps) {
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
          <CountBadge
            count={count ?? ids.length}
            selectable={selectable && ids.length > 0}
            active={tree.ui.active === nodeKey}
            onSelect={() => tree.select(nodeKey, label, ids)}
          />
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
  // The files of the project (PDF, DXF, DWG, the linked IFC): objects without 3D geometry, listed by type.
  // A file of a floor opens that floor's view in Views and plans.
  files: ProjectFile[]
  onOpenPlan: (levelName: string) => void
}


export function ObjectsView({ categories, ui, setUi, onSelect, files, onOpenPlan }: ObjectsViewProps) {
  const { t } = useLanguage()

  // A reveal from the viewer asks for the active node to be brought into sight
  useEffect(() => {
    if (ui.scroll > 0) document.querySelector('.ps-obj-row.active')?.scrollIntoView({ block: 'nearest' })
  }, [ui.scroll])

  if (categories.length === 0 && files.length === 0) return <p className="ps-empty">{t('objects.empty')}</p>

  const fileTypes = [...new Set(files.map(file => file.type || '?'))].sort()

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
        {fileTypes.map(type => {
          const ofType = files.filter(file => (file.type || '?') === type)

          return (
            <Branch key={type} nodeKey={`category-FILES-${type}`} label={t('objects.files').replace('{type}', type)} ids={[]} count={ofType.length} selectable={false} tree={tree}>
              {ofType.map(file => (
                <li key={file.id}>
                  <button
                    className="ps-obj-row"
                    data-testid="objects-file"
                    disabled={file.levelName === null || file.type === 'DWG'}
                    title={file.levelName === null || file.type === 'DWG' ? file.name : t('objects.files.open')}
                    onClick={() => file.levelName !== null && file.type !== 'DWG' && onOpenPlan(file.levelName)}
                  >
                    <span className="ps-node-name">{file.name}</span>
                    <span className="ps-node-type">{file.linkedModel ? t('objects.files.linked') : (file.levelName ?? '')}</span>
                  </button>
                </li>
              ))}
            </Branch>
          )
        })}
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
