// Keeps the background plans of a three.js scene: a picture is built once per file and page, and
// moving or scaling a plan only places it again.

import { useEffect, useRef, useState } from 'react'
import type { Mesh, Scene } from 'three'
import { buildPlanMesh, disposePlanMesh, placePlanMesh, planKey, type ResolvedPlan } from './planMesh.ts'

// getScene gives the scene once it exists; `ready` changes when it does (or when the scene is replaced)
export function usePlanMeshes(
  getScene: () => Scene | null,
  ready: unknown,
  plans: ResolvedPlan[],
  changed: (built: Mesh[]) => void,
  // A plan that could not be drawn: which file and why (it is also logged)
  failed?: (plan: ResolvedPlan, error: unknown) => void
): number {
  const [count, setCount] = useState(0)
  const built = useRef(new Map<string, Mesh>())
  const latest = useRef(plans)
  const notify = useRef(changed)
  const fail = useRef(failed)
  useEffect(() => {
    latest.current = plans
    notify.current = changed
    fail.current = failed
  })

  const keys = plans.map(planKey).join(';')

  // Pictures: made for the plans that are new, dropped for the ones that went
  useEffect(() => {
    const scene = getScene()
    if (!scene) return

    let alive = true
    const wanted = new Map(latest.current.map(plan => [planKey(plan), plan]))

    for (const [key, mesh] of built.current) {
      if (!wanted.has(key)) {
        scene.remove(mesh)
        disposePlanMesh(mesh)
        built.current.delete(key)
      }
    }

    void Promise.all(
      [...wanted].filter(([key]) => !built.current.has(key)).map(([key, plan]) =>
        buildPlanMesh(plan).then(
          mesh => ({ key, mesh }),
          error => {
            console.error('Could not draw a plan:', error)
            // Only for a view that is still on screen
            if (alive) fail.current?.(plan, error)
            return null
          }
        )
      )
    ).then(results => {
      for (const result of results) {
        if (!result) continue
        if (!alive || !wanted.has(result.key) || built.current.has(result.key)) {
          disposePlanMesh(result.mesh)
          continue
        }
        result.mesh.userData.key = result.key
        scene.add(result.mesh)
        built.current.set(result.key, result.mesh)
        // The user may have moved it while it was being drawn
        const current = latest.current.find(plan => planKey(plan) === result.key)
        if (current) placePlanMesh(result.mesh, current)
      }
      if (alive) {
        setCount(built.current.size)
        notify.current([...built.current.values()])
      }
    })

    return () => {
      alive = false
    }
    // getScene and the callbacks are read through refs or are stable by contract
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, keys])

  // Everything goes with the scene
  useEffect(() => {
    const meshes = built.current
    return () => {
      const scene = getScene()
      for (const mesh of meshes.values()) {
        scene?.remove(mesh)
        disposePlanMesh(mesh)
      }
      meshes.clear()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  // Moving and scaling: no new picture
  useEffect(() => {
    for (const plan of plans) {
      const mesh = built.current.get(planKey(plan))
      if (mesh) placePlanMesh(mesh, plan)
    }
    notify.current([...built.current.values()])
  }, [plans, count])

  return count
}
