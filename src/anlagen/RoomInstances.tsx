// P2.0 prototype: the instances of a room, shown inside Projektstruktur. Same instance as in Anlagenstruktur (one identity); deleting here removes only that instance.
// Exemplare without a room do not appear here (they have no IfcSpace): they are managed from their Objekt in Anlagenstruktur.
import { useLanguage } from '../hooks/useLanguage'
import { instanceLabel, instancesInRoom, removeInstance } from './model.ts'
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
