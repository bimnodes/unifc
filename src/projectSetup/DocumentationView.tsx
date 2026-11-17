import { useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { ComingSoonView } from './ComingSoonView'
import { DocumentsView } from './DocumentsView'
import { Tabs } from './Tabs'

type DocsTab = 'schedules' | 'calc' | 'documents'

// Documentation: the planning tables (Planungstabellen) and the calculations, which used to be a section of their own,
// next to the documents the file lists
export function DocumentationView({ ifcBytes }: { ifcBytes: Uint8Array }) {
  const { t } = useLanguage()
  const [tab, setTab] = useState<DocsTab>('schedules')
  const tabs = [
    { id: 'schedules', label: t('docs.tab.schedules') },
    { id: 'calc', label: t('calc.title') },
    { id: 'documents', label: t('docs.tab.documents') },
  ] as const

  return (
    <div className="ps-tabbed">
      <Tabs tabs={tabs} active={tab} onChange={setTab} testId="docs-tab" />
      {tab === 'schedules' && <ComingSoonView descriptionKey="docs.schedules.desc" />}
      {tab === 'calc' && <ComingSoonView descriptionKey="calc.desc" />}
      {tab === 'documents' && <DocumentsView ifcBytes={ifcBytes} />}
    </div>
  )
}
