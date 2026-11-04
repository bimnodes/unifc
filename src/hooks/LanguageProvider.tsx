import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import de from '../locales/de.json'
import en from '../locales/en.json'
import es from '../locales/es.json'
import { LANGUAGES, LanguageContext, type Language } from './useLanguage'

const STORAGE_KEY = 'unifc.language'

const translations: Record<Language, Record<string, string>> = { de, en, es }

function isLanguage(value: unknown): value is Language {
  return LANGUAGES.includes(value as Language)
}

function getInitialLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (isLanguage(stored)) return stored
  } catch {
    // localStorage unavailable (private mode, blocked): fall through
  }

  const browser = navigator.language.slice(0, 2).toLowerCase()
  return isLanguage(browser) ? browser : 'de'
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(getInitialLanguage)

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  // Persist only explicit choices, so a browser-derived default is not frozen as a saved one
  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next)

    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // ignore: persistence is best-effort
    }
  }, [])

  const t = useCallback(
    (key: string): string => {
      const value = translations[language]?.[key]

      if (!value) {
        console.warn(`Missing translation: ${language}.${key}`)
        return key
      }

      return value
    },
    [language]
  )

  const value = useMemo(
    () => ({ language, setLanguage, t }),
    [language, setLanguage, t]
  )

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}
