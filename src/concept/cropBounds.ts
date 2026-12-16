// Crop view: what is still there after the crop. The crop is a few planes (what lies on their positive side is kept); «Zoom alles» frames the part of a box that is kept.
// Pure three.js maths, no scene: the corners of the kept part are the points where three of the planes (the crop's and the box's six faces) meet and all the others agree.
import { Box3, Matrix3, Plane, Vector3 } from 'three'

const EPS = 1e-6

// The box of the part of `box` that the planes keep; null when nothing of it is kept
export function boundsInCrop(box: Box3, planes: readonly Plane[]): Box3 | null {
  if (box.isEmpty()) return null
  // A flat box (a plan lies on one height) is given a little thickness, so its faces are not the same plane
  const solid = box.clone().expandByScalar(1e-3)
  const { min, max } = solid
  const all: Plane[] = [
    ...planes,
    new Plane(new Vector3(1, 0, 0), -min.x), new Plane(new Vector3(-1, 0, 0), max.x),
    new Plane(new Vector3(0, 1, 0), -min.y), new Plane(new Vector3(0, -1, 0), max.y),
    new Plane(new Vector3(0, 0, 1), -min.z), new Plane(new Vector3(0, 0, -1), max.z),
  ].map(plane => plane.clone().normalize())
  const kept = new Box3()
  const point = new Vector3()
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      for (let k = j + 1; k < all.length; k++) {
        const m = new Matrix3().set(all[i].normal.x, all[i].normal.y, all[i].normal.z, all[j].normal.x, all[j].normal.y, all[j].normal.z, all[k].normal.x, all[k].normal.y, all[k].normal.z)
        if (Math.abs(m.determinant()) < 1e-9) continue
        point.set(-all[i].constant, -all[j].constant, -all[k].constant).applyMatrix3(m.invert())
        if (all.every(plane => plane.distanceToPoint(point) >= -EPS * Math.max(1, point.length()))) kept.expandByPoint(point)
      }
    }
  }
  return kept.isEmpty() ? null : kept
}
