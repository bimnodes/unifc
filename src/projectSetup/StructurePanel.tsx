import { useLanguage } from '../hooks/useLanguage'
import { SidePanel } from './SidePanel'
import { StructureView } from './StructureView'

export function StructurePanel({ ifcBytes }: { ifcBytes: Uint8Array }) {
  const { t } = useLanguage()

  return (
    <SidePanel
      // Hierarchy: project on top, three levels below it
      icon={['M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6z', 'M12 8v4M6 16v-2a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v2']}
      title={t('structure.title')}
      openLabel={t('structure.open')}
      closeLabel={t('structure.close')}
      defaultOpen={false}
    >
      <StructureView ifcBytes={ifcBytes} />
    </SidePanel>
  )
}
