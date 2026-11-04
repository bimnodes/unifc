import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { SETUP_GROUPS, type SetupField } from './fields'
import { useProjectSetup } from './useProjectSetup'
import './ProjectSetupPanel.css'

interface ProjectSetupPanelProps {
  isNewProject: boolean
}

export function ProjectSetupPanel({ isNewProject }: ProjectSetupPanelProps) {
  const { t } = useLanguage()
  const { values, setValue, justSaved } = useProjectSetup()
  const [open, setOpen] = useState(true)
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
            <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
            <circle cx="16" cy="6" r="2" />
            <circle cx="10" cy="12" r="2" />
            <circle cx="18" cy="18" r="2" />
          </svg>
        </button>
        <h2>{t('setup.panelTitle')}</h2>
        <span className={`ps-saved${justSaved ? ' visible' : ''}`} role="status">
          {justSaved ? t('setup.saved') : ''}
        </span>
        <button
          className="ps-toggle"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-label={open ? t('setup.close') : t('setup.open')}
          title={open ? t('setup.close') : t('setup.open')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d={open ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
          </svg>
        </button>
      </div>

      <div className="ps-body" hidden={!open}>
        {SETUP_GROUPS.map(group => {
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
