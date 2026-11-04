import { createContext, useContext } from 'react'

export type Language = 'de' | 'en' | 'es'

export const LANGUAGES: Language[] = ['de', 'en', 'es']

export interface LanguageContextValue {
  language: Language
  setLanguage: (language: Language) => void
  t: (key: string) => string
}

export const LanguageContext = createContext<LanguageContextValue | null>(null)

export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext)

  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider')
  }

  return context
}
