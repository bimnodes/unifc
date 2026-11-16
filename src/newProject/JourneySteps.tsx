// The screens of the journey, one per step. They only draw the state and dispatch events.

import { useEffect, useRef, useState, type Dispatch } from 'react'
import { EMPTY_ADDRESS, postalCityLine, stateCountryLine, streetLine, type AddressParts } from './address.ts'
import { SETUP_GROUPS } from '../projectSetup/fields.ts'
import type { JourneyEvent, JourneyState } from './journeyState.ts'
import type { LinkStatus } from './useMapsLink.ts'
import { MAX_ABOVE, MAX_BELOW } from './levels.ts'
import { ACCEPTED_FILES, kindOfFile, readLinkedFile } from './linkedFile.ts'
import { PlanDialog } from './underlay/PlanDialog'

interface StepProps {
  state: JourneyState
  dispatch: Dispatch<JourneyEvent>
  t: (key: string) => string
  // What became of the pasted Google Maps link (first screen)
  linkStatus?: LinkStatus
  // What the typed address leaves open, from the most likely place: shown grey in the empty boxes
  suggestion?: AddressParts | null
}

const PROJECT_TYPES = ['newBuild', 'refurbishment', 'extension', 'conversion']
const BUILDING_USES = ['residential', 'office', 'school', 'hospital', 'industrial', 'kindergarten', 'other']
const PHASES = ['lp1', 'lp2', 'lp3', 'lp4', 'lp5', 'lp6', 'lp7', 'lp8', 'lp9']
// The three people asked for at once; the rest of the participants group is behind "add another"
const MAIN_TEAM = ['client', 'generalPlanner', 'contractor']
const OTHER_TEAM = (SETUP_GROUPS.find(group => group.id === 'participants')?.fields ?? [])
  .filter(field => field.type === 'text' && !MAIN_TEAM.includes(field.id))
  .map(field => field.id)

// Moves focus to the question when a step opens, so keyboard and screen-reader users land on it.
// A step that has a box to type in gives the focus to that box instead (`skipFocus`).
function Heading({ id, children, skipFocus = false }: { id: string; children: string; skipFocus?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!skipFocus) ref.current?.focus()
  }, [id, skipFocus])

  return (
    <h1 ref={ref} tabIndex={-1} className="journey-title">
      {children}
    </h1>
  )
}

function Field({ label, value, onChange, testId, autoFocus, type = 'text', weight, placeholder, suggestion, onTakeSuggestion, right = false }: {
  label: string
  value: string
  onChange: (value: string) => void
  testId?: string
  autoFocus?: boolean
  type?: string
  // Share of the row's width when boxes sit side by side
  weight?: number
  placeholder?: string
  // Grey text in an empty box: tabbing out of the box takes it as if it had been typed
  suggestion?: string
  onTakeSuggestion?: (value: string) => void
  // Text and label against the right edge (numbers)
  right?: boolean
}) {
  const id = `journey-field-${testId ?? label}`

  return (
    <div className={`journey-field${right ? ' is-right' : ''}`} style={weight ? { flex: weight } : undefined}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        value={value}
        placeholder={suggestion ?? placeholder}
        data-testid={testId}
        autoFocus={autoFocus}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Tab' && suggestion && value.trim() === '') onTakeSuggestion?.(suggestion)
        }}
      />
    </div>
  )
}

