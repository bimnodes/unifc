import { useMemo, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { KNOWN_CATEGORIES, readObjects, type ObjectFamily, type ObjectType } from './ifcObjects'

// 'IFCBUILDINGELEMENTPROXY' -> 'Buildingelementproxy' for classes without a translation
const plainName = (className: string) => className.slice(3).charAt(0) + className.slice(4).toLowerCase()

// What the tree needs to select a node in the viewer: the node's key (to mark it as active),
// its label and the express ids of everything below it
interface Selection {
  activeKey: string | null
  select: (key: string, label: string, ids: number[]) => void
}

function TypeRow({ type, selectable, selection }: { type: ObjectType; selectable: boolean; selection: Selection }) {
  const key = `type-${type.id}`
  const label = type.name || '—'

  return (
    <li>
      <button
        className={`ps-obj-row${selection.activeKey === key ? ' active' : ''}`}
        disabled={!selectable || type.instanceIds.length === 0}
        onClick={() => selection.select(key, label, type.instanceIds)}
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
  selection: Selection
  children: React.ReactNode
}

function Branch({ nodeKey, label, ids, selectable, selection, children }: BranchProps) {
  const { t } = useLanguage()

  return (
    <li>
      <details className="ps-obj">
        <summary className={selection.activeKey === nodeKey ? 'active' : undefined}>
          <svg className="ps-obj-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
          <span className="ps-node-name">{label}</span>
          {selectable && ids.length > 0 && (
            <button
              className="ps-obj-select"
              title={t('objects.selectAll')}
              aria-label={`${t('objects.selectAll')}: ${label}`}
              onClick={() => selection.select(nodeKey, label, ids)}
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

function Family({ family, selectable, selection }: { family: ObjectFamily; selectable: boolean; selection: Selection }) {
  const types = family.types.map(type => <TypeRow key={type.id} type={type} selectable={selectable} selection={selection} />)

  // Without a "Family:Type" split the types hang straight from the category
  return family.name ? (
    <Branch nodeKey={`family-${family.name}-${family.types[0]?.id}`} label={family.name} ids={family.instanceIds} selectable={selectable} selection={selection}>
      {types}
    </Branch>
  ) : (
    <>{types}</>
  )
}

interface ObjectsViewProps {
  ifcBytes: Uint8Array
  // Selects these express ids in the 3D view; label names what was selected
  onSelect: (ids: number[], label: string) => void
}

export function ObjectsView({ ifcBytes, onSelect }: ObjectsViewProps) {
  const { t } = useLanguage()
  const categories = useMemo(() => readObjects(ifcBytes), [ifcBytes])

  const [activeKey, setActiveKey] = useState<string | null>(null)
  const selection: Selection = {
    activeKey,
    select: (key, label, ids) => {
      setActiveKey(key)
      onSelect(ids, label)
    },
  }

  if (categories.length === 0) return <p className="ps-empty">{t('objects.empty')}</p>

  return (
    <div className="ps-card">
      <ul className="ps-tree">
        {categories.map(category => (
          <Branch
            key={category.className}
            nodeKey={`category-${category.className}`}
            label={KNOWN_CATEGORIES.has(category.className) ? t(`objects.cat.${category.className}`) : plainName(category.className)}
            ids={category.instanceIds}
            // Rooms are hidden in the 3D view, so there is nothing to select
            selectable={category.className !== 'IFCSPACE'}
            selection={selection}
          >
            {category.families.map(family => (
              <Family key={family.name} family={family} selectable={category.className !== 'IFCSPACE'} selection={selection} />
            ))}
          </Branch>
        ))}
      </ul>
    </div>
  )
}
