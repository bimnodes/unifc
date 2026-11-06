import { useLanguage } from '../hooks/useLanguage'
import { DocumentsView } from './DocumentsView'
import { SidePanel } from './SidePanel'

export function DocumentsPanel({ ifcBytes }: { ifcBytes: Uint8Array }) {
  const { t } = useLanguage()

  return (
    <SidePanel
      icon={['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5M9 13h6M9 17h6']}
      title={t('docs.title')}
      openLabel={t('docs.open')}
      closeLabel={t('docs.close')}
      defaultOpen={false}
    >
      <DocumentsView ifcBytes={ifcBytes} />
    </SidePanel>
  )
}
