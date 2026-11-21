// P1-04f-3 — EXPERIMENTAL zone: from what the controller and the version module say to what the card shows (plan §5.2 and §5.3). Pure (no React, no controller): tested alone.
//
// Rules that hold here and nowhere else are re-checked by the tests: a message of success is only produced from `Entry.notice` (which `versions.ts` sets only from an `ok`, not stale,
// result of the controller or from a verified publication), and the «save version» button exists only in `connected` or in a CONFIRMED `advanced-by-other`.

import type { FolderState, Phase } from '../binding/folderBinding.ts'
import { validProjectId } from '../storage/commitFormat.ts'
import type { Entry, Notice } from './versions.ts'

export type ButtonId =
  | 'choose'
  | 'chooseOther'
  | 'reconnect'
  | 'check'
  | 'adopt'
  | 'planMigration'
  | 'confirmMigration'
  | 'confirmAdvance'
  | 'saveVersion'
  | 'checkAttempt'
  | 'retrySame'
  | 'finishSame'
  | 'saveNew'
  | 'confirmSaveNew'
  | 'cancelSaveNew'

export interface ButtonModel {
  id: ButtonId
  disabled: boolean
}

export interface Line {
  key: string
  values?: Record<string, string>
  // `alert` for what must not be missed (an attempt that is not confirmed)
  alert?: boolean
}

export interface CardView {
  // For `data-folder-store-phase`: the controller's phase, or a state of the card itself
  phase: Phase | 'registry-not-durable' | 'registry-checking' | 'permission-stalled' | 'permission-asking'
  message: Line
  lines: Line[]
  buttons: ButtonModel[]
}

export interface CardInput {
  supported: boolean
  projectId: string
  canCompose: boolean
  // null: the registry probe has not answered yet
  durable: boolean | null
  state: FolderState
  // The controller holds a confirmation of `advanced-by-other` for this HEAD
  hasConfirmation: boolean
  // The version baseline is valid for the current edition, binding, HEAD and session (§5.5)
  baselineOk: boolean
  entry: Entry
  // HEAD is more recent than what this browser last saw and was written by this browser, with no snapshot to explain it (§5.6 point 5)
  interrupted: boolean
}

const PHASE_KEY: Record<Phase, string> = {
  idle: 'idle',
  'no-project': 'noProject',
  unsupported: 'unsupported',
  working: 'working',
  'needs-permission': 'needsPermission',
  denied: 'denied',
  unavailable: 'unavailable',
  'needs-adoption': 'needsAdoption',
  'needs-migration': 'needsMigration',
  'manifest-empty': 'manifestEmpty',
  'foreign-project': 'foreignProject',
  foreign: 'foreign',
  'read-only': 'readOnly',
  observing: 'observing',
  blocked: 'blocked',
  'advanced-by-other': 'advancedByOther',
  connected: 'connected',
  failed: 'failed',
}

const abbreviate = (commitId: string) => commitId.slice(0, 8)

