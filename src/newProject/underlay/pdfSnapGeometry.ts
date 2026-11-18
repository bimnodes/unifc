// The lines of a vector PDF page, for the object snap of the scale tool. PDF.js has no call that gives "all the lines":
// it gives the drawing instructions of the page (getOperatorList), so the graphics state is rebuilt here (the matrix
// stack, the form XObjects, the layers) and only the paths that are really stroked are kept.
//
// The result is temporary and apart from PlanImage: a PDF is still shown as its picture, and `segments` of a PlanImage
// (which makes a plan transparent and drawn as vectors) is not touched. It is computed only when someone starts to
// measure, never when a plan is merely opened or drawn.

import { openPdf } from './planRender.ts'

export interface PdfSnapGeometry {
  // Pairs of points x1, y1, x2, y2 in the drawing's units (PDF points as PlanImage.width/height has them), from the
  // lower-left corner of the page as it is shown (rotation and CropBox applied), y up
  segments: Float32Array
  // The corners and ends (x, y pairs, without repeats): the points of a curve in between are not here
  vertices: Float32Array
}

export type PdfSnapResult = ({ status: 'ready' } & PdfSnapGeometry) | { status: 'none' } | { status: 'tooComplex' }

// More lines than this in a page and the snap is dropped (the user marks the points by hand): a partial list would lie.
// A real CAD sheet has about 100 000 (measured: 31 000 to 112 000, read in 0.3 s, indexed in under 40 ms)
export const MAX_SNAP_SEGMENTS = 400_000

const MAX_CACHED_PAGES = 6
// Straight pieces a curve is cut in (its in-between points are not corners)
const CURVE_STEPS = 8
// Operators handled between two pauses, so a heavy page never freezes the screen
const OPS_PER_SLICE = 4000
// Anything that ends further than this outside the page is not on the visible sheet
const PAGE_MARGIN = 1
const MIN_LENGTH = 1e-6

// DrawOPS of PDF.js (the path data inside constructPath); the library does not export them
const MOVE = 0
const LINE = 1
const CURVE = 2
const QUAD = 3
const CLOSE = 4

type Matrix = [number, number, number, number, number, number]
export type OpsTable = Record<string, number>

export interface OperatorListLike {
  fnArray: ArrayLike<number>
  argsArray: ArrayLike<any>
}

// The layers of a document (PDF.js: pdf.getOptionalContentConfig()): which are switched on
export interface LayersLike {
  isVisible(group: unknown): boolean
}

export interface PageLike {
  getViewport(options: { scale: number }): { transform: number[]; width: number; height: number }
  getOperatorList(): Promise<OperatorListLike>
}

// Apply `m`, then `n` (PDF's row-vector convention)
export function multiply(m: ArrayLike<number>, n: ArrayLike<number>): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ]
}

const pause = () => new Promise<void>(resolve => setTimeout(resolve, 0))

// The path data of a constructPath call: PDF.js 6 hands it as [Float32Array]; an older shape is the array itself
function pathData(raw: unknown): ArrayLike<number> | null {
  if (!raw || typeof raw !== 'object') return null
  const first = (raw as ArrayLike<unknown>)[0]
  if (typeof first === 'number') return raw as ArrayLike<number>
  return first && typeof first === 'object' ? (first as ArrayLike<number>) : null
}

