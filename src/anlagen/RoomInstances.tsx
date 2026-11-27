// P2.0 prototype: the instances of a room, shown inside Projektstruktur. Same instance as in Anlagenstruktur (one identity); deleting here removes only that instance.
// Exemplare without a room do not appear here (they have no IfcSpace): they are managed from their Objekt in Anlagenstruktur.
import { useLanguage } from '../hooks/useLanguage'
import { instanceLabel, instancesInRoom, removeInstance } from './model.ts'
import { DEMO_ROOMS, type Room } from './rooms.ts'
import { getState, setState, useAnlagen } from './store.ts'
import { anlTexts } from './texts.ts'

export function RoomInstances({ roomId, depth }: { roomId: string; depth: number }) {
  const { language } = useLanguage()
  const tx = anlTexts(language)
  const state = useAnlagen()
  const list = instancesInRoom(state, roomId)
  if (list.length === 0) return null
  return (
    <ul className="anl-list" data-testid={`room-instances-${roomId}`}>
      {list.map(instance => (
        <li key={instance.id} className="anl-instance" data-testid={`room-instance-${instance.id}`} style={{ paddingLeft: depth * 16 + 22 }}>
          <span className="anl-dot is-placed" />
          <span className="anl-name">{instanceLabel(state, instance)}</span>
          <button
            type="button"
            className="anl-icon"
            title={tx.roomRemove}
            aria-label={`${tx.roomRemove}: ${instanceLabel(state, instance)}`}
            data-testid={`room-instance-remove-${instance.id}`}
            onClick={() => {
              const result = removeInstance(getState(), instance.id)
              if (result.ok) setState(result.state)
            }}
          >
            ✕
          </button>
        </li>
      ))}
    </ul>
  )
}

// The demo rooms, when the open file holds no IfcSpace: a short list so the prototype can be tried on a new project
export function DemoRooms({ rooms }: { rooms: Room[] }) {
  const { language } = useLanguage()
  const tx = anlTexts(language)
  if (!rooms.some(room => room.demo)) return null
  return (
    <div className="anl anl-room-section" data-testid="demo-rooms">
      <h4>{tx.roomSection}</h4>
      <p className="anl-note">{tx.demoRooms}</p>
      <ul className="anl-list">
        {DEMO_ROOMS.map(room => (
          <li key={room.id} data-testid={`demo-room-${room.id}`}>
            <div className="anl-row">
              <span className="anl-kind anl-kind-group">R</span>
              <span className="anl-name">{room.label}</span>
            </div>
            <RoomInstances roomId={room.id} depth={0} />
          </li>
        ))}
      </ul>
    </div>
  )
}
