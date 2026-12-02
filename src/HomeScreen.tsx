import { useRef, useState, type ReactNode } from 'react'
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
  // With the prototype: opens the «Concepto» screen (which needs the project has to cover). Without it the card is not shown.
  onOpenConcept?: () => void
  // With the prototype: opens a saved concept (a Vorlage IFC, told by its content) on its last screen (false: it is not a concept). The concept card then splits in two, like the others.
  onOpenConceptFile?: (file: File, handle: IfcFileHandle | null) => Promise<boolean>
  onOpenProject: (file: File, handle: IfcFileHandle | null) => void
  recentProjects?: Project[]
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

const conceptIcon = (
  <Icon>
    <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z" />
  </Icon>
)

// First screen: what to work on (project or Vorlage). Second screen: create a new one or open an existing one.
type Kind = 'project' | 'template' | 'concept'

function Card({ tone, testId, icon, title, desc, onClick }: { tone: 'create' | 'open'; testId: string; icon: ReactNode; title: string; desc: string; onClick: () => void }) {
  return (
    <button className={`action-card ${tone}-card`} data-testid={testId} onClick={onClick}>
      <div className="card-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{desc}</p>
    </button>
  )
}

export function HomeScreen({ onCreateProject, onCreateVorlage, onOpenVorlageFile, onOpenConcept, onOpenConceptFile, onOpenProject, recentProjects = [] }: HomeScreenProps) {
  const { language, t } = useLanguage()
  // The browser's file windows: one for a project (or a Vorlage: it is told by its content), one for a Vorlage
  const fileInputRef = useRef<HTMLInputElement>(null)
  const templateInputRef = useRef<HTMLInputElement>(null)
  const conceptInputRef = useRef<HTMLInputElement>(null)
  // The file chosen with «Vorlage» was not a Vorlage
  const [notTemplate, setNotTemplate] = useState(false)
  // null: first screen (choose project or Vorlage)
  const [kind, setKind] = useState<Kind | null>(null)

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

  const handleConceptSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file && onOpenConceptFile) void onOpenConceptFile(file, null).then(opened => setNotTemplate(!opened))
  }

  // The browser's own file window when it has one (Chrome, Edge): it gives a handle on the file, so «Save» can overwrite that same file instead of downloading a copy.
  // Anywhere else, or if it fails, the plain <input type="file"> (no handle: the browser can only download).
  const chooseTemplateFile = async (open = onOpenVorlageFile, plain = templateInputRef) => {
    setNotTemplate(false)
    if (open && canUsePickers()) {
      try {
        const picked = await pickIfcFile()
        if (picked) setNotTemplate(!(await open(picked.file, picked.handle)))
        return
      } catch (error) {
        console.error('The browser file window failed, using the plain one:', error)
      }
    }
    plain.current?.click()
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

          {/* Second screen: no language selector (chosen on the first); «Back» takes its place */}
          {kind === null ? (
            <LanguageSelector />
          ) : (
            <button className="home-back" data-testid="home-back" onClick={() => { setNotTemplate(false); setKind(null) }}>
              ← {t('homeBack')}
            </button>
          )}
        </div>
      </header>

      {/* Main content */}
      <main className="home-main">
        <div className="action-container">
          {kind === null ? (
            <>
              <h2 className="welcome-text">{t('welcomeText')}</h2>
              <div className="actions-grid">
                <Card tone="create" testId="kind-project" icon={houseIcon} title={t('homeKindProjectTitle')} desc={t('homeKindProjectDesc')} onClick={() => setKind('project')} />
                <Card tone="open" testId="kind-template" icon={templateIcon} title={t('homeKindTemplateTitle')} desc={t('homeKindTemplateDesc')} onClick={() => setKind('template')} />
                {onOpenConcept && <Card tone="create" testId="kind-concept" icon={conceptIcon} title={t('homeKindConceptTitle')} desc={t('homeKindConceptDesc')} onClick={() => (onOpenConceptFile ? setKind('concept') : onOpenConcept?.())} />}
              </div>
            </>
          ) : (
            <>
              <h2 className="welcome-text">{kind === 'project' ? t('homeProjectHeading') : kind === 'concept' ? t('homeConceptHeading') : t('homeTemplateHeading')}</h2>
              <div className="actions-grid">
                {kind === 'project' ? (
                  <>
                    <Card tone="create" testId="create-project" icon={plusIcon} title={t('createProjectTitle')} desc={t('createProjectDesc')} onClick={() => { setNotTemplate(false); onCreateProject() }} />
                    <Card tone="create" testId="open-existing" icon={folderIcon} title={t('openProjectTitle')} desc={t('openProjectDesc')} onClick={() => { setNotTemplate(false); fileInputRef.current?.click() }} />
                  </>
                ) : kind === 'concept' ? (
                  <>
                    <Card tone="create" testId="create-concept" icon={plusIcon} title={t('createConceptTitle')} desc={t('createConceptDesc')} onClick={() => { setNotTemplate(false); onOpenConcept?.() }} />
                    <Card tone="create" testId="open-concept" icon={folderIcon} title={t('openConceptTitle')} desc={t('openConceptDesc')} onClick={() => void chooseTemplateFile(onOpenConceptFile, conceptInputRef)} />
                  </>
                ) : (
                  <>
                    <Card tone="open" testId="create-template" icon={plusIcon} title={t('createTemplateTitle')} desc={t('createTemplateDesc')} onClick={() => { setNotTemplate(false); (onCreateVorlage ?? onCreateProject)() }} />
                    <Card
                      tone="open"
                      testId="open-template"
                      icon={folderIcon}
                      title={t('openTemplateExistingTitle')}
                      desc={t('openTemplateFileDesc')}
                      onClick={() => (onOpenVorlageFile ? void chooseTemplateFile() : onCreateProject())}
                    />
                  </>
                )}
              </div>
            </>
          )}

          {notTemplate && (
            <p className="home-notice" role="alert" data-testid="template-not">
              {t(kind === 'concept' ? 'openConceptNot' : 'openTemplateNot')}
            </p>
          )}

          <input ref={fileInputRef} type="file" accept=".ifc" style={{ display: 'none' }} onChange={handleFileSelect} />
          <input ref={conceptInputRef} type="file" accept=".ifc" style={{ display: 'none' }} data-testid="concept-file-input" onChange={handleConceptSelect} />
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
