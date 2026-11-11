import { useLanguage } from '../hooks/useLanguage'
import { locateObject, type ObjectCategory } from './ifcObjects'
import { categoryLabel } from './objectLabels'

export interface SelectedInfo {
  id: number
  // IFC class name without the Ifc prefix, and the element's own name
  type: string
  name: string
}

// Pinned above the sections: what is selected in the viewer, as the hierarchy of the Objects
// section (category > family > type) followed by the element, or by the count when several
export function SelectionBar({ categories, selected }: { categories: ObjectCategory[]; selected: SelectedInfo[] }) {
  const { t } = useLanguage()
  if (selected.length === 0) return null

  const located = selected.map(element => locateObject(categories, element.id))

  // The path every selected element shares, level by level
  const path: string[] = []
  const first = located[0]

  if (first && located.every(item => item?.category === first.category)) {
    path.push(categoryLabel(first.category.className, t))

    if (first.family.name && located.every(item => item?.family === first.family)) {
      path.push(first.family.name)
    }
    if (located.every(item => item?.type === first.type)) {
      path.push(first.type.name)
    }
  }

  // Elements without a type are not in the tree: say what they are from their IFC class
  const single = selected.length === 1
  const fallback = single && path.length === 0 ? [selected[0].type] : []
  const title = single ? selected[0].name : `${selected.length} ${t('objects.elements')}`

  return (
    <div className="ps-selbar" aria-live="polite">
      <div className="ps-selbar-path">
        {[...path, ...fallback].map((part, index) => (
          <span key={index}>{part}</span>
        ))}
      </div>
      <div className="ps-selbar-name">{title}</div>
    </div>
  )
}
