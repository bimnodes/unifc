import { useRef } from 'react'
import { useLanguage } from './hooks/useLanguage'
import './HomeScreen.css'

interface Project {
  id: string
  name: string
  dateModified: Date
  filePath?: string
}

interface HomeScreenProps {
  onCreateProject: () => void
  onOpenProject: (file: File) => void
  recentProjects?: Project[]
}

export function HomeScreen({ onCreateProject, onOpenProject, recentProjects = [] }: HomeScreenProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { language, setLanguage, t } = useLanguage()

  const handleOpenClick = () => {
    fileInputRef.current?.click()
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      onOpenProject(file)
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const languageFlags: Record<string, string> = {
    de: '🇩🇪',
    en: '🇬🇧',
    es: '🇪🇸'
  }

  return (
    <div className="home-screen">
      {/* Header */}
      <header className="home-header">
        <div className="logo-section">
          <div className="logo-text">
            <h1 className="logo">{t('appTitle')}</h1>
            <p className="tagline">{t('appSubtitle')}</p>
          </div>

          {/* Language Selector */}
          <div className="language-selector">
            <label htmlFor="language-select" className="language-label">
              {t('language')}:
            </label>
            <select
              id="language-select"
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'de' | 'en' | 'es')}
              className="language-select"
            >
              <option value="de">{languageFlags.de} Deutsch</option>
              <option value="en">{languageFlags.en} English</option>
              <option value="es">{languageFlags.es} Español</option>
            </select>
          </div>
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

            {/* Open Project Card */}
            <button className="action-card open-card" onClick={handleOpenClick}>
              <div className="card-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  <polyline points="9 22 9 12 15 12 15 22" />
                </svg>
              </div>
              <h3>{t('openProjectTitle')}</h3>
              <p>{t('openProjectDesc')}</p>
            </button>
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
                  <button className="recent-open">Abrir →</button>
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
