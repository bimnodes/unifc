// The new-project journey: one question per screen, a progress bar, and the building growing on the
// right while the user answers. All the rules live in journeyState; this file draws the state and
// sends events.

import { useEffect, useReducer, useRef } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { UniFCLogo } from '../UniFCLogo'
import type { SetupValues } from '../projectSetup/ifcSetup.ts'
import { answersToSetup } from './answersToSetup.ts'
import { BuildingPreview } from './BuildingPreview'
import { generateProjectIfc, type Reference } from './generateProjectIfc.ts'
import { initialState, reduce, type JourneyState, type PlanEntry } from './journeyState.ts'
import { StepContent } from './JourneySteps'
import './new-project-journey.css'

// What the journey hands over when the user starts building
export interface JourneyResult {
  ifcText: string
  setup: SetupValues
  // The linked IFC and the attached files, as the user gave them (null / empty when there are none)
  reference: File | null
  attachments: File[]
  plans: PlanEntry[]
}

export interface NewProjectJourneyProps {
  onFinish: (result: JourneyResult) => void
  onExit: () => void
}

function buildResult(state: JourneyState): JourneyResult {
  const references: Reference[] = [
    ...(state.linkedIfc ? [{ name: state.linkedIfc.name, kind: 'linked-model' as const }] : []),
    ...[...state.attachments, ...state.plans.map(plan => plan.file)].map(file => ({ name: file.name, kind: 'attachment' as const })),
  ]

  return {
    ifcText: generateProjectIfc({ name: state.name.trim(), language: state.language, levels: state.levels, references }),
    setup: answersToSetup(
      {
        name: state.name,
        projectType: state.projectType,
        buildingUse: state.buildingUse,
        street: state.street,
        postalCity: state.postalCity,
        stateCountry: state.stateCountry,
        cadastral: state.cadastral,
        participants: state.participants,
        hoaiPhase: state.hoaiPhase,
      },
      state.language
    ),
    // The files screen only ever puts real File objects in the state
    reference: state.linkedIfc as File | null,
    attachments: state.attachments as File[],
    plans: state.plans,
  }
}

const CAPTION: Record<string, (state: JourneyState) => string> = {
  name: () => 'journey.name.caption',
  type: state => (state.projectType === '' || state.projectType === 'newBuild' ? 'journey.type.captionNew' : 'journey.type.captionExisting'),
  use: () => 'journey.use.caption',
  levels: () => 'journey.levels.caption',
}

export function NewProjectJourney({ onFinish, onExit }: NewProjectJourneyProps) {
  const { language, t } = useLanguage()
  const [state, dispatch] = useReducer(reduce, language, initialState)
  const rootRef = useRef<HTMLDivElement>(null)

  const step = state.steps[state.index]
  const last = step === 'summary'

  useEffect(() => {
    if (state.done === 'exit') onExit()
    else if (state.done === 'finish') onFinish(buildResult(state))
    // The result is built once, from the state at the moment the journey ends
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.done])

  // Enter moves on from a text box; Escape asks to leave (or closes the question that is open)
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      dispatch(state.pending ? { type: 'dismiss' } : { type: 'requestExit' })
      return
    }

    const target = event.target as HTMLElement
    if (event.key === 'Enter' && target.tagName === 'INPUT' && !state.pending) {
      event.preventDefault()
      dispatch(last ? { type: 'finish' } : { type: 'next' })
    }
  }

  const nameMissing = step === 'name' && state.name.trim() === ''
  const caption = (CAPTION[step] ?? (() => 'journey.summary.caption'))(state)
  const showBuilding = step !== 'name'

  return (
    <div className="journey" ref={rootRef} onKeyDown={onKeyDown}>
      <header className="journey-header">
        <div className="journey-brand">
          <UniFCLogo size={32} />
          <span>UniFC</span>
        </div>
        <span className="journey-step-label" aria-live="polite">
          {t('journey.step')} {state.index + 1} {t('journey.of')} {state.steps.length}
        </span>
        <button className="journey-close" data-testid="journey-close" onClick={() => dispatch({ type: 'requestExit' })}>
          {t('journey.close')}
        </button>
      </header>

      <div
        className="journey-progress"
        role="progressbar"
        aria-label={t('journey.progress')}
        aria-valuemin={1}
        aria-valuemax={state.steps.length}
        aria-valuenow={state.index + 1}
      >
        {state.steps.map((id, i) => (
          <div key={id} className={`journey-segment${i <= state.index ? ' is-done' : ''}`} />
        ))}
      </div>

      <main className="journey-main">
        <section className="journey-left" data-step={step}>
          <StepContent state={state} dispatch={dispatch} t={t} />
        </section>

        <aside className="journey-preview">
          <BuildingPreview
            levels={state.levels}
            showBuilding={showBuilding}
            foundation={state.projectType === 'newBuild'}
            use={state.buildingUse}
            label={t(caption)}
          />
          <p className="journey-caption">{t(caption)}</p>
        </aside>
      </main>

      <footer className="journey-footer">
        {state.index > 0 ? (
          <button className="journey-link" data-testid="journey-back" onClick={() => dispatch({ type: 'back' })}>
            {t('journey.back')}
          </button>
        ) : (
          <span />
        )}
        <div className="journey-actions">
          {step !== 'name' && !last && (
            <button className="journey-link" data-testid="journey-skip" onClick={() => dispatch({ type: 'skip' })}>
              {t('journey.skip')}
            </button>
          )}
          {last ? (
            <button className="journey-primary" data-testid="journey-finish" onClick={() => dispatch({ type: 'finish' })}>
              {t('journey.finish')}
            </button>
          ) : (
            <button className="journey-primary" data-testid="journey-next" disabled={nameMissing} onClick={() => dispatch({ type: 'next' })}>
              {t('journey.next')}
            </button>
          )}
        </div>
      </footer>

      {state.pending?.kind === 'exit' && (
        <div className="journey-overlay">
          <div className="journey-dialog" role="dialog" aria-modal="true" aria-labelledby="journey-exit-title">
            <h2 id="journey-exit-title">{t('journey.exit.title')}</h2>
            <p>{t('journey.exit.body')}</p>
            <div className="journey-dialog-actions">
              <button className="journey-link" data-testid="journey-exit-leave" onClick={() => dispatch({ type: 'confirmExit' })}>
                {t('journey.exit.leave')}
              </button>
              <button className="journey-primary" data-testid="journey-exit-stay" autoFocus onClick={() => dispatch({ type: 'dismiss' })}>
                {t('journey.exit.stay')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
