import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { SETUP_GROUPS, type SetupField } from './fields'
import type { SetupValues } from './ifcSetup'
import { DocumentsView } from './DocumentsView'
import { StructureView } from './StructureView'
import './ProjectSetupPanel.css'

type Tab = 'setup' | 'structure' | 'docs'

// Stroke icons (24x24 viewBox) of the three windows
const TABS: ReadonlyArray<{ id: Tab; titleKey: string; icon: string[] }> = [
  {
    id: 'setup',
    titleKey: 'setup.panelTitle',
    icon: ['M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0', 'M16 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM10 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  },
  {
    // Spatial hierarchy: project > site > building > storeys
    id: 'structure',
    titleKey: 'tab.structure',
    icon: ['M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6z', 'M12 8v4M6 16v-2a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v2'],
  },
  {
    id: 'docs',
    titleKey: 'tab.docs',
    icon: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5M9 13h6M9 17h6'],
  },
]

interface ProjectSetupPanelProps {
  ifcBytes: Uint8Array
  values: SetupValues
  onChange: (id: string, value: string) => void
  isNewProject: boolean
}

export function ProjectSetupPanel({ ifcBytes, values, onChange: setValue, isNewProject }: ProjectSetupPanelProps) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<Tab>('setup')
  const current = TABS.find(item => item.id === tab) ?? TABS[0]
  const [openGroup, setOpenGroup] = useState<string | null>(
    // New project: general information open. Opened project: everything collapsed.
    isNewProject ? SETUP_GROUPS[0].id : null
  )
  const firstRender = useRef(true)

  // The 3D viewer sizes itself on window resize: nudge it once the panel finishes animating
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }

    const timer = setTimeout(() => window.dispatchEvent(new Event('resize')), 260)
    return () => clearTimeout(timer)
  }, [open])

  function renderField(field: SetupField) {
    const id = `setup-${field.id}`
    const value = values[field.id] ?? ''
    const onChange = (
      e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
    ) => setValue(field.id, e.target.value)

    return (
      <div className="ps-field" key={field.id}>
        <label htmlFor={id}>{t(`setup.field.${field.id}`)}</label>

        {field.type === 'textarea' && (
          <textarea
            id={id}
            rows={3}
            value={value}
            placeholder={t(`setup.hint.${field.id}`)}
            onChange={onChange}
          />
        )}

        {field.type === 'select' && (
          <select id={id} value={value} onChange={onChange}>
            <option value="">{t('setup.select')}</option>
            {field.options?.map(option => (
              <option key={option} value={option}>
                {t(`setup.option.${field.id}.${option}`)}
              </option>
            ))}
          </select>
        )}

        {(field.type === 'text' || field.type === 'date') && (
          <input
            id={id}
            type={field.type === 'date' ? 'date' : 'text'}
            value={value}
            placeholder={t(`setup.hint.${field.id}`)}
            onChange={onChange}
          />
        )}
      </div>
    )
  }

  return (
    <aside className={`ps-panel${open ? '' : ' collapsed'}`}>
      <div className="ps-head">
        <button
          className="ps-icon"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-label={open ? t('setup.close') : t('setup.open')}
          title={open ? t('setup.close') : t('setup.open')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            {current.icon.map(d => (
              <path key={d} d={d} />
            ))}
          </svg>
        </button>
        <h2>{t(current.titleKey)}</h2>
        <button
          className="ps-toggle"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => setOpen(o => !o)}
          title={open ? t('setup.close') : t('setup.open')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d={open ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
          </svg>
        </button>
      </div>

      <nav className="ps-tabs" aria-label={t('setup.panelTitle')}>
        {TABS.map(item => (
          <button
            key={item.id}
            className={`ps-tab${item.id === tab ? ' active' : ''}`}
            aria-pressed={item.id === tab}
            title={t(item.titleKey)}
            onClick={() => {
              setTab(item.id)
              setOpen(true)
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              {item.icon.map(d => (
                <path key={d} d={d} />
              ))}
            </svg>
            <span>{t(item.titleKey)}</span>
          </button>
        ))}
      </nav>

      <div className="ps-body" hidden={!open}>
        {tab === 'structure' && <StructureView ifcBytes={ifcBytes} />}
        {tab === 'docs' && <DocumentsView ifcBytes={ifcBytes} />}
        {tab === 'setup' && SETUP_GROUPS.map(group => {
          const expanded = openGroup === group.id
          const filled = group.fields.filter(f => (values[f.id] ?? '').trim() !== '').length

          return (
            <section className={`ps-group${expanded ? ' expanded' : ''}`} key={group.id}>
              <button
                className="ps-group-head"
                aria-expanded={expanded}
                onClick={() => setOpenGroup(expanded ? null : group.id)}
              >
                <svg className="ps-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M9 6l6 6-6 6" />
                </svg>
                <span className="ps-group-name">{t(`setup.group.${group.id}`)}</span>
                <span className="ps-count">
                  {filled}/{group.fields.length}
                </span>
              </button>

              {expanded && <div className="ps-fields">{group.fields.map(renderField)}</div>}
            </section>
          )
        })}
      </div>
    </aside>
  )
}
