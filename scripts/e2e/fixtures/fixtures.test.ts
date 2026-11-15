import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readStructureFromText } from '../../../src/projectSetup/ifcStructure.ts'
// @ts-expect-error the generator is a plain script with no types
import { bigIfc, makeAll, sampleDxf, samplePdf, smallIfc } from './make.mjs'

const storeys = (text: string) => readStructureFromText(text)[0].children[0].children[0].children

test('the small IFC has 5 levels, 3 m apart, in metres', () => {
  assert.deepEqual(storeys(smallIfc({ unit: 'm', levels: 5 })).map(level => level.elevation), [0, 3, 6, 9, 12])
})

test('the millimetre IFC declares its unit and has elevations in millimetres', () => {
  const text = smallIfc({ unit: 'mm', levels: 5 })

  assert.match(text, /\.LENGTHUNIT\.,\.MILLI\.,\.METRE\./)
  assert.deepEqual(storeys(text).map(level => level.elevation), [0, 3000, 6000, 9000, 12000])
})

test('the PDF has 3 pages and an exact cross-reference table', () => {
  const pdf = samplePdf(3)

  assert.ok(pdf.startsWith('%PDF-'))
  assert.ok(pdf.trimEnd().endsWith('%%EOF'))
  assert.equal(pdf.match(/\/Type \/Page /g)?.length, 3)

  const xref = Number(pdf.match(/startxref\n(\d+)/)![1])
  assert.equal(pdf.slice(xref, xref + 4), 'xref')
})

test('the DXF holds a closed rectangle and an end marker', () => {
  const dxf = sampleDxf()

  assert.equal(dxf.match(/\nLINE\n/g)?.length, 4)
  assert.ok(dxf.trimEnd().endsWith('EOF'))
})

test('makeAll writes every file, the broken one is not an IFC and the DWG looks like one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'unifc-fixtures-test-'))
  const files = await makeAll(dir)

  assert.ok((await readFile(files.broken, 'utf8')).indexOf('ISO-10303-21') < 0)
  assert.equal((await readFile(files.dwg)).subarray(0, 6).toString(), 'AC1032')
  assert.deepEqual(storeys(await readFile(files.ifc5mm, 'utf8')).length, 5)
})

test('bigIfc reaches the requested size and stays readable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'unifc-fixtures-big-'))
  const path = join(dir, 'big.ifc')
  await bigIfc(path, 2, 50)

  assert.ok((await stat(path)).size >= 2 * 1024 * 1024)
  assert.equal(storeys(await readFile(path, 'utf8')).length, 1)
})

test('no STEP number is malformed (two dots) in any IFC sample', () => {
  for (const text of [smallIfc({ unit: 'm' }), smallIfc({ unit: 'mm' })]) {
    assert.doesNotMatch(text, /\d\.\d+\./)
  }
})

test('the huge IFC never repeats an entity id', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'unifc-fixtures-ids-'))
  const path = join(dir, 'big.ifc')
  await bigIfc(path, 3, 50)

  const ids = [...(await readFile(path, 'utf8')).matchAll(/^#(\d+)=/gm)].map(match => match[1])
  assert.equal(new Set(ids).size, ids.length)
})
