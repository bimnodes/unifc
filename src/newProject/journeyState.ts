// State of the new-project journey: which step the user is on, what they answered, and the
// confirmations that are open. A pure reducer (state, event) -> state with no React in it, so every
// rule runs under `node --test`. The screens only dispatch events and draw the state.

import type { Language } from '../hooks/useLanguage'
import type { AddressParts } from './address.ts'
import { toggleCatalogNode } from './catalog/hlsk.ts'
import { build, recompute, resize, setElevation, type Level } from './levels.ts'

export type ChoiceGroup = 'type' | 'use'

export type StepId = 'name' | 'files' | 'type' | 'use' | 'levels' | 'team' | 'phase' | 'catalog' | 'summary'

// 8 steps until the files screen exists, 9 with it (the address is asked on the first screen)
export const STEPS_WITHOUT_FILES: StepId[] = ['name', 'type', 'use', 'levels', 'team', 'phase', 'catalog', 'summary']
export const STEPS_WITH_FILES: StepId[] = ['name', 'files', 'type', 'use', 'levels', 'team', 'phase', 'catalog', 'summary']

// The phase that is selected when the screen opens
export const DEFAULT_PHASE = 'lp0'

// The people of the project, each one an organisation with its contact details
export const TEAM_ROLES = ['client', 'architect', 'planner', 'structural', 'electrical', 'lab'] as const
export type TeamRole = (typeof TEAM_ROLES)[number]
export type ContactField = 'name' | 'department' | 'street' | 'houseNumber' | 'postalCode' | 'city' | 'region' | 'country' | 'phone' | 'email' | 'web'
export type Contact = Record<ContactField, string>

export const DEFAULT_BELOW = 0
export const DEFAULT_ABOVE = 2

// A browser File satisfies this; the tests use plain objects
export interface JourneyFile {
  name: string
}

// A file the user attached to a floor (any file that is not a PDF, DXF or DWG: it is not drawn)
export interface AttachmentEntry {
  file: JourneyFile
  levelName: string
}

export interface PlanEntry {
  // D-C1: the permanent Identification of the plan reference, made when the file is attached and kept until the project is created (the generator writes it, never makes another). Plans are told
  // apart, changed and removed by it, never by the file name: two floors may hold two different files with one name.
  id: string
  file: JourneyFile
  levelName: string
  page: number | null
  // Metres per drawing unit (1 until calibrated) and shift from the floor's origin, in metres
  scale: number
  offset: { x: number; y: number }
  // D-C1: the SHA-256 of the exact bytes attached, once taken. `hashed` says the attempt is over: null with hashed true means none was taken (a file over the persistence budget, one that could
  // not be read): the plan is then used for the session only and the IFC declares no hash for it.
  sha256: string | null
  hashed: boolean
}

export type Pending =
  | { kind: 'replace-levels'; levels: Level[] }
  | { kind: 'fill-address'; address: AddressParts }
  | { kind: 'exit' }

type TextField = 'name' | 'street' | 'houseNumber' | 'postalCode' | 'city' | 'region' | 'country' | 'mapsLink' | 'hoaiPhase'

export interface JourneyState {
  language: Language
  steps: StepId[]
  index: number

  name: string
  // With the mixed switch on, several can be chosen; otherwise there is at most one (project type and use)
  mixedType: boolean
  projectTypes: string[]
  mixedUse: boolean
  buildingUses: string[]
  street: string
  houseNumber: string
  postalCode: string
  city: string
  region: string
  country: string
  // A pasted Google Maps link (what the map shows on the first screen)
  mapsLink: string
  // What the map follows: the last of the link or the address boxes the user touched
  mapSource: 'link' | 'address'
  // The link whose address was already offered, so it is not asked twice
  askedLink: string
  // Address boxes filled from a suggestion (button or Tab) and not touched since: they are not the user's own
  // words, so a new street takes them away and asks again
  autoFilled: string[]
  hoaiPhase: string
  // Who takes part: role -> contact details (only roles the user filled in)
  team: Partial<Record<TeamRole, Contact>>
  // Ticked nodes of the HLSK catalog (ids of newProject/catalog/hlsk.ts)
  catalog: string[]

