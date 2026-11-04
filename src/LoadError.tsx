import { Component, type ReactNode } from 'react'
import { useLanguage } from './hooks/useLanguage'
import './LoadingScreen.css'

// Reload (not retry): a failed dynamic import() stays cached in the module map.
export function LoadError() {
  const { t } = useLanguage()

  return (
    <div className="loading-screen" role="alert">
      <span>{t('loadError')}</span>
      <button type="button" className="load-error-button" onClick={() => window.location.reload()}>
        {t('reload')}
      </button>
    </div>
  )
}

export class LoadErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: unknown) {
    console.error('UniFC load error:', error)
  }

  render() {
    return this.state.hasError ? <LoadError /> : this.props.children
  }
}