// An on/off switch (grey off, green on) that lets a question take several answers
function MixedSwitch({ label, on, testId, onChange }: { label: string; on: boolean; testId: string; onChange: (value: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={`journey-switch${on ? ' is-on' : ''}`} data-testid={testId} onClick={() => onChange(!on)}>
      <span className="journey-switch-track" aria-hidden="true">
        <span className="journey-switch-thumb" />
      </span>
      <span className="journey-switch-label">{label}</span>
    </button>
  )
}

function Choice({ selected, title, description, onClick, testId }: {
  selected: boolean
  title: string
  description?: string
  onClick: () => void
  testId: string
}) {
  return (
    <button type="button" className={`journey-card journey-choice${selected ? ' is-selected' : ''}`} aria-pressed={selected} data-testid={testId} onClick={onClick}>
      <span className="journey-choice-title">{title}</span>
      {description && <span className="journey-choice-text">{description}</span>}
    </button>
  )
}

// A text box for a floor name: it keeps what is being typed, passes on only names that are not empty,
// and shows the name the state holds when the user leaves it
function NameInput({ value, label, disabled, onValid }: { value: string; label: string; disabled: boolean; onValid: (value: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null)

  return (
    <input
      type="text"
      className="journey-text"
      aria-label={label}
      disabled={disabled}
      value={typed ?? value}
      onChange={event => {
        setTyped(event.target.value)
        if (event.target.value.trim() !== '') onValid(event.target.value)
      }}
      onBlur={() => setTyped(null)}
    />
  )
}

// A number box for a floor's height above the ground floor, in millimetres (the state holds metres): it keeps what is being typed (even empty
// or half-written), passes on only numbers, and shows the value the state holds when the user leaves it
// (a height the floor cannot take, such as one above its neighbour, is dropped there)
function ElevationInput({ value, label, disabled, onValid }: { value: number; label: string; disabled: boolean; onValid: (value: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null)

  return (
    <input
      type="number"
      className="journey-number"
      step={100}
      aria-label={label}
      disabled={disabled}
      value={typed ?? String(Math.round(value * 1000))}
      onChange={event => {
        setTyped(event.target.value)
        const parsed = Number.parseFloat(event.target.value)
        if (Number.isFinite(parsed)) onValid(parsed / 1000)
      }}
      onBlur={() => setTyped(null)}
    />
  )
}

function Counter({ label, hint, value, max, lessLabel, moreLabel, disabled, onChange, testId }: {
  label: string
  hint: string
  value: number
  max: number
  lessLabel: string
  moreLabel: string
  disabled: boolean
  onChange: (value: number) => void
  testId: string
}) {
  return (
    <div className="journey-card journey-counter">
      <div>
        <div className="journey-counter-label">{label}</div>
        <div className="journey-counter-hint">{hint}</div>
      </div>
      <div className="journey-counter-controls">
        <button type="button" className="journey-round" aria-label={lessLabel} disabled={disabled || value <= 0} data-testid={`${testId}-less`} onClick={() => onChange(value - 1)}>
          −
        </button>
        <output className="journey-counter-value" aria-live="polite" data-testid={`${testId}-value`}>
          {value}
        </output>
        <button type="button" className="journey-round" aria-label={moreLabel} disabled={disabled || value >= max} data-testid={`${testId}-more`} onClick={() => onChange(value + 1)}>
          +
        </button>
      </div>
    </div>
  )
}

// The files screen: drop or choose files; an IFC is linked (and read for its floors), the rest are
// attached. Anything that cannot be read is reported and the screen goes on.
function FilesStep({ state, dispatch, t }: StepProps) {
  const [reading, setReading] = useState(0)
  const [dragging, setDragging] = useState(false)
  // The plan whose screen is open
  const [editing, setEditing] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // Drops are handled one after the other, and not at all once the screen has been left
  const queue = useRef<Promise<void>>(Promise.resolve())
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])

  const take = async (list: FileList | File[]) => {
    dispatch({ type: 'clearError' })

    for (const file of Array.from(list)) {
      if (!here.current) return
      const kind = kindOfFile(file.name)

      if (kind === 'other') {
        dispatch({ type: 'fileFailed', file, reason: 'unsupported' })
      } else if (kind === 'ifc') {
        setReading(count => count + 1)
        try {
          await readLinkedFile(file)
          if (here.current) dispatch({ type: 'linkIfc', file })
        } catch (error) {
          console.error('Could not read the IFC:', error)
          if (here.current) dispatch({ type: 'fileFailed', file, reason: 'unreadable' })
        } finally {
          setReading(count => count - 1)
        }
      } else if (kind === 'dwg') {
        dispatch({ type: 'addAttachment', file })
      } else {
        // PDF and DXF go behind a floor: the ground floor to begin with, the user can change it
        const floor = state.levels.find(level => level.elevation === 0) ?? state.levels[0]
        dispatch({ type: 'addPlan', file, levelName: floor?.name ?? '', page: kind === 'pdf' ? 1 : null })
        if (floor) setEditing(file.name)
      }
    }
  }

  const enqueue = (list: FileList | File[]) => {
    const files = Array.from(list)
    queue.current = queue.current.then(() => take(files))
  }

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault()
    setDragging(false)
    enqueue(event.dataTransfer.files)
  }

  return (
    <>
      <Heading id="files">{t('journey.files.title')}</Heading>
      <p className="journey-sub">{t('journey.files.hint')}</p>
      <div
        className={`journey-card journey-drop${dragging ? ' is-over' : ''}`}
        data-testid="journey-drop"
        onDragOver={event => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <span>{t('journey.files.drop')}</span>
        <button type="button" className="journey-link" data-testid="journey-choose-files" onClick={() => inputRef.current?.click()}>
          {t('journey.files.choose')}
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED_FILES}
          hidden
          data-testid="journey-file-input"
          onChange={event => {
            enqueue(event.target.files ?? [])
            event.target.value = ''
          }}
        />
      </div>

      {reading > 0 && (
        <p className="journey-sub" role="status">
          {t('journey.files.reading')}
        </p>
      )}

      {(state.linkedIfc || state.attachments.length > 0 || state.plans.length > 0) && (
        <div className="journey-card journey-file-list" data-testid="journey-file-list">
          {state.linkedIfc && (
            <div className="journey-file-row" data-testid="journey-linked">
              <span className="journey-tag">IFC</span>
              <span className="journey-file-name">{state.linkedIfc.name}</span>
              <span className="journey-file-role">{t('journey.files.linked')}</span>
              <button
                type="button"
                className="journey-link"
                aria-label={`${t('journey.files.remove')} ${state.linkedIfc.name}`}
                onClick={() => dispatch({ type: 'unlinkIfc' })}
              >
                {t('journey.files.remove')}
              </button>
            </div>
          )}
          {state.plans.map(plan => (
            <div className="journey-file-row" key={plan.file.name} data-testid="journey-plan">
              <span className="journey-tag">{kindOfFile(plan.file.name).toUpperCase()}</span>
              <span className="journey-file-name">{plan.file.name}</span>
              <span className="journey-file-role" data-testid="journey-plan-floor">
                {state.levels.some(level => level.name === plan.levelName)
                  ? `${t('journey.plan.tag')} ${t('journey.plan.on')} ${plan.levelName}`
                  : `${plan.levelName}: ${t('journey.plan.noFloor')}`}
              </span>
              <button type="button" className="journey-link" data-testid="journey-plan-edit" onClick={() => setEditing(plan.file.name)}>
                {t('journey.plan.configure')}
              </button>
              <button
                type="button"
                className="journey-link"
                aria-label={`${t('journey.files.remove')} ${plan.file.name}`}
                onClick={() => dispatch({ type: 'removePlan', name: plan.file.name })}
              >
                {t('journey.files.remove')}
              </button>
            </div>
          ))}
          {state.attachments.map(file => (
            <div className="journey-file-row" key={file.name} data-testid="journey-attachment">
              <span className="journey-tag">{kindOfFile(file.name).toUpperCase()}</span>
              <span className="journey-file-name">{file.name}</span>
              <span className="journey-file-role">{t('journey.files.attached')}</span>
              <button
                type="button"
                className="journey-link"
                aria-label={`${t('journey.files.remove')} ${file.name}`}
                onClick={() => dispatch({ type: 'removeAttachment', name: file.name })}
              >
                {t('journey.files.remove')}
              </button>
            </div>
          ))}
        </div>
      )}

      {editing && state.plans.some(plan => plan.file.name === editing) && (
        <PlanDialog
          plan={state.plans.find(plan => plan.file.name === editing)!}
          levels={state.levels}
          t={t}
          onChange={patch => dispatch({ type: 'updatePlan', name: editing, patch })}
          onClose={() => setEditing(null)}
        />
      )}

      <div className="journey-card journey-file-help">
        {(['ifc', 'pdf', 'dxf', 'dwg'] as const).map(kind => (
          <div className="journey-file-row" key={kind}>
            <span className="journey-tag">{kind.toUpperCase()}</span>
            <span>{t(`journey.files.${kind}`)}</span>
          </div>
        ))}
      </div>
    </>
  )
}