  below: number
  above: number
  levels: Level[]
  // The user changed a floor's name or height by hand
  levelsEdited: boolean
  // The list of floors came from the linked IFC (so it goes away with it)
  levelsFromIfc: boolean
  // Positions (in `levels`) of the model's floors the user switched off: left out of the project and its preview
  skippedLevels: number[]

  linkedIfc: JourneyFile | null
  attachments: AttachmentEntry[]
  plans: PlanEntry[]

  pending: Pending | null
  errorKey: string | null
  notice: string | null
  done: 'finish' | 'exit' | null
}

export type JourneyEvent =
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'skip' }
  | { type: 'finish' }
  | { type: 'set'; field: TextField; value: string }
  | { type: 'setContact'; role: TeamRole; field: ContactField; value: string }
  | { type: 'toggleCatalog'; id: string }
  | { type: 'setCounters'; below: number; above: number }
  | { type: 'toggleChoice'; group: ChoiceGroup; value: string }
  | { type: 'setMixed'; group: ChoiceGroup; value: boolean }
  | { type: 'editElevation'; index: number; elevation: number }
  | { type: 'editLevel'; index: number; patch: { name?: string; height?: number } }
  | { type: 'linkIfc'; file: JourneyFile }
  | { type: 'toggleLevel'; index: number }
  | { type: 'adoptLevels'; levels: Level[] | null }
  | { type: 'confirmReplaceLevels' }
  | { type: 'offerAddress'; link: string; address: AddressParts }
  | { type: 'confirmFillAddress' }
  | { type: 'fillEmptyAddress'; address: AddressParts }
  | { type: 'addAttachment'; file: JourneyFile; levelName: string }
  | { type: 'removeAttachment'; name: string }
  | { type: 'unlinkIfc' }
  | { type: 'addPlan'; id: string; file: JourneyFile; levelName: string; page: number | null }
  | { type: 'planFingerprint'; id: string; sha256: string | null }
  | { type: 'suggestPlanScale'; id: string; scale: number }
  | { type: 'updatePlan'; id: string; patch: Partial<Pick<PlanEntry, 'levelName' | 'page' | 'scale' | 'offset'>> }
  | { type: 'removePlan'; id: string }
  | { type: 'fileFailed'; file: JourneyFile; reason: 'unreadable' | 'unsupported' | 'unsupportedLevel' }
  | { type: 'clearError' }
  | { type: 'requestExit' }
  | { type: 'confirmExit' }
  | { type: 'dismiss' }

export function initialState(language: Language, withFiles = false): JourneyState {
  return {
    language,
    steps: withFiles ? STEPS_WITH_FILES : STEPS_WITHOUT_FILES,
    index: 0,
    name: '',
    mixedType: false,
    projectTypes: [],
    mixedUse: false,
    buildingUses: [],
    street: '',
    houseNumber: '',
    postalCode: '',
    city: '',
    region: '',
    country: '',
    mapsLink: '',
    mapSource: 'address',
    askedLink: '',
    autoFilled: [],
    hoaiPhase: DEFAULT_PHASE,
    team: { planner: { ...DEFAULT_PLANNER } },
    catalog: [],
    below: DEFAULT_BELOW,
    above: DEFAULT_ABOVE,
    levels: build(DEFAULT_BELOW, DEFAULT_ABOVE, language),
    levelsEdited: false,
    levelsFromIfc: false,
    skippedLevels: [],
    linkedIfc: null,
    attachments: [],
    plans: [],
    pending: null,
    errorKey: null,
    notice: null,
    done: null,
  }
}

export const EMPTY_CONTACT: Contact = { name: '', department: '', street: '', houseNumber: '', postalCode: '', city: '', region: '', country: '', phone: '', email: '', web: '' }

// The planner of every project is the office that uses the app: its details come filled in
export const DEFAULT_PLANNER: Contact = {
  name: 'IBV Defièbre-Stefan',
  department: '',
  street: 'Im Biteh',
  houseNumber: '16',
  postalCode: '69124',
  city: 'Heidelberg',
  region: 'Baden-Württemberg',
  country: 'Deutschland',
  phone: '+49 6221 3437-0',
  email: 'info@ibv-hd.de',
  web: 'www.ibv-hd.de',
}

