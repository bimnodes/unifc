// The new-project journey: one question per screen, a progress bar, and the building growing on the
// right while the user answers. All the rules live in journeyState; this file draws the state and
// sends events.

import { useEffect, useMemo, useReducer, useRef } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { UniFCLogo } from '../UniFCLogo'
import type { SetupValues } from '../projectSetup/ifcSetup.ts'
import { answersToSetup } from './answersToSetup.ts'
import { BuildingPreview } from './BuildingPreview'
import { MapPreview } from './MapPreview'
import { mapTarget, postalCityLine, stateCountryLine, streetLine, userCountryTarget } from './address.ts'
import type { Level } from './levels.ts'
import { generateProjectIfc, type Reference, type TeamMember } from './generateProjectIfc.ts'
import { EMPTY_CONTACT, TEAM_ROLES, includedLevels, initialState, reduce, type JourneyEvent, type JourneyState, type PlanEntry, type TeamRole } from './journeyState.ts'
import { StepContent } from './JourneySteps'
import { levelsOfLinked } from './linkedFile.ts'
import { useAddressSuggestion } from './useAddressSuggestion.ts'
import { useMapsLink } from './useMapsLink.ts'
import type { ResolvedPlan } from './underlay/planMesh.ts'
import './new-project-journey.css'

// What the journey hands over when the user starts building
export interface JourneyResult {
  ifcText: string
  setup: SetupValues
  // The linked IFC and the attached files, as the user gave them (null / empty when there are none)
  reference: File | null
  attachments: File[]
  // Only the plans whose floor still exists; the others stay attached as documents
  plans: ResolvedPlan[]
}

export interface NewProjectJourneyProps {
  onFinish: (result: JourneyResult) => void
  onExit: () => void
}

// The plans put on a floor that exists, with that floor's elevation
function resolvePlans(plans: PlanEntry[], levels: Level[]): ResolvedPlan[] {
  return plans.flatMap(plan => {
    const floor = levels.find(level => level.name === plan.levelName)
    return floor ? [{ identification: plan.id, ...(plan.sha256 ? { sha256: plan.sha256 } : {}), file: plan.file as File, page: plan.page, scale: plan.scale, offset: plan.offset, elevation: floor.elevation }] : []
  })
}

// Where each role's name is written in the Project setup panel
const SETUP_FIELD_OF_ROLE: Partial<Record<TeamRole, string>> = { client: 'client', architect: 'plannerArchitecture', structural: 'plannerStructure', electrical: 'plannerMEP' }

function buildResult(state: JourneyState, t: (key: string) => string): JourneyResult {
  // Every file of a floor is tied to that floor in the IFC; the linked model hangs on the project
  const references: Reference[] = [
    ...(state.linkedIfc ? [{ name: state.linkedIfc.name, kind: 'linked-model' as const }] : []),
    // The Identification made when the plan was attached is written as it is, with the hash of its bytes when one was taken (D-C1)
    ...state.plans.map(plan => ({ name: plan.file.name, kind: 'attachment' as const, levelName: plan.levelName, plan: { page: plan.page, scale: plan.scale, offset: plan.offset, identification: plan.id, ...(plan.sha256 ? { sha256: plan.sha256 } : {}) } })),
    ...state.attachments.map(item => ({ name: item.file.name, kind: 'attachment' as const, levelName: item.levelName })),
  ]
  const team: TeamMember[] = TEAM_ROLES.flatMap(role => {
    const contact = state.team[role]
    return contact ? [{ ...contact, role, roleLabel: t(`journey.team.${role}`) }] : []
  })

  const client = { ...EMPTY_CONTACT, ...state.team.client }
  const participants: Record<string, string> = {}
  for (const [role, field] of Object.entries(SETUP_FIELD_OF_ROLE)) participants[field!] = state.team[role as TeamRole]?.name ?? ''
  participants.clientAddress = [streetLine(client), postalCityLine(client), stateCountryLine(client)].filter(line => line !== '').join(', ')

  return {
    ifcText: generateProjectIfc({ name: state.name.trim(), language: state.language, levels: includedLevels(state), references, team, catalog: state.catalog }),
    setup: answersToSetup(
      {
        name: state.name,
        projectType: state.projectTypes.join(', '),
        buildingUse: state.buildingUses.join(', '),
        street: streetLine(state),
        postalCity: postalCityLine(state),
        stateCountry: stateCountryLine(state),
        participants,
        hoaiPhase: state.hoaiPhase,
      },
      state.language
    ),
    // The files screen only ever puts real File objects in the state
    reference: state.linkedIfc as File | null,
    attachments: [...state.plans.map(plan => plan.file), ...state.attachments.map(item => item.file)] as File[],
    plans: resolvePlans(state.plans, includedLevels(state)),
  }
}

