import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { ComingSoonView } from './ComingSoonView'
import { DocumentationView } from './DocumentationView'
import { ExportView } from './ExportView'
import type { VersionSource } from './versionSource'
import type { SetupValues } from './ifcSetup'
import { findObject, readObjects } from './ifcObjects'
import { EMPTY_OBJECTS_UI, ObjectsView, type ObjectsUi } from './ObjectsView'
import { PlansView } from './PlansView'
import { UnitsSettings } from './UnitsSettings'
import { ViewsSettings } from './ViewsSettings'
import type { ViewDefaults } from './viewSettings'
import type { ProjectUnits, UnitKind } from './units'
import { levelsOf, type PlanView } from './planSets'
import { readStructure, type StructureNode } from './ifcStructure'
import { readProjectFiles } from './projectFiles'
import { ProjectSetupFields } from './ProjectSetupFields'
import { StructureView } from './StructureView'
import { readStored, writeStored } from '../safeStorage'
import './ProjectSetupPanel.css'

type SectionId = 'setup' | 'structure' | 'docs' | 'objects' | 'plans' | 'presentations' | 'export' | 'connect' | 'settings'

interface PropertiesDockProps {
  ifcBytes: Uint8Array
  // What the editor hands over to save versions of the project in a folder (P1-04f-3); only handed on to the Export section
  versionSource?: VersionSource
  values: SetupValues
  onChange: (id: string, value: string) => void
  isNewProject: boolean
  // Ticked service lines of the HLSK catalog, and how to tick one (undefined: not editable)
  catalog: string[]
  onCatalogToggle?: (id: string) => void
  // Selects these express ids in the 3D view
  onSelectObjects: (ids: number[], label: string) => void
  // The user picked this element in the 3D view: show it in the Objects section (n tells repeats apart)
  reveal: { id: number; n: number } | null
  // False once the selection is gone: the tree stops marking a node
  hasSelection: boolean
  // The view of the Plans section on screen (null: the plain 3D view), and how to show another
  planView: string | null
  onPlanView: (view: PlanView) => void
  onConfigureView: (view: PlanView) => void
  // The node of the Structure section shown in the viewer (null: none), and how to show another
  // What the Structure section reads (the linked model's, when there is one), and the node of it shown in the viewer (null: none)
  structureBytes: Uint8Array
  structureView: string | null
  onStructureView: (node: StructureNode) => void
  // Adds a level / removes one with all that belongs to it (undefined: the structure is not editable)
  onAddLevel?: (name: string, elevation: number) => void
  onRemoveLevel?: (node: StructureNode) => void
  onRenameNode?: (node: StructureNode, name: string) => void
  lockedViews: ReadonlySet<string>
  // Project units, and how to change them (undefined: not editable)
  units: ProjectUnits
  onUnitChange?: (kind: UnitKind, id: string) => void
  onUnitsReset?: () => void
  // What each set of views starts with, and how to change it (undefined: not editable)
  viewDefaults: Record<string, ViewDefaults>
  // The gear of a cost group in Settings > Views (undefined: not editable)
  onConfigureDefaults?: (id: string) => void
}

interface Section {
  id: SectionId
  title: string
  // Stroke path(s) of the 24x24 icon
  icon: string[]
  // Every section has its own colour: [base, darker]. Pick one no other section uses.
  accent: [string, string]
  content: ReactNode
}