const defaultContact = (role: TeamRole): Contact => (role === 'planner' ? DEFAULT_PLANNER : EMPTY_CONTACT)

// Has the user typed anything into this person's details, beyond what comes filled in?
export const contactTouched = (role: TeamRole, contact: Partial<Contact> | undefined): boolean =>
  (Object.keys(EMPTY_CONTACT) as ContactField[]).some(field => (contact?.[field] ?? defaultContact(role)[field]).trim() !== defaultContact(role)[field].trim())

// The floors that go into the project: all of them, except the model's floors the user switched off
export const includedLevels = (state: Pick<JourneyState, 'levels' | 'levelsFromIfc' | 'skippedLevels'>): Level[] =>
  state.levelsFromIfc ? state.levels.filter((_, index) => !state.skippedLevels.includes(index)) : state.levels

const countersOf = (levels: Level[]) => ({
  below: levels.filter(level => level.elevation < 0).length,
  above: levels.filter(level => level.elevation > 0).length,
})

// Is there anything the user would lose by leaving?
function hasAnswers(state: JourneyState): boolean {
  return (
    state.name.trim() !== '' ||
    [state.street, state.houseNumber, state.postalCode, state.city, state.region, state.country, state.mapsLink].some(
      value => value.trim() !== ''
    ) ||
    state.hoaiPhase !== DEFAULT_PHASE ||
    state.catalog.length > 0 ||
    TEAM_ROLES.some(role => contactTouched(role, state.team[role])) ||
    state.projectTypes.length > 0 ||
    state.buildingUses.length > 0 ||
    state.levelsEdited ||
    state.below !== DEFAULT_BELOW ||
    state.above !== DEFAULT_ABOVE ||
    state.linkedIfc !== null ||
    state.attachments.length > 0 ||
    state.plans.length > 0
  )
}

const LIST = { type: 'projectTypes', use: 'buildingUses' } as const
const MIXED = { type: 'mixedType', use: 'mixedUse' } as const

const ADDRESS_FIELDS = new Set<string>(['street', 'houseNumber', 'postalCode', 'city', 'region', 'country'])
// What says where the place is: changing it by hand makes the suggestions start over
const LOCATION_FIELDS = new Set<string>(['street', 'postalCode', 'city'])

const stepOf = (state: JourneyState): StepId => state.steps[state.index]

// While a confirmation is open only its own answers (and clearing an error) do anything
const WHILE_PENDING = new Set<JourneyEvent['type']>(['dismiss', 'confirmReplaceLevels', 'confirmFillAddress', 'confirmExit', 'clearError'])

