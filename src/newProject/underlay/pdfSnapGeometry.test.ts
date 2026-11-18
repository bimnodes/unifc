import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { extractSnapGeometry, multiply, type OpsTable, type PageLike } from './pdfSnapGeometry.ts'
// @ts-expect-error the generator is a plain script with no types
import { vectorPdf } from '../../../scripts/e2e/fixtures/make.mjs'

// The real PDF.js of the project, so a change of its instruction format breaks here and not in the browser
const lib: any = await import(pathToFileURL(`${process.cwd()}/node_modules/pdfjs-dist/legacy/build/pdf.mjs`).href)
const ops = lib.OPS as OpsTable
const document = await lib.getDocument({ data: new Uint8Array(Buffer.from(vectorPdf(), 'latin1')), isEvalSupported: false, verbosity: 0 }).promise

const layers = await document.getOptionalContentConfig()
const pageOf = async (n: number) => (await document.getPage(n)) as PageLike

// "x,y>x,y" per segment, the smaller end first, sorted
const pair = (a: string, b: string) => (a < b ? `${a}>${b}` : `${b}>${a}`)
const lines = (segments: Float32Array) => {
  const out: string[] = []
  for (let i = 0; i < segments.length; i += 4) {
    out.push(pair(`${Math.round(segments[i])},${Math.round(segments[i + 1])}`, `${Math.round(segments[i + 2])},${Math.round(segments[i + 3])}`))
  }
  return out.sort()
}
const points = (vertices: Float32Array) => Array.from({ length: vertices.length / 2 }, (_, i) => `${Math.round(vertices[i * 2])},${Math.round(vertices[i * 2 + 1])}`).sort()

test('page 1: only the stroked lines, including those in a cm block and a form', async () => {
  const result = await extractSnapGeometry(await pageOf(1), ops, { layers })
  assert.equal(result.status, 'ready')
  if (result.status !== 'ready') return
  // The L (2 segments), the line in the cm block (2x and moved), the line in the form (moved by its matrix)
  assert.deepEqual(
    lines(result.segments),
    [pair('100,100', '500,100'), pair('500,100', '500,300'), pair('50,50', '90,50'), pair('300,200', '350,200')].sort()
  )
  assert.deepEqual(points(result.vertices), ['100,100', '300,200', '350,200', '50,50', '500,100', '500,300', '90,50'].sort())
})

test('page 1: no snap from a fill with no stroke, a clip, text or a switched-off layer', async () => {
  const result = await extractSnapGeometry(await pageOf(1), ops, { layers })
  if (result.status !== 'ready') return assert.fail('expected geometry')
  const all = lines(result.segments).join(' ')
  // filled square 200,200-250,250; clip 300,50-400,90; hidden layer 50,380>150,380; text near 50,350
  for (const forbidden of ['200,200', '250,250', '300,50', '400,90', '50,380', '150,380', '50,350']) assert.ok(!all.includes(forbidden), forbidden)
})

test('the layer switch is honoured only while the list of layers is known', async () => {
  const page = await pageOf(1)
  const result = await extractSnapGeometry(page, ops)
  if (result.status !== 'ready') return assert.fail('expected geometry')
  assert.ok(lines(result.segments).includes(pair('50,380', '150,380')))
})

test('page 2: the CropBox [100 50 500 350] and Rotate 90 are applied', async () => {
  const page = await pageOf(2)
  const viewport = page.getViewport({ scale: 1 })
  assert.deepEqual([viewport.width, viewport.height], [300, 400])
  const result = await extractSnapGeometry(page, ops, { layers })
  if (result.status !== 'ready') return assert.fail('expected geometry')
  // User space 150,100 > 450,100 is shown (x = y - 50, y = 500 - x) as 50,350 > 50,50
  assert.deepEqual(lines(result.segments), [pair('50,350', '50,50')])
})

test('page 3: nothing of page 1 leaks in', async () => {
  const result = await extractSnapGeometry(await pageOf(3), ops, { layers })
  if (result.status !== 'ready') return assert.fail('expected geometry')
  assert.deepEqual(lines(result.segments), ['10,10>300,10'])
})

