// The screens of the journey, one per step. They only draw the state and dispatch events.

import { useEffect, useRef, useState, type Dispatch } from 'react'
import { EMPTY_ADDRESS, postalCityLine, stateCountryLine, streetLine, type AddressParts } from './address.ts'
import { CatalogTree } from '../projectSetup/CatalogTree'
import { AnlagenTree } from '../anlagen/AnlagenTree'

// Prototype P2.0: the flag is read here, as a build-time constant, so a production build drops every use of it (and with it the prototype)
const FLAG_ON = import.meta.env.VITE_UNIFC_P2_ANLAGEN === '1'
import { anlTexts } from '../anlagen/texts'
import { EMPTY_CONTACT, includedLevels, type ContactField, type JourneyEvent, type JourneyState, type TeamRole } from './journeyState.ts'
import type { LinkStatus } from './useMapsLink.ts'
import { MAX_ABOVE, MAX_BELOW } from './levels.ts'
import { ACCEPTED_FILES, kindOfFile, readLinkedFile } from './linkedFile.ts'
import { canUsePickers, pickFiles, pickIfcFile, type IfcFileHandle } from '../fileAccess.ts'
import { newGuid } from '../ifcGuid.ts'
import { fingerprintPlan, noteHandle } from './underlay/planStore.ts'
import { suggestPlanScale } from './underlay/planRender.ts'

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
const PHASES = ['lp0', 'lp1', 'lp2', 'lp3', 'lp4', 'lp5', 'lp6', 'lp7', 'lp8', 'lp9']
// The people asked for: three groups; the planners are split by discipline
const PLAN_TYPES = [{ description: 'PDF, DXF, DWG', accept: { 'application/octet-stream': ['.pdf', '.dxf', '.dwg'] } }]
const PLANNERS: TeamRole[] = ['structural', 'electrical', 'lab']

// Moves focus to the question when a step opens, so keyboard and screen-reader users land on it.
// A step that has a box to type in gives the focus to that box instead (`skipFocus`).
// The floors line of the summary, counting only the floors that go into the project
function summaryLevels(state: JourneyState, t: (key: string) => string): string {
  const levels = includedLevels(state)
  const below = levels.filter(level => level.elevation < 0).length
  const above = levels.filter(level => level.elevation > 0).length
  return `${below} ${t('journey.summary.below')} + ${levels.find(level => level.elevation === 0)?.name ?? '–'} + ${above} ${t('journey.summary.above')}`
}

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

function Field({ label, value, onChange, testId, autoFocus, type = 'text', weight, placeholder, suggestion, onTakeSuggestion, right = false, large = false }: {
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
  // A bigger box: the main answer of a form
  large?: boolean
}) {
  const id = `journey-field-${testId ?? label}`

  return (
    <div className={`journey-field${right ? ' is-right' : ''}${large ? ' is-large' : ''}`} style={weight ? { flex: weight } : undefined}>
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

type DropItem = DataTransferItem & { getAsFileSystemHandle?: () => Promise<{ kind: string } | null> }

// The files screen asks one thing: is there an architectural IFC? It is linked (and read for its floors).
// Anything else, or a file that cannot be read, is reported and the screen goes on.
function FilesStep({ state, dispatch, t }: StepProps) {
  const [reading, setReading] = useState(0)
  const [dragging, setDragging] = useState(false)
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

      if (kindOfFile(file.name) !== 'ifc') {
        dispatch({ type: 'fileFailed', file, reason: 'unsupported' })
        continue
      }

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
    }
  }

  const enqueue = (list: FileList | File[]) => {
    const files = Array.from(list)
    queue.current = queue.current.then(() => take(files))
  }

  // With the browser's own dialog (or a drop) the file comes with a handle, so the project can find it again
  // where it lies when it is reopened; without handles, a plain file box
  const choose = async () => {
    if (!canUsePickers()) {
      inputRef.current?.click()
      return
    }

    const picked = await pickIfcFile()
    if (picked) {
      noteHandle(picked.file, picked.handle)
      enqueue([picked.file])
    }
  }

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault()
    setDragging(false)
    // The handles must be asked for during the event itself, the list of items is empty afterwards
    const items = Array.from(event.dataTransfer.items ?? []) as DropItem[]
    const asking = items.map(item => (item.kind === 'file' && item.getAsFileSystemHandle ? item.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null)))
    const files = Array.from(event.dataTransfer.files)

    void Promise.all(asking).then(handles => {
      files.forEach((file, index) => {
        const handle = handles[index]
        if (handle && handle.kind === 'file' && 'getFile' in handle) noteHandle(file, handle as unknown as IfcFileHandle)
      })
      enqueue(files)
    })
  }

  return (
    <>
      <Heading id="files">{t('journey.files.title')}</Heading>
      <p className="journey-sub">{t('journey.files.hint')}</p>
      <div
        className={`journey-card journey-drop${dragging ? ' is-over' : ''}${state.linkedIfc ? ' is-linked' : ''}`}
        data-testid="journey-drop"
        onDragOver={event => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <span className="journey-drop-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {state.linkedIfc ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" />}
          </svg>
        </span>
        <span className="journey-drop-text">
          {state.linkedIfc ? (
            <>
              <span className="journey-file-name" data-testid="journey-linked" title={state.linkedIfc.name}>
                {state.linkedIfc.name}
              </span>
              <span className="journey-file-role">{t('journey.files.linked')}</span>
            </>
          ) : (
            <span>{t('journey.files.drop')}</span>
          )}
        </span>
        <button type="button" className="journey-drop-button" data-testid="journey-choose-files" onClick={() => void choose()}>
          {state.linkedIfc ? t('journey.files.chooseOther') : t('journey.files.choose')}
        </button>
        {state.linkedIfc && (
          <button
            type="button"
            className="journey-drop-remove"
            data-testid="journey-unlink"
            title={t('journey.files.remove')}
            aria-label={`${t('journey.files.remove')} ${state.linkedIfc.name}`}
            onClick={() => dispatch({ type: 'unlinkIfc' })}
          >
            ×
          </button>
        )}
        <input
          ref={inputRef}
          type="file"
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

      <div className="journey-card journey-file-help">
        <div className="journey-file-row">
          <span className="journey-tag">IFC</span>
          <span>{t('journey.files.ifc')}</span>
        </div>
      </div>
    </>
  )
}

