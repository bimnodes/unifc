import { useLanguage } from './hooks/useLanguage'
import './LoadingScreen.css'

export function LoadingScreen() {
  const { t } = useLanguage()

  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <div className="loading-spinner" aria-hidden="true" />
      <span>{t('loading')}</span>
    </div>
  )
}
