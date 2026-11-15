// The building that grows while the user answers: one block per floor, basements below the ground
// line, a foundation slab for a new build. A small three.js scene of its own (not the IFC viewer).
// It draws only when something changes, and frees the GPU when it goes away.

import { useEffect, useRef } from 'react'
import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Level } from './levels.ts'

export interface BuildingPreviewProps {
  levels: Level[]
  // false: only the empty plot (first screen); true: the building
  showBuilding: boolean
  // A new build shows its foundation; an existing building does not
  foundation: boolean
  // Building use (field value of the setup panel), tints the floors
  use: string
  label: string
}

const WIDTH = 14
const DEPTH = 10

const USE_TINT: Record<string, string> = {
  residential: '#fcd9a8',
  office: '#a5c4ea',
  school: '#f3e08a',
  hospital: '#f4b8b8',
  industrial: '#b8bfc7',
  mixed: '#c9b6e8',
  other: '#b7d9b0',
}
const DEFAULT_TINT = '#93c5fd'
const BASEMENT_TINT = '#475569'

interface Scenery {
  renderer: WebGLRenderer
  scene: Scene
  camera: PerspectiveCamera
  controls: OrbitControls
  building: Group
  render: () => void
  // Vertical extent of what is drawn, in metres, and the function that frames it
  bounds: { top: number; bottom: number }
  frame: () => void
}

function disposeGroup(group: Group) {
  group.traverse(child => {
    const object = child as Mesh
    object.geometry?.dispose()
    const material = object.material
    if (Array.isArray(material)) material.forEach(item => item.dispose())
    else material?.dispose()
  })
  group.clear()
}

export function BuildingPreview({ levels, showBuilding, foundation, use, label }: BuildingPreviewProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const sceneryRef = useRef<Scenery | null>(null)
  const framedRef = useRef(false)

  // The scene, made once
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      // No WebGL (old machine, blocked): the journey still works without the picture
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    host.appendChild(renderer.domElement)
    renderer.domElement.style.display = 'block'

    const scene = new Scene()
    scene.add(new AmbientLight(0xffffff, 0.75))
    const sun = new DirectionalLight(0xffffff, 0.8)
    sun.position.set(8, 20, 12)
    scene.add(sun)

    // Ground: a slab you can see through, so the basements show below it
    const ground = new Mesh(
      new PlaneGeometry(60, 60),
      new MeshLambertMaterial({ color: '#aebbcd', transparent: true, opacity: 0.7, side: DoubleSide, depthWrite: false })
    )
    ground.rotation.x = -Math.PI / 2
    scene.add(ground)

    const building = new Group()
    scene.add(building)

    const camera = new PerspectiveCamera(40, 1, 0.1, 400)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    controls.maxPolarAngle = Math.PI * 0.62

    const render = () => renderer.render(scene, camera)
    controls.addEventListener('change', render)

    const bounds = { top: 3, bottom: 0 }

    // Frames the whole building in view, whatever the shape of the panel, keeping the direction
    // the user is looking from
    const frame = () => {
      const centre = new Vector3(0, (bounds.top + bounds.bottom) / 2, 0)
      const direction = framedRef.current
        ? camera.position.clone().sub(controls.target).normalize()
        : new Vector3(1, 0.7, 1.25).normalize()

      const halfHeight = Math.max(bounds.top - bounds.bottom, 1) / 2
      const radius = Math.hypot(WIDTH / 2, DEPTH / 2, halfHeight)
      const halfVertical = (camera.fov * Math.PI) / 360
      const halfHorizontal = Math.atan(Math.tan(halfVertical) * camera.aspect)
      const distance = (radius / Math.sin(Math.min(halfVertical, halfHorizontal))) * 1.05

      controls.target.copy(centre)
      camera.position.copy(centre).addScaledVector(direction, distance)
      camera.lookAt(centre)
      controls.update()
      framedRef.current = true
      render()
    }

    const resize = () => {
      const { clientWidth: width, clientHeight: height } = host
      if (width === 0 || height === 0) return
      renderer.setSize(width, height)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      frame()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    resize()

    sceneryRef.current = { renderer, scene, camera, controls, building, render, bounds, frame }

    return () => {
      observer.disconnect()
      controls.dispose()
      disposeGroup(building)
      ground.geometry.dispose()
      ;(ground.material as MeshLambertMaterial).dispose()
      renderer.dispose()
      renderer.domElement.remove()
      sceneryRef.current = null
      framedRef.current = false
    }
  }, [])

  // The building, rebuilt when the answers change
  useEffect(() => {
    const scenery = sceneryRef.current
    if (!scenery) return

    const { building, bounds, frame } = scenery
    disposeGroup(building)

    const edge = new LineBasicMaterial({ color: '#1e3a8a' })
    let top = 3
    let bottom = 0

    if (showBuilding) {
      for (const level of levels) {
        const height = Math.max(level.height, 0.5) * 0.92
        const tint = level.elevation < 0 ? BASEMENT_TINT : (USE_TINT[use] ?? DEFAULT_TINT)
        const geometry = new BoxGeometry(WIDTH, height, DEPTH)
        const block = new Mesh(geometry, new MeshLambertMaterial({ color: new Color(tint) }))
        block.position.y = level.elevation + height / 2
        building.add(block)

        const outline = new LineSegments(new EdgesGeometry(geometry), edge)
        outline.position.copy(block.position)
        building.add(outline)

        top = Math.max(top, level.elevation + level.height)
        bottom = Math.min(bottom, level.elevation)
      }

      if (foundation) {
        const slab = new BoxGeometry(WIDTH + 2, 0.6, DEPTH + 2)
        const mesh = new Mesh(slab, new MeshLambertMaterial({ color: BASEMENT_TINT }))
        mesh.position.y = bottom - 0.3
        building.add(mesh)
        bottom -= 0.6
      }
    } else {
      // The empty plot: a dashed outline on the ground
      const plot = new EdgesGeometry(new PlaneGeometry(WIDTH, DEPTH))
      const dashed = new LineSegments(plot, new LineDashedMaterial({ color: '#64748b', dashSize: 0.8, gapSize: 0.5 }))
      dashed.computeLineDistances()
      dashed.rotation.x = -Math.PI / 2
      dashed.position.y = 0.02
      building.add(dashed)
    }

    bounds.top = top
    bounds.bottom = bottom
    frame()
  }, [levels, showBuilding, foundation, use])

  return (
    <div
      ref={hostRef}
      className="journey-preview-canvas"
      role="img"
      aria-label={label}
      data-testid="building-preview"
      data-levels={showBuilding ? levels.length : 0}
      data-mode={showBuilding ? 'building' : 'plot'}
      data-foundation={showBuilding && foundation ? 'yes' : 'no'}
    />
  )
}