// The file of one floor in the floors table: one at most, whatever its type. Empty, a button to add it; with a
// file, its name on one line (cut with "..." when it does not fit, the whole name shows when the mouse rests
// on it) and one button to take it away. A PDF, DXF or DWG is also drawn behind the floor, and its scale and
// position are set later, in the viewer.
function LevelFiles({ state, dispatch, t, levelName }: StepProps & { levelName: string }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const plan = state.plans.find(item => item.levelName === levelName)
  const attached = state.attachments.find(item => item.levelName === levelName)
  const current = (plan?.file ?? attached?.file) as File | undefined

  const take = (files: { file: File; handle?: IfcFileHandle }[]) => {
    dispatch({ type: 'clearError' })

    // One file per floor: if several come, the first one is used
    const first = files[0]
    if (!first) return

    const { file, handle } = first
    const kind = kindOfFile(file.name)
    if (kind !== 'dwg' && kind !== 'pdf' && kind !== 'dxf') {
      dispatch({ type: 'fileFailed', file, reason: 'unsupportedLevel' })
      return
    }

    // Where the file came from is kept, so the project can find it again when it is reopened
    if (handle) noteHandle(file, handle)
    // D-C1: the plan gets its permanent Identification NOW and keeps it; every later change finds the plan by it, never by the file name
    const id = newGuid()
    dispatch({ type: 'addPlan', id, file, levelName, page: kind === 'pdf' ? 1 : null })
    // The hash of the exact bytes attached (the size is checked before reading: a file over the persistence budget gets none and is used for the session only). The attempt always ends.
    void fingerprintPlan(file).then(
      sha256 => dispatch({ type: 'planFingerprint', id, sha256 }),
      () => dispatch({ type: 'planFingerprint', id, sha256: null })
    )
    // A DXF or DWG starts at the size its own unit gives (a drawing in millimetres would otherwise be a thousand times too big)
    if (kind !== 'pdf') void suggestPlanScale(file).then(scale => scale && dispatch({ type: 'suggestPlanScale', id, scale }))
  }

  // With the browser's own file dialog the file comes with a handle; without it, a plain file box
  const choose = async () => {
    if (!canUsePickers()) {
      inputRef.current?.click()
      return
    }

    const picked = await pickFiles(PLAN_TYPES, false)
    if (picked) take(picked)
  }

  const remove = () => {
    if (plan) dispatch({ type: 'removePlan', id: plan.id })
    if (attached) dispatch({ type: 'removeAttachment', name: attached.file.name })
  }

  return (
    <div className="journey-level-files" data-testid="journey-level-files">
      {current ? (
        <span className="journey-chip" data-testid={plan ? 'journey-plan' : 'journey-attachment'} title={current.name}>
          <span className="journey-chip-name">{current.name}</span>
          <button type="button" className="journey-chip-remove" data-testid="journey-level-remove-file" title={t('journey.files.remove')} aria-label={`${t('journey.files.remove')} ${current.name}`} onClick={remove}>
            ×
          </button>
        </span>
      ) : (
        <button type="button" className="journey-link journey-level-add" data-testid="journey-level-add-file" aria-label={`${t('journey.levels.fileFor')} ${levelName}`} onClick={() => void choose()}>
          {t('journey.levels.addFile')}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.dxf,.dwg"
        hidden
        data-testid="journey-level-file-input"
        onChange={event => {
          take(Array.from(event.target.files ?? []).map(file => ({ file })))
          event.target.value = ''
        }}
      />
    </div>
  )
}

// One person of the project: name, department, address and contact details, one block under the other
function ContactForm({ role, state, dispatch, t }: StepProps & { role: TeamRole }) {
  const contact = { ...EMPTY_CONTACT, ...state.team[role] }
  const field = (name: ContactField, label: string, extra: { weight?: number; right?: boolean; large?: boolean; type?: string } = {}) => (
    <Field
      key={name}
      label={label}
      testId={`journey-team-${role}-${name}`}
      type={extra.type ?? 'text'}
      weight={extra.weight}
      right={extra.right}
      large={extra.large}
      value={contact[name]}
      onChange={value => dispatch({ type: 'setContact', role, field: name, value })}
    />
  )

  return (
    <div className="journey-contact" data-testid={`journey-contact-${role}`}>
      {field('name', t('journey.team.name'), { large: true })}
      {field('department', t('journey.team.department'))}
      <div className="journey-row">
        {field('street', t('journey.place.street'), { weight: 3 })}
        {field('houseNumber', t('journey.place.houseNumber'), { weight: 1, right: true })}
      </div>
      <div className="journey-row">
        {field('postalCode', t('journey.place.postalCode'), { weight: 1 })}
        {field('city', t('journey.place.city'), { weight: 2 })}
      </div>
      <div className="journey-row">
        {field('region', t('journey.place.region'))}
        {field('country', t('journey.place.country'))}
      </div>
      <div className="journey-row">
        {field('phone', t('journey.team.phone'), { type: 'tel' })}
        {field('email', t('journey.team.email'), { type: 'email' })}
        {field('web', t('journey.team.web'), { type: 'url' })}
      </div>
    </div>
  )
}

export function StepContent({ state, dispatch, t, linkStatus = 'idle', suggestion = null }: StepProps) {
  const step = state.steps[state.index]
  const [touched, setTouched] = useState(false)
  // The team group that is open (one at a time), and the planner disciplines that are switched on
  const [openRole, setOpenRole] = useState<'client' | 'architect' | 'planner' | 'more'>('client')
  const [planners, setPlanners] = useState<TeamRole[]>(() => PLANNERS.filter(role => Object.values(state.team[role] ?? {}).some(value => value !== '')))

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
      // The counters show the floors that go into the project
      const used = includedLevels(state)
      const belowCount = used.filter(level => level.elevation < 0).length
      const aboveCount = used.filter(level => level.elevation > 0).length

      return (
        <div className="journey-levels-body">
          <Heading id={step}>{t('journey.levels.title')}</Heading>
          <p className="journey-sub">{t('journey.levels.hint')}</p>
          {!locked && <p className="journey-sub">{t('journey.levels.filesHint')}</p>}
          {locked && <p className="journey-sub">{t('journey.levels.linked')}</p>}
          <div className="journey-counters">
            <Counter
              testId="journey-below"
              label={t('journey.levels.below')}
              hint={t('journey.levels.belowHint')}
              value={belowCount}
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
              value={aboveCount}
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
                  {locked && (
                    <th scope="col" className="journey-check-col">
                      <span className="journey-sr-only">{t('journey.levels.colInclude')}</span>
                    </th>
                  )}
                  <th scope="col">{t('journey.levels.colName')}</th>
                  <th scope="col" className="journey-num-col">
                    {t('journey.levels.colElevation')}
                  </th>
                  {!locked && <th scope="col">{t('journey.levels.colFiles')}</th>}
                </tr>
              </thead>
              <tbody>
                {state.levels.map((level, index) => (
                  <tr key={index} data-testid="journey-level-row" className={locked && state.skippedLevels.includes(index) ? 'is-skipped' : undefined}>
                    {locked && (
                      <td className="journey-check-col">
                        <input
                          type="checkbox"
                          className="journey-level-check"
                          data-testid="journey-level-include"
                          checked={!state.skippedLevels.includes(index)}
                          aria-label={`${t('journey.levels.include')} ${level.name}`}
                          onChange={() => dispatch({ type: 'toggleLevel', index })}
                        />
                      </td>
                    )}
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
                    {!locked && (
                      <td className="journey-files-cell">
                        <LevelFiles state={state} dispatch={dispatch} t={t} levelName={level.name} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )
    }

    case 'team': {
      // Client, architect and planner are always there; the specialist planners are an optional panel
      const groups = ['client', 'architect', 'planner', 'more'] as const
      const filled = (role: TeamRole) => Object.values(state.team[role] ?? {}).some(value => value.trim() !== '')

      return (
        <>
          <Heading id={step}>{t('journey.team.title')}</Heading>
          <p className="journey-sub">{t('journey.team.hint')}</p>
          <div className="journey-team">
            {groups.map(id => {
              const open = openRole === id
              const roles: TeamRole[] = id === 'more' ? PLANNERS : [id]

              return (
                <div className={`journey-card journey-team-group${open ? ' is-open' : ''}`} key={id} data-testid={`journey-team-group-${id}`}>
                  <button type="button" className="journey-team-head" aria-expanded={open} data-testid={`journey-team-open-${id}`} onClick={() => setOpenRole(id)}>
                    <span>{t(`journey.team.${id}`)}</span>
                    {roles.some(filled) && (
                      <span className="journey-team-done" aria-hidden="true">
                        ✓
                      </span>
                    )}
                  </button>
                  {open && id !== 'more' && <ContactForm role={id} state={state} dispatch={dispatch} t={t} />}
                  {open && id === 'more' && (
                    <>
                      <div className="journey-team-chips" role="group" aria-label={t('journey.team.planners')}>
                        {PLANNERS.map(role => (
                          <button
                            key={role}
                            type="button"
                            className={`journey-chip-toggle${planners.includes(role) ? ' is-selected' : ''}`}
                            aria-pressed={planners.includes(role)}
                            data-testid={`journey-planner-${role}`}
                            onClick={() => setPlanners(list => (list.includes(role) ? list.filter(item => item !== role) : [...list, role]))}
                          >
                            {t(`journey.team.${role}`)}
                          </button>
                        ))}
                      </div>
                      {PLANNERS.filter(role => planners.includes(role)).map(role => (
                        <div key={role}>
                          <h3 className="journey-team-sub">{t(`journey.team.${role}`)}</h3>
                          <ContactForm role={role} state={state} dispatch={dispatch} t={t} />
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )
    }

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
                  <span className="journey-phase-dot">{phase.slice(2)}</span>
                  <span>{t(`setup.option.hoaiPhase.${phase}`)}</span>
                  {selected && <span className="journey-phase-here">{t('journey.phase.here')}</span>}
                </button>
              )
            })}
          </div>
        </>
      )

    case 'catalog':
      if (FLAG_ON) {
        const tx = anlTexts(state.language)
        return (
          <div className="journey-catalog-body">
            <Heading id={step}>{tx.stepTitle}</Heading>
            <p className="journey-sub">{tx.stepHint}</p>
            <div className="journey-card journey-catalog" data-testid="journey-anlagen">
              <AnlagenTree rooms={[]} canPlace={false} testId="journey-anlagen-tree" />
            </div>
          </div>
        )
      }
      return (
        <div className="journey-catalog-body">
          <Heading id={step}>{t('journey.catalog.title')}</Heading>
          <p className="journey-sub">{t('journey.catalog.hint')}</p>
          <div className="journey-card journey-catalog" data-testid="journey-catalog">
            <CatalogTree selected={state.catalog} onToggle={id => dispatch({ type: 'toggleCatalog', id })} t={t} testId="journey-catalog" />
          </div>
          <p className="journey-sub journey-catalog-count" role="status" data-testid="journey-catalog-count">
            {state.catalog.length} {t('journey.catalog.selected')}
          </p>
        </div>
      )

    case 'summary': {
      const rows: [string, string][] = [
        [t('setup.field.projectName'), state.name.trim()],
        [t('setup.field.projectType'), state.projectTypes.map(type => t(`setup.option.projectType.${type}`)).join(', ')],
        [t('setup.field.buildingUse'), state.buildingUses.map(use => t(`setup.option.buildingUse.${use}`)).join(', ')],
        [t('journey.summary.levels'), summaryLevels(state, t)],
        [t('journey.summary.place'), [streetLine(state), postalCityLine(state), stateCountryLine(state)].filter(part => part !== '').join(', ')],
        [t('setup.field.client'), state.team.client?.name ?? ''],
        [t('setup.field.hoaiPhase'), state.hoaiPhase ? t(`setup.option.hoaiPhase.${state.hoaiPhase}`) : ''],
        [t('journey.summary.catalog'), state.catalog.length === 0 ? '' : `${state.catalog.length}`],
        [t('journey.summary.files'), [state.linkedIfc?.name, ...state.plans.map(plan => plan.file.name), ...state.attachments.map(item => item.file.name)].filter(Boolean).join(', ')],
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
