// Selecting walls with a rectangle dragged on the screen (Ctrl held), in the floor plan and in 3D alike. Pure apart from the camera it is given: it only projects.
// A wall is taken when its box, as the camera sees it, touches the rectangle (crossing selection: it does not have to be inside).
import type { Camera } from 'three'
import { Vector3 } from 'three'
import { wallKey, type LevelGeometry } from './levelGroup3d.ts'

// Corners of the rectangle in screen pixels (clientX/clientY), in any order
export interface ScreenRect {
  x0: number
  y0: number
  x1: number
  y1: number
}

// The keys (`wallKey`) of the walls the rectangle touches (those `shown` says are drawn; a hidden wall is never taken). `box` is the canvas on the screen. In 3D the box of a wall goes from the floor to the ceiling of its Ebene; in the plan it is its outline on the floor.
export function wallsInRect(levels: readonly LevelGeometry[], camera: Camera, box: { left: number; top: number; width: number; height: number }, rect: ScreenRect, threeD: boolean, shown: (levelId: string, exterior: boolean, key: string) => boolean = () => true): string[] {
  const left = Math.min(rect.x0, rect.x1)
  const right = Math.max(rect.x0, rect.x1)
  const top = Math.min(rect.y0, rect.y1)
  const bottom = Math.max(rect.y0, rect.y1)
  const keys: string[] = []
  const point = new Vector3()
  for (const level of levels) {
    level.walls.forEach((wall, index) => {
      if (!shown(level.id, wall.exterior, wallKey(level.id, index))) return
      let x0 = Infinity
      let x1 = -Infinity
      let y0 = Infinity
      let y1 = -Infinity
      for (const corner of wall.corners) {
        for (const z of threeD ? [level.elevation, level.elevation + level.height] : [level.elevation]) {
          // The plan's north is the scene's -z
          point.set(corner.x, z, -corner.y).project(camera)
          const sx = box.left + ((point.x + 1) / 2) * box.width
          const sy = box.top + ((1 - point.y) / 2) * box.height
          x0 = Math.min(x0, sx)
          x1 = Math.max(x1, sx)
          y0 = Math.min(y0, sy)
          y1 = Math.max(y1, sy)
        }
      }
      if (x1 >= left && x0 <= right && y1 >= top && y0 <= bottom) keys.push(wallKey(level.id, index))
    })
  }
  return keys
}
