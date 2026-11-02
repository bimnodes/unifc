import { useState, useEffect } from 'react'
import de from '../locales/de.json'
import en from '../locales/en.json'
import es from '../locales/es.json'

type Language = 'de' | 'en' | 'es'

const translations: Record<Language, Record<string, string>> = { de, en, es }

export function useLanguage() {
  const [language, setLanguageState] = useState<Language>('de')

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  const t = (key: string): string => {
    const value = translations[language]?.[key]

    if (!value) {
      console.warn(`Missing translation: ${language}.${key}`)
      return key
    }

    return value
  }

  return { language, setLanguage: setLanguageState, t }
}
