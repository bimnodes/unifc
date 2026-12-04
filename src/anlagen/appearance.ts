// Einstellungen › Aussehen: how the Konzept page looks (size of the cards, light or dark). A way of looking, not part of the structure: it does not count as a change
// and is not written into the IFC; it is kept in this browser so the page opens the way the person left it. Pure apart from the storage, which may be missing or full.

export type CardSize = 'large' | 'small'
export type Theme = 'light' | 'dark'
export interface Appearance {
  cards: CardSize
  theme: Theme
}

export const DEFAULT_APPEARANCE: Appearance = { cards: 'large', theme: 'light' }
export const APPEARANCE_KEY = 'unifc-konzept-appearance'

// What was kept, with anything unknown or missing replaced by the default
export function readAppearance(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): Appearance {
  try {
    const raw = JSON.parse(storage?.getItem(APPEARANCE_KEY) ?? 'null') as Partial<Appearance> | null
    return { cards: raw?.cards === 'small' ? 'small' : 'large', theme: raw?.theme === 'dark' ? 'dark' : 'light' }
  } catch {
    return DEFAULT_APPEARANCE
  }
}

export function writeAppearance(appearance: Appearance, storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  try {
    storage?.setItem(APPEARANCE_KEY, JSON.stringify(appearance))
  } catch {
    // no storage (private mode, full): the choice lasts until the page is closed
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}
