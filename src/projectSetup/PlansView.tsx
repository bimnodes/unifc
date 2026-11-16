import { useMemo, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { ComingSoonView } from './ComingSoonView'
import { readStructure } from './ifcStructure'
import { Tabs } from './Tabs'
import { levelsOf, planSets, type PlanView } from './planSets'

interface PlansViewProps {
  ifcBytes: Uint8Array
  // Ticked lines of the catalog: they decide which sets exist
  catalog: string[]
  // Names of the levels that have a file (PDF, DXF, DWG) laid under them
  levelsWithFile: ReadonlySet<string>
  // Id of the view on screen (null: the plain 3D view)
  active: string | null
  // Changes whenever something outside asks for the view in `active` to be shown
  focus: number
  onSelect: (view: PlanView) => void
}

// Two tabs, like Structure: the views of the model (everything that exists so far) and the plans, which
// will be sheets with a title block (Plankopf). The plans are not built yet.
export function PlansView(props: PlansViewProps) {
  const { t } = useLanguage()
  const [tab, setTab] = useState<'views' | 'sheets'>('views')
  // Every set starts folded; they are kept here so they stay as they were when the tab changes
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  // A view chosen from outside (a file listed in Objects) brings the Views tab back, its set open
  const [seen, setSeen] = useState({ active: props.active, focus: props.focus })
  if (props.active !== seen.active || props.focus !== seen.focus) {
    setSeen({ active: props.active, focus: props.focus })
    setTab('views')
    const code = props.active?.split('|')[0]
    if (code && !opened.has(code)) setOpened(new Set([...opened, code]))
  }
  const tabs = [
    { id: 'views', label: t('plans.tab.views') },
    { id: 'sheets', label: t('plans.tab.sheets') },
  ] as const

  return (
    <div className="ps-tabbed">
      <Tabs tabs={tabs} active={tab} onChange={setTab} testId="plans-tab" />
      {tab === 'views' ? <ViewSets {...props} opened={opened} setOpened={setOpened} /> : <ComingSoonView descriptionKey="plans.sheets.desc" />}
    </div>
  )
}

// The view sets of the project, one block each: 2D floor plans of every level and the 3D view of the group.
// Choosing a view shows it in the viewer; the file of a level is only drawn in its floor plan.
function ViewSets({ ifcBytes, catalog, levelsWithFile, active, onSelect, opened, setOpened }: PlansViewProps & { opened: ReadonlySet<string>; setOpened: (update: (current: ReadonlySet<string>) => ReadonlySet<string>) => void }) {
  const { t } = useLanguage()
  const levels = useMemo(() => levelsOf(readStructure(ifcBytes)), [ifcBytes])
  const sets = useMemo(() => planSets(catalog, levels), [catalog, levels])

  const toggle = (code: string) =>
    setOpened(current => {
      const next = new Set(current)
      if (!next.delete(code)) next.add(code)
      return next
    })

  return (
    <div className="ps-card ps-full" data-testid="plans-sets">
      <ul className="ps-tree">
        {sets.map(set => {
          const open = opened.has(set.code)

          return (
            <li key={set.code} data-testid={`plans-set-${set.code}`}>
              <button className="ps-plan-set" aria-expanded={open} onClick={() => toggle(set.code)}>
                <svg className="ps-obj-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true" style={{ transform: open ? 'rotate(90deg)' : undefined }}>
                  <path d="M9 6l6 6-6 6" />
                </svg>
                <span className="ps-node-name">
                  {set.code} {set.name ?? t('plans.coordination')}
                </span>
                <span className="ps-obj-count">{set.views.length}</span>
              </button>
              {open && (
                <ul className="ps-tree ps-obj-children">
                  {set.views.map(view => (
                    <li key={view.id}>
                      <button
                        className={`ps-obj-row${active === view.id ? ' active' : ''}`}
                        data-testid={`plans-view-${view.id}`}
                        onClick={() => onSelect(view)}
                      >
                        <span className="ps-node-name">
                          {view.kind === '3d' ? t('plans.view3d') : `${t('plans.viewPlan')} ${view.level.name}`}
                        </span>
                        {view.kind === 'plan' && levelsWithFile.has(view.level.name) && (
                          <span className="ps-node-type">{t('plans.hasFile')}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
