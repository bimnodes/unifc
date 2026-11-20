import { de } from './de.ts'
import { en } from './en.ts'
import { es } from './es.ts'

export type ExperimentalLanguage = 'de' | 'en' | 'es'

export const experimentalTexts: Record<ExperimentalLanguage, Record<string, string>> = { de, en, es }

// A text of the experimental card in a language (English if the language is unknown); `{name}` placeholders are filled from `values`
export function experimentalText(language: string, key: string, values: Record<string, string> = {}): string {
  const dictionary = experimentalTexts[language as ExperimentalLanguage] ?? en
  const template = dictionary[key] ?? en[key] ?? key
  return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match)
}
