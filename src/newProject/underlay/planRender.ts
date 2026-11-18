// Turns a PDF page or a DXF or DWG drawing into a picture the 3D views and the alignment screen can use.
// Both libraries load only when a plan is actually opened, so the rest of the app does not carry them.

import { guessMetresPerUnit, readDxfShapes, type DxfShapes } from './dxfShapes.ts'
import { pdfRenderScale } from './pdfResolution.ts'

export interface PlanImage {
  canvas: HTMLCanvasElement
  // Size of the drawing in its own units (PDF: points; DXF: the drawing's unit)
  width: number
  height: number
  // A DXF or DWG also comes as its lines (pairs of points x, y in the drawing's units, from the lower-left corner of the
  // picture), so a 3D view can draw them as vectors that stay sharp at any zoom
  segments?: Float32Array
  // Metres per drawing unit when the file says it
  unit?: number
}

// A DXF or DWG is drawn as its lines in the 3D views; this is the size of the picture the alignment screen uses for it
const MAX_PIXELS = 1600
// A DXF is read as text in memory: refuse the absurd ones instead of freezing the tab
const MAX_CACHED_PAGES = 6
// The pictures kept at once for one file, in pixels (a sharp CAD sheet is about 12 million: a few of them, not six)
const MAX_CACHED_PIXELS = 40_000_000
const MAX_DXF_BYTES = 30 * 1024 * 1024
// A DWG is read in memory by a WebAssembly library: the same kind of limit, a little higher (it is packed tighter)
const MAX_DWG_BYTES = 60 * 1024 * 1024

export const isPdf = (name: string) => /\.pdf$/i.test(name)
export const isDxf = (name: string) => /\.dxf$/i.test(name)
export const isDwg = (name: string) => /\.dwg$/i.test(name)

async function pdfjs() {
  const lib = await import('pdfjs-dist')
  lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href
  return lib
}

export async function openPdf(file: File) {
  const lib = await pdfjs()
  // No scripts and no dynamic code: the file is only drawn
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, enableScripting: false } as any)
  return { pdf: await task.promise, close: () => void task.destroy() }
}

export async function pdfPageCount(file: File): Promise<number> {
  const { pdf, close } = await openPdf(file)
  try {
    return pdf.numPages
  } finally {
    close()
  }
}

async function renderPdf(file: File, page: number): Promise<PlanImage> {
  const { pdf, close } = await openPdf(file)

  try {
    const sheet = await pdf.getPage(Math.min(Math.max(1, Math.floor(page)), pdf.numPages))
    const base = sheet.getViewport({ scale: 1 })
    // As sharp as the sheet allows (see pdfResolution): a big CAD sheet needs far more than the old 1600 px to stay readable zoomed in
    const scale = pdfRenderScale(base.width, base.height)
    const viewport = sheet.getViewport({ scale })

    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No 2D canvas')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)

    await sheet.render({ canvas, canvasContext: context, viewport } as any).promise
    return { canvas, width: base.width, height: base.height }
  } finally {
    close()
  }
}

async function renderDxf(file: File): Promise<PlanImage> {
  if (file.size > MAX_DXF_BYTES) throw new Error('The DXF is too big to draw')
  return drawShapes(readDxfShapes(await file.text()))
}

async function renderDwg(file: File): Promise<PlanImage> {
  if (file.size > MAX_DWG_BYTES) throw new Error('The DWG is too big to draw')
  const { readDwgShapes } = await import('./dwgShapes.ts')
  return drawShapes(await readDwgShapes(await file.arrayBuffer()))
}

function drawShapes({ paths, box, unit }: DxfShapes): PlanImage {
  // A little air around the drawing, so the outermost lines are not cut by the edge of the picture
  const margin = Math.max(box.maxX - box.minX, box.maxY - box.minY, 1e-9) * 0.02
  const minX = box.minX - margin
  const minY = box.minY - margin
  const width = box.maxX - box.minX + margin * 2
  const height = box.maxY - box.minY + margin * 2
  const pixelsPerUnit = MAX_PIXELS / Math.max(width, height)

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(2, Math.ceil(width * pixelsPerUnit))
  canvas.height = Math.max(2, Math.ceil(height * pixelsPerUnit))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No 2D canvas')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.strokeStyle = '#1e293b'
  context.lineWidth = 3
  context.beginPath()

  // The drawing's y goes up, the canvas' goes down
  for (const path of paths) {
    path.forEach((point, i) => {
      const x = (point.x - minX) * pixelsPerUnit
      const y = canvas.height - (point.y - minY) * pixelsPerUnit
      if (i === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    })
  }
  context.stroke()

  // Every path as separate segments: the lines of the drawing, relative to the corner of the picture
  let count = 0
  for (const path of paths) count += Math.max(path.length - 1, 0)
  const segments = new Float32Array(count * 4)
  let at = 0
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      segments[at++] = path[i - 1].x - minX
      segments[at++] = path[i - 1].y - minY
      segments[at++] = path[i].x - minX
      segments[at++] = path[i].y - minY
    }
  }

  return { canvas, width, height, segments, unit }
}

// Each file and page is drawn once: moving a plan redraws the views, not the picture
const drawn = new WeakMap<File, Map<number, Promise<PlanImage>>>()
// How many pixels each drawn picture has, once it is known
const pixelsOf = new WeakMap<Promise<PlanImage>, number>()

// Browsing a long PDF keeps only the last pages, and fewer of them when they are big; the newest is always kept
function trim(pages: Map<number, Promise<PlanImage>>) {
  let total = 0
  for (const result of pages.values()) total += pixelsOf.get(result) ?? 0
  for (const [key, result] of pages) {
    if (total <= MAX_CACHED_PIXELS || pages.size <= 1) break
    pages.delete(key)
    total -= pixelsOf.get(result) ?? 0
  }
}

// page is for a PDF (1 is the first); a DXF or DWG has none
export function renderPlan(file: File, page: number | null): Promise<PlanImage> {
  if (!isPdf(file.name) && !isDxf(file.name) && !isDwg(file.name)) return Promise.reject(new Error('Only PDF, DXF and DWG can be drawn'))

  const key = isPdf(file.name) ? (page ?? 1) : 0
  const pages = drawn.get(file) ?? new Map<number, Promise<PlanImage>>()
  drawn.set(file, pages)

  let result = pages.get(key)
  if (!result) {
    // Browsing a long PDF keeps only the last few pages
    if (pages.size >= MAX_CACHED_PAGES) pages.delete(pages.keys().next().value as number)
    result = isPdf(file.name) ? renderPdf(file, key) : isDwg(file.name) ? renderDwg(file) : renderDxf(file)
    // A failure is not kept: the next try draws again
    result.catch(() => pages.delete(key))
    pages.set(key, result)
    const drawing = result
    result.then(image => {
      pixelsOf.set(drawing, image.canvas.width * image.canvas.height)
      trim(pages)
    }, () => {})
  }
  return result
}

// The scale a DXF or DWG should start at, in metres per drawing unit: the unit the file declares, else the one that gives
// the building a plausible size. null for a PDF (its page is in points: it is scaled by the user) or a file that cannot be drawn.
export async function suggestPlanScale(file: File): Promise<number | null> {
  if (!isDxf(file.name) && !isDwg(file.name)) return null
  try {
    const image = await renderPlan(file, null)
    return image.unit ?? guessMetresPerUnit(Math.max(image.width, image.height))
  } catch {
    return null
  }
}
