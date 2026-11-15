import { useLanguage } from './hooks/useLanguage'
import './ProgressForm.css'

export type ProgressStage = 'preparing' | 'loading-geometry' | 'processing-spaces' | 'complete'

interface ProgressFormProps {
  stage: ProgressStage
  isVisible: boolean
}

const stageKeys: Record<ProgressStage, string> = {
  'preparing': 'progress.preparing',
  'loading-geometry': 'progress.loadingGeometry',
  'processing-spaces': 'progress.processingSpaces',
  'complete': 'progress.complete',
}

export function ProgressForm({ stage, isVisible }: ProgressFormProps) {
  const { t } = useLanguage()

  if (!isVisible) return null

  return (
    <div className="progress-overlay">
      <div className="progress-form">
        <div className="progress-spinner" />
        <p className="progress-text">{t(stageKeys[stage])}</p>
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
