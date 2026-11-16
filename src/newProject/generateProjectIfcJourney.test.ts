import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encodeStepString } from '../projectSetup/ifcSetup.ts'
import { readDocumentsFromText } from '../projectSetup/ifcStructure.ts'
import { generateProjectIfc } from './generateProjectIfc.ts'
import { EMPTY_CONTACT } from './journeyState.ts'
import { build } from './levels.ts'

const floors = build(1, 1, 'de')

test('a file of a floor is tied to that floor: document information, reference and IfcRelAssociatesDocument', () => {
  const text = generateProjectIfc({
    name: 'X',
    language: 'de',
    levels: floors,
    references: [{ name: 'grundriss eg.pdf', kind: 'attachment', levelName: 'Erdgeschoss' }],
  })

  assert.match(text, /IFCDOCUMENTINFORMATION\('grundriss eg\.pdf','grundriss eg\.pdf'/)
  const reference = /#(\d+)=IFCDOCUMENTREFERENCE\('grundriss eg\.pdf',\$,'grundriss eg\.pdf','unifc:attachment',#(\d+)\);/.exec(text)
  assert.ok(reference, 'the reference points at its document information')
  assert.match(text, new RegExp(`#${reference![2]}=IFCDOCUMENTINFORMATION`))

  const storey = /#(\d+)=IFCBUILDINGSTOREY\('[^']+',\$,'Erdgeschoss'/.exec(text)![1]
  assert.match(text, new RegExp(`IFCRELASSOCIATESDOCUMENT\\('[^']+',\\$,\\$,\\$,\\(#${storey}\\),#${reference![1]}\\)`))
  // Read back as one document, not two
  assert.equal(readDocumentsFromText(text).length, 1)
})

test('a file of a floor that does not exist hangs on the project instead', () => {
  const text = generateProjectIfc({ name: 'X', language: 'de', levels: floors, references: [{ name: 'a.dwg', kind: 'attachment', levelName: 'Weg' }] })

  assert.doesNotMatch(text, /IFCDOCUMENTINFORMATION/)
  assert.match(text, /IFCRELASSOCIATESDOCUMENT\('[^']+',\$,\$,\$,\(#\d+\),#\d+\)/)
})

test('each person is an organisation with its role, postal and telecom address, assigned to the project', () => {
  const empty = { ...EMPTY_CONTACT }
  const text = generateProjectIfc({
    name: 'X',
    language: 'de',
    levels: floors,
    references: [],
    team: [
      { ...empty, role: 'client', roleLabel: 'Auftraggeber', name: "O'Brien GmbH", department: 'Bau', street: 'Hauptstr.', houseNumber: '1', postalCode: '10115', city: 'Berlin', country: 'Deutschland', phone: '+49 30 123', email: 'a@b.de', web: 'https://b.de' },
      { ...empty, role: 'lab', roleLabel: 'Laborplanung', phone: '+49 40 5' },
      { ...empty, role: 'architect', roleLabel: 'Architekt' },
    ],
  })

  assert.match(text, /IFCACTORROLE\(\.CLIENT\.,\$,\$\)/)
  assert.match(text, /IFCACTORROLE\(\.USERDEFINED\.,'Laborplanung',\$\)/)
  assert.match(text, /IFCPOSTALADDRESS\(\.OFFICE\.,\$,\$,'Bau',\('Hauptstr\. 1'\),\$,'Berlin',\$,'10115','Deutschland'\)/)
  assert.match(text, /IFCTELECOMADDRESS\(\.OFFICE\.,\$,\$,\('\+49 30 123'\),\$,\$,\('a@b\.de'\),'https:\/\/b\.de',\$\)/)
  assert.match(text, /IFCORGANIZATION\(\$,'O''Brien GmbH','Bau',\(#\d+\),\(#\d+,#\d+\)\)/)
  // A person with only a phone is named after the role; one with nothing is not written
  assert.match(text, /IFCORGANIZATION\(\$,'Laborplanung'/)
  assert.equal((text.match(/IFCRELASSIGNSTOACTOR/g) ?? []).length, 2)
})

test('the ticked catalog becomes IfcGroups nested with IfcRelAssignsToGroup, ancestors included', () => {
  const text = generateProjectIfc({ name: 'X', language: 'de', levels: floors, references: [], catalog: ['410.0.1'] })

  const names = [...text.matchAll(/IFCGROUP\('[^']+',\$,'([^']+)'/g)].map(match => match[1])
  // Umlauts are written the STEP way
  assert.deepEqual(names, [
    '400 Bauwerke - Technische Anlagen',
    '410 Abwasser-, Wasser- und Gasanlagen',
    '411 Grundleitungen und Abläufe',
    'Grundleitungen | Anschlüsse und Einbauten - Kanalgrundrohr (KG-Rohr)',
  ].map(encodeStepString))
  assert.equal((text.match(/IFCRELASSIGNSTOGROUP/g) ?? []).length, 3)
  assert.doesNotMatch(generateProjectIfc({ name: 'X', language: 'de', levels: floors, references: [] }), /IFCGROUP/)
})
