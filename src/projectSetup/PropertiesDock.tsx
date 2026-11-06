import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { DocumentsView } from './DocumentsView'
import type { SetupValues } from './ifcSetup'
import { ProjectSetupFields } from './ProjectSetupFields'
import { StructureView } from './StructureView'
import './ProjectSetupPanel.css'

type SectionId = 'setup' | 'structure' | 'docs'

interface PropertiesDockProps {
  ifcBytes: Uint8Array
  values: SetupValues
  onChange: (id: string, value: string) => void
  isNewProject: boolean
}

interface Section {
  id: SectionId
  title: string
  // Stroke path(s) of the 24x24 icon
  icon: string[]
  content: ReactNode
}

// One column next to the viewer: Project setup, and below it the Structure and Documentation
// windows, each its own section with its own button. A section opens and closes on its own; the
// whole column can shrink to an icon strip.
export function PropertiesDock({ ifcBytes, values, onChange, isNewProject }: PropertiesDockProps) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(true)
  const [openSections, setOpenSections] = useState<Record<SectionId, boolean>>({
    setup: true,
    structure: false,
    docs: false,
  })
  const firstRender = useRef(true)

  // The 3D viewer sizes itself on window resize: nudge it once the dock finishes animating
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }

    const timer = setTimeout(() => window.dispatchEvent(new Event('resize')), 260)
    return () => clearTimeout(timer)
  }, [open])

  const sections: Section[] = [
    {
      id: 'setup',
      title: t('setup.panelTitle'),
      icon: [
        'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0',
        'M16 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM10 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
      ],
      content: <ProjectSetupFields values={values} onChange={onChange} isNewProject={isNewProject} />,
    },
    {
      id: 'structure',
      title: t('structure.title'),
      // Hierarchy: project on top, three levels below it
      icon: ['M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6z', 'M12 8v4M6 16v-2a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v2'],
      content: <StructureView ifcBytes={ifcBytes} />,
    },
    {
      id: 'docs',
      title: t('docs.title'),
      icon: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5M9 13h6M9 17h6'],
      content: <DocumentsView ifcBytes={ifcBytes} />,
    },
  ]

  const icon = (section: Section) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      {section.icon.map(d => (
        <path key={d} d={d} />
      ))}
    </svg>
  )

  if (!open) {
    // Icon strip: an icon opens the dock on that section
    return (
      <aside className="ps-panel collapsed">
        {sections.map(section => (
          <button
            key={section.id}
            className="ps-icon"
            title={section.title}
            aria-label={section.title}
            onClick={() => {
              setOpenSections(prev => ({ ...prev, [section.id]: true }))
              setOpen(true)
            }}
          >
            {icon(section)}
          </button>
        ))}
      </aside>
    )
  }

  return (
    <aside className="ps-panel">
      {sections.map((section, index) => {
        const expanded = openSections[section.id]

        return (
          <section className={`ps-section${expanded ? ' open' : ''}`} key={section.id}>
            <div className="ps-head">
              <button
                className="ps-head-main"
                aria-expanded={expanded}
                onClick={() => setOpenSections(prev => ({ ...prev, [section.id]: !expanded }))}
              >
                <span className="ps-icon">{icon(section)}</span>
                <h2>{section.title}</h2>
                <svg className="ps-fold" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
              {index === 0 && (
                <button className="ps-toggle" onClick={() => setOpen(false)} aria-label={t('setup.close')} title={t('setup.close')}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M15 6l-6 6 6 6" />
                  </svg>
                </button>
              )}
            </div>

            <div className="ps-body" hidden={!expanded}>
              {section.content}
            </div>
          </section>
        )
      })}
    </aside>
  )
}