export function reduce(state: JourneyState, event: JourneyEvent): JourneyState {
  // A journey that ended (finished or left) is not touched any more
  if (state.done) return state
  if (state.pending && !WHILE_PENDING.has(event.type)) return state

  switch (event.type) {
    case 'next': {
      if (stepOf(state) === 'name' && state.name.trim() === '') return state
      if (stepOf(state) === 'summary') return state
      return { ...state, index: state.index + 1 }
    }

    case 'skip':
      // The name is the one required answer; the summary is the end of the road
      if (stepOf(state) === 'name' || stepOf(state) === 'summary') return state
      return { ...state, index: state.index + 1 }

    case 'back':
      return { ...state, index: Math.max(0, state.index - 1) }

    case 'finish':
      return stepOf(state) === 'summary' ? { ...state, done: 'finish' } : state

    case 'set': {
      const touchesAddress = ADDRESS_FIELDS.has(event.field)
      let autoFilled = state.autoFilled
      let cleared: Record<string, string> = {}

      if (touchesAddress) {
        const wasAuto = autoFilled.includes(event.field)
        autoFilled = autoFilled.filter(field => field !== event.field)
        // The user's own street, postal code or city: what was filled in for the old one no longer fits
        if (!wasAuto && LOCATION_FIELDS.has(event.field)) {
          cleared = Object.fromEntries(autoFilled.map(field => [field, '']))
          autoFilled = []
        }
      }

      return {
        ...state,
        ...cleared,
        [event.field]: event.value,
        autoFilled,
        ...(event.field === 'mapsLink' ? { mapSource: 'link' as const } : touchesAddress ? { mapSource: 'address' as const } : {}),
      }
    }

    // A pasted link points at a place: ask once whether to fill the address boxes with its address
    case 'offerAddress':
      return { ...state, askedLink: event.link, pending: { kind: 'fill-address', address: event.address } }

    // The suggestions of the grey boxes, taken: only the boxes that are still empty
    case 'fillEmptyAddress': {
      const next = { ...state }
      const taken: string[] = []
      for (const key of ['street', 'houseNumber', 'postalCode', 'city', 'region', 'country'] as const) {
        if (next[key].trim() === '' && event.address[key].trim() !== '') {
          next[key] = event.address[key]
          taken.push(key)
        }
      }
      return taken.length === 0 ? state : { ...next, autoFilled: [...new Set([...state.autoFilled, ...taken])] }
    }

    case 'confirmFillAddress':
      return state.pending?.kind === 'fill-address' ? { ...state, ...state.pending.address, autoFilled: [], pending: null } : state

    case 'setContact': {
      const contact: Contact = { ...EMPTY_CONTACT, ...state.team[event.role], [event.field]: event.value }
      return { ...state, team: { ...state.team, [event.role]: contact } }
    }

    case 'toggleCatalog':
      return { ...state, catalog: toggleCatalogNode(state.catalog, event.id) }

    case 'setCounters': {
      // The floors of a linked model are the model's: they are not changed here
      if (state.levelsFromIfc) return state
      // Floors taken from another model have no ground floor at 0 to anchor on: they are edited one by one
      if (!state.levels.some(level => level.elevation === 0)) return state
      const levels = resize(state.levels, event.below, event.above, state.language)
      // Files of a floor that no longer exists go with it
      const exists = (item: { levelName: string }) => levels.some(level => level.name === item.levelName)
      return { ...state, levels, ...countersOf(levels), plans: state.plans.filter(exists), attachments: state.attachments.filter(exists) }
    }

    case 'toggleChoice': {
      const chosen = state[LIST[event.group]]
      const next = chosen.includes(event.value)
        ? chosen.filter(item => item !== event.value)
        : state[MIXED[event.group]]
          ? [...chosen, event.value]
          : [event.value]
      return { ...state, [LIST[event.group]]: next }
    }

    // Switching mixed off leaves one choice: the first
    case 'setMixed':
      return { ...state, [MIXED[event.group]]: event.value, [LIST[event.group]]: event.value ? state[LIST[event.group]] : state[LIST[event.group]].slice(0, 1) }

    case 'editElevation': {
      if (state.levelsFromIfc) return state
      const levels = setElevation(state.levels, event.index, event.elevation)
      return levels ? { ...state, levels, levelsEdited: true } : state
    }

    case 'editLevel': {
      if (state.levelsFromIfc) return state
      if (!state.levels[event.index]) return state
      const { name, height } = event.patch
      const levels = state.levels.map((level, i) =>
        i === event.index ? { ...level, name: name ?? level.name, height: height ?? level.height } : level
      )
      // The files of a floor follow it when it is renamed
      const before = state.levels[event.index].name
      const follow = name !== undefined && name !== before
      const rename = <T extends { levelName: string }>(item: T): T => (follow && item.levelName === before ? { ...item, levelName: name } : item)
      return { ...state, levels: recompute(levels), levelsEdited: true, plans: state.plans.map(rename), attachments: state.attachments.map(rename) }
    }

    // A linked model brings its own floors, so the files attached to the floors of this journey go
    // Only one model can be linked: a new one simply takes the place of the current one
    case 'linkIfc':
      return { ...state, linkedIfc: event.file, plans: [], attachments: [] }

    case 'adoptLevels': {
      if (event.levels === null || event.levels.length === 0) return { ...state, notice: 'noLevels' }
      if (state.levelsEdited) return { ...state, pending: { kind: 'replace-levels', levels: event.levels } }
      return { ...state, levels: event.levels, ...countersOf(event.levels), levelsEdited: false, levelsFromIfc: true, skippedLevels: [], notice: null }
    }

    // Only the floors of a linked model can be switched off, and at least one stays on
    case 'toggleLevel': {
      if (!state.levelsFromIfc || event.index < 0 || event.index >= state.levels.length) return state
      if (state.skippedLevels.includes(event.index)) return { ...state, skippedLevels: state.skippedLevels.filter(index => index !== event.index) }
      if (state.skippedLevels.length + 1 >= state.levels.length) return state
      return { ...state, skippedLevels: [...state.skippedLevels, event.index] }
    }

    case 'confirmReplaceLevels':
      return state.pending?.kind === 'replace-levels'
        ? { ...state, levels: state.pending.levels, ...countersOf(state.pending.levels), levelsEdited: false, levelsFromIfc: true, skippedLevels: [], pending: null }
        : state

    // A floor has one file at most, whatever its type: a new one takes the place of the one it had
    case 'addAttachment':
      return {
        ...state,
        plans: state.plans.filter(plan => plan.levelName !== event.levelName),
        attachments: [...state.attachments.filter(item => item.file.name !== event.file.name && item.levelName !== event.levelName), { file: event.file, levelName: event.levelName }],
      }

    case 'removeAttachment':
      return { ...state, attachments: state.attachments.filter(item => item.file.name !== event.name) }

    // The floors taken from the model leave with it: the counters work again from the defaults.
    // Floors the user typed (or the defaults) were never the model's and stay.
    case 'unlinkIfc': {
      if (!state.levelsFromIfc) return { ...state, linkedIfc: null, notice: null }
      const levels = build(DEFAULT_BELOW, DEFAULT_ABOVE, state.language)
      return { ...state, linkedIfc: null, notice: null, levels, ...countersOf(levels), levelsEdited: false, levelsFromIfc: false, skippedLevels: [] }
    }

    case 'addPlan':
      return {
        ...state,
        attachments: state.attachments.filter(item => item.levelName !== event.levelName),
        // A floor has one file; a file of another floor is NEVER dropped because its name is the same (D-C1)
        plans: [
          ...state.plans.filter(plan => plan.levelName !== event.levelName && plan.id !== event.id),
          { id: event.id, file: event.file, levelName: event.levelName, page: event.page, scale: 1, offset: { x: 0, y: 0 }, sha256: null, hashed: false },
        ],
      }

    // The hash of the bytes attached, or none (null) when it was not taken: either way the attempt is over
    case 'planFingerprint':
      if (event.sha256 !== null && !/^[0-9a-f]{64}$/.test(event.sha256)) return state
      return { ...state, plans: state.plans.map(plan => (plan.id === event.id ? { ...plan, sha256: event.sha256, hashed: true } : plan)) }

    case 'suggestPlanScale':
      // A suggestion arrives after the file is read: a scale the user already set by hand stays
      if (!(Number.isFinite(event.scale) && event.scale > 0)) return state
      return { ...state, plans: state.plans.map(plan => (plan.id === event.id && plan.scale === 1 ? { ...plan, scale: event.scale } : plan)) }

    case 'updatePlan': {
      const { scale, page } = event.patch
      // A scale that is not a positive number would flatten the plan; a page below 1 does not exist
      if (scale !== undefined && !(Number.isFinite(scale) && scale > 0)) return state
      if (page !== undefined && page !== null && !(Number.isInteger(page) && page >= 1)) return state
      return { ...state, plans: state.plans.map(plan => (plan.id === event.id ? { ...plan, ...event.patch } : plan)) }
    }

    case 'removePlan':
      return { ...state, plans: state.plans.filter(plan => plan.id !== event.id) }

    case 'fileFailed':
      return { ...state, errorKey: event.reason === 'unsupported' ? 'journey.error.unsupported' : event.reason === 'unsupportedLevel' ? 'journey.error.unsupportedLevel' : 'journey.error.unreadable' }

    case 'clearError':
      return { ...state, errorKey: null }

    case 'requestExit':
      return hasAnswers(state) ? { ...state, pending: { kind: 'exit' } } : { ...state, done: 'exit' }

    case 'confirmExit':
      return state.pending?.kind === 'exit' ? { ...state, pending: null, done: 'exit' } : state

    case 'dismiss':
      return { ...state, pending: null }
  }
}
