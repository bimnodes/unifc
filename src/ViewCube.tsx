import { useEffect, useMemo, useRef } from 'react'
import { Box3, Vector3 } from 'three'
import { useLanguage } from './hooks/useLanguage'
import './ViewCube.css'

interface ViewCubeProps {
  // The viewer's context: its camera is followed, and moved when a piece is pressed
  context: any
}

type V3 = [number, number, number]

// Edge of the cube; its corners are sliced off by CORNER (like a die); an edge is a thin strip of EDGE
const SIZE = 64
const CORNER = 13
const EDGE = 3
const HALF = SIZE / 2

// Where each face is, as the direction the camera takes to look at it from outside. y is up; the front looks to -z, so the
// camera sits at +z.
const FACES: Record<string, V3> = {
  front: [0, 0, 1],
  back: [0, 0, -1],
  right: [1, 0, 0],
  left: [-1, 0, 0],
  top: [0, 1, 0],
  bottom: [0, -1, 0],
}

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => {
  const length = Math.hypot(...a)
  return [a[0] / length, a[1] / length, a[2] / length]
}
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export interface Piece {
  id: string
  // Direction in the viewer's axes (y up) the camera goes to
  dir: V3
  kind: 'face' | 'edge' | 'corner'
  // The face's name, for its text
  face?: string
  style: React.CSSProperties
}

// Every piece of the cube is a flat plate standing at some distance along its normal. The cube's own axes are CSS ones
// (y down), so the normal is flipped in y there; the plate's own axes are built from it, turning without mirroring.
function buildPieces(): Piece[] {
  const pieces: Piece[] = []
  const frame = (dir: V3, along?: V3) => {
    const normal = unit(dir)
    const local: V3 = [normal[0], -normal[1], normal[2]]
    const x: V3 = along ?? (Math.abs(local[1]) > 0.99 ? [1, 0, 0] : unit(cross([0, 1, 0], local)))
    return { local, x, y: cross(local, x) }
  }
  const place = (id: string, kind: Piece['kind'], dir: V3, distance: number, width: number, height: number, along?: V3, polygon?: (x: V3, y: V3, local: V3) => string, face?: string) => {
    const { local, x, y } = frame(dir, along)
    const matrix = [...x, 0, ...y, 0, ...local, 0, local[0] * distance, local[1] * distance, local[2] * distance, 1]
    pieces.push({
      id,
      dir,
      kind,
      face,
      style: {
        width,
        height,
        left: HALF - width / 2,
        top: HALF - height / 2,
        transform: `matrix3d(${matrix.join(',')})`,
        clipPath: polygon?.(x, y, local),
      },
    })
  }

  // A face: the whole square, but for the corners cut off and a thin strip along each side left to the edges
  const facePolygon = () => {
    const k = CORNER
    const e = EDGE
    const points = [[k, e], [SIZE - k, e], [SIZE - e, k], [SIZE - e, SIZE - k], [SIZE - k, SIZE - e], [k, SIZE - e], [e, SIZE - k], [e, k]]
    return `polygon(${points.map(([x, y]) => `${x}px ${y}px`).join(',')})`
  }
  for (const [face, dir] of Object.entries(FACES)) place(face, 'face', dir, HALF, SIZE, SIZE, undefined, facePolygon, face)

  for (const a of [-1, 0, 1])
    for (const b of [-1, 0, 1])
      for (const c of [-1, 0, 1]) {
        const dir: V3 = [a, b, c]
        const count = Math.abs(a) + Math.abs(b) + Math.abs(c)
        if (count === 2) {
          // The line between two faces: a thin strip along the edge (the axis the edge's direction has no part in)
          const along: V3 = a === 0 ? [1, 0, 0] : b === 0 ? [0, 1, 0] : [0, 0, 1]
          place(`edge-${dir.join('_')}`, 'edge', dir, (2 * HALF - EDGE) / Math.SQRT2, SIZE - 2 * CORNER, EDGE * Math.SQRT2, along)
        } else if (count === 3) {
          // A triangle across the corner: its vertices are the points of the three edges at CORNER from the corner
          const size = CORNER * 2.4
          const distance = (3 * HALF - CORNER) / Math.sqrt(3)
          const polygon = (x: V3, y: V3, local: V3) =>
            `polygon(${[0, 1, 2]
              .map(i => {
                const point: V3 = [a * HALF, -b * HALF, c * HALF]
                point[i] = [a, -b, c][i] * (HALF - CORNER)
                const around: V3 = [point[0] - local[0] * distance, point[1] - local[1] * distance, point[2] - local[2] * distance]
                return `${size / 2 + dot(around, x)}px ${size / 2 + dot(around, y)}px`
              })
              .join(',')})`
          place(`corner-${dir.join('_')}`, 'corner', dir, distance, size, size, undefined, polygon)
        }
      }
  return pieces
}

