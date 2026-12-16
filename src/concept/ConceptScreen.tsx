// P2.0 prototype: «Concepto». First question of a concept: which needs the project has to cover.
// One card per Kategorie of the Vorlage, in the order the Vorlage lists them; a pressed card stays marked. «Continuar» sits in a bar at the bottom.
import { useMemo, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { ConceptElements } from './ConceptElements'
import { CONCEPT_CATEGORIES, conceptSelectionOf, pickedVorlage } from './conceptData'
import { StructurePanel } from './StructurePanel'
import { VorlageView } from '../anlagen/VorlageView'
import { applyVorlage, EMPTY_FLAT, type AnlState } from '../anlagen/model'
import type { Inspection } from '../anlagen/protection'
import type { Mesh } from '../anlagen/geometry/mesh'
import type { IfcFileHandle } from '../fileAccess'
import type { SpatialRow } from '../anlagen/spatialIfc'
import { UniFCLogo } from '../UniFCLogo'
import './ConceptScreen.css'

const CATEGORIES = CONCEPT_CATEGORIES.map(category => category.name)

// One line icon per Kategorie, by name; anything not listed (a Kategorie added to the Vorlage later) gets the generic one
const ICONS: Record<string, string> = {
  Abwasseranlagen: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11zM9 15h6',
  Wasseranlagen: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z',
  Gasanlagen: 'M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z',
  Wärmeversorgungsanlagen: 'M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z',
  Lüftungsanlagen: 'M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7a3 3 0 1 1-3 3',
  Klimaanlagen: 'M3 9c3-3 6 3 9 0s6 3 9 0M3 15c3-3 6 3 9 0s6 3 9 0',
  Kälteanlagen: 'M12 2v20M5 6l14 12M5 18L19 6',
  Druckluftanlagen: 'M4 18a8 8 0 1 1 16 0M12 18l4-6',
  'VE-Wasseranlagen': 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3',
  Löschwasseranlagen: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  'Küchen-, Wäscherei- und badetechnische Anlagen': 'M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 2-3 5-3 8h3v10',
  'Mess-, Steuer- und Regeltechnik': 'M4 6h16M4 12h16M4 18h16M8 4v4M15 10v4M10 16v4',
}
const GENERIC_ICON = 'M12 3l9 5v8l-9 5-9-5V8z'

// A concept opened from a file: it starts on the last screen, with that file's structure, shapes, protection and place to save to
export interface SavedConcept {
  initial: AnlState
  meshes?: ReadonlyMap<string, Mesh>
  name: string
  handle: IfcFileHandle | null
  skipped: number
  modified: number
  protection: Inspection
  // The project structure the file held
  spatial: SpatialRow[]
}

export function ConceptScreen({ onBack, onContinue, saved }: { onBack: () => void; onContinue?: (picked: string[]) => void; saved?: SavedConcept }) {
  const { t } = useLanguage()
  // What the saved concept held (when one was opened): the screens before the last one start from it
  const [fromFile, setFromFile] = useState(saved !== undefined)
  const [start] = useState(() => (saved ? conceptSelectionOf(saved.initial) : null))
  const [selected, setSelected] = useState<ReadonlySet<string>>(start?.selected ?? new Set())
  // Second screen: the Objekte of the Vorlage to import (keys); it opens with the whole of each chosen Kategorie marked
  const [step, setStep] = useState<'needs' | 'elements' | 'next'>(saved ? 'next' : 'needs')
  const [picked, setPicked] = useState<ReadonlySet<string>>(start?.picked ?? new Set())
  // The Untergruppen taken (keys): an Objekt can only be picked inside one of them
  const [groupsOn, setGroupsOn] = useState<ReadonlySet<string>>(start?.groupsOn ?? new Set())
  // The Kategorien already seen on the second screen: those keep what was set, a new one starts with everything taken
  const [seen, setSeen] = useState<ReadonlySet<string>>(start?.selected ?? new Set())
  const chosen = CONCEPT_CATEGORIES.filter(category => selected.has(category.name))
  // The last screen: the Vorlage of the Objekte picked, built each time it is reached (`visit` makes each a fresh view)
  const [visit, setVisit] = useState(0)
  // The project structure (Gelände > Gebäude > Ebene > Raum) lives here, so it stays when going back to the earlier screens
  const [spatial, setSpatial] = useState<SpatialRow[]>(saved?.spatial ?? [])
  const initial = useMemo(() => (step === 'next' ? (fromFile && saved ? saved.initial : applyVorlage({ id: 'konzept', name: 'Konzept', nodes: pickedVorlage(picked) }, undefined, EMPTY_FLAT)) : null), [step, picked, fromFile, saved])

  const goOn = () => {
    if (step === 'needs') {
      const fresh = chosen.filter(category => !seen.has(category.name))
      setPicked(current => new Set([...chosen.flatMap(category => category.keys.filter(key => current.has(key))), ...fresh.flatMap(category => category.keys)]))
      setGroupsOn(current => new Set([...chosen.flatMap(category => category.groups.filter(group => current.has(group.key)).map(group => group.key)), ...fresh.flatMap(category => category.groups.map(group => group.key))]))
      // Only the Kategorien still chosen count as seen: one dropped and chosen again starts with everything taken
      setSeen(new Set(chosen.map(category => category.name)))
      setStep('elements')
    } else {
      onContinue?.([...picked])
      // From here on the Vorlage is built from what is picked
      setFromFile(false)
      setVisit(count => count + 1)
      setStep('next')
    }
  }

  const toggle = (name: string) =>
    setSelected(current => {
      const next = new Set(current)
      if (!next.delete(name)) next.add(name)
      return next
    })

  // Last screen: Zurück, Speichern, the lock and the X (straight to the main menu, asking when there is something unsaved) are the Vorlage view's own
  if (step === 'next' && initial) {
    return (
      <VorlageView
        key={visit}
        initial={initial}
        initialMeshes={fromFile ? saved?.meshes : undefined}
        fileName={fromFile && saved ? saved.name : 'Konzept.ifc'}
        handle={fromFile && saved ? saved.handle : null}
        skipped={fromFile && saved ? saved.skipped : 0}
        modified={fromFile && saved ? saved.modified : null}
        protection={fromFile && saved ? saved.protection : { status: 'none' }}
        startUnsaved={!fromFile}
        spatial={spatial}
        aside={(readOnly, apply, headerSlot, units, categories, insert, placed, removeInstances) => <StructurePanel categories={categories} onInsert={insert} placed={placed} onRemoveInstances={removeInstances} rows={spatial} onChange={setSpatial} readOnly={readOnly} onApply={apply} headerSlot={headerSlot} units={units} conceptName={fromFile && saved ? saved.name : 'Konzept.ifc'} />}
        onClose={onBack} />
    )
  }

  return (
    <div className={`home-screen concept-screen${step === 'elements' ? ' is-fit' : ''}`}>
      <header className="home-header">
        <div className="logo-section">
          <div className="logo-group">
            <UniFCLogo size={48} />
            <div className="logo-text">
              <h1 className="logo">{t('appTitle')}</h1>
              <p className="tagline">{t('appSubtitle')}</p>
            </div>
          </div>
          <button className="home-back" data-testid="home-back" onClick={step === 'needs' ? onBack : () => setStep(step === 'next' ? 'elements' : 'needs')}>
            ← {t(step === 'needs' ? 'homeBack' : 'conceptBack')}
          </button>
        </div>
      </header>

      <main className="home-main concept-main">
        {step === 'elements' ? (
          <ConceptElements categories={chosen} picked={picked} onChange={setPicked} groupsOn={groupsOn} onGroupsChange={setGroupsOn} />
        ) : (
        <div className="concept-container">
          <h2 className="concept-title">{t('conceptHeading')}</h2>
          <p className="concept-hint">{t('conceptHint')}</p>
          <div className="concept-list" role="group" aria-label={t('conceptHeading')}>
            {CATEGORIES.map((name, index) => {
              const on = selected.has(name)
              return (
                <button key={name} type="button" className={`concept-option${on ? ' is-selected' : ''}`} aria-pressed={on} data-testid="concept-option" onClick={() => toggle(name)}>
                  <span className="concept-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d={ICONS[name] ?? GENERIC_ICON} />
                    </svg>
                  </span>
                  <span className="concept-text">
                    <span className="concept-number">{String(index + 1).padStart(2, '0')}</span>
                    <span className="concept-name">{name}</span>
                  </span>
                  <span className="concept-check" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
        )}
      </main>

      {step !== 'next' && (
      <div className="concept-bar">
        <div className="concept-bar-inner">
          <span className="concept-count" aria-live="polite">
            {step === 'needs' ? (
              <>
                <strong>{selected.size}</strong> / {CATEGORIES.length} · {t('conceptSelected').replace('{n}', String(selected.size))}
              </>
            ) : (
              <>
                <strong>{picked.size}</strong> · {t('conceptElementsCount').replace('{n}', String(picked.size))}
              </>
            )}
          </span>
          <button type="button" className="concept-continue" data-testid="concept-continue" disabled={step === 'needs' ? selected.size === 0 : picked.size === 0} onClick={goOn}>
            {t('conceptContinue')}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      </div>
      )}
    </div>
  )
}
