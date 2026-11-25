import { useMemo, useState, type JSX } from 'react'
import { useLanguage } from '../../hooks/useLanguage'
import type { VersionSource } from '../../projectSetup/versionSource.ts'
import { canPickFolder } from '../folderAccess.ts'
import type { PackageResource } from '../storage/packageFormat.ts'
import type { OpenResult } from '../storage/openVerified.ts'
import { controller, versions as versionModule } from './controller.ts'
import { renderLine } from './locales/index.ts'
import { experimentalText } from './locales/index.ts'
import { exportFlow, identificationsOf, importFlow, importGate, inspectPackageFlow, listVersionsFlow, openVersionFlow, readPackageFile, restoreFlow, withIdentification, type InspectResult } from './packagesFlow.ts'
import { flowDeps } from './packagesDeps.ts'
import { describeExport, describeImport, describePackage, describeRelink, describeRestore, describeVerdict, describeVersions, inspectFailure, relinkActions, versionRow, type Line } from './packagesView.ts'
import { applyRelink, judgeRelink, readRelinkFile, storeTargetOf, type RelinkVerdict } from './relink.ts'
import type { RestoreOutcome } from './restoreApply.ts'
import { restoreKey } from './restorePlan.ts'

// P1-06c.3 — EXPERIMENTAL zone: the packages section of the experimental folder card. It is loaded inside the card (one dynamic import from `ExportView.tsx`, behind the build-time flag),
// so it is not in the production build. It decides nothing: every sentence comes from `packagesView.ts` (which only says what the data says), every operation from `packagesFlow.ts`.
// `choose` is called FIRST in the click that imports, with nothing awaited before it: the browser's folder dialog needs the user's gesture.

type Loaded = { name: string; bytes: Uint8Array; looked: Extract<InspectResult, { ok: true }> }
type Candidate = { file: File; verdict: RelinkVerdict; confirmed: boolean; sharedName: boolean; sharedAccepted: boolean }