// The usual 3D view cube: it turns with the camera. A face, an edge or a corner puts the camera exactly on that side.
export function ViewCube({ context }: ViewCubeProps) {
  const { t } = useLanguage()
  const cube = useRef<HTMLDivElement>(null)
  const pieces = useMemo(buildPieces, [])

  useEffect(() => {
    let frame = 0
    const tick = () => {
      const camera = context?.getCamera?.()
      const element = cube.current
      if (camera && element) {
        camera.updateMatrixWorld?.()
        const e = camera.matrixWorldInverse.elements
        // The cube's own axes are CSS ones (y down), the camera's are y up: the rotation is conjugated by the y flip, which
        // turns it without mirroring, so the texts read the right way round
        element.style.transform = `matrix3d(${e[0]},${-e[1]},${e[2]},0,${-e[4]},${e[5]},${-e[6]},0,${e[8]},${-e[9]},${e[10]},0,0,0,0,1)`
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [context])

  // What is on show: the box the cut leaves, or the visible model when it is not cut
  const shownBox = () => {
    const box = new Box3()
    const planes = context.getRenderer?.()?.clippingPlanes
    if (planes?.length === 6) {
      box.min.set(-planes[0].constant, -planes[2].constant, -planes[4].constant)
      box.max.set(planes[1].constant, planes[3].constant, planes[5].constant)
    } else {
      context.getScene().traverse((object: any) => object.isMesh && object.visible && box.expandByObject(object))
    }
    return box
  }

  // A face shows the model exactly from that side, so it goes orthographic: in perspective the sides and the slabs always lean
  // a little towards the vanishing point. An edge or a corner is a 3D angle, so the view goes back to perspective.
  const look = async (dir: V3, kind: Piece['kind']) => {
    const ifcCamera = context?.ifcCamera
    const controls = ifcCamera?.cameraControls
    if (!controls) return
    // Straight above or below, a hair off the vertical keeps the camera's turning well defined
    const [dx, dy, dz] = unit(dir[0] === 0 && dir[2] === 0 ? [0, dir[1], 0.001] : dir)
    const box = shownBox()

    if (kind === 'face' && !box.isEmpty()) {
      const centre = box.getCenter(new Vector3())
      const size = box.getSize(new Vector3())
      const distance = Math.max(size.length() * 1.5, 10)
      ifcCamera.projection = 1
      await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
      await controls.setLookAt(centre.x + dx * distance, centre.y + dy * distance, centre.z + dz * distance, centre.x, centre.y, centre.z, false)
      const ortho = ifcCamera.orthographicCamera
      const [across, up] = dir[1] !== 0 ? [size.x, size.z] : dir[0] !== 0 ? [size.z, size.y] : [size.x, size.y]
      const zoom = Math.min((ortho.right - ortho.left) / Math.max(across * 1.15, 0.5), (ortho.top - ortho.bottom) / Math.max(up * 1.15, 0.5))
      await controls.zoomTo(zoom, false)
      return
    }

    const target = box.isEmpty() ? (controls.getTarget(new Vector3()) as Vector3) : box.getCenter(new Vector3())
    const position = controls.getPosition(new Vector3()) as Vector3
    const wasOrtho = ifcCamera.projection === 1
    const distance = wasOrtho && !box.isEmpty() ? Math.max(box.getSize(new Vector3()).length() * 1.1, 5) : Math.max(position.distanceTo(controls.getTarget(new Vector3())), 1)
    if (wasOrtho) ifcCamera.projection = 0
    void controls.setLookAt(target.x + dx * distance, target.y + dy * distance, target.z + dz * distance, target.x, target.y, target.z, !wasOrtho)
  }

  return (
    <div className="viewcube" data-testid="viewcube" style={{ width: SIZE, height: SIZE }}>
      <div className="viewcube-cube" ref={cube}>
        {pieces.map(piece => (
          <button key={piece.id} type="button" className={`viewcube-piece viewcube-${piece.kind}`} data-testid={`viewcube-${piece.id}`} style={piece.style} onClick={() => void look(piece.dir, piece.kind)}>
            {piece.face ? t(`viewcube.${piece.face}`) : ''}
          </button>
        ))}
      </div>
    </div>
  )
}

// The same cube for a view of its own (no web-ifc viewer): `getMatrix` gives the elements of the camera's view matrix with the axes of the cube (y up) and `onLook` is told the
// direction, in those axes, the camera is asked to go to. `size` is the edge on screen in pixels: the cube is drawn at SIZE and scaled.
export function ViewCubeBase({ getMatrix, onLook, size = SIZE }: { getMatrix: () => number[] | null; onLook: (dir: V3, kind: Piece['kind']) => void; size?: number }) {
  const { t } = useLanguage()
  const cube = useRef<HTMLDivElement>(null)
  const pieces = useMemo(() => buildPieces(), [])
  const latest = useRef(getMatrix)
  useEffect(() => {
    latest.current = getMatrix
  })
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const e = latest.current()
      const element = cube.current
      if (e && element) element.style.transform = `matrix3d(${e[0]},${-e[1]},${e[2]},0,${-e[4]},${e[5]},${-e[6]},0,${e[8]},${-e[9]},${e[10]},0,0,0,0,1)`
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <div style={{ width: size, height: size }}>
      <div className="viewcube" data-testid="viewcube" style={{ width: SIZE, height: SIZE, transform: `scale(${size / SIZE})`, transformOrigin: '0 0' }}>
        <div className="viewcube-cube" ref={cube}>
          {pieces.map(piece => (
            <button key={piece.id} type="button" className={`viewcube-piece viewcube-${piece.kind}`} data-testid={`viewcube-${piece.id}`} style={piece.style} onClick={() => onLook(piece.dir, piece.kind)}>
              {piece.face ? t(`viewcube.${piece.face}`) : ''}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
