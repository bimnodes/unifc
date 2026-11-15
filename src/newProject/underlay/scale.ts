// The scale of a background plan from two points on it and the real distance between them.

export interface Point {
  x: number
  y: number
}

// Metres per drawing unit that make sense for a building plan
export const MIN_SCALE = 1e-6
export const MAX_SCALE = 1e3

export const distance = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y)

// Metres per drawing unit, or null when the points or the distance cannot give one
export function scaleFromTwoPoints(a: Point, b: Point, realMetres: number): number | null {
  const measured = distance(a, b)
  if (!Number.isFinite(measured) || measured <= 0) return null
  if (!Number.isFinite(realMetres) || realMetres <= 0) return null
  const scale = realMetres / measured
  // A plan 1 mm per kilometre or a kilometre per millimetre is a typing mistake
  return scale >= MIN_SCALE && scale <= MAX_SCALE ? scale : null
}