function download(data: Uint8Array, fileName: string) {
  const blob = new Blob([data as BlobPart], { type: 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export default function PackagesSection({ versionSource }: { versionSource: VersionSource }): JSX.Element {
  const { language } = useLanguage()
  const text = (key: string, values?: Record<string, string>) => experimentalText(language, key, values ?? {})
  const show = (lines: Line[]) =>
    lines.map((line, index) => (
      <p key={`${line.key}-${index}`} className="ps-folder-msg" role={line.alert ? 'alert' : undefined}>
        {renderLine(language, line)}
      </p>
    ))
  const projectId = versionSource.projectId
  const folderPickerAvailable = canPickFolder()
  const [busy, setBusy] = useState(false)
  const [versionList, setVersionList] = useState<OpenResult | null | undefined>(undefined)
  const [exportLines, setExportLines] = useState<Line[]>([])
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadLines, setLoadLines] = useState<Line[]>([])
  const [importLines, setImportLines] = useState<Line[]>([])
  const [restore, setRestore] = useState<RestoreOutcome[] | null>(null)
  const [restoreLines, setRestoreLines] = useState<Line[]>([])
  const [candidates, setCandidates] = useState<Record<string, Candidate>>({})
  const [relinkLines, setRelinkLines] = useState<Record<string, Line[]>>({})
  const [failure, setFailure] = useState<Line[]>([])
  // D-C1: a plan is stored under the Identification of its reference, read from the IFC of the package (the manifest does not carry it for plans)
  const identifications = useMemo(() => (loaded ? identificationsOf(loaded.looked.package) : new Map<string, string>()), [loaded])

  // Whatever throws is SHOWN (and never left as an unhandled rejection): the person is told to check the folder and the files
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setFailure([])
    try {
      await work()
    } catch (error) {
      setFailure([{ key: 'packages.fail.unexpected', values: { detail: error instanceof Error ? error.message : String(error) }, alert: true }])
    } finally {
      setBusy(false)
    }
  }

  // ---- versions of the linked folder
  const verifyHistory = () => run(async () => setVersionList(await listVersionsFlow(flowDeps, projectId, { verifyChain: true })))
  const downloadVersion = (version: { generation: number; commitId: string }) =>
    run(async () => {
      const opened = await openVersionFlow(flowDeps, projectId, version)
      if (opened && opened.status === 'opened') download(opened.bytes, `${projectId.slice(0, 8)}-v${opened.version.generation}.ifc`)
      else setVersionList(opened)
    })

  // ---- export
  const exportAs = (kind: 'versions' | 'project') =>
    run(async () => {
      const result = await exportFlow(flowDeps, projectId, kind)
      setExportLines(describeExport(result))
      if (result.ok) download(result.bytes, `${projectId.slice(0, 8)}.${result.fileNameSuffix}`)
    })

  // ---- a package chosen by the person: inspected, nothing else
  const pickPackage = (file: File | undefined) =>
    run(async () => {
      // A dialog that was cancelled changes nothing
      if (!file) return
      setImportLines([])
      setRestore(null)
      setRestoreLines([])
      setCandidates({})
      setRelinkLines({})
      // The size is checked BEFORE the file is read (an oversized file is never read), then the whole package is verified as always
      const read = await readPackageFile(file)
      if (!read.ok) {
        setLoaded(null)
        setLoadLines([inspectFailure(read)])
        return
      }
      const bytes = read.bytes
      const looked = await inspectPackageFlow(bytes)
      if (!looked.ok) {
        setLoaded(null)
        setLoadLines([inspectFailure(looked)])
        return
      }
      setLoaded({ name: file.name, bytes, looked })
      setLoadLines(describePackage(looked.inspection, looked.description))
    })

  // ---- import into an empty folder: the folder is chosen FIRST, in the gesture of this click
  const importIt = () => {
    if (!loaded?.looked.inspection.policy.canImportToFolder || !canPickFolder()) return
    const chosen = versionModule.choose(versionSource, { deferReplacement: true })
    void run(async () => {
      if (chosen === null) return setImportLines(describeImport({ ok: false, cause: 'busy' }))
      const picked = await chosen
      // An empty bound folder, or the one recoverable state (an earlier import of this folder that was interrupted: `blocked`, `head-no-valid-head`): the controller decides the rest
      const gate = importGate(controller.binding.getState(projectId), picked)
      if (!gate.ok) return setImportLines(describeImport({ ok: false, cause: gate.cause }))
      const result = await importFlow(flowDeps, projectId, loaded.bytes)
      setImportLines(describeImport(result.ok ? { ok: true } : { ok: false, cause: result.cause }, loaded.looked.package.versions.length))
      if (result.ok && loaded.looked.inspection.kind === 'project') await restoreWith({})
    })
  }

  // ---- the files of an imported project package: only what is safe is stored; the rest stays pending, with its reason
  const restoreWith = async (choose: Record<string, string>) => {
    if (!loaded) return
    const result = await restoreFlow(flowDeps, projectId, loaded.looked.package, { choose })
    setRestoreLines(describeRestore(result))
    setRestore(result.ok ? result.outcomes : null)
  }

  // ---- relink: a file chosen for a pending resource; the verdict first, then (maybe) the confirmation
  const chooseFile = (resource: PackageResource, file: File | undefined) =>
    run(async () => {
      if (!file) return
      const read = await readRelinkFile(resource, file)
      if (!read.ok) {
        setCandidates(current => {
          const remaining = { ...current }
          delete remaining[resource.referenceId]
          return remaining
        })
        setRelinkLines(current => ({ ...current, [resource.referenceId]: [{ key: `packages.relink.${read.cause}`, values: { max: read.maxMiB }, alert: true }] }))
        return
      }
      const verdict = await judgeRelink(resource, { name: file.name, bytes: read.bytes })
      const resources = (loaded?.looked.package.manifest.resources ?? []) as PackageResource[]
      const sharedName = resources.some(other => other.referenceId !== resource.referenceId && storeTargetOf(other) === storeTargetOf(resource) && other.name === resource.name)
      setCandidates(current => ({ ...current, [resource.referenceId]: { file, verdict, confirmed: false, sharedName, sharedAccepted: false } }))
      setRelinkLines(current => ({ ...current, [resource.referenceId]: describeVerdict(verdict) }))
    })
  const associate = (resource: PackageResource) =>
    run(async () => {
      const candidate = candidates[resource.referenceId]
      if (!candidate || !loaded) return
      const read = await readRelinkFile(resource, candidate.file)
      if (!read.ok) {
        setRelinkLines(current => ({ ...current, [resource.referenceId]: [{ key: `packages.relink.${read.cause}`, values: { max: read.maxMiB }, alert: true }] }))
        return
      }
      const result = await applyRelink(flowDeps.plans, projectId, withIdentification(resource, identifications), { name: candidate.file.name, bytes: read.bytes }, candidate.verdict, {
        siblings: (loaded.looked.package.manifest.resources ?? []) as PackageResource[],
        confirmed: candidate.confirmed,
        // A name that several references share is given to a file only with its OWN, separate consent
        acceptSharedName: candidate.sharedName && candidate.sharedAccepted,
      })
      setRelinkLines(current => ({ ...current, [resource.referenceId]: describeRelink(result) }))
    })

  const pending = (loaded?.looked.description.pending ?? []).filter(resource => storeTargetOf(resource) !== null)
  const collisions = (restore ?? []).filter(outcome => outcome.status === 'blocked' && outcome.reason === 'name-collision')
  const canImport = loaded?.looked.inspection.policy.canImportToFolder === true

  return (
    <section className="ps-card ps-folder" data-packages-section>
      <h3>{text('packages.title')}</h3>
      <p className="ps-folder-note">{text('packages.note.experimental')}</p>

      {show(failure)}

      <h4>{text('packages.versions.heading')}</h4>
      <button type="button" className="ps-folder-btn" disabled={busy || projectId === ''} data-packages-action="verifyHistory" onClick={() => void verifyHistory()}>
        {text('packages.versions.verifyHistory')}
      </button>
      {versionList !== undefined && show(describeVersions(versionList))}
      {versionList && versionList.status === 'opened' &&
        versionList.versions.map(version => (
          <p key={version.commitId} className="ps-folder-msg">
            {renderLine(language, versionRow(version))}{' '}
            <button type="button" className="ps-folder-btn" disabled={busy} data-packages-action="downloadVersion" onClick={() => void downloadVersion(version)}>
              {text('packages.versions.download')}
            </button>
          </p>
        ))}

      <h4>{text('packages.export.heading')}</h4>
      <button type="button" className="ps-folder-btn" disabled={busy || projectId === ''} data-packages-action="exportVersions" onClick={() => void exportAs('versions')}>
        {text('packages.export.versions')}
      </button>
      <button type="button" className="ps-folder-btn" disabled={busy || projectId === ''} data-packages-action="exportProject" onClick={() => void exportAs('project')}>
        {text('packages.export.project')}
      </button>
      {show(exportLines)}

      <h4>{text('packages.import.heading')}</h4>
      <label className="ps-folder-msg">
        {text('packages.import.pick')} <input type="file" accept=".zip" disabled={busy} data-packages-input="package" onChange={event => void pickPackage(event.target.files?.[0])} />
      </label>
      {show(loadLines)}
      {loaded && canImport && (
        <>
          <button type="button" className="ps-folder-btn" disabled={busy || projectId === '' || !folderPickerAvailable} aria-describedby={!folderPickerAvailable ? 'packages-import-unavailable' : undefined} data-packages-action="import" onClick={importIt}>
            {text('packages.import.button')}
          </button>
          {!folderPickerAvailable && <p id="packages-import-unavailable" className="ps-folder-msg">{text('packages.import.noFolderPicker')}</p>}
        </>
      )}
      {show(importLines)}

      {restore !== null && (
        <>
          <h4>{text('packages.restore.heading')}</h4>
          {show(restoreLines)}
          {collisions.map(outcome => (
            <button key={outcome.resource.referenceId} type="button" className="ps-folder-btn" disabled={busy} data-packages-action="chooseForName" onClick={() => void run(() => restoreWith({ [restoreKey('plan', outcome.resource.name)]: outcome.resource.referenceId }))}>
              {text('packages.restore.chooseThis')}: {outcome.resource.name} ({outcome.resource.levelName ?? '—'})
            </button>
          ))}
        </>
      )}

      {pending.length > 0 && canImport && importLines.some(line => line.key === 'packages.import.done') && (
        <>
          <h4>{text('packages.relink.heading')}</h4>
          {pending.map(resource => {
            const candidate = candidates[resource.referenceId]
            const actions = candidate ? relinkActions(candidate.verdict, candidate.sharedName) : null
            return (
              <div key={resource.referenceId} data-packages-resource={resource.referenceId}>
                <label className="ps-folder-msg">
                  {text('packages.relink.pick', { name: resource.name })} <input type="file" disabled={busy} onChange={event => void chooseFile(resource, event.target.files?.[0])} />
                </label>
                {relinkLines[resource.referenceId] && show(relinkLines[resource.referenceId])}
                {candidate && actions && actions.associate && (
                  <>
                    {actions.needsSharedNameChoice && <p className="ps-folder-msg" role="alert">{text('packages.relink.sharedName')}</p>}
                    {actions.needsConfirmation && (
                      <label className="ps-folder-msg">
                        <input type="checkbox" checked={candidate.confirmed} onChange={event => setCandidates(current => ({ ...current, [resource.referenceId]: { ...candidate, confirmed: event.target.checked } }))} /> {text('packages.relink.confirm')}
                      </label>
                    )}
                    {actions.needsSharedNameChoice && (
                      <label className="ps-folder-msg">
                        <input type="checkbox" checked={candidate.sharedAccepted} onChange={event => setCandidates(current => ({ ...current, [resource.referenceId]: { ...candidate, sharedAccepted: event.target.checked } }))} /> {text('packages.relink.acceptSharedName')}
                      </label>
                    )}
                    <button type="button" className="ps-folder-btn" disabled={busy || (actions.needsConfirmation && !candidate.confirmed) || (actions.needsSharedNameChoice && !candidate.sharedAccepted)} data-packages-action="associate" onClick={() => void associate(resource)}>
                      {text('packages.relink.associate')}
                    </button>
                  </>
                )}
              </div>
            )
          })}
        </>
      )}
    </section>
  )
}
