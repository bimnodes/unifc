// P2.0 prototype: «Concepto», second question: which elements of the Vorlage to import, for each Kategorie chosen on the first screen.
// Three columns side by side, each in its own rounded box: Kategorien (the ones chosen), the Untergruppen of the one in view, and the plain list of its Objekte.
import { useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { classLabel } from '../anlagen/classNames'
import type { ConceptCategory } from './conceptData'

interface Props {
  categories: ConceptCategory[]
  picked: ReadonlySet<string>
  onChange: (next: ReadonlySet<string>) => void
  // The Untergruppen taken (their keys); the Objekte of one that is not taken cannot be picked
  groupsOn: ReadonlySet<string>
  onGroupsChange: (next: ReadonlySet<string>) => void
}

export function ConceptElements({ categories, picked, onChange, groupsOn, onGroupsChange }: Props) {
  const { language, t } = useLanguage()
  const [categoryIndex, setCategoryIndex] = useState(0)
  const [groupIndex, setGroupIndex] = useState(0)
  const category = categories[Math.min(categoryIndex, categories.length - 1)]
  const group = category?.groups[Math.min(groupIndex, (category?.groups.length ?? 1) - 1)]
  if (!category) return null

  const countIn = (keys: string[]) => keys.filter(key => picked.has(key)).length
  const set = (keys: string[], on: boolean) => {
    const next = new Set(picked)
    for (const key of keys) {
      if (on) next.add(key)
      else next.delete(key)
    }
    onChange(next)
  }

  // Taking an Untergruppe takes all its Objekte; leaving it drops them
  const toggleGroup = (target: (typeof category.groups)[number], on: boolean) => {
    const next = new Set(groupsOn)
    if (on) next.add(target.key)
    else next.delete(target.key)
    onGroupsChange(next)
    set(target.keys, on)
  }
  const groupTaken = group ? groupsOn.has(group.key) : false

  return (
    <div className="concept-container concept-wide">
      <h2 className="concept-title">{t('conceptElementsHeading')}</h2>
      <p className="concept-hint">{t('conceptElementsHint')}</p>

      <div className="concept-columns">
        <section className="concept-column" data-testid="concept-categories" aria-label={t('conceptColCategory')}>
          <h3 className="concept-column-label">{t('conceptColCategory')}</h3>
          <ul className="concept-rows">
            {categories.map((item, index) => (
              <li key={item.name}>
                <button type="button" aria-current={item === category ? true : undefined} className={`concept-pick${item === category ? ' is-active' : ''}`} onClick={() => { setCategoryIndex(index); setGroupIndex(0) }}>
                  <span className="concept-pick-name">{item.name}</span>
                  <span className="concept-pick-count">{countIn(item.keys)}/{item.keys.length}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="concept-column" data-testid="concept-groups" aria-label={t('conceptColGroups')}>
          <h3 className="concept-column-label">{t('conceptColGroups')}</h3>
          <ul className="concept-rows">
            {category.groups.map((item, index) => {
              const taken = groupsOn.has(item.key)
              return (
                <li key={item.name} className={`concept-pick-row${item === group ? ' is-active' : ''}${taken ? '' : ' is-off'}`}>
                  <input type="checkbox" checked={taken} aria-label={item.name} data-testid="concept-group-check" onChange={event => toggleGroup(item, event.target.checked)} />
                  <button type="button" aria-current={item === group ? true : undefined} className="concept-pick" onClick={() => setGroupIndex(index)}>
                    <span className="concept-pick-name">{item.name}</span>
                    <span className="concept-pick-count">{countIn(item.keys)}/{item.keys.length}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="concept-column" aria-label={t('conceptColObjects')}>
          <div className="concept-column-label">
            <h3>{t('conceptColObjects')}</h3>
            {group && (
              <span className="concept-category-actions">
                <button type="button" className="concept-link" disabled={!groupTaken} onClick={() => set(group.keys, true)}>{t('conceptAll')}</button>
                <button type="button" className="concept-link" disabled={!groupTaken} onClick={() => set(group.keys, false)}>{t('conceptNone')}</button>
              </span>
            )}
          </div>
          <ul className="concept-rows">
            {group?.types.flatMap(type =>
              type.objects.map(object => (
                <li key={object.key}>
                  <label className={`concept-row${groupTaken ? '' : ' is-disabled'}`} data-testid="concept-object">
                    <input type="checkbox" checked={picked.has(object.key)} disabled={!groupTaken} onChange={event => set([object.key], event.target.checked)} />
                    <span className="concept-row-name">{object.name}</span>
                    <span className="concept-row-type">{classLabel(type.ifcClass, language)}</span>
                  </label>
                </li>
              )),
            )}
          </ul>
        </section>
      </div>
    </div>
  )
}