test('a page over the limit gives no partial list', async () => {
  assert.deepEqual(await extractSnapGeometry(await pageOf(1), ops, { layers, maxSegments: 3 }), { status: 'tooComplex' })
})

test('a page without strokes (a picture or a scan) gives none', async () => {
  const picture: PageLike = {
    getViewport: () => ({ transform: [1, 0, 0, -1, 0, 100], width: 100, height: 100 }),
    getOperatorList: async () => ({ fnArray: [ops.paintImageXObject], argsArray: [['img', 100, 100]] }),
  }
  assert.deepEqual(await extractSnapGeometry(picture, ops), { status: 'none' })
})

test('save/restore bracket the matrix, closeStroke closes the shape, a curve only has its two ends as corners', async () => {
  const data = (...n: number[]) => [new Float32Array(n)]
  const page: PageLike = {
    getViewport: () => ({ transform: [1, 0, 0, -1, 0, 100], width: 100, height: 100 }),
    getOperatorList: async () => ({
      fnArray: [ops.save, ops.transform, ops.constructPath, ops.restore, ops.constructPath, ops.constructPath],
      argsArray: [
        null,
        [2, 0, 0, 2, 0, 0],
        [ops.stroke, data(0, 5, 5, 1, 10, 5), []],
        null,
        // after the restore the matrix is the identity again
        [ops.closeStroke, data(0, 50, 50, 1, 60, 50, 1, 60, 60), []],
        [ops.stroke, data(0, 0, 90, 2, 10, 90, 20, 90, 30, 90), []],
      ],
    }),
  }
  const result = await extractSnapGeometry(page, ops)
  if (result.status !== 'ready') return assert.fail('expected geometry')
  const found = lines(result.segments)
  // Scaled by 2 inside the block: 5,5 > 10,5 is 10,10 > 20,10 (drawn y up: 100 - y of the viewport, so the same)
  assert.ok(found.includes(pair('10,10', '20,10')))
  assert.ok(found.includes(pair('50,50', '60,50')) && found.includes(pair('60,50', '60,60')) && found.includes(pair('50,50', '60,60')))
  const corners = points(result.vertices)
  assert.ok(corners.includes('0,90') && corners.includes('30,90'))
  // The points in the middle of the curve are not corners
  assert.ok(corners.every(point => ['0,90', '30,90', '10,10', '20,10', '50,50', '60,50', '60,60'].includes(point)))
})

test('multiply applies the first matrix and then the second', () => {
  assert.deepEqual(multiply([2, 0, 0, 2, 0, 0], [1, 0, 0, 1, 10, 0]), [2, 0, 0, 2, 10, 0])
  assert.deepEqual(multiply([1, 0, 0, 1, 10, 0], [2, 0, 0, 2, 0, 0]), [2, 0, 0, 2, 20, 0])
})

test('a page of 110 000 lines (a real CAD sheet) is read in slices, and one over the limit is refused', async () => {
  const make = (lines: number): PageLike => {
    const fnArray: number[] = []
    const argsArray: unknown[] = []
    for (let i = 0; i < lines; i++) {
      fnArray.push(ops.constructPath)
      argsArray.push([ops.stroke, [new Float32Array([0, (i % 500) * 1.1, Math.floor(i / 500) * 1.3, 1, (i % 500) * 1.1 + 0.5, Math.floor(i / 500) * 1.3 + 0.4])], []])
    }
    return { getViewport: () => ({ transform: [1, 0, 0, -1, 0, 900], width: 900, height: 900 }), getOperatorList: async () => ({ fnArray, argsArray }) }
  }

  const started = performance.now()
  const ok = await extractSnapGeometry(make(110_000), ops)
  const ms = performance.now() - started
  console.log(`  110 000 lines read in ${ms.toFixed(0)} ms`)
  assert.equal(ok.status, 'ready')
  assert.equal((await extractSnapGeometry(make(2_000), ops, { maxSegments: 1_999 })).status, 'tooComplex')
  assert.equal((await extractSnapGeometry(make(2_000), ops, { maxSegments: 2_000 })).status, 'ready')
})
