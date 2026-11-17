// The object snap of a CAD program, for the points of a plan: of a list of vertices (x, y, z in the scene, three numbers
// each), the one nearest the pointer on screen, if it is within `reach` pixels. `toScreen` says where a vertex lies on
// screen (null when it is out of view).

export interface Snapped {
  // Index of the vertex in the list (not of its first number)
  index: number
  x: number
  y: number
}

export function nearestVertex(
  vertices: ArrayLike<number>,
  toScreen: (x: number, y: number, z: number) => { x: number; y: number } | null,
  pointer: { x: number; y: number },
  reach: number
): Snapped | null {
  let best: Snapped | null = null
  let bestDistance = reach

  for (let i = 0; i + 2 < vertices.length; i += 3) {
    const screen = toScreen(vertices[i], vertices[i + 1], vertices[i + 2])
    if (!screen) continue
    const distance = Math.hypot(screen.x - pointer.x, screen.y - pointer.y)
    if (distance < bestDistance) {
      bestDistance = distance
      best = { index: i / 3, x: screen.x, y: screen.y }
    }
  }

  return best
}
