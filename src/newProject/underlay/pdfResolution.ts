// How sharp a PDF page is drawn into the picture the 3D views and the alignment screen use. The picture used to be 1600 px on
// its long side whatever the sheet, which made a large CAD sheet (3500 x 7000 points) a blur as soon as it was zoomed.
// Now it follows the sheet: as sharp as it can be within what a graphics card takes (4096 px is safe everywhere) and what is
// reasonable to keep in memory (12 million pixels, about 48 MB), and never finer than 4 pixels per point, which a small page
// does not need.

export const PDF_MAX_SIDE = 4096
export const PDF_MAX_AREA = 12_000_000
export const PDF_MAX_PIXELS_PER_POINT = 4

// Pixels per PDF point for a page `width` x `height` points
export function pdfRenderScale(width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return 1
  return Math.min(PDF_MAX_SIDE / Math.max(width, height), Math.sqrt(PDF_MAX_AREA / (width * height)), PDF_MAX_PIXELS_PER_POINT)
}
