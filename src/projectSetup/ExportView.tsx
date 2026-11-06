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
            className="ps-export-btn"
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
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <text x="12" y="14" textAnchor="middle" fontSize="6" fontWeight="bold" fill="currentColor">PDF</text>
      </svg>
    ),
    csv: (
      <svg {...iconProps}>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <line x1="9" y1="9" x2="9" y2="15" />
        <line x1="12" y1="9" x2="12" y2="15" />
        <line x1="15" y1="9" x2="15" y2="15" />
        <line x1="3" y1="12" x2="21" y2="12" />
      </svg>
    ),
    dwg: (
      <svg {...iconProps}>
        <path d="M3 6h18M3 12h18M3 18h18M6 6v12M12 6v12M18 6v12" strokeWidth="1.5" />
        <circle cx="4.5" cy="4.5" r="1.5" fill="currentColor" />
      </svg>
    ),
    dxf: (
      <svg {...iconProps}>
        <path d="M3 3h18v18H3z" />
        <path d="M7 9h4M7 12h3M7 15h4M13 9h4v6h-4" strokeWidth="1.5" />
      </svg>
    ),
    package: (
      <svg {...iconProps}>
        <line x1="16.5" y1="9.4" x2="7.5" y2="4.21" />
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </svg>
    ),
  }

  return icons[format] || icons.package
}
