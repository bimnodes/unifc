import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLanguage } from './hooks/useLanguage'
import { LanguageSelector } from './LanguageSelector'
import { UniFCLogo } from './UniFCLogo'
import { canUsePickers, pickIfcFile, type IfcFileHandle } from './fileAccess'
import './HomeScreen.css'

interface Project {
  id: string
  name: string
  dateModified: Date
  filePath?: string
}

interface HomeScreenProps {
  onCreateProject: () => void
  // With the prototype: the create card splits in two (new project / new empty Vorlage); this starts the empty Vorlage
  onCreateVorlage?: () => void
  // With the prototype: the «Vorlage» half of the open card opens the browser's file window and this opens the chosen file (false: it is not a Vorlage).
  // Without it, that half keeps starting a new project like the create card.
  // The handle (when the browser gives one) lets «Save» overwrite that same file.
  onOpenVorlageFile?: (file: File, handle: IfcFileHandle | null) => Promise<boolean>
  onOpenProject: (file: File, handle: IfcFileHandle | null) => void
  recentProjects?: Project[]
}

interface Half {
  testId: string
  icon: ReactNode
  title: string
  desc: string
  onClick: () => void
}

// One card that splits in two halves when the pointer is over it (it closes when the pointer leaves) or when it is clicked (it stays until a click outside or Escape).
// `tone` is the card's colour: «create» (blue) or «open» (green).
function SplitCard({ id, tone, label, icon, title, desc, halves }: { id: string; tone: 'create' | 'open'; label: string; icon: ReactNode; title: string; desc: string; halves: [Half, Half] }) {
  const [opening, setOpening] = useState<null | 'hover' | 'click'>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (opening !== 'click') return
    const close = (event: Event) => {
      if (event.type === 'keydown' ? (event as KeyboardEvent).key === 'Escape' : !ref.current?.contains(event.target as Node)) setOpening(null)
    }
    document.addEventListener('keydown', close)
    document.addEventListener('mousedown', close)
    return () => {
      document.removeEventListener('keydown', close)
      document.removeEventListener('mousedown', close)
    }
  }, [opening])

  return (
    <div
      ref={ref}
      className="split-slot"
      onMouseEnter={() => setOpening(current => current ?? 'hover')}
      onMouseMove={() => setOpening(current => current ?? 'hover')}
      onMouseLeave={() => setOpening(current => (current === 'hover' ? null : current))}
    >
      {opening !== null ? (
        <div className={`action-card ${tone}-card is-split`} role="group" aria-label={label} data-testid={`${id}-split`}>
          {halves.map((half, index) => (
            <button
              key={half.testId}
              className="split-half"
              data-testid={half.testId}
              autoFocus={opening === 'click' && index === 0}
              onClick={() => {
                setOpening(null)
                half.onClick()
              }}
            >
              <div className="card-icon">{half.icon}</div>
              <h3>{half.title}</h3>
              <p>{half.desc}</p>
            </button>
          ))}
        </div>
      ) : (
        <button className={`action-card ${tone}-card`} data-testid={`${id}-card`} onClick={() => setOpening('click')}>
          <div className="card-icon">{icon}</div>
          <h3>{title}</h3>
          <p>{desc}</p>
        </button>
      )}
    </div>
  )
}

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    {children}
  </svg>
)
const plusIcon = (
  <Icon>
    <path d="M12 5v14m-7-7h14" />
  </Icon>
)
const folderIcon = (
  <Icon>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Icon>
)
const templateIcon = (
  <Icon>
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <path d="M8 8h8M8 12h8M8 16h5" />
  </Icon>
)
const houseIcon = (
  <Icon>
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <polyline points="9 22 9 12 15 12 15 22" />
  </Icon>
)

export function HomeScreen({ onCreateProject, onCreateVorlage, onOpenVorlageFile, onOpenProject, recentProjects = [] }: HomeScreenProps) {
  const { language, t } = useLanguage()
  // The browser's file windows: one for a project (or a Vorlage: it is told by its content), one for a Vorlage
  const fileInputRef = useRef<HTMLInputElement>(null)
  const templateInputRef = useRef<HTMLInputElement>(null)
  // The file chosen with «Vorlage» was not a Vorlage
  const [notTemplate, setNotTemplate] = useState(false)

  // Always the plain <input type="file">: showOpenFilePicker silently did nothing in some Chrome
  // setups (worked in Edge and Safari), so opening no longer depends on it. Saving still uses it.
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) onOpenProject(file, null)
    e.target.value = ''
  }

  const handleTemplateSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file && onOpenVorlageFile) void onOpenVorlageFile(file, null).then(opened => setNotTemplate(!opened))
  }

  // The browser's own file window when it has one (Chrome, Edge): it gives a handle on the file, so «Save» can overwrite that same file instead of downloading a copy.
  // Anywhere else, or if it fails, the plain <input type="file"> (no handle: the browser can only download).
  const chooseTemplateFile = async () => {
    setNotTemplate(false)
    if (onOpenVorlageFile && canUsePickers()) {
      try {
        const picked = await pickIfcFile()
        if (picked) setNotTemplate(!(await onOpenVorlageFile(picked.file, picked.handle)))
        return
      } catch (error) {
        console.error('The browser file window failed, using the plain one:', error)
      }
    }
    templateInputRef.current?.click()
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
            {/* Create card: with the prototype it splits in two (new project / new empty Vorlage) */}
            {onCreateVorlage ? (
              <SplitCard
                id="create"
                tone="create"
                label={t('createProjectTitle')}
                icon={plusIcon}
                title={t('createProjectTitle')}
                desc={t('createProjectDesc')}
                halves={[
                  { testId: 'create-project', icon: plusIcon, title: t('createHalfProject'), desc: t('createProjectDesc'), onClick: () => { setNotTemplate(false); onCreateProject() } },
                  { testId: 'create-template', icon: templateIcon, title: t('createTemplateTitle'), desc: t('createTemplateDesc'), onClick: () => { setNotTemplate(false); onCreateVorlage() } },
                ]}
              />
            ) : (
              <button className="action-card create-card" data-testid="create-card" onClick={onCreateProject}>
                <div className="card-icon">{plusIcon}</div>
                <h3>{t('createProjectTitle')}</h3>
                <p>{t('createProjectDesc')}</p>
              </button>
            )}

            {/* Open card: it splits in two (existing project / Vorlage); both open the browser's file window */}
            <SplitCard
              id="open"
              tone="open"
              label={t('openProjectTitle')}
              icon={houseIcon}
              title={t('openProjectTitle')}
              desc={t('openProjectDesc')}
              halves={[
                { testId: 'open-existing', icon: folderIcon, title: t('openExistingTitle'), desc: t('openExistingDesc'), onClick: () => { setNotTemplate(false); fileInputRef.current?.click() } },
                onOpenVorlageFile
                  ? { testId: 'open-template', icon: templateIcon, title: t('openTemplateTitle'), desc: t('openTemplateFileDesc'), onClick: () => void chooseTemplateFile() }
                  : { testId: 'open-template', icon: templateIcon, title: t('openTemplateTitle'), desc: t('openTemplateDesc'), onClick: onCreateProject },
              ]}
            />
          </div>

          {notTemplate && (
            <p className="home-notice" role="alert" data-testid="template-not">
              {t('openTemplateNot')}
            </p>
          )}

          <input ref={fileInputRef} type="file" accept=".ifc" style={{ display: 'none' }} onChange={handleFileSelect} />
          <input ref={templateInputRef} type="file" accept=".ifc" style={{ display: 'none' }} data-testid="template-file-input" onChange={handleTemplateSelect} />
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
