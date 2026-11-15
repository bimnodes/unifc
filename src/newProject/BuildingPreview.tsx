// The building that grows while the user answers: one block per floor, basements below the ground
// line, a foundation slab for a new build. A small three.js scene of its own (not the IFC viewer).
// It draws only when something changes, and frees the GPU when it goes away.

import { useEffect, useRef, useState } from 'react'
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
  Sphere,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { loadBigGeometry } from '../bigGeometry/loadBigGeometry'
import { FOOTPRINT } from './underlay/footprint.ts'
import { buildPlanMesh, disposePlanMesh, type ResolvedPlan } from './underlay/planMesh.ts'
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
  // A linked IFC: it is drawn in place of the blocks (read from disk by a worker, never held whole)
  linkedFile?: File | null
  loadingText?: string
  failedText?: string
  // Background plans, each on its floor
  plans?: ResolvedPlan[]
}

const WIDTH = FOOTPRINT.width
const DEPTH = FOOTPRINT.depth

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
  ground: Mesh
  // Where the linked model is, once some of it is in; the blocks' own size is used until then
  fit: { current: { centre: Vector3; radius: number } | null }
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

export function BuildingPreview({ levels, showBuilding, foundation, use, label, linkedFile = null, loadingText = '', failedText = '', plans = [] }: BuildingPreviewProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const sceneryRef = useRef<Scenery | null>(null)
  const framedRef = useRef(false)
  const [linkedStatus, setLinkedStatus] = useState<'none' | 'loading' | 'ready' | 'failed'>('none')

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
    const fit: Scenery['fit'] = { current: null }

    // Frames the whole building in view, whatever the shape of the panel, keeping the direction
    // the user is looking from
    const frame = () => {
      const centre = fit.current?.centre.clone() ?? new Vector3(0, (bounds.top + bounds.bottom) / 2, 0)
      const direction = framedRef.current
        ? camera.position.clone().sub(controls.target).normalize()
        : new Vector3(1, 0.7, 1.25).normalize()

      const halfHeight = Math.max(bounds.top - bounds.bottom, 1) / 2
      const radius = fit.current?.radius ?? Math.hypot(WIDTH / 2, DEPTH / 2, halfHeight)
      const halfVertical = (camera.fov * Math.PI) / 360
      const halfHorizontal = Math.atan(Math.tan(halfVertical) * camera.aspect)
      const distance = (radius / Math.sin(Math.min(halfVertical, halfHorizontal))) * 1.05

      // A linked model can be any size: the depth range follows it
      camera.near = fit.current ? Math.max(radius / 500, 0.1) : 0.1
      camera.far = Math.max(400, distance + radius * 10)
      camera.updateProjectionMatrix()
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

    sceneryRef.current = { renderer, scene, camera, controls, building, render, bounds, frame, ground, fit }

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

    // With a linked model (and while it can be drawn) it takes the place of the blocks
    const linked = showBuilding && linkedFile !== null && linkedStatus !== 'failed'
    scenery.ground.visible = !linked
    const blocks = showBuilding && !linked

    if (linked) {
      // Nothing of ours to draw; the model frames itself as it arrives
    } else if (blocks) {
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

    if (!linked) scenery.fit.current = null
    bounds.top = top
    bounds.bottom = bottom
    frame()
    hostRef.current?.setAttribute('data-blocks', String(blocks ? levels.length : 0))
  }, [levels, showBuilding, foundation, use, linkedFile, linkedStatus])

  // The linked model, read by the geometry worker; leaving ends the worker
  useEffect(() => {
    const scenery = sceneryRef.current
    if (!scenery || !linkedFile) {
      setLinkedStatus('none')
      return
    }

    let alive = true
    setLinkedStatus('loading')
    const { scene, renderer, camera, render, fit, frame } = scenery

    const handle = loadBigGeometry({
      file: linkedFile,
      scene,
      renderer,
      camera: () => camera,
      onProgress: () => {},
      onGrow: (box, frameNow) => {
        if (!alive || box.isEmpty()) return
        const sphere = box.getBoundingSphere(new Sphere())
        fit.current = { centre: sphere.center.clone(), radius: Math.max(sphere.radius, 1) }
        if (frameNow) frame()
        else render()
      },
    })

    handle.done
      .then(() => alive && setLinkedStatus('ready'))
      .catch(error => {
        console.error('Could not draw the linked model:', error)
        // What was drawn before it failed goes too, so it does not sit under the blocks
        handle.cancel()
        if (alive) setLinkedStatus('failed')
      })

    return () => {
      alive = false
      handle.cancel()
      fit.current = null
    }
  }, [linkedFile])

  // The background plans, drawn on their floors
  const [planCount, setPlanCount] = useState(0)
  useEffect(() => {
    const scenery = sceneryRef.current
    if (!scenery) return

    let alive = true
    const made: Mesh[] = []

    void Promise.all(
      plans.map(plan =>
        buildPlanMesh(plan).then(
          mesh => mesh,
          error => {
            console.error('Could not draw a plan:', error)
            return null
          }
        )
      )
    ).then(meshes => {
      for (const mesh of meshes) {
        if (!mesh) continue
        if (alive) {
          scenery.scene.add(mesh)
          made.push(mesh)
        } else {
          disposePlanMesh(mesh)
        }
      }
      if (alive) {
        setPlanCount(made.length)
        scenery.render()
      }
    })

    return () => {
      alive = false
      made.forEach(mesh => {
        scenery.scene.remove(mesh)
        disposePlanMesh(mesh)
      })
    }
  }, [plans])

  // Going back to the first screen hides the model without ending its worker
  useEffect(() => {
    const scenery = sceneryRef.current
    const group = scenery?.scene.getObjectByName('unifc-big-geometry')
    if (!scenery || !group) return
    group.visible = showBuilding
    scenery.render()
  }, [showBuilding, linkedStatus])

  const linkedShown = showBuilding && linkedFile !== null && linkedStatus !== 'failed'

  return (
    <div
      ref={hostRef}
      className="journey-preview-canvas"
      role="img"
      aria-label={label}
      data-testid="building-preview"
      data-levels={showBuilding ? levels.length : 0}
      data-mode={linkedShown ? 'linked' : showBuilding ? 'building' : 'plot'}
      data-linked={linkedShown ? linkedStatus : 'none'}
      data-plans={planCount}
      data-foundation={showBuilding && !linkedShown && foundation ? 'yes' : 'no'}
    >
      {showBuilding && linkedFile !== null && linkedStatus !== 'ready' && linkedStatus !== 'none' && (
        <p className="journey-preview-status" role="status">
          {linkedStatus === 'failed' ? failedText : loadingText}
        </p>
      )}
    </div>
  )
}
