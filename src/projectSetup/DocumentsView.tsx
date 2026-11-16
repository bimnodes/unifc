import { useMemo } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { readDocuments } from './ifcStructure'
import { isProjectFileMark } from './projectFiles'

// IfcDocumentStatusEnum values that have a translation
const STATUSES = new Set(['draft', 'finaldraft', 'final', 'revision'])

export function DocumentsView({ ifcBytes }: { ifcBytes: Uint8Array }) {
  const { t } = useLanguage()
  const documents = useMemo(() => readDocuments(ifcBytes).filter(doc => !isProjectFileMark(doc.description)), [ifcBytes])

  if (documents.length === 0) return <p className="ps-empty">{t('docs.empty')}</p>

  return (
    <>
      {documents.map(doc => {
        const meta = [
          doc.identification,
          doc.revision && `${t('docs.revision')} ${doc.revision}`,
          doc.status && (STATUSES.has(doc.status) ? t(`docs.status.${doc.status}`) : doc.status),
        ].filter(Boolean)

        return (
          <article className="ps-card ps-doc" key={doc.id}>
            <h3>{doc.name || doc.identification || doc.location}</h3>
            {meta.length > 0 && <p className="ps-doc-meta">{meta.join(' · ')}</p>}
            {doc.description && <p>{doc.description}</p>}
            {doc.location && <p className="ps-doc-location">{doc.location}</p>}
          </article>
        )
      })}
    </>
  )
}
