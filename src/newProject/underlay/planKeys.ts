// D-C1 — the keys of the browser's plan store (`unifc-plans`, version 1, object store `files`), in ONE place.
//
//   legacy plan   `<projectId>|<name>`                                  what the product wrote before D-C1: two plans with one name share it (the defect)
//   linked model  `<projectId>|linked-model|<name>`                     not touched by D-C1
//   new plan      `<projectId>|plan|<Identification>|<sha256>`          IMMUTABLE: the exact bytes of one revision of one plan reference
//
// The new key is built only from well-formed parts, so a legacy file name can never be taken for a new key (a legacy key that happens to start with `plan|` has a name, not a
// 22-character Identification followed by 64 hexadecimal digits) and a new key can never be taken for a legacy one. Legacy keys are READ-ONLY for the code of D-C1.

export const LINKED_SEGMENT = 'linked-model'
export const NEW_PLAN_SEGMENT = 'plan'

// An IFC GlobalId-shaped text: 22 characters of IFC's base-64 alphabet (the Identification a plan reference gets)
export const IDENTIFICATION_PATTERN = /^[0-9A-Za-z_$]{22}$/
export const SHA256_PATTERN = /^[0-9a-f]{64}$/

export const isIdentification = (value: unknown): value is string => typeof value === 'string' && IDENTIFICATION_PATTERN.test(value)
export const isSha256 = (value: unknown): value is string => typeof value === 'string' && SHA256_PATTERN.test(value)

// null when a part is not well-formed (an empty Identification, a hash of the wrong shape, a project id with «|»): nothing is ever stored under an invented key
export function newPlanKey(projectId: string, identification: string, sha256: string): string | null {
  if (typeof projectId !== 'string' || projectId === '' || projectId.includes('|')) return null
  if (!isIdentification(identification) || !isSha256(sha256)) return null
  return `${projectId}|${NEW_PLAN_SEGMENT}|${identification}|${sha256}`
}

export type ClassifiedKey =
  | { kind: 'plan-new'; projectId: string; identification: string; sha256: string }
  | { kind: 'linked'; projectId: string; name: string }
  | { kind: 'plan-legacy'; projectId: string; name: string }
  | { kind: 'foreign' }

export function classifyKey(key: unknown): ClassifiedKey {
  if (typeof key !== 'string') return { kind: 'foreign' }
  const first = key.indexOf('|')
  if (first <= 0) return { kind: 'foreign' }
  const projectId = key.slice(0, first)
  const rest = key.slice(first + 1)
  if (rest.startsWith(`${LINKED_SEGMENT}|`)) return { kind: 'linked', projectId, name: rest.slice(LINKED_SEGMENT.length + 1) }
  if (rest.startsWith(`${NEW_PLAN_SEGMENT}|`)) {
    const parts = rest.split('|')
    if (parts.length === 3 && isIdentification(parts[1]) && isSha256(parts[2])) return { kind: 'plan-new', projectId, identification: parts[1], sha256: parts[2] }
  }
  return { kind: 'plan-legacy', projectId, name: rest }
}

export const legacyPlanKey = (projectId: string, name: string): string => `${projectId}|${name}`
