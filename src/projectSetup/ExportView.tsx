import { useLanguage } from '../hooks/useLanguage'

export function ExportView() {
  const { t } = useLanguage()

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
    <div className="ps-card ps-export">
      <div className="ps-export-grid">
        {formats.map(format => (
          <button
            key={format.id}
            className={`ps-export-btn ps-export-${format.id}`}
            onClick={() => handleExport(format.id)}
            title={t(`export.format.${format.id}.desc`)}
          >
            <div className="ps-export-icon">{renderFormatIcon(format.id)}</div>
            <span className="ps-export-label">{format.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function renderFormatIcon(format: string) {
  const iconProps = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '2',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }

  const icons: Record<string, JSX.Element> = {
    pdf: (
      <svg {...iconProps}>
        <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" fill="currentColor" opacity="0.05" />
        <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
        <polyline points="13 2 13 9 20 9" />
        <line x1="9" y1="13" x2="15" y2="13" strokeWidth="1.8" />
        <line x1="9" y1="16" x2="15" y2="16" strokeWidth="1.8" />
        <line x1="9" y1="19" x2="12" y2="19" strokeWidth="1.8" />
        <circle cx="8" cy="13" r="1" fill="currentColor" />
      </svg>
    ),
    csv: (
      <svg {...iconProps}>
        <rect x="4" y="4" width="16" height="16" rx="1" fill="currentColor" opacity="0.05" />
        <rect x="4" y="4" width="16" height="16" rx="1" />
        <line x1="8" y1="8" x2="8" y2="16" strokeWidth="1.8" />
        <line x1="12" y1="8" x2="12" y2="16" strokeWidth="1.8" />
        <line x1="16" y1="8" x2="16" y2="16" strokeWidth="1.8" />
        <line x1="4" y1="12" x2="20" y2="12" strokeWidth="1.8" />
        <circle cx="6" cy="7" r="0.8" fill="currentColor" />
      </svg>
    ),
    dwg: (
      <svg {...iconProps}>
        <rect x="3" y="5" width="18" height="14" rx="1" fill="currentColor" opacity="0.05" />
        <rect x="3" y="5" width="18" height="14" rx="1" />
        <line x1="6" y1="5" x2="6" y2="19" strokeWidth="1.5" opacity="0.8" />
        <line x1="12" y1="5" x2="12" y2="19" strokeWidth="1.5" opacity="0.8" />
        <line x1="18" y1="5" x2="18" y2="19" strokeWidth="1.5" opacity="0.8" />
        <line x1="3" y1="12" x2="21" y2="12" strokeWidth="1.5" opacity="0.8" />
        <circle cx="5" cy="8" r="1" fill="currentColor" />
      </svg>
    ),
    dxf: (
      <svg {...iconProps}>
        <rect x="3" y="3" width="18" height="18" rx="1" fill="currentColor" opacity="0.05" />
        <rect x="3" y="3" width="18" height="18" rx="1" />
        <path d="M7 9h3M7 12h2M7 15h3" strokeWidth="1.8" />
        <path d="M13 9h4v6h-4" strokeWidth="1.8" />
        <circle cx="6" cy="6" r="0.8" fill="currentColor" />
      </svg>
    ),
    package: (
      <svg {...iconProps}>
        <path d="M12 2L3 7v10a2 2 0 0 0 1 1.73l8 4.6a2 2 0 0 0 2 0l8-4.6a2 2 0 0 0 1-1.73V7l-9-5z" fill="currentColor" opacity="0.05" />
        <path d="M12 2L3 7v10a2 2 0 0 0 1 1.73l8 4.6a2 2 0 0 0 2 0l8-4.6a2 2 0 0 0 1-1.73V7l-9-5z" />
        <polyline points="3.27 6.96 12 11.01 20.73 6.96" />
        <line x1="12" y1="22" x2="12" y2="12" />
        <circle cx="12" cy="12" r="1" fill="currentColor" />
      </svg>
    ),
  }

  return icons[format] || icons.package
}
