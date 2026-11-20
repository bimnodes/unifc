// P1-04f-3 — EXPERIMENTAL zone: what the card reads, as ONE store subscription (`useSyncExternalStore`): the controller's state and the version module's state change the same counter.
// Everything else is derived while rendering from those two sources, so the card holds no state of its own that could disagree with them (the state of the operations,
// the baselines and the attempts lives in `versions`, outside the component: plan §3 rule 3).

import { useEffect, useSyncExternalStore } from 'react'
import { canPickFolder } from '../folderAccess.ts'
import type { VersionSource } from '../../projectSetup/versionSource.ts'
import { controller, versions } from './controller.ts'
import type { VersionedFolder } from './versions.ts'

let counter = 0
const listeners = new Set<() => void>()
const bump = () => {
  counter++
  for (const listener of listeners) listener()
}
// One subscription to each source for the whole page, registered the first time a card needs it
let wired = false
function subscribe(listener: () => void): () => void {
  if (!wired) {
    wired = true
    controller.binding.subscribe(bump)
    versions.subscribe(bump)
  }
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function useVersionedFolder(source: VersionSource): VersionedFolder {
  // The card is the current one for this session and project while it is mounted (a remount finds the state as it was)
  useEffect(() => versions.activate({ sessionId: source.sessionId, projectId: source.projectId }), [source.sessionId, source.projectId])
  useSyncExternalStore(subscribe, () => counter, () => counter)
  return versions.describe(source, canPickFolder())
}
