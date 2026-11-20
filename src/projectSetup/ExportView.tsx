import { useLanguage } from '../hooks/useLanguage'
import type { JSX } from 'react'
import { Suspense, lazy, useMemo } from 'react'
import { ProjectFolderCard } from '../projectFolder/ProjectFolderCard'
import { readProjectId } from './ifcPlans'
import type { VersionSource } from './versionSource'

// P1-04f-2 (D19, D25): the ONE bridge to the experimental folder store. In development (`npm run dev`) and in builds made with VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE=1 the card
// of the versioned folder REPLACES the P1-03 one (never both: one source of truth per build); in production nothing changes. The condition is written INLINE, here, on purpose: the
// bundler replaces it with `false` and removes the branch together with the dynamic `import()` and its chunk. No URL parameter, no `localStorage` and nothing else a person could
// switch on in production. `npm run check:dist` fails the production build if any of it is left.
const VersionedFolderCard = import.meta.env.DEV || import.meta.env.VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE === '1' ? lazy(() => import('../projectFolder/experimental/VersionedFolderCard')) : null

// `versionSource` (P1-04f-3): what the editor hands over to save versions; the experimental card takes its project identifier from it and from nothing else
export function ExportView({ ifcBytes, versionSource }: { ifcBytes: Uint8Array; versionSource?: VersionSource }): JSX.Element {
  const { t } = useLanguage()
  // The folder belongs to the project it was chosen for
  const projectId = useMemo(() => readProjectId(ifcBytes), [ifcBytes])

  const formats = [
    { id: 'pdf', label: 'PDF' },
    { id: 'csv', label: 'CSV' },
    { id: 'dwg', label: 'DWG' },
    { id: 'dxf', label: 'DXF' },
    { id: 'package', label: t('export.format.package') },
  ]

  const handleExport = (format: string) => {
    console.log(`Export as ${format}`)
    // Future implementation
  }

  return (
    <>
      {VersionedFolderCard ? (
        <Suspense fallback={null}>{versionSource && <VersionedFolderCard versionSource={versionSource} />}</Suspense>
      ) : (
        <ProjectFolderCard projectId={projectId} />
      )}
      <div className="ps-card ps-export">
        <div className="ps-export-grid">
          {formats.map(format => (
            <button
              key={format.id}
              className="ps-export-btn"
              onClick={() => handleExport(format.id)}
              title={t(`export.format.${format.id}.desc`)}
            >
              <div className="ps-export-badge">{renderFormatIcon(format.id)}</div>
              <span className="ps-export-label">{format.label}</span>
              <span className="ps-export-arrow">⟶</span>
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

function renderFormatIcon(format: string) {
  const iconProps = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'white',
    strokeWidth: '2',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }

  const icons: Record<string, JSX.Element> = {
    pdf: (
      <svg {...iconProps}>
        <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
        <polyline points="13 2 13 9 20 9" />
        <path d="M9 16h6M9 12h4" />
      </svg>
    ),
    csv: (
      <svg {...iconProps}>
        <rect x="4" y="4" width="16" height="16" rx="1" />
        <line x1="8" y1="9" x2="8" y2="15" />
        <line x1="12" y1="9" x2="12" y2="15" />
        <line x1="16" y1="9" x2="16" y2="15" />
        <line x1="4" y1="12" x2="20" y2="12" />
      </svg>
    ),
    dwg: (
      <svg {...iconProps}>
        <rect x="3" y="5" width="18" height="14" rx="1" />
        <line x1="6" y1="5" x2="6" y2="19" />
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="18" y1="5" x2="18" y2="19" />
        <line x1="3" y1="12" x2="21" y2="12" />
      </svg>
    ),
    dxf: (
      <svg {...iconProps}>
        <rect x="3" y="3" width="18" height="18" rx="1" />
        <path d="M7 9h3M7 12h2M7 15h3M12 9h4v6h-4" />
      </svg>
    ),
    package: (
      <svg {...iconProps}>
        <path d="M12 2L3 7v10a2 2 0 0 0 1 1.73l8 4.6a2 2 0 0 0 2 0l8-4.6a2 2 0 0 0 1-1.73V7l-9-5z" />
        <polyline points="3.27 6.96 12 11.01 20.73 6.96" />
        <line x1="12" y1="22" x2="12" y2="12" />
      </svg>
    ),
  }

  return icons[format] || icons.package
}