const CAPTION: Record<string, (state: JourneyState) => string> = {
  name: () => 'journey.name.caption',
  type: state => (state.projectTypes.length === 0 || state.projectTypes.includes('newBuild') ? 'journey.type.captionNew' : 'journey.type.captionExisting'),
  use: () => 'journey.use.caption',
  levels: () => 'journey.levels.caption',
  catalog: () => 'journey.catalog.caption',
}

export function NewProjectJourney({ onFinish, onExit }: NewProjectJourneyProps) {
  const { language, t } = useLanguage()
  const [state, dispatch] = useReducer(reduce, language, (lang: typeof language) => initialState(lang, true))
  const rootRef = useRef<HTMLDivElement>(null)

  const step = state.steps[state.index]
  const last = step === 'summary'

  // The journey ends once, with the state of the moment — but not before every attached plan has finished taking its hash (a few moments at most: the attempt always ends), so the IFC
  // declares the hash of every plan that has one instead of leaving it out for a click that came too fast
  const finished = useRef(false)
  const hashing = state.plans.some(plan => !plan.hashed)
  useEffect(() => {
    if (state.done === 'exit') onExit()
    else if (state.done === 'finish' && !hashing && !finished.current) {
      finished.current = true
      onFinish(buildResult(state, t))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.done, hashing])

  // The floors of a model just linked become the list of floors (asking first if the user edited theirs)
  useEffect(() => {
    if (!state.linkedIfc) return
    const levels = levelsOfLinked(state.linkedIfc)
    if (levels !== undefined) dispatch({ type: 'adoptLevels', levels })
  }, [state.linkedIfc])

  const pending = state.pending !== null
  const mapsLink = useMapsLink(state, dispatch, step === 'name')
  const suggestion = useAddressSuggestion(state, step === 'name' && !pending)
  // Where the map starts: the user's country
  const home = useMemo(() => userCountryTarget(navigator.languages ?? [navigator.language], language), [language])
  const shownLevels = useMemo(() => includedLevels(state), [state.levels, state.levelsFromIfc, state.skippedLevels])
  const previewPlans = useMemo(() => resolvePlans(state.plans, shownLevels), [state.plans, shownLevels])

  // The question that is open, if any: what it says and what each button does
  const dialog = (() => {
    switch (state.pending?.kind) {
      case 'exit':
        return { title: t('journey.exit.title'), body: t('journey.exit.body'), detail: '', confirm: { type: 'confirmExit' } as JourneyEvent, confirmLabel: t('journey.exit.leave'), stayLabel: t('journey.exit.stay') }
      case 'replace-levels':
        return { title: t('journey.levels.replaceTitle'), body: t('journey.levels.replaceBody'), detail: '', confirm: { type: 'confirmReplaceLevels' } as JourneyEvent, confirmLabel: t('journey.levels.replaceConfirm'), stayLabel: t('journey.levels.replaceCancel') }
      case 'fill-address': {
        const { address } = state.pending
        const lines = [streetLine(address), postalCityLine(address), stateCountryLine(address)].filter(line => line !== '')
        // Here yes is the main answer: the button for it is the highlighted one
        return { yes: true, title: t('journey.place.offerTitle'), body: t('journey.place.offerBody'), detail: lines.join(', '), confirm: { type: 'confirmFillAddress' } as JourneyEvent, confirmLabel: t('journey.place.offerConfirm'), stayLabel: t('journey.place.offerCancel') }
      }
      default:
        return null
    }
  })()

  // The control that had the focus before a question opened gets it back when it closes. It is noted
  // before the screen behind is made inert, because that makes the browser drop the focus.
  const closeRef = useRef<HTMLButtonElement>(null)
  const returnFocusTo = useRef<HTMLElement | null>(null)
  const askToLeave = () => {
    returnFocusTo.current = document.activeElement as HTMLElement | null
    dispatch({ type: 'requestExit' })
  }

  // Where the focus was last, outside any question: a question that opens by itself (a file was read)
  // does not note it, and the screen behind goes inert at once
  const lastFocus = useRef<HTMLElement | null>(null)
  const wasPending = useRef(false)

  useEffect(() => {
    const closed = wasPending.current && !pending
    wasPending.current = pending
    if (!closed) return

    const from = returnFocusTo.current ?? lastFocus.current
    const target = from && from.isConnected && from !== document.body ? from : closeRef.current
    target?.focus()
    returnFocusTo.current = null
  }, [pending])

  // Escape asks to leave (or closes the question that is open), wherever the focus is
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()

      if (pending) {
        dispatch({ type: 'dismiss' })
      } else {
        returnFocusTo.current = document.activeElement as HTMLElement | null
        dispatch({ type: 'requestExit' })
      }
    }

    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [pending])

  // Enter moves on from a text box, but not from the floors table, where it only confirms the edit
  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (event.key === 'Enter' && target.tagName === 'INPUT' && !pending && !target.closest('.journey-table')) {
      event.preventDefault()
      dispatch(last ? { type: 'finish' } : { type: 'next' })
    }
  }

  // Tab stays inside the question while it is open
  const onDialogKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'Tab') return
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button'))
    const first = buttons[0]
    const lastButton = buttons[buttons.length - 1]

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      lastButton.focus()
    } else if (!event.shiftKey && document.activeElement === lastButton) {
      event.preventDefault()
      first.focus()
    }
  }

  const showBuilding = step !== 'name'
  const target = useMemo(() => mapTarget(mapsLink.link, state, state.mapSource, home), [mapsLink.link, state, home])
  const nameMissing = step === 'name' && state.name.trim() === ''
  const linkedShown = showBuilding && state.linkedIfc !== null
  const caption = linkedShown ? 'journey.caption.linked' : (CAPTION[step] ?? (() => 'journey.summary.caption'))(state)

  return (
    <div
      className="journey"
      ref={rootRef}
      onKeyDown={onKeyDown}
      onFocus={event => {
        if (!(event.target as HTMLElement).closest('[role=dialog]')) lastFocus.current = event.target as HTMLElement
      }}
    >
      <header className="journey-header" inert={pending}>
        <div className="journey-brand">
          <UniFCLogo size={32} />
          <span>UniFC</span>
        </div>
        <span className="journey-step-label" aria-live="polite">
          {t('journey.step')} {state.index + 1} {t('journey.of')} {state.steps.length}
        </span>
        <button className="journey-close" data-testid="journey-close" ref={closeRef} onClick={askToLeave}>
          {t('journey.close')}
        </button>
      </header>

      <div
        className="journey-progress"
        inert={pending}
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

      <main className="journey-main" inert={pending}>
        <section className="journey-left" data-step={step}>
          <StepContent state={state} dispatch={dispatch} t={t} linkStatus={mapsLink.status} suggestion={suggestion} />
          {state.errorKey && (step === 'files' || step === 'levels') && (
            <p className="journey-error" role="alert" data-testid="journey-file-error">
              {t(state.errorKey)}
            </p>
          )}
          {state.notice && (step === 'files' || step === 'levels') && (
            <p className="journey-notice" role="status" data-testid="journey-notice">
              {t(`journey.notice.${state.notice}`)}
            </p>
          )}
        </section>

        <aside className="journey-preview">
          {step === 'name' ? (
            <MapPreview target={target} title={t('journey.name.caption')} />
          ) : (
            <BuildingPreview
              levels={shownLevels}
              showBuilding={showBuilding}
              foundation={state.projectTypes.includes('newBuild')}
              use={state.buildingUses.join(', ')}
              label={t(caption)}
              linkedFile={state.linkedIfc as File | null}
              loadingText={t('journey.preview.loading')}
              failedText={t('journey.preview.failed')}
              plans={previewPlans}
            />
          )}
          <p className="journey-caption">{t(caption)}</p>
        </aside>
      </main>

      <footer className="journey-footer" inert={pending}>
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

      {dialog && (
        <div className="journey-overlay">
          <div className="journey-dialog" role="dialog" aria-modal="true" aria-labelledby="journey-dialog-title" onKeyDown={onDialogKeyDown}>
            <h2 id="journey-dialog-title">{dialog.title}</h2>
            <p>{dialog.body}</p>
            {dialog.detail && <p className={`journey-dialog-detail${'yes' in dialog ? ' is-text' : ''}`}>{dialog.detail}</p>}
            <div className="journey-dialog-actions">
              <button className={'yes' in dialog ? 'journey-primary' : 'journey-link'} data-testid="journey-dialog-confirm" autoFocus={'yes' in dialog} style={'yes' in dialog ? { order: 2 } : undefined} onClick={() => dispatch(dialog.confirm)}>
                {dialog.confirmLabel}
              </button>
              <button className={'yes' in dialog ? 'journey-link' : 'journey-primary'} data-testid="journey-dialog-stay" autoFocus={!('yes' in dialog)} onClick={() => dispatch({ type: 'dismiss' })}>
                {dialog.stayLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
