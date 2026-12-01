import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IFC_CLASSES } from './model.ts'
import { classLabel, classLabelWithIfc } from './classNames.ts'

test('every IFC type the form offers has a name in German, English and Spanish', () => {
  for (const ifcClass of IFC_CLASSES)
    for (const language of ['de', 'en', 'es'] as const) {
      const label = classLabel(ifcClass, language)
      assert.notEqual(label, ifcClass, `${ifcClass} (${language}) has no name`)
      assert.ok(!label.startsWith('Ifc'))
    }
})

test('the name follows the language and an unknown type stays as it is', () => {
  assert.equal(classLabel('IfcPumpType', 'de'), 'Pumpe')
  assert.equal(classLabel('IfcPumpType', 'en'), 'Pump')
  assert.equal(classLabel('IfcPumpType', 'es'), 'Bomba')
  assert.equal(classLabelWithIfc('IfcPumpType', 'es'), 'Bomba (IfcPumpType)')
  assert.equal(classLabel('IfcSomethingNew', 'de'), 'IfcSomethingNew')
  assert.equal(classLabelWithIfc('IfcSomethingNew', 'de'), 'IfcSomethingNew')
})
