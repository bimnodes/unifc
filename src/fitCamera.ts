// Framing of a selection: how far the camera has to be, looking in the same direction, so the
// selection sits in the middle of the viewport with at least `margin` pixels free on each side.
// Independent of the current zoom: the result only depends on the box, the view direction, the
// field of view and the viewport. The side that limits the fit gets exactly `margin`.

export type Vec3 = readonly [number, number, number]

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export interface FitInput {
  // The 8 corners of the selection's bounding box, relative to its centre
  corners: Vec3[]
  // Camera axes in world space: screen right, screen up and the viewing direction
  right: Vec3
  up: Vec3
  forward: Vec3
  // Vertical field of view in degrees (perspective camera)
  fov: number
  // Viewport in pixels
  width: number
  height: number
  // Free space wanted between the selection and each edge of the viewport, in pixels
  margin: number
}

// Distance from the box centre to the camera along the viewing direction
export function fitDistance({ corners, right, up, forward, fov, width, height, margin }: FitInput): number {
  // Never ask for more margin than leaves a third of the smaller side for the selection
  const m = Math.min(margin, Math.min(width, height) / 3)
  const tanV = Math.tan((fov * Math.PI) / 360) * ((height - 2 * m) / height)
  const tanH = Math.tan((fov * Math.PI) / 360) * (width / height) * ((width - 2 * m) / width)

  let distance = 0

  for (const corner of corners) {
    // A corner at depth D + along (along > 0 is further away) is inside when |side| <= tan * depth
    const along = dot(corner, forward)
    distance = Math.max(
      distance,
      Math.abs(dot(corner, right)) / tanH - along,
      Math.abs(dot(corner, up)) / tanV - along
    )
  }

  return distance
}

export interface View {
  // Camera position relative to the box centre, in world axes
  eye: Vec3
  // Distance along the viewing direction from the eye to the point it looks at
  distance: number
}

// Projects the corners from `eye` and returns the pixel bounds, measured from the viewport centre
function screenBounds(input: FitInput, eye: Vec3) {
  const { corners, right, up, forward, fov, width, height } = input
  const tanV = Math.tan((fov * Math.PI) / 360)
  const tanH = tanV * (width / height)
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity

  for (const corner of corners) {
    const rel: Vec3 = [corner[0] - eye[0], corner[1] - eye[1], corner[2] - eye[2]]
    const depth = dot(rel, forward)
    if (depth <= 0) return null
    const x = (dot(rel, right) / (depth * tanH)) * (width / 2)
    const y = (dot(rel, up) / (depth * tanV)) * (height / 2)
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  }

  return { minX, maxX, minY, maxY }
}

// Like fitDistance, but also slides the camera sideways so the projected silhouette is centred:
// with perspective the box centre is not the centre of what is seen. Iterates until it settles.
export function fitView(input: FitInput): View {
  const { right, up, forward, width, height } = input
  const m = Math.min(input.margin, Math.min(width, height) / 3)
  let distance = fitDistance(input)
  let a = 0
  let b = 0
  const eyeAt = (): Vec3 => [
    right[0] * a + up[0] * b - forward[0] * distance,
    right[1] * a + up[1] * b - forward[1] * distance,
    right[2] * a + up[2] * b - forward[2] * distance,
  ]
  const tanV = Math.tan((input.fov * Math.PI) / 360)

  for (let round = 0; round < 80; round++) {
    const bounds = screenBounds(input, eyeAt())
    if (!bounds) break

    // Pan: what is seen off-centre by cx pixels is `cx` pixels away at the depth of the box centre
    const cx = (bounds.minX + bounds.maxX) / 2
    const cy = (bounds.minY + bounds.maxY) / 2
    a += ((cx / (width / 2)) * tanV * (width / height)) * distance
    b += ((cy / (height / 2)) * tanV) * distance

    // Zoom: the limiting side must end up exactly `m` from its edge
    const scale = Math.max((bounds.maxX - bounds.minX) / (width - 2 * m), (bounds.maxY - bounds.minY) / (height - 2 * m))
    distance *= scale
    if (Math.abs(scale - 1) < 1e-7 && Math.abs(cx) < 1e-4 && Math.abs(cy) < 1e-4) break
  }

  return { eye: eyeAt(), distance }
}
