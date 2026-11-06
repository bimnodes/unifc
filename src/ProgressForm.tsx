import './ProgressForm.css'

export type ProgressStage = 'preparing' | 'loading-geometry' | 'processing-spaces' | 'complete'

interface ProgressFormProps {
  stage: ProgressStage
  isVisible: boolean
}

const stageLabels: Record<ProgressStage, string> = {
  'preparing': 'Preparando archivo...',
  'loading-geometry': 'Cargando geometría...',
  'processing-spaces': 'Procesando espacios...',
  'complete': '¡Listo!'
}

export function ProgressForm({ stage, isVisible }: ProgressFormProps) {
  if (!isVisible) return null

  return (
    <div className="progress-overlay">
      <div className="progress-form">
        <div className="progress-spinner" />
        <p className="progress-text">{stageLabels[stage]}</p>
        <div className="progress-bar">
          <div
            className="progress-fill"
            style={{
              width: stage === 'complete' ? '100%' : stage === 'processing-spaces' ? '75%' : stage === 'loading-geometry' ? '50%' : '25%'
            }}
          />
        </div>
      </div>
    </div>
  )
}
