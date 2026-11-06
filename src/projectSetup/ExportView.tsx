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
            <span className="ps-export-icon">{getFormatIcon(format.id)}</span>
            <span className="ps-export-label">{format.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function getFormatIcon(format: string): string {
  const icons: Record<string, string> = {
    pdf: '📄',
    csv: '📊',
    dwg: '🏗️',
    dxf: '🎨',
    package: '📦',
  }
  return icons[format] || '📁'
}
