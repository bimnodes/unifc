import { useEffect, useRef, useState } from 'react'
import { useLanguage } from './hooks/useLanguage'
import { LanguageSelector } from './LanguageSelector'
import { UniFCLogo } from './UniFCLogo'
import type { IfcFileHandle } from './fileAccess'
import './HomeScreen.css'

interface Project {
  id: string
  name: string
  dateModified: Date
  filePath?: string
}

interface HomeScreenProps {
  onCreateProject: () => void
  onOpenProject: (file: File, handle: IfcFileHandle | null) => void
  recentProjects?: Project[]
}

export function HomeScreen({ onCreateProject, onOpenProject, recentProjects = [] }: HomeScreenProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { language, t } = useLanguage()
  // The «open a project» card splits in two when the pointer is over it (it closes when the pointer leaves) or when it is clicked (it stays until a click outside or Escape): an existing project (an IFC file) or the Vorlage (template)
  const [opening, setOpening] = useState<null | 'hover' | 'click'>(null)
  const choosing = opening !== null
  const openCardRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (opening !== 'click') return
    const close = (event: Event) => {
      if (event.type === 'keydown' ? (event as KeyboardEvent).key === 'Escape' : !openCardRef.current?.contains(event.target as Node)) setOpening(null)
    }
    document.addEventListener('keydown', close)
    document.addEventListener('mousedown', close)
    return () => {
      document.removeEventListener('keydown', close)
      document.removeEventListener('mousedown', close)
    }
  }, [opening])

  // Always the plain <input type="file">: showOpenFilePicker silently did nothing in some Chrome
  // setups (worked in Edge and Safari), so opening no longer depends on it. Saving still uses it.
  const handleOpenClick = () => {
    fileInputRef.current?.click()
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      onOpenProject(file, null)
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  return (
    <div className="home-screen">
      {/* Header */}
      <header className="home-header">
        <div className="logo-section">
          <div className="logo-group">
            <UniFCLogo size={48} />
            <div className="logo-text">
              <h1 className="logo">{t('appTitle')}</h1>
              <p className="tagline">{t('appSubtitle')}</p>
            </div>
          </div>

          <LanguageSelector />
        </div>
      </header>

      {/* Main content */}
      <main className="home-main">
        <div className="action-container">
          <h2 className="welcome-text">{t('welcomeText')}</h2>

          <div className="actions-grid">
            {/* Create Project Card */}
            <button className="action-card create-card" onClick={onCreateProject}>
              <div className="card-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 5v14m-7-7h14" />
                </svg>
              </div>
              <h3>{t('createProjectTitle')}</h3>
              <p>{t('createProjectDesc')}</p>
            </button>

            {/* Open Project Card: one card that splits in two (existing project / Vorlage) when it is chosen */}
            <div
              ref={openCardRef}
              className="open-slot"
              onMouseEnter={() => setOpening(current => current ?? 'hover')}
              onMouseLeave={() => setOpening(current => (current === 'hover' ? null : current))}
            >
              {choosing ? (
                <div className="action-card open-card is-split" role="group" aria-label={t('openProjectTitle')} data-testid="open-split">
                  <button
                    className="split-half"
                    data-testid="open-existing"
                    autoFocus
                    onClick={() => {
                      setOpening(null)
                      handleOpenClick()
                    }}
                  >
                    <div className="card-icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                      </svg>
                    </div>
                    <h3>{t('openExistingTitle')}</h3>
                    <p>{t('openExistingDesc')}</p>
                  </button>
                  <button
                    className="split-half"
                    data-testid="open-template"
                    onClick={() => {
                      setOpening(null)
                      onCreateProject()
                    }}
                  >
                    <div className="card-icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="4" y="3" width="16" height="18" rx="2" />
                        <path d="M8 8h8M8 12h8M8 16h5" />
                      </svg>
                    </div>
                    <h3>{t('openTemplateTitle')}</h3>
                    <p>{t('openTemplateDesc')}</p>
                  </button>
                </div>
              ) : (
                <button className="action-card open-card" data-testid="open-card" onClick={() => setOpening('click')}>
                  <div className="card-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                      <polyline points="9 22 9 12 15 12 15 22" />
                    </svg>
                  </div>
                  <h3>{t('openProjectTitle')}</h3>
                  <p>{t('openProjectDesc')}</p>
                </button>
              )}
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".ifc"
            style={{ display: 'none' }}
            onChange={handleFileSelect}
          />
        </div>

        {/* Recent Projects Section */}
        {recentProjects.length > 0 && (
          <div className="recent-section">
            <h3 className="recent-title">{t('recentProjects')}</h3>
            <div className="recent-list">
              {recentProjects.map(project => (
                <div key={project.id} className="recent-item">
                  <div className="recent-info">
                    <p className="recent-name">{project.name}</p>
                    <p className="recent-date">
                      {project.dateModified.toLocaleDateString(language)}
                    </p>
                  </div>
                  <button className="recent-open">{t('openRecent')}</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="home-footer">
        <p>{t('footerText')}</p>
      </footer>
    </div>
  )
}
