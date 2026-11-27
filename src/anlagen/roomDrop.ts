// P2.0 prototype: dropping an Objekt (a new Exemplar) or an Exemplar of the Anlagenstruktur onto a room of Geschosse und Räume. Only used while the split view is open.
import { addInstance, assignRoom } from './model.ts'
import type { Room } from './rooms.ts'
import { getState, setState } from './store.ts'

export const ROOM_DRAG_MIME = 'application/x-unifc-anlagen'

export type RoomDragPayload = { kind: 'family'; nodeId: string } | { kind: 'instance'; id: string }

export const roomDrop = {
  accepts: (types: readonly string[]): boolean => types.includes(ROOM_DRAG_MIME),
  // An Objekt makes a new Exemplar in the room; an Exemplar moves to it (the same Exemplar, a different room)
  drop(data: DataTransfer, room: Room): void {
    let payload: RoomDragPayload
    try {
      payload = JSON.parse(data.getData(ROOM_DRAG_MIME)) as RoomDragPayload
    } catch {
      return
    }
    const place = { id: room.id, label: room.label }
    const state = getState()
    const result = payload.kind === 'family' ? addInstance(state, payload.nodeId, place) : payload.kind === 'instance' ? assignRoom(state, payload.id, place) : null
    if (result?.ok) setState(result.state)
  },
}
