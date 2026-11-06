import { useLanguage } from '../hooks/useLanguage'

// Body of a section that is not built yet: what it will hold, and that it is coming
export function ComingSoonView({ descriptionKey }: { descriptionKey: string }) {
  const { t } = useLanguage()

  return (
    <div className="ps-card ps-soon">
      <p>{t(descriptionKey)}</p>
      <span className="ps-count">{t('section.soon')}</span>
    </div>
  )
}
