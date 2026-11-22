import type { JSX } from 'react'
import { useLanguage } from '../../hooks/useLanguage'
import type { VersionSource } from '../../projectSetup/versionSource.ts'
import { noticeKeys, type ButtonId, type Line } from './messages.ts'
import { experimentalText } from './locales/index.ts'
import { useVersionedFolder } from './useVersionedFolder.ts'
import { versions } from './controller.ts'
import PackagesSection from './PackagesSection.tsx'

// P1-04f-3 — EXPERIMENTAL zone: the card that replaces the P1-03 folder card in development and in test builds only (D19, D25). It reuses the CSS classes of the P1-03 card (no design
// change). It is loaded with ONE dynamic `import()` from `ExportView.tsx`, so it is not in the production build.
//
// The identifier of the project is `versionSource.projectId` and nothing else (F23): never a second reading of the bytes. Every button calls the version module DIRECTLY from its
// `onClick` — `choose` and `reconnect` must run inside the user's gesture, so nothing is awaited before the controller is called. The card keeps no state of its own.
export default function VersionedFolderCard({ versionSource }: { versionSource: VersionSource }): JSX.Element {
  const { language } = useLanguage()
  const { view, entry } = useVersionedFolder(versionSource)
  const text = (line: Line) => experimentalText(language, line.key, line.values ?? {})

  const actions: Record<ButtonId, () => void> = {
    choose: () => void versions.choose(versionSource),
    chooseOther: () => void versions.choose(versionSource),
    reconnect: () => void versions.reconnect(versionSource),
    check: () => void versions.check(versionSource),
    adopt: () => void versions.adopt(versionSource),
    planMigration: () => void versions.planMigration(versionSource),
    confirmMigration: () => void versions.confirmMigration(versionSource),
    confirmAdvance: () => void versions.confirmAdvance(versionSource),
    saveVersion: () => void versions.saveVersion(versionSource),
    checkAttempt: () => void versions.checkAttempt(versionSource),
    retrySame: () => void versions.retrySame(versionSource),
    finishSame: () => void versions.retrySame(versionSource),
    saveNew: () => versions.askNew(versionSource, true),
    confirmSaveNew: () => void versions.saveNew(versionSource),
    cancelSaveNew: () => versions.askNew(versionSource, false),
  }
  const notice = entry.notice ? noticeKeys(entry.notice) : null

  return (
    <>
    <section className="ps-card ps-folder" data-folder-store-phase={view.phase}>
      <h3>{experimentalText(language, 'folderStore.title')}</h3>
      <p className="ps-folder-msg" role="status">
        {text(view.message)}
      </p>
      {view.lines.map((line, index) => (
        <p key={`${line.key}-${index}`} className="ps-folder-msg" role={line.alert ? 'alert' : undefined}>
          {text(line)}
        </p>
      ))}
      {notice && (
        <p className="ps-folder-msg" role={notice.role} data-folder-store-notice={entry.notice?.key}>
          {experimentalText(language, notice.key, notice.values)}
          {notice.partialKey ? ` ${experimentalText(language, notice.partialKey)}` : ''}
        </p>
      )}
      {view.buttons.map(button => (
        <button key={button.id} type="button" className="ps-folder-btn" data-folder-store-action={button.id} disabled={button.disabled} onClick={actions[button.id]}>
          {experimentalText(language, `folderStore.button.${button.id}`)}
        </button>
      ))}
      <p className="ps-folder-note">{experimentalText(language, 'folderStore.chromeNote')}</p>
      <p className="ps-folder-note">{experimentalText(language, 'folderStore.note')}</p>
    </section>
    {/* P1-06c.3: packages (experimental, same chunk) */}
    <PackagesSection key={`${versionSource.sessionId}|${versionSource.projectId}`} versionSource={versionSource} />
    </>
  )
}
