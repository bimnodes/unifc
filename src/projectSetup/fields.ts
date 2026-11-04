// Form definition for the Project setup panel.
// To add a group: append it to SETUP_GROUPS and add its translations to src/locales.
// Keys: setup.group.<id>, setup.field.<id>, setup.hint.<id>, setup.option.<field>.<value>

export type FieldType = 'text' | 'textarea' | 'select' | 'date'

export interface SetupField {
  id: string
  type: FieldType
  options?: readonly string[]
}

export interface SetupGroup {
  id: string
  fields: readonly SetupField[]
}

export const SETUP_GROUPS: readonly SetupGroup[] = [
  {
    id: 'general',
    fields: [
      { id: 'projectNumber', type: 'text' },
      { id: 'projectName', type: 'text' },
      { id: 'projectShortName', type: 'text' },
      { id: 'projectDescription', type: 'textarea' },
      { id: 'buildingProject', type: 'text' },
      { id: 'projectType', type: 'select', options: ['newBuild', 'conversion', 'refurbishment', 'extension'] },
      { id: 'buildingUse', type: 'select', options: ['residential', 'office', 'school', 'hospital', 'industrial', 'mixed', 'other'] },
      { id: 'projectStatus', type: 'select', options: ['preparation', 'planning', 'execution', 'completed'] },
      { id: 'projectStart', type: 'date' },
      { id: 'projectEnd', type: 'date' },
      { id: 'projectLanguage', type: 'select', options: ['de', 'en', 'es'] },
      { id: 'projectReference', type: 'text' },
      { id: 'hoaiPhase', type: 'select', options: ['lp1', 'lp2', 'lp3', 'lp4', 'lp5', 'lp6', 'lp7', 'lp8', 'lp9'] },
      { id: 'internalNotes', type: 'textarea' },
    ],
  },
]
