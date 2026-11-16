import { useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { SETUP_GROUPS, type SetupField } from './fields'
import type { SetupValues } from './ifcSetup'

interface ProjectSetupFieldsProps {
  values: SetupValues
  onChange: (id: string, value: string) => void
  isNewProject: boolean
}

export function ProjectSetupFields({ values, onChange: setValue, isNewProject }: ProjectSetupFieldsProps) {
  const { t } = useLanguage()
  const [openGroup, setOpenGroup] = useState<string | null>(
    // New project: general information open. Opened project: everything collapsed.
    isNewProject ? SETUP_GROUPS[0].id : null
  )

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
            {/* A value that is a list of options (mixed use) or an old one the list no longer has */}
            {value !== '' && !field.options?.includes(value) && (
              <option value={value}>
                {value.split(', ').map(part => (field.options?.includes(part) ? t(`setup.option.${field.id}.${part}`) : part)).join(', ')}
              </option>
            )}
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
    <>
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
    </>
  )
}