export function cardView(input: CardInput): CardView {
  const { state, entry } = input
  const none = (phase: CardView['phase'], key: string): CardView => ({ phase, message: { key: `folderStore.phase.${key}` }, lines: [], buttons: [] })
  if (!input.supported) return none('unsupported', 'unsupported')
  if (input.projectId === '' || !validProjectId(input.projectId) || !input.canCompose) return none('no-project', 'noProject')
  // §5.7 (D35): with a registry that does not last, the controller is not called at all
  if (input.durable === null) return none('registry-checking', 'registryChecking')
  if (input.durable === false) return none('registry-not-durable', 'registryNotDurable')

  // I-2: the browser did not answer the permission query or request. Nothing is known about the permission and nothing can be saved: only the two clicks that lead out are offered.
  if (entry.recovery !== null && (state.phase === 'working' || state.phase === 'idle')) {
    if (entry.recovery === 'stalled') return { phase: 'permission-stalled', message: { key: 'folderStore.phase.permissionStalled' }, lines: [], buttons: [{ id: 'reconnect', disabled: false }, { id: 'chooseOther', disabled: false }] }
    return { phase: 'permission-asking', message: { key: 'folderStore.phase.permissionAsking' }, lines: [], buttons: [{ id: 'chooseOther', disabled: false }] }
  }

  const attempt = entry.attempt
  const pendingAttempt = attempt !== null && (attempt.state === 'unresolved' || attempt.state === 'not-published' || attempt.state === 'finishable')
  const busy = state.phase === 'working' || entry.checking || attempt?.state === 'running'
  const button = (id: ButtonId, extra = false): ButtonModel => ({ id, disabled: busy || extra })
  const buttons: ButtonModel[] = []
  const lines: Line[] = []
  const message: Line = { key: `folderStore.phase.${PHASE_KEY[state.phase]}`, values: { phase: state.phase, folder: state.folderName ?? '', reason: state.reason ?? '', blockers: state.blockers.join(', ') } }

  const canSave = state.phase === 'connected' || (state.phase === 'advanced-by-other' && input.hasConfirmation)
  switch (state.phase) {
    case 'idle':
      buttons.push(button('choose'))
      break
    case 'needs-permission':
      buttons.push(button('reconnect'))
      break
    case 'denied':
      buttons.push(button('chooseOther'), button('reconnect'))
      break
    case 'unavailable':
      buttons.push(button('check'), button('chooseOther'))
      break
    case 'needs-adoption':
      // I-2c: the folder could not be compared with the registered one (the browser did not answer): said apart from «another copy», and nothing is inherited
      if (state.reason === 'identity-not-verifiable') lines.push({ key: 'folderStore.identityNotVerifiable', alert: true })
      buttons.push(button('adopt'), button('chooseOther'))
      break
    case 'needs-migration':
    case 'manifest-empty':
      if (entry.plan) {
        lines.push({ key: 'folderStore.migration.plan', values: { id: entry.plan.migrationId } })
        for (const write of entry.plan.writes) lines.push({ key: 'folderStore.migration.write', values: { write } })
        buttons.push(button('confirmMigration'))
      } else buttons.push(button('planMigration'))
      buttons.push(button('chooseOther'))
      break
    case 'foreign-project':
    case 'foreign':
      buttons.push(button('chooseOther'))
      break
    case 'blocked':
      buttons.push(button('check'), button('chooseOther'))
      break
    case 'advanced-by-other':
      if (!input.hasConfirmation) buttons.push(button('confirmAdvance'))
      break
    case 'failed':
      buttons.push(button('check'))
      break
    default:
      break
  }

  if (state.head && (state.phase === 'connected' || state.phase === 'advanced-by-other')) {
    lines.push({ key: 'folderStore.head', values: { generation: String(state.head.generation), commit: abbreviate(state.head.commitId) } })
  }
  if (canSave) {
    lines.push({ key: input.baselineOk ? 'folderStore.version.saved' : 'folderStore.version.pending' })
    if (input.interrupted && !input.baselineOk && attempt === null) lines.push({ key: 'folderStore.interrupted' })
  }

  // §5.6: an attempt that is not resolved takes over the save buttons
  if (pendingAttempt) {
    lines.push({ key: attempt.state === 'finishable' ? 'folderStore.attempt.finishable' : attempt.state === 'not-published' ? 'folderStore.attempt.notPublished' : 'folderStore.attempt.unresolved', alert: true })
    if (attempt.state === 'unresolved') buttons.push(button('checkAttempt'))
    if (attempt.state === 'not-published') buttons.push(button('retrySame'))
    // H1: finishing the interrupted commit is the ONLY save offered while it is pending (new bytes over it are refused by the store)
    if (attempt.state === 'finishable') buttons.push(button('finishSame', !canSave))
    if (canSave && attempt.state !== 'finishable') {
      if (entry.confirmingNew) {
        lines.push({ key: 'folderStore.attempt.newWarning' })
        buttons.push(button('confirmSaveNew'), button('cancelSaveNew'))
      } else buttons.push(button('saveNew'))
    }
    if (attempt.state === 'not-published' || attempt.state === 'finishable') buttons.push(button('checkAttempt'))
  } else if (canSave) {
    // D21: nothing new in the editor (a valid baseline): nothing to save
    buttons.push(button('saveVersion', input.baselineOk))
  }
  if (state.phase === 'connected') {
    buttons.push(button('check'), button('chooseOther'))
  } else if (state.phase === 'advanced-by-other') {
    // M-F7: the way out is there before AND after confirming HEAD (same busy rule as `connected`; the confirmation and the save guards are untouched)
    buttons.push(button('chooseOther'))
  }
  // `check` and `chooseOther` appear once per card
  const seen = new Set<ButtonId>()
  const unique = buttons.filter(item => (seen.has(item.id) ? false : (seen.add(item.id), true)))
  return { phase: state.phase, message, lines, buttons: unique }
}

// The last result the person must see (§5.2). Its text key; `partial` adds the same warning «Save IFC» shows when the standard places could not be written (D24)
export function noticeKeys(notice: Notice): { key: string; values: Record<string, string>; partialKey: string | null; role: 'status' | 'alert' } {
  return { key: `folderStore.notice.${notice.key}`, values: notice.values ?? {}, partialKey: notice.partial ? 'folderStore.partial' : null, role: notice.tone === 'error' || notice.tone === 'warn' ? 'alert' : 'status' }
}