export function StepContent({ state, dispatch, t, linkStatus = 'idle', suggestion = null }: StepProps) {
  const step = state.steps[state.index]
  const [touched, setTouched] = useState(false)
  const [showMoreTeam, setShowMoreTeam] = useState(false)

  // Tabbing through a box that shows a grey suggestion takes it
  const take = (field: keyof AddressParts) => (value: string) =>
    dispatch({ type: 'fillEmptyAddress', address: { ...EMPTY_ADDRESS, [field]: value } })

  const toggle = (field: 'hoaiPhase', value: string) =>
    dispatch({ type: 'set', field, value: state[field] === value ? '' : value })

  switch (step) {
    case 'name':
      return (
        <div className="journey-name-block">
          <Heading id={step} skipFocus>
            {t('journey.name.title')}
          </Heading>
          <p className="journey-sub">{t('journey.name.hint')}</p>
          <Field
            label={t('journey.name.label')}
            testId="journey-name"
            autoFocus
            value={state.name}
            onChange={value => {
              setTouched(true)
              dispatch({ type: 'set', field: 'name', value })
            }}
          />
          {touched && state.name.trim() === '' && (
            <p className="journey-error" role="alert">
              {t('journey.name.required')}
            </p>
          )}
          <div className="journey-title-row">
            <h2 className="journey-title journey-title-second">{t('journey.place.title')}</h2>
            {suggestion && (
              <button type="button" className="journey-link journey-suggest" data-testid="journey-suggest" onClick={() => dispatch({ type: 'fillEmptyAddress', address: suggestion })}>
                {t('journey.place.useSuggestions')}
              </button>
            )}
          </div>
          <p className="journey-sub">{t('journey.place.hint')}</p>
          <div className="journey-row">
            <Field label={t('journey.place.street')} testId="journey-street" weight={3} suggestion={suggestion?.street || undefined} onTakeSuggestion={take('street')} value={state.street} onChange={value => dispatch({ type: 'set', field: 'street', value })} />
            <Field label={t('journey.place.houseNumber')} testId="journey-houseNumber" weight={1} suggestion={suggestion?.houseNumber || undefined} onTakeSuggestion={take('houseNumber')} right value={state.houseNumber} onChange={value => dispatch({ type: 'set', field: 'houseNumber', value })} />
          </div>
          <div className="journey-row">
            <Field label={t('journey.place.postalCode')} testId="journey-postalCode" weight={1} suggestion={suggestion?.postalCode || undefined} onTakeSuggestion={take('postalCode')} value={state.postalCode} onChange={value => dispatch({ type: 'set', field: 'postalCode', value })} />
            <Field label={t('journey.place.city')} testId="journey-city" weight={2} suggestion={suggestion?.city || undefined} onTakeSuggestion={take('city')} value={state.city} onChange={value => dispatch({ type: 'set', field: 'city', value })} />
          </div>
          <div className="journey-row">
            <Field label={t('journey.place.region')} testId="journey-region" suggestion={suggestion?.region || undefined} onTakeSuggestion={take('region')} value={state.region} onChange={value => dispatch({ type: 'set', field: 'region', value })} />
            <Field label={t('journey.place.country')} testId="journey-country" suggestion={suggestion?.country || undefined} onTakeSuggestion={take('country')} value={state.country} onChange={value => dispatch({ type: 'set', field: 'country', value })} />
          </div>
          <Field
            label={t('journey.place.mapsLink')}
            testId="journey-mapsLink"
            placeholder={t('journey.place.mapsLinkHint')}
            value={state.mapsLink}
            onChange={value => dispatch({ type: 'set', field: 'mapsLink', value })}
          />
          {linkStatus === 'resolving' && (
            <p className="journey-sub" role="status" data-testid="journey-maps-status">
              {t('journey.place.resolving')}
            </p>
          )}
          {(linkStatus === 'bad' || linkStatus === 'failed') && (
            <p className="journey-error" role="alert" data-testid="journey-maps-error">
              {t(linkStatus === 'failed' ? 'journey.place.shortLinkFailed' : 'journey.place.badLink')}
            </p>
          )}
        </div>
      )

    case 'files':
      return <FilesStep state={state} dispatch={dispatch} t={t} />

    case 'type':
      return (
        <>
          <Heading id={step}>{t('journey.type.title')}</Heading>
          <p className="journey-sub">{t('journey.type.hint')}</p>
          <MixedSwitch label={t('setup.option.buildingUse.mixed')} on={state.mixedType} testId="journey-type-mixed" onChange={value => dispatch({ type: 'setMixed', group: 'type', value })} />
          <div className="journey-grid journey-grid-2">
            {PROJECT_TYPES.map(type => (
              <Choice
                key={type}
                testId={`journey-type-${type}`}
                selected={state.projectTypes.includes(type)}
                title={t(`setup.option.projectType.${type}`)}
                description={t(`journey.type.${type}.desc`)}
                onClick={() => dispatch({ type: 'toggleChoice', group: 'type', value: type })}
              />
            ))}
          </div>
        </>
      )

    case 'use':
      return (
        <>
          <Heading id={step}>{t('journey.use.title')}</Heading>
          <p className="journey-sub">{t('journey.use.hint')}</p>
          <MixedSwitch label={t('setup.option.buildingUse.mixed')} on={state.mixedUse} testId="journey-use-mixed" onChange={value => dispatch({ type: 'setMixed', group: 'use', value })} />
          <div className="journey-grid journey-grid-3">
            {BUILDING_USES.map(use => (
              <Choice
                key={use}
                testId={`journey-use-${use}`}
                selected={state.buildingUses.includes(use)}
                title={t(`setup.option.buildingUse.${use}`)}
                onClick={() => dispatch({ type: 'toggleChoice', group: 'use', value: use })}
              />
            ))}
          </div>
        </>
      )

    case 'levels': {
      // The floors of a linked model are the model's: shown, not changed
      const locked = state.levelsFromIfc
      const anchored = state.levels.some(level => level.elevation === 0)

      return (
        <div className="journey-levels-body">
          <Heading id={step}>{t('journey.levels.title')}</Heading>
          <p className="journey-sub">{t('journey.levels.hint')}</p>
          {locked && <p className="journey-sub">{t('journey.levels.linked')}</p>}
          <div className="journey-counters">
            <Counter
              testId="journey-below"
              label={t('journey.levels.below')}
              hint={t('journey.levels.belowHint')}
              value={state.below}
              max={MAX_BELOW}
              lessLabel={t('journey.levels.belowLess')}
              moreLabel={t('journey.levels.belowMore')}
              disabled={locked || !anchored}
              onChange={below => dispatch({ type: 'setCounters', below, above: state.above })}
            />
            <Counter
              testId="journey-above"
              label={t('journey.levels.above')}
              hint={t('journey.levels.aboveHint')}
              value={state.above}
              max={MAX_ABOVE}
              lessLabel={t('journey.levels.aboveLess')}
              moreLabel={t('journey.levels.aboveMore')}
              disabled={locked || !anchored}
              onChange={above => dispatch({ type: 'setCounters', below: state.below, above })}
            />
          </div>
          <div className="journey-card journey-table-box">
            <table className="journey-table" data-testid="journey-levels-table">
              <thead>
                <tr>
                  <th scope="col">{t('journey.levels.colName')}</th>
                  <th scope="col" className="journey-num-col">
                    {t('journey.levels.colElevation')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.levels.map((level, index) => (
                  <tr key={index} data-testid="journey-level-row">
                    <td>
                      <NameInput
                        label={`${t('journey.levels.colName')} ${index + 1}`}
                        disabled={locked}
                        value={level.name}
                        onValid={name => dispatch({ type: 'editLevel', index, patch: { name } })}
                      />
                    </td>
                    <td className="journey-num-col">
                      <ElevationInput
                        value={level.elevation}
                        label={`${t('journey.levels.colElevation')} ${level.name}`}
                        // The ground floor is the anchor of every other height
                        disabled={locked || (anchored && level.elevation === 0)}
                        onValid={elevation => dispatch({ type: 'editElevation', index, elevation })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )
    }

    case 'team':
      return (
        <>
          <Heading id={step}>{t('journey.team.title')}</Heading>
          <p className="journey-sub">{t('journey.team.hint')}</p>
          {MAIN_TEAM.map(id => (
            <Field key={id} label={t(`setup.field.${id}`)} testId={`journey-team-${id}`} value={state.participants[id] ?? ''} onChange={value => dispatch({ type: 'setParticipant', id, value })} />
          ))}
          {showMoreTeam ? (
            <div className="journey-two journey-more-team" data-testid="journey-team-more">
              {OTHER_TEAM.map(id => (
                <Field key={id} label={t(`setup.field.${id}`)} testId={`journey-team-${id}`} value={state.participants[id] ?? ''} onChange={value => dispatch({ type: 'setParticipant', id, value })} />
              ))}
            </div>
          ) : (
            <button type="button" className="journey-add" data-testid="journey-team-add" onClick={() => setShowMoreTeam(true)}>
              + {t('journey.team.add')}
            </button>
          )}
        </>
      )

    case 'phase':
      return (
        <>
          <Heading id={step}>{t('journey.phase.title')}</Heading>
          <p className="journey-sub">{t('journey.phase.hint')}</p>
          <div className="journey-phases">
            {PHASES.map((phase, i) => {
              const selected = state.hoaiPhase === phase
              const reached = state.hoaiPhase !== '' && PHASES.indexOf(state.hoaiPhase) > i

              return (
                <button
                  key={phase}
                  type="button"
                  className={`journey-phase${selected ? ' is-selected' : ''}${reached ? ' is-reached' : ''}`}
                  aria-pressed={selected}
                  data-testid={`journey-phase-${phase}`}
                  onClick={() => toggle('hoaiPhase', phase)}
                >
                  <span className="journey-phase-dot">{i + 1}</span>
                  <span>{t(`setup.option.hoaiPhase.${phase}`)}</span>
                  {selected && <span className="journey-phase-here">{t('journey.phase.here')}</span>}
                </button>
              )
            })}
          </div>
        </>
      )

    case 'summary': {
      const rows: [string, string][] = [
        [t('setup.field.projectName'), state.name.trim()],
        [t('setup.field.projectType'), state.projectTypes.map(type => t(`setup.option.projectType.${type}`)).join(', ')],
        [t('setup.field.buildingUse'), state.buildingUses.map(use => t(`setup.option.buildingUse.${use}`)).join(', ')],
        [t('journey.summary.levels'), `${state.below} ${t('journey.summary.below')} + ${state.levels.find(level => level.elevation === 0)?.name ?? '–'} + ${state.above} ${t('journey.summary.above')}`],
        [t('journey.summary.place'), [streetLine(state), postalCityLine(state), stateCountryLine(state)].filter(part => part !== '').join(', ')],
        [t('setup.field.client'), state.participants.client ?? ''],
        [t('setup.field.hoaiPhase'), state.hoaiPhase ? t(`setup.option.hoaiPhase.${state.hoaiPhase}`) : ''],
        [t('journey.summary.files'), [state.linkedIfc?.name, ...state.plans.map(plan => plan.file.name), ...state.attachments.map(file => file.name)].filter(Boolean).join(', ')],
      ]

      return (
        <>
          <Heading id={step}>{t('journey.summary.title')}</Heading>
          <p className="journey-sub">{t('journey.summary.hint')}</p>
          <dl className="journey-card journey-summary" data-testid="journey-summary">
            {rows.map(([label, value]) => (
              <div className="journey-summary-row" key={label}>
                <dt>{label}</dt>
                <dd>{value.trim() === '' ? t('journey.summary.none') : value}</dd>
              </div>
            ))}
          </dl>
        </>
      )
    }

    default:
      return null
  }
}
