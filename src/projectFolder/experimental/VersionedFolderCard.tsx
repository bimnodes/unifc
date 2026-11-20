import type { JSX } from 'react'
import { useLanguage } from '../../hooks/useLanguage'
import { canPickFolder } from '../folderAccess.ts'
import { cardModel } from './messages.ts'
import { experimentalText } from './locales/index.ts'
import { useVersionedFolder } from './useVersionedFolder.ts'

// P1-04f-2 — EXPERIMENTAL zone: the card that replaces the P1-03 folder card in development and in test builds only (D19, D25). It reuses the CSS classes of the P1-03 card (no design
// change). This delivery is the GATE: it shows the initial state and nothing else — no buttons, no save flow (P1-04f-3 adds them). It is loaded with one dynamic `import()` from
// `ExportView.tsx`, so it is not in the production build.
export default function VersionedFolderCard({ projectId }: { projectId: string }): JSX.Element {
  const { language } = useLanguage()
  const state = useVersionedFolder(projectId)
  const model = cardModel({ supported: canPickFolder(), projectId, phase: state.phase })

  return (
    <section className="ps-card ps-folder" data-folder-store-phase={model.phase}>
      <h3>{experimentalText(language, 'folderStore.title')}</h3>
      <p className="ps-folder-msg" role="status">
        {experimentalText(language, model.key, { phase: model.phase })}
      </p>
      <p className="ps-folder-note">{experimentalText(language, 'folderStore.note')}</p>
    </section>
  )
}
