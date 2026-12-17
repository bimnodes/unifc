// The Exemplare put into the rooms of an Ebene, drawn over the floor plan and over 3D: a dot in the colour of their Kategorie and their name, following the camera.
import { useEffect, useRef } from 'react'
import { Vector3 } from 'three'

export interface Marker {
  id: string
  label: string
  color?: string
  // Its shape (metres, Z up, on Z = 0), drawn in the scene when it has one
  mesh?: import('../anlagen/geometry/mesh.ts').Mesh
  // Metres east and north of 0,0
  x: number
  y: number
  // The height of the floor it stands on (a Gebäude or a Gelände has several Ebenen); absent: the one of the view
  z?: number
}

interface Props {
  viewer: unknown
  host: React.RefObject<HTMLDivElement | null>
  elevation: number
  markers: Marker[]
  // The selected ones (instance ids) and what a click on one does (Shift or Ctrl adds)
  selected?: ReadonlySet<string>
  onPick?: (id: string, additive: boolean) => void
}

export function InstanceMarkers({ viewer, host, elevation, markers, selected, onPick }: Props) {
  const nodes = useRef(new Map<string, HTMLDivElement | null>())
  useEffect(() => {
    const context = (viewer as { context?: { ifcCamera?: { activeCamera?: import('three').Camera } } } | null)?.context
    const element = host.current
    if (!context || !element) return
    let raf = 0
    const point = new Vector3()
    const tick = () => {
      const camera = context.ifcCamera?.activeCamera
      if (camera) {
        const width = element.clientWidth
        const height = element.clientHeight
        for (const marker of markers) {
          const node = nodes.current.get(marker.id)
          if (!node) continue
          point.set(marker.x, marker.z ?? elevation, -marker.y).project(camera)
          const visible = point.z < 1
          node.style.display = visible ? '' : 'none'
          node.style.transform = `translate(${(((point.x + 1) / 2) * width).toFixed(1)}px, ${(((1 - point.y) / 2) * height).toFixed(1)}px)`
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [viewer, host, elevation, markers])
  return (
    <div className="lv-markers" data-testid="level-view-markers" data-selectable={onPick ? 'true' : undefined}>
      {markers.map(marker => (
        <div key={marker.id} ref={node => void nodes.current.set(marker.id, node)} className={`lv-marker${selected?.has(marker.id) ? ' is-selected' : ''}`} data-testid="level-view-marker" style={{ display: 'none' }} onPointerDown={event => event.stopPropagation()} onClick={event => onPick?.(marker.id, event.shiftKey || event.ctrlKey || event.metaKey)}>
          <span className="lv-marker-dot" style={{ background: marker.color ?? '#2563eb' }} />
          <span className="lv-marker-name">{marker.label}</span>
        </div>
      ))}
    </div>
  )
}
