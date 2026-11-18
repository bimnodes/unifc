import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PDF_MAX_AREA, PDF_MAX_SIDE, pdfRenderScale } from './pdfResolution.ts'

const pixels = (width: number, height: number) => {
  const scale = pdfRenderScale(width, height)
  return { w: Math.ceil(width * scale), h: Math.ceil(height * scale), scale }
}

test('an A0-like CAD sheet (3496 x 7057 pt) is drawn with 2.5 times the old detail, within the side limit', () => {
  const { w, h, scale } = pixels(3496, 7057)
  assert.ok(h <= PDF_MAX_SIDE + 1 && w <= PDF_MAX_SIDE)
  // The old picture was 1600 px on the long side
  assert.ok(scale > (1600 / 7057) * 2.5, `scale ${scale}`)
})

test('a very wide sheet is limited by the side, a square one by the area', () => {
  assert.ok(pixels(10000, 1000).w <= PDF_MAX_SIDE + 1)
  const square = pixels(5000, 5000)
  assert.ok(square.w * square.h <= PDF_MAX_AREA * 1.001)
})

test('a small page is not drawn finer than 4 pixels per point', () => {
  assert.equal(pdfRenderScale(595, 842), 4)
  assert.equal(pdfRenderScale(100, 100), 4)
})

test('every page stays within the side, the area and the memory limits', () => {
  for (const [width, height] of [[595, 842], [842, 1191], [2384, 3370], [3496, 7057], [14400, 14400], [200, 20000], [20000, 200]]) {
    const { w, h } = pixels(width, height)
    assert.ok(Math.max(w, h) <= PDF_MAX_SIDE + 1, `${width}x${height} -> ${w}x${h}`)
    assert.ok(w * h <= PDF_MAX_AREA * 1.01, `${width}x${height} -> ${w * h} px`)
  }
})

test('a page with no size gets a safe scale instead of NaN', () => {
  assert.equal(pdfRenderScale(0, 100), 1)
  assert.equal(pdfRenderScale(Number.NaN, 100), 1)
})
