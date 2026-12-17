// The Räume tab of the eye menu in 3D: the Räume of the Ebene, each with one button, «isolate». The Raum isolated is the only one left (the same Räume are hidden as in the plan), and the 3D then
// draws only the walls that bound it (LevelView). Nothing else can be done with a Raum here: making, grouping, renaming and outlining are the plan's and the Projektstruktur's.
import { Fragment } from 'react'
import { createPortal } from 'react-dom'
import { useLanguage } from '../hooks/useLanguage'
import { isolateRoom, isRoomIsolated } from './levelVisibility.ts'
import type { PlanRoom } from './PlanRooms.tsx'

const TEXT = {
  de: { isolate: 'Isolieren', unnamed: 'Raum', empty: 'Noch keine Räume', noOutline: 'Ohne Umriss' },
  en: { isolate: 'Isolate', unnamed: 'Room', empty: 'No rooms yet', noOutline: 'No outline' },
  es: { isolate: 'Aislar', unnamed: 'Habitación', empty: 'Aún no hay habitaciones', noOutline: 'Sin contorno' },
}

interface Props {
  slot: HTMLElement | null
  // `group`: the Ebene of a Raum when several are listed (a Gebäude or a Gelände)
  rooms: (PlanRoom & { group?: string })[]
  hidden: ReadonlySet<string>
  onChange: (next: Set<string>) => void
}

export function RoomIsolateList({ slot, rooms, hidden, onChange }: Props) {
  const { language } = useLanguage()
  const tx = TEXT[language as keyof typeof TEXT] ?? TEXT.de
  if (!slot) return null
  const ids = rooms.map(room => room.id)
  return createPortal(
    <div data-testid="level-view-rooms-isolate-list">
      {rooms.length === 0 && <p className="lv-rooms-empty">{tx.empty}</p>}
      <ul className="lv-rooms-list">
        {rooms.map((room, index) => {
          const isolated = isRoomIsolated(hidden, ids, room.id)
          return (
            <Fragment key={room.id}>
            {room.group !== undefined && room.group !== rooms[index - 1]?.group && <li className="lv-vis-section" data-testid="level-view-room-group">{room.group}</li>}
            <li className="lv-rooms-item" data-testid="level-view-room-item" data-room={room.id}>
              <span className="lv-rooms-pick" title={room.outline ? undefined : tx.noOutline}>
                <span className={`lv-rooms-dot${room.outline ? ' has-outline' : ''}`} />
                <span className="lv-rooms-number">{room.number}</span>
                <span className="lv-rooms-name">{room.name || tx.unnamed}</span>
              </span>
              <button type="button" className={`lv-rooms-btn${isolated ? ' is-on' : ''}`} data-testid="level-view-room-isolate" aria-label={tx.isolate} title={tx.isolate} aria-pressed={isolated} disabled={!room.outline} onClick={() => onChange(isolateRoom(hidden, ids, room.id))}>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3" />
                </svg>
              </button>
            </li>
            </Fragment>
          )
        })}
      </ul>
    </div>,
    slot,
  )
}
