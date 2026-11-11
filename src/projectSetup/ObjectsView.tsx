import { useMemo } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { KNOWN_CATEGORIES, readObjects, type ObjectFamily, type ObjectType } from './ifcObjects'

// 'IFCBUILDINGELEMENTPROXY' -> 'Buildingelementproxy' for classes without a translation
const plainName = (className: string) => className.slice(3).charAt(0) + className.slice(4).toLowerCase()

function TypeRow({ type }: { type: ObjectType }) {
  return (
    <li className="ps-obj-row">
      <span className="ps-node-name">{type.name || '—'}</span>
      <span className="ps-obj-count">{type.instances}</span>
    </li>
  )
}

function Branch({ label, count, children }: { label: string; count: number; children: React.ReactNode }) {
  return (
    <li>
      <details className="ps-obj">
        <summary>
          <svg className="ps-obj-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
          <span className="ps-node-name">{label}</span>
          <span className="ps-obj-count">{count}</span>
        </summary>
        <ul className="ps-tree ps-obj-children">{children}</ul>
      </details>
    </li>
  )
}

function Family({ family }: { family: ObjectFamily }) {
  const types = family.types.map(type => <TypeRow key={type.id} type={type} />)

  // Without a "Family:Type" split the types hang straight from the category
  return family.name ? (
    <Branch label={family.name} count={family.instances}>
      {types}
    </Branch>
  ) : (
    <>{types}</>
  )
}

export function ObjectsView({ ifcBytes }: { ifcBytes: Uint8Array }) {
  const { t } = useLanguage()
  const categories = useMemo(() => readObjects(ifcBytes), [ifcBytes])

  if (categories.length === 0) return <p className="ps-empty">{t('objects.empty')}</p>

  return (
    <div className="ps-card">
      <ul className="ps-tree">
        {categories.map(category => (
          <Branch
            key={category.className}
            label={KNOWN_CATEGORIES.has(category.className) ? t(`objects.cat.${category.className}`) : plainName(category.className)}
            count={category.instances}
          >
            {category.families.map(family => (
              <Family key={family.name} family={family} />
            ))}
          </Branch>
        ))}
      </ul>
    </div>
  )
}
