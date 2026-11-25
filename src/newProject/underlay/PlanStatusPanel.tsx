import { useRef, useState, type JSX } from 'react'
import { completeReselect, createBackup, type PendingReselect } from './backup/planBackupFlow.ts'
import { restoreBackup } from './backup/planBackup.ts'
import { chooseFolderSink, canWriteFolder, downloadSink, filesToVolumeFiles } from './backup/planBackupBrowser.ts'
import { createIdbSource, createIdbWriter } from './backup/planBackupIdb.ts'
import type { GateStatus } from './backup/planGuarantee.ts'
import type { InventoryEntry } from './backup/planBackup.ts'
import { browserStorage } from './backup/planBackupBrowser.ts'
import type { PersistLevel, PlanState } from './planPersistence.ts'

// D-C1 — what the editor says about the plan files of the project, and the backup of the older plans that the browser must have before it keeps new ones. It draws states and calls what it is
// given: every decision (what is stored, what is only offered, when the gate is open) is made in planPersistence.ts and planBackup*.ts.

export interface PlanEntryView {
  id: string
  name: string
  levelName: string
  state: PlanState | undefined
  level: PersistLevel | null
}

interface Props {
  entries: PlanEntryView[]
  gate: GateStatus | null
  t: (key: string) => string
  onChoose: (id: string, file: File) => void
  onConfirm: (id: string) => void
  // The backup was verified: the editor looks at the gate again and keeps what was waiting
  onBackupVerified: () => void
}

const fill = (text: string, values: Record<string, string>): string => Object.entries(values).reduce((out, [key, value]) => out.replace(`{${key}}`, value), text)
const box = { margin: '8px 12px', padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg)', fontSize: 13 } as const
const button = { padding: '4px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13 } as const

// Entries with something to say: a plan that is only in the session, one that is missing, damaged or only offered, and one whose bytes are stored but whose IFC is not saved yet
const needsAttention = (entry: PlanEntryView): boolean => entry.state !== undefined && entry.state.kind !== 'checking' && entry.level !== 'ifc-saved'

export function PlanStatusPanel({ entries, gate, t, onChoose, onConfirm, onBackupVerified }: Props): JSX.Element | null {
  const shown = entries.filter(needsAttention)
  // The backup is asked for only when a plan is waiting in the session because of it (people with older plans who add no new ones are not asked)
  const waitingForBackup = (entry: PlanEntryView): boolean => (entry.state?.kind === 'session' && entry.state.reason === 'gate-closed') || ((entry.state?.kind === 'legacy-candidate' || entry.state?.kind === 'different') && entry.state.gateClosed === true)
  const gateClosed = gate !== null && !gate.open && entries.some(waitingForBackup)
  // Once the backup was asked for, its section stays (with what became of it) after the gate opens: a success must be seen, not vanish with the section
  const [lastClosed, setLastClosed] = useState<Extract<GateStatus, { open: false }> | null>(null)
  if (gateClosed && gate !== null && !gate.open && lastClosed !== gate) setLastClosed(gate)
  if (shown.length === 0 && !gateClosed && lastClosed === null) return null

  return (
    <section style={box} data-testid="plan-status-panel" aria-label={t('planStore.title')}>
      <strong>{t('planStore.title')}</strong>
      {shown.map(entry => {
        const state = entry.state as PlanState
        const values = { name: entry.name, level: entry.levelName }
        const reason = state.kind === 'session' ? t(`planStore.reason.${state.reason}`) : ''
        const text =
          state.kind === 'session'
            ? fill(t('planStore.memory'), { ...values, reason })
            : state.kind === 'verified'
              ? fill(t('planStore.bytes'), values)
              : state.kind === 'missing'
                ? fill(t('planStore.missing'), values)
                : state.kind === 'damaged'
                  ? fill(t('planStore.damaged'), values)
                  : state.kind === 'legacy-candidate'
                    ? fill(t('planStore.legacy'), values)
                    : state.kind === 'different'
                      ? fill(t('planStore.different'), values)
                      : ''
        const offered = state.kind === 'legacy-candidate' || state.kind === 'different'
        const alert = state.kind !== 'verified'
        return (
          <p key={entry.id} role={alert ? 'alert' : 'status'} style={{ margin: '6px 0' }} data-testid={`plan-status-${entry.id}`} data-state={state.kind} data-level={entry.level ?? ''} data-reason={state.kind === 'session' ? state.reason : ''}>
            {text}{' '}
            {offered && (
              <button type="button" style={button} data-testid={`plan-confirm-${entry.id}`} onClick={() => onConfirm(entry.id)}>
                {t(state.kind === 'different' ? 'planStore.useNew' : 'planStore.use')}
              </button>
            )}{' '}
            {state.kind !== 'verified' && (
              <label style={{ ...button, display: 'inline-block' }}>
                {t('planStore.choose')}
                <input
                  type="file"
                  accept=".pdf,.dxf,.dwg"
                  hidden
                  data-testid={`plan-choose-${entry.id}`}
                  onChange={event => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) onChoose(entry.id, file)
                  }}
                />
              </label>
            )}
          </p>
        )
      })}
      {lastClosed !== null && <BackupSection gate={lastClosed} t={t} onVerified={onBackupVerified} />}
    </section>
  )
}

