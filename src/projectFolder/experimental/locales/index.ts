import { de } from './de.ts'
import { en } from './en.ts'
import { es } from './es.ts'
import { dePackages, enPackages, esPackages } from './packages.ts'

export type ExperimentalLanguage = 'de' | 'en' | 'es'

export const experimentalTexts: Record<ExperimentalLanguage, Record<string, string>> = { de: { ...de, ...dePackages }, en: { ...en, ...enPackages }, es: { ...es, ...esPackages } }

// A text of the experimental card in a language (English if the language is unknown); `{name}` placeholders are filled from `values`
export function experimentalText(language: string, key: string, values: Record<string, string> = {}): string {
  const dictionary = experimentalTexts[language as ExperimentalLanguage] ?? en
  // Own keys only: a key such as «constructor» or «__proto__» is not a text
  const template = Object.hasOwn(dictionary, key) ? dictionary[key] : Object.hasOwn(en, key) ? en[key] : key
  return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match)
}

// A line of the packages section (a key and its values) in a language. `translate` names the values that are themselves KEYS of a text (the reasons); every other value is
// shown exactly as it is — a file name from a package is untrusted data and never a key.
export function renderLine(language: string, line: { key: string; values?: Record<string, string>; translate?: string[] }): string {
  const values: Record<string, string> = {}
  for (const [name, value] of Object.entries(line.values ?? {})) values[name] = line.translate?.includes(name) ? experimentalText(language, value) : value
  return experimentalText(language, line.key, values)
}
