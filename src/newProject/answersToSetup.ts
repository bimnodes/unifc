// What the user answered in the new-project journey, written to fields the editor already has
// (Project setup panel), so nothing has to be typed twice.

import type { Language } from '../hooks/useLanguage'
import { SETUP_GROUPS } from '../projectSetup/fields.ts'
import type { SetupValues } from '../projectSetup/ifcSetup.ts'

export interface Answers {
  name: string
  projectType?: string
  buildingUse?: string
  street?: string
  postalCity?: string
  stateCountry?: string
  cadastral?: string
  // Field id of the participants group -> name
  participants?: Record<string, string>
  hoaiPhase?: string
}

const fields = SETUP_GROUPS.flatMap(group => group.fields)
const optionsOf = (id: string) => fields.find(field => field.id === id)?.options
const participantIds = new Set(SETUP_GROUPS.find(group => group.id === 'participants')?.fields.map(field => field.id))

export function answersToSetup(answers: Answers, language: Language): SetupValues {
  const setup: SetupValues = {}

  const put = (id: string, value: string | undefined) => {
    const trimmed = (value ?? '').trim()
    if (trimmed !== '') setup[id] = trimmed
  }

  // A select only takes one of its own options
  const putOption = (id: string, value: string | undefined) => {
    if (value !== undefined && optionsOf(id)?.includes(value)) setup[id] = value
  }

  put('projectName', answers.name)
  putOption('projectType', answers.projectType)
  // Several uses (mixed use) are written together, in the order chosen
  const uses = (answers.buildingUse ?? '').split(', ').filter(use => optionsOf('buildingUse')?.includes(use))
  if (uses.length > 0) setup.buildingUse = uses.join(', ')
  put('street', answers.street)
  put('postalCity', answers.postalCity)
  put('stateCountry', answers.stateCountry)
  put('cadastral', answers.cadastral)
  putOption('hoaiPhase', answers.hoaiPhase)

  for (const [id, value] of Object.entries(answers.participants ?? {})) {
    if (participantIds.has(id)) put(id, value)
  }

  setup.projectLanguage = language
  return setup
}
