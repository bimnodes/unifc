import assert from 'node:assert/strict'
import test from 'node:test'
import { readProjectFilesFromText } from './projectFiles.ts'

const text = [
  "#1=IFCBUILDINGSTOREY('g',$,'EG',$,$,$,$,$,.ELEMENT.,0.);",
  "#2=IFCDOCUMENTINFORMATION('a.pdf','a.pdf','unifc:attachment','a.pdf',$,$,$,$,$,$,$,$,$,$,$,$,$);",
  "#3=IFCDOCUMENTREFERENCE('a.pdf',$,'a.pdf','unifc:attachment plan page=1 scale=0.001 x=0 y=0',#2);",
  "#4=IFCRELASSOCIATESDOCUMENT('r',$,$,$,(#1),#3);",
  "#5=IFCDOCUMENTREFERENCE('model.ifc',$,'model.ifc','unifc:linked-model',$);",
  "#6=IFCDOCUMENTREFERENCE('norm.pdf',$,'norm.pdf','Von Hand',$);",
].join('\n')

test('lists marked files with their type and floor, and the linked model', () => {
  const files = readProjectFilesFromText(text)
  assert.deepEqual(files.map(file => [file.name, file.type, file.levelName, file.linkedModel]), [
    ['a.pdf', 'PDF', 'EG', false],
    ['model.ifc', 'IFC', null, true],
  ])
})

test('a reference somebody else wrote is not a project file', () => {
  assert.equal(readProjectFilesFromText(text).some(file => file.name === 'norm.pdf'), false)
})

test('a file with no marks has no project files', () => {
  assert.deepEqual(readProjectFilesFromText("#1=IFCPROJECT('x');"), [])
})