export async function extractSnapGeometry(
  page: PageLike,
  ops: OpsTable,
  options: { maxSegments?: number; layers?: LayersLike | null } = {}
): Promise<PdfSnapResult> {
  const maxSegments = options.maxSegments ?? MAX_SNAP_SEGMENTS
  const viewport = page.getViewport({ scale: 1 })
  // Page space to the drawing's: the viewport (CropBox, rotation, origin) and then y turned to point up
  const toDrawing = (matrix: Matrix) => multiply(multiply(matrix, viewport.transform), [1, 0, 0, -1, 0, viewport.height])

  // Without the layer list every stroke counts
  const layers = options.layers ?? null

  const list = await page.getOperatorList()
  const stroked = new Set([ops.stroke, ops.closeStroke, ops.fillStroke, ops.eoFillStroke, ops.closeFillStroke, ops.closeEOFillStroke])
  const closing = new Set([ops.closeStroke, ops.closeFillStroke, ops.closeEOFillStroke])

  let ctm: Matrix = [1, 0, 0, 1, 0, 0]
  const stack: Matrix[] = []
  // One entry per open marked-content section: false when it is a layer that is switched off
  const marked: (boolean | null)[] = []
  let hidden = 0

  const seen = new Set<string>()
  const vertexSeen = new Set<string>()
  const segments: number[] = []
  const vertices: number[] = []
  const key = (x: number, y: number) => `${Math.round(x * 100)},${Math.round(y * 100)}`

  const addVertex = (x: number, y: number) => {
    const id = key(x, y)
    if (vertexSeen.has(id)) return
    vertexSeen.add(id)
    vertices.push(x, y)
  }

  const addSegment = (x1: number, y1: number, real1: boolean, x2: number, y2: number, real2: boolean) => {
    if (![x1, y1, x2, y2].every(Number.isFinite)) return
    if (Math.hypot(x2 - x1, y2 - y1) < MIN_LENGTH) return
    // Wholly outside the sheet: not something the user can see
    if (Math.max(x1, x2) < -PAGE_MARGIN || Math.min(x1, x2) > viewport.width + PAGE_MARGIN) return
    if (Math.max(y1, y2) < -PAGE_MARGIN || Math.min(y1, y2) > viewport.height + PAGE_MARGIN) return

    const a = key(x1, y1)
    const b = key(x2, y2)
    const id = a < b ? `${a}|${b}` : `${b}|${a}`
    if (seen.has(id)) return
    seen.add(id)
    segments.push(x1, y1, x2, y2)
    if (real1) addVertex(x1, y1)
    if (real2) addVertex(x2, y2)
  }

  const stroke = (data: ArrayLike<number>, closeLast: boolean) => {
    const m = toDrawing(ctm)
    const at = (x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

    // Current point and the start of the subpath, in the page's own space (curves are cut there) and drawn
    let cx = 0
    let cy = 0
    let startX = 0
    let startY = 0
    let open = false
    // Whether the current point is a corner or end (true) or a point in the middle of a curve
    let real = true

    const lineTo = (x: number, y: number, endIsReal = true) => {
      const [fromX, fromY] = at(cx, cy)
      const [toX, toY] = at(x, y)
      addSegment(fromX, fromY, real, toX, toY, endIsReal)
      cx = x
      cy = y
      real = endIsReal
    }

    for (let i = 0; i < data.length; ) {
      const op = data[i++]
      if (op === MOVE) {
        cx = startX = data[i++]
        cy = startY = data[i++]
        open = true
        real = true
      } else if (op === LINE) {
        lineTo(data[i++], data[i++])
      } else if (op === CURVE) {
        const [x1, y1, x2, y2, x3, y3] = [data[i++], data[i++], data[i++], data[i++], data[i++], data[i++]]
        const [x0, y0] = [cx, cy]
        for (let step = 1; step <= CURVE_STEPS; step++) {
          const t = step / CURVE_STEPS
          const u = 1 - t
          const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3
          const y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3
          lineTo(x, y, step === CURVE_STEPS)
        }
      } else if (op === QUAD) {
        const [x1, y1, x2, y2] = [data[i++], data[i++], data[i++], data[i++]]
        const [x0, y0] = [cx, cy]
        for (let step = 1; step <= CURVE_STEPS; step++) {
          const t = step / CURVE_STEPS
          const u = 1 - t
          lineTo(u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * y0 + 2 * u * t * y1 + t * t * y2, step === CURVE_STEPS)
        }
      } else if (op === CLOSE) {
        if (open) lineTo(startX, startY)
      } else {
        // An instruction this reader does not know: the rest of the data cannot be read safely
        return
      }
      if (segments.length / 4 > maxSegments) return
    }
    // "s" and "b" close the last subpath by themselves
    if (closeLast && open && (cx !== startX || cy !== startY)) lineTo(startX, startY)
  }

  const { fnArray, argsArray } = list
  for (let index = 0; index < fnArray.length; index++) {
    if (index % OPS_PER_SLICE === OPS_PER_SLICE - 1) await pause()
    const fn = fnArray[index]
    const args = argsArray[index]

    if (fn === ops.save) {
      stack.push(ctm)
    } else if (fn === ops.restore) {
      ctm = stack.pop() ?? ctm
    } else if (fn === ops.transform) {
      ctm = multiply(args, ctm)
    } else if (fn === ops.paintFormXObjectBegin) {
      // Like the canvas: a form is its own block, with its own matrix
      stack.push(ctm)
      if (args?.[0]) ctm = multiply(args[0], ctm)
    } else if (fn === ops.paintFormXObjectEnd) {
      ctm = stack.pop() ?? ctm
    } else if (fn === ops.beginMarkedContentProps || fn === ops.beginMarkedContent) {
      let visible: boolean | null = null
      if (fn === ops.beginMarkedContentProps && args?.[0] === 'OC' && layers && args[1]) {
        try {
          visible = layers.isVisible(args[1])
        } catch {
          visible = null
        }
      }
      marked.push(visible)
      if (visible === false) hidden++
    } else if (fn === ops.endMarkedContent) {
      if (marked.pop() === false) hidden--
    } else if (fn === ops.constructPath && hidden === 0) {
      // Only a path that is stroked gives lines: not a clip, not a fill alone
      if (stroked.has(args[0])) {
        const data = pathData(args[1])
        if (data) stroke(data, closing.has(args[0]))
      }
    }

    if (segments.length / 4 > maxSegments) return { status: 'tooComplex' }
  }

  if (segments.length === 0) return { status: 'none' }
  return { status: 'ready', segments: new Float32Array(segments), vertices: new Float32Array(vertices) }
}

// Each file and page is read once, and only when asked for
const read = new WeakMap<File, Map<number, Promise<PdfSnapResult>>>()

// page: 1 is the first. A failure is not kept: the next try reads again.
export function getPdfSnapGeometry(file: File, page: number | null): Promise<PdfSnapResult> {
  const key = Math.max(1, Math.floor(page ?? 1))
  const pages = read.get(file) ?? new Map<number, Promise<PdfSnapResult>>()
  read.set(file, pages)

  let result = pages.get(key)
  if (!result) {
    if (pages.size >= MAX_CACHED_PAGES) pages.delete(pages.keys().next().value as number)
    result = readPage(file, key)
    result.catch(() => pages.delete(key))
    pages.set(key, result)
  }
  return result
}

async function readPage(file: File, page: number): Promise<PdfSnapResult> {
  const { pdf, close } = await openPdf(file)
  try {
    const lib = await import('pdfjs-dist')
    const sheet = await pdf.getPage(Math.min(page, pdf.numPages))
    // The layers belong to the document; if they cannot be read every stroke counts
    const layers = await pdf.getOptionalContentConfig().catch(() => null)
    return await extractSnapGeometry(sheet as unknown as PageLike, lib.OPS as unknown as OpsTable, { layers })
  } finally {
    close()
  }
}
