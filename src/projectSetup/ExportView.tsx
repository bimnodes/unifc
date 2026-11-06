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
    strokeWidth: '1.8',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }

  const icons: Record<string, JSX.Element> = {
    pdf: (
      <svg {...iconProps}>
        {/* 3D isometric document */}
        <path d="M4 5h12v13H4z" fill="currentColor" opacity="0.1" />
        <path d="M6 3h10v12H6z" />
        <path d="M16 3l2 2v12l-2-2z" />
        <path d="M18 5v12" />
        {/* Content lines */}
        <line x1="9" y1="8" x2="13" y2="8" strokeWidth="1.5" />
        <line x1="9" y1="11" x2="13" y2="11" strokeWidth="1.5" />
        <line x1="9" y1="14" x2="12" y2="14" strokeWidth="1.5" />
        {/* Red accent for PDF */}
        <circle cx="8" cy="9" r="1.5" fill="currentColor" opacity="0.6" />
      </svg>
    ),
    csv: (
      <svg {...iconProps}>
        {/* 3D isometric grid/table */}
        <path d="M4 6h14v10H4z" fill="currentColor" opacity="0.1" />
        <path d="M4 6h14M4 10h14M4 14h14M8 6v10M12 6v10M16 6v10" strokeWidth="1.5" />
        {/* 3D depth */}
        <path d="M18 4l1 2v10l-1-2z" opacity="0.4" />
        <line x1="19" y1="6" x2="19" y2="16" opacity="0.4" />
      </svg>
    ),
    dwg: (
      <svg {...iconProps}>
        {/* 3D isometric blueprint */}
        <path d="M3 7h16v11H3z" fill="currentColor" opacity="0.08" />
        <rect x="3" y="7" width="16" height="11" />
        {/* Grid lines */}
        <line x1="7" y1="7" x2="7" y2="18" strokeWidth="1.2" opacity="0.7" />
        <line x1="11" y1="7" x2="11" y2="18" strokeWidth="1.2" opacity="0.7" />
        <line x1="15" y1="7" x2="15" y2="18" strokeWidth="1.2" opacity="0.7" />
        <line x1="3" y1="11" x2="19" y2="11" strokeWidth="1.2" opacity="0.7" />
        <line x1="3" y1="14" x2="19" y2="14" strokeWidth="1.2" opacity="0.7" />
        {/* Corner accent */}
        <circle cx="5" cy="9" r="1" fill="currentColor" />
      </svg>
    ),
    dxf: (
      <svg {...iconProps}>
        {/* 3D isometric technical */}
        <path d="M4 5h14v13H4z" fill="currentColor" opacity="0.08" />
        <rect x="4" y="5" width="14" height="13" />
        {/* Technical lines */}
        <path d="M7 9l3-2l3 2l-3 2z" strokeWidth="1.5" />
        <path d="M7 13l3-2l3 2l-3 2z" strokeWidth="1.5" />
        <line x1="10" y1="11" x2="10" y2="11" strokeWidth="2" />
        {/* 3D depth lines */}
        <line x1="18" y1="5" x2="19" y2="4" opacity="0.4" />
        <line x1="18" y1="18" x2="19" y2="17" opacity="0.4" />
      </svg>
    ),
    package: (
      <svg {...iconProps}>
        {/* 3D isometric box */}
        <path d="M12 2l7 4v8l-7 4-7-4V6z" />
        <path d="M12 10L5 6M12 10l7-4" strokeWidth="1.5" />
        <path d="M12 2v8" strokeWidth="1.5" />
        {/* Fold detail */}
        <path d="M9 5h6" opacity="0.5" strokeWidth="1.2" />
        {/* 3D shading */}
        <path d="M5 6l7 4v8l-7-4z" fill="currentColor" opacity="0.05" />
      </svg>
    ),
  }

  return icons[format] || icons.package
}