type Message = { kind: 'info' | 'error' | 'ok'; text: string }

function BackupSection({ gate, t, onVerified }: { gate: Extract<GateStatus, { open: false }>; t: (key: string) => string; onVerified: () => void }): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)
  const [pending, setPending] = useState<PendingReselect | null>(null)
  const [missing, setMissing] = useState<InventoryEntry[]>(gate.unrecoverable ?? [])
  const supplied = useRef(new Map<string, File>())
  const [suppliedNames, setSuppliedNames] = useState<Record<string, string>>({})
  const [done, setDone] = useState(false)

  const finish = (outcome: Awaited<ReturnType<typeof createBackup>>) => {
    if (outcome.status === 'verified') {
      setPending(null)
      supplied.current.clear()
      setSuppliedNames({})
      setDone(true)
      setMessage({ kind: 'ok', text: fill(t('backup.verified'), { volumes: String(outcome.guarantee.volumes) }) })
      onVerified()
    } else if (outcome.status === 'needs-reselect') {
      supplied.current.clear()
      setSuppliedNames({})
      setPending(outcome.pending)
      setMessage({ kind: 'info', text: fill(t('backup.needsReselect'), { count: String(outcome.pending.count) }) })
    } else if (outcome.status === 'cancelled') setMessage({ kind: 'info', text: t('backup.cancelled') })
    else if (outcome.status === 'blocked') {
      if (outcome.unrecoverable) {
        setMissing(outcome.unrecoverable)
        for (const entry of outcome.unrecoverable) supplied.current.delete(entry.key)
        setSuppliedNames(Object.fromEntries([...supplied.current].map(([key, file]) => [key, file.name])))
      }
      setMessage({ kind: 'error', text: fill(t('backup.failed'), { message: outcome.message }) })
    } else setMessage({ kind: 'error', text: fill(t('backup.failed'), { message: outcome.message }) })
  }

  // The folder picker needs the click itself: nothing is awaited before it
  const create = async (kind: 'folder' | 'download') => {
    setBusy(true)
    setMessage(null)
    try {
      const sink = kind === 'folder' ? await chooseFolderSink() : downloadSink()
      if (!sink) return setMessage({ kind: 'info', text: t('backup.cancelled') })
      finish(await createBackup({ source: createIdbSource(), storage: browserStorage(), sink, supplied: supplied.current }))
    } catch (error) {
      setMessage({ kind: 'error', text: fill(t('backup.failed'), { message: error instanceof Error ? error.message : String(error) }) })
    } finally {
      setBusy(false)
    }
  }

  const reselect = async (files: FileList | null) => {
    if (!files || files.length === 0 || !pending) return
    setBusy(true)
    setMessage(null)
    try {
      finish(await completeReselect({ source: createIdbSource(), storage: browserStorage() }, pending, filesToVolumeFiles(files)))
    } catch (error) {
      setMessage({ kind: 'error', text: fill(t('backup.failed'), { message: error instanceof Error ? error.message : String(error) }) })
    } finally {
      setBusy(false)
    }
  }

  // Restoring a backup: its volumes are checked as a set and every record is added back WITHOUT replacing anything that is already there
  const restore = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setBusy(true)
    setMessage(null)
    try {
      const result = await restoreBackup(filesToVolumeFiles(files), createIdbWriter())
      if (!result.ok) return setMessage({ kind: 'error', text: fill(t('backup.restoreFailed'), { message: result.message }) })
      const count = (status: string) => String(result.outcomes.filter(outcome => outcome.status === status).length)
      setMessage({ kind: result.outcomes.some(outcome => outcome.status === 'failed' || outcome.status === 'conflict') ? 'error' : 'ok', text: fill(t('backup.restored'), { restored: count('restored'), same: count('exists-same'), conflicts: count('conflict'), failed: count('failed'), relink: String(result.outcomes.filter(outcome => outcome.relink).length) }) })
      onVerified()
    } catch (error) {
      setMessage({ kind: 'error', text: fill(t('backup.restoreFailed'), { message: error instanceof Error ? error.message : String(error) }) })
    } finally {
      setBusy(false)
    }
  }

  const supply = (key: string, file: File | undefined) => {
    if (!file || busy) return
    if (!Number.isSafeInteger(file.size) || file.size <= 0) {
      supplied.current.delete(key)
      setSuppliedNames(Object.fromEntries([...supplied.current].map(([id, original]) => [id, original.name])))
      setMessage({ kind: 'error', text: t('backup.originalInvalid') })
      return
    }
    // Keep the original File as a lazy reference. The backup reads and checks bounded slices.
    supplied.current.set(key, file)
    setSuppliedNames(current => ({ ...current, [key]: file.name }))
    setMessage(null)
  }

  const why = gate.reason === 'guarantee-revoked' ? t('backup.revoked') : gate.reason === 'inventory-failed' ? t('backup.inventoryFailed') : t('backup.intro')
  return (
    <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)' }} data-testid="backup-section" data-gate={gate.reason}>
      <strong>{t('backup.title')}</strong>
      {!done && <p style={{ margin: '6px 0' }}>{why}</p>}
      <p style={{ margin: '6px 0', opacity: 0.8 }}>{t('backup.handleNote')} {t('backup.linkedNote')}</p>
      {!done && missing.length > 0 && (
        <div data-testid="backup-unrecoverable">
          <p role="alert" style={{ margin: '6px 0' }}>{t('backup.unrecoverable')}</p>
          {missing.map(entry => (
            <label key={entry.key} style={{ display: 'block', margin: '4px 0' }}>
              {fill(t('backup.supply'), { name: entry.name })}{' '}
              <input type="file" data-testid="backup-supply-input" disabled={busy} onChange={event => {
                supply(entry.key, event.currentTarget.files?.[0])
                event.currentTarget.value = ''
              }} />
              {suppliedNames[entry.key] ? ` — ${fill(t('backup.originalSelected'), { name: suppliedNames[entry.key] })}` : ''}
            </label>
          ))}
        </div>
      )}
      <div style={{ display: done ? 'none' : 'flex', gap: 8, flexWrap: 'wrap' }}>
        {canWriteFolder() && (
          <button type="button" style={button} disabled={busy} data-testid="backup-create-folder" onClick={() => void create('folder')}>
            {t('backup.createFolder')}
          </button>
        )}
        <button type="button" style={button} disabled={busy} data-testid="backup-create-download" onClick={() => void create('download')}>
          {t('backup.createDownload')}
        </button>
        <label style={{ ...button, display: 'inline-block' }}>
          {t('backup.restore')}
          <input type="file" accept=".zip" multiple hidden disabled={busy} data-testid="backup-restore-input" onChange={event => void restore(event.target.files)} />
        </label>
        {pending && (
          <label style={{ ...button, display: 'inline-block' }}>
            {t('backup.reselect')}
            <input type="file" accept=".zip" multiple hidden disabled={busy} data-testid="backup-reselect-input" onChange={event => void reselect(event.target.files)} />
          </label>
        )}
      </div>
      {busy && <p role="status" style={{ margin: '6px 0' }}>{t('backup.working')}</p>}
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} style={{ margin: '6px 0' }} data-testid="backup-result" data-kind={message.kind}>
          {message.text}
        </p>
      )}
    </div>
  )
}
