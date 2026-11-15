import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SETUP_FIELD_IDS, SETUP_GROUPS } from '../projectSetup/fields.ts'
import { answersToSetup } from './answersToSetup.ts'

test('maps the answers to fields the editor already has', () => {
  const setup = answersToSetup(
    {
      name: 'Residencial Los Almendros',
      projectType: 'newBuild',
      buildingUse: 'residential',
      street: 'Calle de los Almendros 12',
      postalCity: '28001 Madrid',
      stateCountry: 'España',
      cadastral: '1234567VK1234A',
      participants: { client: 'Inmobiliaria S.L.', generalPlanner: 'Estudio Sur', contractor: 'Obras Norte' },
      hoaiPhase: 'lp2',
    },
    'es'
  )

  assert.deepEqual(setup, {
    projectName: 'Residencial Los Almendros',
    projectType: 'newBuild',
    buildingUse: 'residential',
    street: 'Calle de los Almendros 12',
    postalCity: '28001 Madrid',
    stateCountry: 'España',
    cadastral: '1234567VK1234A',
    client: 'Inmobiliaria S.L.',
    generalPlanner: 'Estudio Sur',
    contractor: 'Obras Norte',
    hoaiPhase: 'lp2',
    projectLanguage: 'es',
  })
  assert.ok(Object.keys(setup).every(id => SETUP_FIELD_IDS.has(id)))
})

test('the project language is the one given, even when nothing else is answered', () => {
  assert.deepEqual(answersToSetup({ name: 'X' }, 'de'), { projectName: 'X', projectLanguage: 'de' })
})

test('skipped answers write nothing, and values are trimmed', () => {
  const setup = answersToSetup({ name: '  Casa  ', street: '   ', participants: { client: '' } }, 'en')

  assert.deepEqual(setup, { projectName: 'Casa', projectLanguage: 'en' })
})

test('a value outside the field options is ignored', () => {
  const setup = answersToSetup({ name: 'X', projectType: 'castle', buildingUse: 'office', hoaiPhase: 'lp10' }, 'de')

  assert.equal(setup.projectType, undefined)
  assert.equal(setup.hoaiPhase, undefined)
  assert.equal(setup.buildingUse, 'office')
})

test('only fields of the participants group are accepted as participants', () => {
  const participants = new Set(SETUP_GROUPS.find(group => group.id === 'participants')!.fields.map(field => field.id))
  const setup = answersToSetup({ name: 'X', participants: { owner: 'Ana', street: 'hack', projectName: 'hack' } }, 'de')

  assert.equal(setup.owner, 'Ana')
  assert.equal(setup.projectName, 'X')
  assert.equal(setup.street, undefined)
  assert.ok(participants.has('owner'))
})
