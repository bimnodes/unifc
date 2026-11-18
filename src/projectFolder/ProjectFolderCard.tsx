import { useEffect, type JSX } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { chooseProjectFolder, dropForeignFolder, folderSupported, useFolderState } from './projectFolderStore.ts'

// Export tab: where the person chooses the folder of the project on their own disk
// `projectId`: GlobalId of the open project. A folder chosen for another project is dropped when this one shows.
export function ProjectFolderCard({ projectId }: { projectId: string }): JSX.Element {
  const { t } = useLanguage()
  const state = useFolderState(projectId)
  useEffect(() => void dropForeignFolder(projectId), [projectId])
  const supported = folderSupported()

  const message = (): string => {
    if (!supported) return t('folder.unsupported')
    if (state.phase === 'working') return t('folder.working')
    if (state.phase === 'failed') return t(`folder.error.${state.code}`)
    if (state.phase === 'ready') {
      const kept = state.existingEntries + state.existingProjectEntries
      const where = t(state.created ? 'folder.ready.created' : 'folder.ready.existing').replace('{name}', state.folderName)
      return kept > 0 ? `${where} ${t('folder.ready.kept').replace('{count}', String(kept))}` : where
    }
    return t('folder.hint')
  }

  const failed = state.phase === 'failed'

  return (
    <section className="ps-card ps-folder" data-folder-phase={supported ? state.phase : 'unsupported'}>
      <h3>{t('folder.title')}</h3>
      <p className={failed ? 'ps-folder-msg error' : 'ps-folder-msg'} role={failed ? 'alert' : 'status'}>
        {message()}
      </p>
      {supported && (
        <button className="ps-folder-btn" disabled={state.phase === 'working'} onClick={() => void chooseProjectFolder(projectId)}>
          {t(state.phase === 'ready' ? 'folder.change' : 'folder.choose')}
        </button>
      )}
      <p className="ps-folder-note">{t('folder.note')}</p>
    </section>
  )
}