// One column next to the viewer: Project setup, and below it the Structure and Documentation
// windows, each its own section with its own button. Opening a section closes the one that was
// open; the whole column can shrink to an icon strip.
export function PropertiesDock({ ifcBytes, versionSource, values, onChange, isNewProject, catalog, onCatalogToggle, onSelectObjects, reveal, hasSelection, planView, onPlanView, onConfigureView, structureBytes, structureView, onStructureView, onAddLevel, onRemoveLevel, onRenameNode, lockedViews, units, onUnitChange, onUnitsReset, viewDefaults, onConfigureDefaults }: PropertiesDockProps) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(true)
  // Accordion: at most one section is open, whichever sections the dock has
  const [openSection, setOpenSection] = useState<SectionId | null>(null)
  const [panelWidth, setPanelWidth] = useState(() => {
    const saved = readStored('unifc-panel-width')
    return saved ? Math.max(360, Math.min(parseFloat(saved), window.innerWidth / 3)) : 360
  })
  const categories = useMemo(() => readObjects(ifcBytes), [ifcBytes])
  // Kept here, not in the Objects section, because the section is unmounted while another is open
  const [objectsUi, setObjectsUi] = useState<ObjectsUi>(EMPTY_OBJECTS_UI)
  const firstRender = useRef(true)
  const panelRef = useRef<HTMLElement>(null)

  // An element picked in the 3D view: open the Objects section on its type, branches unfolded
  useEffect(() => {
    if (!reveal) return

    const found = findObject(categories, reveal.id)
    if (!found) return

    // Only the branches that lead to the element stay open; every other list folds
    setObjectsUi(ui => ({ active: found.type, open: new Set(found.open), scroll: ui.scroll + 1 }))
    setOpenSection('objects')
    setOpen(true)
  }, [reveal, categories])

  useEffect(() => {
    if (!hasSelection) setObjectsUi(ui => (ui.active === null ? ui : { ...ui, active: null }))
  }, [hasSelection])

  // Save panel width to localStorage whenever it changes
  useEffect(() => {
    writeStored('unifc-panel-width', panelWidth.toString())
  }, [panelWidth])

  // The 3D viewer sizes itself on window resize: nudge it once the dock finishes animating
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }

    const timer = setTimeout(() => window.dispatchEvent(new Event('resize')), 260)
    return () => clearTimeout(timer)
  }, [open])

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()

    const startX = e.clientX
    const startWidth = panelWidth
    let rafId: number | null = null
    let lastWidth = startWidth

    if (panelRef.current) {
      panelRef.current.classList.add('resizing')
    }

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (rafId !== null) cancelAnimationFrame(rafId)

      rafId = requestAnimationFrame(() => {
        const deltaX = moveEvent.clientX - startX
        const newWidth = Math.max(360, Math.min(startWidth + deltaX, window.innerWidth / 3))
        if (Math.abs(newWidth - lastWidth) > 0.5) {
          setPanelWidth(newWidth)
          lastWidth = newWidth
        }
      })
    }

    const handleMouseUp = () => {
      if (rafId !== null) cancelAnimationFrame(rafId)
      if (panelRef.current) {
        panelRef.current.classList.remove('resizing')
      }
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      window.dispatchEvent(new Event('resize'))
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }

  const projectFiles = useMemo(() => readProjectFiles(ifcBytes), [ifcBytes])
  // Asks the Plans section to show its Views tab, with the set of the chosen view open
  const [plansFocus, setPlansFocus] = useState(0)
  const levels = useMemo(() => levelsOf(readStructure(ifcBytes)), [ifcBytes])

  // From a file listed in Objects: its floor plan in the coordination set, in the Plans section
  const openPlanOf = (levelName: string) => {
    const index = levels.findIndex(candidate => candidate.name === levelName)
    if (index < 0) return
    const level = levels[index]
    setPlansFocus(count => count + 1)
    setOpenSection('plans')
    setOpen(true)
    onPlanView({ id: `400|L${index}`, kind: 'plan', level })
  }

  const sections: Section[] = [
    {
      id: 'setup',
      title: t('setup.panelTitle'),
      icon: [
        'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0',
        'M16 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM10 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
      ],
      accent: ['#2563eb', '#1d4ed8'],
      content: <ProjectSetupFields values={values} onChange={onChange} isNewProject={isNewProject} />,
    },
    {
      id: 'structure',
      title: t('structure.title'),
      // Hierarchy: project on top, three levels below it
      icon: ['M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6z', 'M12 8v4M6 16v-2a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v2'],
      accent: ['#0d9488', '#0f766e'],
      content: <StructureView ifcBytes={structureBytes} catalog={catalog} onCatalogToggle={onCatalogToggle} active={structureView} onSelect={onStructureView} onAddLevel={onAddLevel} onRemoveLevel={onRemoveLevel} onRenameNode={onRenameNode} />,
    },
    {
      id: 'docs',
      title: t('docs.title'),
      icon: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5M9 13h6M9 17h6'],
      accent: ['#ea580c', '#c2410c'],
      content: <DocumentationView ifcBytes={ifcBytes} />,
    },
    {
      id: 'objects',
      title: t('objects.title'),
      icon: ['M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M12 12l8-4.5M12 12v9M12 12L4 7.5'],
      accent: ['#e11d48', '#be123c'],
      content: <ObjectsView categories={categories} ui={objectsUi} setUi={setObjectsUi} onSelect={onSelectObjects} files={projectFiles} onOpenPlan={openPlanOf} />,
    },
    {
      id: 'plans',
      title: t('plans.title'),
      icon: ['M3 4h18v16H3z', 'M3 9h18M9 4v16M13 14h4M13 17h4'],
      accent: ['#65a30d', '#4d7c0f'],
      content: <PlansView ifcBytes={ifcBytes} catalog={catalog} files={projectFiles} active={planView} focus={plansFocus} onSelect={onPlanView} onConfigure={onConfigureView} locked={lockedViews} />,
    },
    {
      id: 'presentations',
      title: t('presentations.title'),
      icon: ['M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9z', 'M13 3v6h6M9 12h6M9 15h6'],
      accent: ['#d97706', '#b45309'],
      content: <ComingSoonView descriptionKey="presentations.desc" />,
    },
    {
      id: 'export',
      title: t('export.title'),
      icon: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5M12 15V3'],
      accent: ['#06b6d4', '#0891b2'],
      content: <ExportView ifcBytes={ifcBytes} versionSource={versionSource} />,
    },
    {
      id: 'connect',
      title: t('connect.title'),
      icon: ['M12 3v6m0 0v6M3 9h6m0 0h6', 'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z'],
      accent: ['#14b8a6', '#0d9488'],
      content: <ComingSoonView descriptionKey="connect.desc" />,
    },
    {
      id: 'settings',
      title: t('settings.title'),
      icon: ['M12 3a9 9 0 0 1 0 18 9 9 0 0 1 0-18z', 'M12 8v.01M12 12v.01M12 16v.01'],
      accent: ['#8b5cf6', '#7c3aed'],
      content: (
        <>
          <UnitsSettings units={units} onChange={onUnitChange} onReset={onUnitsReset} />
          <ViewsSettings catalog={catalog} defaults={viewDefaults} onConfigure={onConfigureDefaults} />
        </>
      ),
    },
  ]

  // Re-points the theme colours, so everything inside the section (icon, focus rings, counters) follows
  const accentStyle = ({ accent: [base, dark] }: Section): CSSProperties =>
    ({
      '--primary': base,
      '--primary-hover': dark,
      '--primary-light': `color-mix(in srgb, ${base} 12%, transparent)`,
      '--ps-grad': `linear-gradient(135deg, ${base} 0%, ${dark} 100%)`,
    }) as CSSProperties

  // With a section selected only two headers show: the selected one, first, with its body filling
  // the column, and the next one at the very bottom. The last section has no next one, so the
  // previous one (folded) sits above it and its body runs down to the bottom of the screen.
  // With nothing selected every header shows.
  const selectedIndex = sections.findIndex(section => section.id === openSection)
  const visible =
    selectedIndex < 0
      ? sections
      : selectedIndex === sections.length - 1
        ? sections.slice(Math.max(0, selectedIndex - 1))
        : sections.slice(selectedIndex, selectedIndex + 2)

  const icon = (section: Section) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {section.icon.map(d => (
        <path key={d} d={d} />
      ))}
    </svg>
  )

  const panelStyle: CSSProperties | undefined = open ? { width: `${panelWidth}px` } : undefined

  return (
    <aside ref={panelRef} className={`ps-panel${open ? '' : ' collapsed'}`} style={panelStyle}>
      <div className="ps-stack">
        {open
          ? visible.map(section => {
              const expanded = openSection === section.id

              return (
                <section className={`ps-section${expanded ? ' open' : ''}`} key={section.id} style={accentStyle(section)}>
                  <button
                    className="ps-head"
                    aria-expanded={expanded}
                    onClick={() => setOpenSection(expanded ? null : section.id)}
                  >
                    <span className="ps-icon">{icon(section)}</span>
                    <h2>{section.title}</h2>
                    <svg className="ps-fold" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>

                  <div className="ps-body" hidden={!expanded}>
                    {section.content}
                  </div>
                </section>
              )
            })
          : // Icon strip: an icon opens the dock on that section
            sections.map(section => (
              <button
                key={section.id}
                className="ps-icon"
                style={accentStyle(section)}
                title={section.title}
                aria-label={section.title}
                onClick={() => {
                  setOpenSection(section.id)
                  setOpen(true)
                }}
              >
                {icon(section)}
              </button>
            ))}
      </div>

      {/* Bar along the whole edge: collapses the dock to the icon strip and back */}
      {open && (
        <button
          className="ps-edge"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-label={t('dock.close')}
          title={t('dock.close')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
      )}

      {/* Resize handle: thin vertical line on the right edge to drag and resize */}
      {open && <div className="ps-resize" onMouseDown={handleResizeStart} title="Drag to resize" />}
    </aside>
  )
}
