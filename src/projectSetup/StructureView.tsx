import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLanguage } from '../hooks/useLanguage'
import { CatalogTree } from './CatalogTree'
import { readRetainedGroups } from './catalogRetained'
import { Tabs } from './Tabs'
import { readStructure, type StructureNode } from './ifcStructure'
import { decodeForReading } from './ifcSetup'
import { lengthUnitToMetre } from '../newProject/linkedLevels'
import { AnlagenTree } from '../anlagen/AnlagenTree'
import { NameInline } from '../NameInline'

// Prototype P2.0: the flag is read here, as a build-time constant, so a production build drops every use of it (and with it the prototype)
const FLAG_ON = import.meta.env.VITE_UNIFC_P2_ANLAGEN === '1'
import { RoomInstances } from '../anlagen/RoomInstances'
import { roomDrop as roomDropTarget } from '../anlagen/roomDrop'
import { levelKeyOf, roomsOf, type Room } from '../anlagen/rooms'
import { anlTexts } from '../anlagen/texts'

interface NodeProps {
  node: StructureNode
  // Id of the node on screen (null: none), and how to show another
  active: string | null
  onSelect: (node: StructureNode) => void
  // Nodes unfolded, and how to flip one
  opened: ReadonlySet<string>
  flip: (id: string) => void
  // Removes a level with all that belongs to it (left out: the tree is read-only)
  onRemove?: (node: StructureNode) => void
  // The prototype's demo rooms by the name of the level they belong to (a file with no IfcSpace); they hang under that level like any room
  demoRooms?: ReadonlyMap<string, Room[]>
  // The number of each level by height (ground floor 00, above 01, 02..., below -1, -2...), by node id
  levelNumbers: ReadonlyMap<string, string>
  // Gives a level or a room another name (left out: the names cannot be changed)
  onRename?: (node: StructureNode, name: string) => void
  // Only while the split view is open: the rooms take what is dragged onto them from the Anlagenstruktur
  roomDrop?: RoomDropTarget
  roomsById: ReadonlyMap<string, Room>
}

// One row of the tree, like a view in Plans: the whole row is a button. Pressing it shows the node in the viewer
// (the building, a level or a room); pressing the one on screen again folds or unfolds what is below it.
interface RoomDropTarget {
  accepts: (types: readonly string[]) => boolean
  drop: (data: DataTransfer, room: Room) => void
}

// The handlers that make a room row take a drop (none when nothing can be dropped); `over` while something is held over it
function useRoomDrop(target: RoomDropTarget | undefined, room: Room | undefined) {
  const [over, setOver] = useState(false)
  if (!target || !room) return { over: false, handlers: {} }
  const handlers = {
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!target.accepts(Array.from(event.dataTransfer.types))) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      if (!over) setOver(true)
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (!target.accepts(Array.from(event.dataTransfer.types))) return
      event.preventDefault()
      setOver(false)
      target.drop(event.dataTransfer, room)
    },
  }
  return { over, handlers }
}

// A demo room of a level
function DemoRoom({ room, roomDrop }: { room: Room; roomDrop?: RoomDropTarget }) {
  const { over, handlers } = useRoomDrop(roomDrop, room)
  return (
    <li data-testid={`structure-demo-room-${room.id}`}>
      <div className={`ps-view-line${over ? ' is-room-drop' : ''}`} {...handlers}>
        <span className="ps-obj-row">
          <span className="ps-node-dot ps-node-ifcspace" aria-hidden="true" />
          <span className="ps-node-name">{room.label.split(' / ').slice(1).join(' / ') || room.label}</span>
        </span>
      </div>
      <RoomInstances roomId={room.id} depth={1} />
    </li>
  )
}

function Node({ node, active, onSelect, opened, flip, onRemove, demoRooms, levelNumbers, onRename, roomDrop, roomsById }: NodeProps) {
  const { t } = useLanguage()
  const typeLabel = t(`structure.type.${node.type}`)
  const open = opened.has(node.id)
  // A level or a room can be renamed where it stands (double click on the name)
  const [editing, setEditing] = useState(false)
  const canRename = !!onRename && (node.type === 'IFCBUILDINGSTOREY' || node.type === 'IFCSPACE')
  const { over: roomOver, handlers: roomHandlers } = useRoomDrop(roomDrop, node.type === 'IFCSPACE' ? roomsById.get(`ifc:${node.id}`) : undefined)
  const selected = active === node.id
  const demo = FLAG_ON && node.type === 'IFCBUILDINGSTOREY' ? (demoRooms?.get(node.name) ?? []) : []
  const folds = node.children.length > 0 || demo.length > 0

  return (
    <li data-testid={`structure-node-${node.id}`}>
      <div className={`ps-view-line${selected ? ' active' : ''}${roomOver ? ' is-room-drop' : ''}`} {...roomHandlers}>
        {editing ? (
          <div className="ps-obj-row" aria-current={selected || undefined}>
          {folds && (
            <svg className="ps-obj-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true" style={{ transform: open ? 'rotate(90deg)' : undefined }}>
              <path d="M9 6l6 6-6 6" />
            </svg>
          )}
          {node.type === 'IFCBUILDINGSTOREY' && levelNumbers.has(node.id) ? (
            <span className="ps-level-code" data-testid={`structure-level-number-${node.id}`}>
              {levelNumbers.get(node.id)}
            </span>
          ) : (
            <span className={`ps-node-dot ps-node-${node.type.toLowerCase()}`} aria-hidden="true" />
          )}
          {editing ? (
            <NameInline key={node.id} initial={node.name} label={t('structure.renameHint')} testId={`structure-name-edit-${node.id}`} onCancel={() => setEditing(false)} onSubmit={name => (onRename?.(node, name), setEditing(false))} />
          ) : (
            <span className="ps-node-name" title={canRename ? t('structure.renameHint') : undefined} onDoubleClick={canRename ? () => setEditing(true) : undefined}>
              {node.name || typeLabel}
            </span>
          )}
          {/* Levels and rooms are told apart by their icon and place; the type label only helps above them */}
          {node.name && node.name !== typeLabel && node.type !== 'IFCBUILDINGSTOREY' && node.type !== 'IFCSPACE' && <span className="ps-node-type">{typeLabel}</span>}
          {folds && node.rooms + demo.length > 0 && (
            <span className="ps-obj-count" title={t('structure.rooms')}>
              {node.rooms + demo.length}
            </span>
          )}
          </div>
        ) : (
        <button
          className="ps-obj-row"
          aria-expanded={folds ? open : undefined}
          aria-current={selected || undefined}
          onClick={() => {
            // One click on any part of the row: it shows the node (if it is not on screen yet) and folds or unfolds what is below it
            if (!selected) onSelect(node)
            if (folds) flip(node.id)
          }}
        >
          {folds && (
            <svg className="ps-obj-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true" style={{ transform: open ? 'rotate(90deg)' : undefined }}>
              <path d="M9 6l6 6-6 6" />
            </svg>
          )}
          {node.type === 'IFCBUILDINGSTOREY' && levelNumbers.has(node.id) ? (
            <span className="ps-level-code" data-testid={`structure-level-number-${node.id}`}>
              {levelNumbers.get(node.id)}
            </span>
          ) : (
            <span className={`ps-node-dot ps-node-${node.type.toLowerCase()}`} aria-hidden="true" />
          )}
          {editing ? (
            <NameInline key={node.id} initial={node.name} label={t('structure.renameHint')} testId={`structure-name-edit-${node.id}`} onCancel={() => setEditing(false)} onSubmit={name => (onRename?.(node, name), setEditing(false))} />
          ) : (
            <span className="ps-node-name" title={canRename ? t('structure.renameHint') : undefined} onDoubleClick={canRename ? () => setEditing(true) : undefined}>
              {node.name || typeLabel}
            </span>
          )}
          {/* Levels and rooms are told apart by their icon and place; the type label only helps above them */}
          {node.name && node.name !== typeLabel && node.type !== 'IFCBUILDINGSTOREY' && node.type !== 'IFCSPACE' && <span className="ps-node-type">{typeLabel}</span>}
          {folds && node.rooms + demo.length > 0 && (
            <span className="ps-obj-count" title={t('structure.rooms')}>
              {node.rooms + demo.length}
            </span>
          )}
        </button>
        )}
        {onRemove && node.type === 'IFCBUILDINGSTOREY' && (
          <button
            className="ps-view-gear ps-level-remove"
            data-testid={`structure-remove-${node.id}`}
            title={t('structure.removeLevel')}
            aria-label={t('structure.removeLevel')}
            onClick={() => onRemove(node)}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
            </svg>
          </button>
        )}
      </div>
      {FLAG_ON && node.type === 'IFCSPACE' && <RoomInstances roomId={`ifc:${node.id}`} depth={1} />}
      {open && folds && (
        <ul className="ps-tree ps-obj-children">
          {node.children.map(child => (
            <Node key={child.id} node={child} active={active} onSelect={onSelect} opened={opened} flip={flip} onRemove={onRemove} demoRooms={demoRooms} levelNumbers={levelNumbers} onRename={onRename} roomDrop={roomDrop} roomsById={roomsById} />
          ))}
          {FLAG_ON && demo.map(room => <DemoRoom key={room.id} room={room} roomDrop={roomDrop} />)}
        </ul>
      )}
    </li>
  )
}

// The nodes above the levels (project, site, building)
function openAbove(roots: StructureNode[]): ReadonlySet<string> {
  const found = new Set<string>()
  const walk = (node: StructureNode) => {
    if (node.type === 'IFCBUILDINGSTOREY' || node.type === 'IFCSPACE') return
    found.add(node.id)
    node.children.forEach(walk)
  }
  roots.forEach(walk)
  return found
}

// What the tree shows: the buildings with their levels and rooms. The project and the site above them are left out; a file with no building shows its structure as it is.
function buildingsOf(roots: StructureNode[]): StructureNode[] {
  const found: StructureNode[] = []
  const walk = (node: StructureNode) => {
    if (node.type === 'IFCBUILDING') found.push(node)
    else node.children.forEach(walk)
  }
  roots.forEach(walk)
  return found.length > 0 ? found : roots
}

// The number of every level by height inside its building: the ground floor is 00 (the lowest level at or above zero), the ones above are 01, 02 ... and the ones below -1, -2 ...
function numberLevels(roots: StructureNode[]): Map<string, string> {
  const found = new Map<string, string>()
  const walk = (node: StructureNode) => {
    const levels = node.children.filter(child => child.type === 'IFCBUILDINGSTOREY' && child.elevation !== null).sort((a, b) => (a.elevation as number) - (b.elevation as number))
    if (levels.length > 0) {
      const at = levels.findIndex(level => (level.elevation as number) >= -1e-9)
      const ground = at === -1 ? levels.length - 1 : at
      levels.forEach((level, index) => {
        const offset = index - ground
        found.set(level.id, offset === 0 ? '00' : offset > 0 ? String(offset).padStart(2, '0') : String(offset))
      })
    }
    node.children.forEach(walk)
  }
  roots.forEach(walk)
  return found
}

interface StructureViewProps {
  ifcBytes: Uint8Array
  // The ticked service lines of the HLSK catalog, and how to tick one (left out: shown only)
  catalog: string[]
  onCatalogToggle?: (id: string) => void
  // The node shown in the viewer (null: none), and how to show another
  active: string | null
  onSelect: (node: StructureNode) => void
  // Adds a level (name, elevation in metres) and removes one with its rooms and elements (left out: not editable)
  onAddLevel?: (name: string, elevation: number) => void
  onRemoveLevel?: (node: StructureNode) => void
  // Renames a level or a room (left out: not editable)
  onRenameNode?: (node: StructureNode, name: string) => void
}

// The form that adds a level: a name and an elevation, starting one storey (3 m) above the highest level
function AddLevel({ top, count, onAdd }: { top: number; count: number; onAdd: (name: string, elevation: number) => void }) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [elevation, setElevation] = useState('')
  const start = () => {
    setName(t('structure.newLevelName').replace('{n}', String(count + 1)))
    setElevation(String(Number((top + 3).toFixed(3))))
    setOpen(true)
  }
  const value = Number.parseFloat(elevation.replace(',', '.'))
  const valid = name.trim() !== '' && Number.isFinite(value)

  if (!open) {
    return (
      <button className="ps-add-level" data-testid="structure-add-level" onClick={start}>
        + {t('structure.addLevel')}
      </button>
    )
  }
  return (
    <form
      className="ps-add-level-form"
      data-testid="structure-add-level-form"
      onSubmit={event => {
        event.preventDefault()
        if (!valid) return
        onAdd(name.trim(), value)
        setOpen(false)
      }}
    >
      <label className="ps-field">
        <span>{t('structure.levelName')}</span>
        <input data-testid="structure-level-name" value={name} onChange={event => setName(event.target.value)} autoFocus />
      </label>
      <label className="ps-field">
        <span>{t('structure.levelElevation')}</span>
        <input data-testid="structure-level-elevation" value={elevation} inputMode="decimal" onChange={event => setElevation(event.target.value)} />
      </label>
      <div className="ps-add-level-actions">
        <button type="submit" className="ps-add-level" data-testid="structure-level-confirm" disabled={!valid}>
          {t('structure.addConfirm')}
        </button>
        <button type="button" className="ps-add-level secondary" onClick={() => setOpen(false)}>
          {t('structure.cancel')}
        </button>
      </div>
    </form>
  )
}

export function StructureView({ ifcBytes, catalog, onCatalogToggle, active, onSelect, onAddLevel, onRemoveLevel, onRenameNode }: StructureViewProps) {
  const { t, language } = useLanguage()
  const roots = useMemo(() => readStructure(ifcBytes), [ifcBytes])
  const rooms = useMemo(() => roomsOf(roots), [roots])
  const shown = useMemo(() => buildingsOf(roots), [roots])
  const levelNumbers = useMemo(() => numberLevels(roots), [roots])
  // The demo rooms (only while the file has no IfcSpace) grouped by the level they belong to
  const demoByLevel = useMemo(() => {
    const found = new Map<string, Room[]>()
    if (!FLAG_ON) return found
    const levels: string[] = []
    const walk = (node: StructureNode) => {
      if (node.type === 'IFCBUILDINGSTOREY') levels.push(node.name)
      node.children.forEach(walk)
    }
    roots.forEach(walk)
    // A demo room goes to the level it is named after; one without such a level goes to the first level
    for (const room of rooms) {
      if (!room.demo) continue
      const level = levels.find(name => levelKeyOf(name) === room.storey) ?? levels[0]
      if (level !== undefined) found.set(level, [...(found.get(level) ?? []), room])
    }
    return found
  }, [rooms, roots])
  // Two tabs on top, one body below that takes all the room there is
  const [tab, setTab] = useState<'levels' | 'catalog'>('levels')
  const [split, setSplit] = useState(false)
  // While the split view is open (and only then) the rooms take what is dragged onto them from the Anlagenstruktur
  const roomsById = useMemo(() => new Map(rooms.map(room => [room.id, room] as const)), [rooms])
  const dropTarget = FLAG_ON && split ? roomDropTarget : undefined
  // Everything above the levels starts unfolded; the levels fold their rooms away. A different structure (the linked
  // model's arrives after the editor opens) starts over.
  const [unfolded, setUnfolded] = useState(() => ({ roots, opened: openAbove(roots) }))
  if (unfolded.roots !== roots) setUnfolded({ roots, opened: openAbove(roots) })
  const opened = unfolded.roots === roots ? unfolded.opened : openAbove(roots)
  const flip = (id: string) =>
    setUnfolded(current => {
      const next = new Set(current.opened)
      if (!next.delete(id)) next.add(id)
      return { ...current, opened: next }
    })
  // Elevations in metres, for the one the next level starts from
  const levelInfo = useMemo(() => {
    const unit = lengthUnitToMetre(decodeForReading(ifcBytes))
    const found: number[] = []
    const walk = (node: StructureNode) => {
      if (node.type === 'IFCBUILDINGSTOREY' && node.elevation !== null) found.push(node.elevation * unit)
      node.children.forEach(walk)
    }
    roots.forEach(walk)
    return { top: found.length > 0 ? Math.max(...found) : -3, count: found.length }
  }, [ifcBytes, roots])
  // P1-05d (D-6): catalog groups the file keeps although they are not ticked, because something else in the file still refers to them
  const retained = useMemo(() => readRetainedGroups(ifcBytes, catalog), [ifcBytes, catalog])
  const tabs = [
    { id: 'levels', label: t('structure.tab.levels') },
    { id: 'catalog', label: FLAG_ON ? anlTexts(language).tab : t('structure.catalog') },
  ] as const

  const levelsCard =
    roots.length > 0 ? (
      <div className="ps-card ps-full" data-testid="structure-levels">
        <ul className="ps-tree">
          {shown.map(root => (
            <Node key={root.id} node={root} active={active} onSelect={onSelect} opened={opened} flip={flip} onRemove={onRemoveLevel} demoRooms={demoByLevel} levelNumbers={levelNumbers} onRename={onRenameNode} roomDrop={dropTarget} roomsById={roomsById} />
          ))}
        </ul>
        {onAddLevel && <AddLevel top={levelInfo.top} count={levelInfo.count} onAdd={onAddLevel} />}
      </div>
    ) : (
      <p className="ps-empty">{t('structure.empty')}</p>
    )
  const catalogCard = FLAG_ON ? (
    <div className="ps-card ps-full" data-testid="structure-anlagen">
      <AnlagenTree rooms={rooms} testId="anlagen" roomDrag={split} />
    </div>
  ) : (
    <div className="ps-card ps-full" data-testid="structure-catalog">
      {retained.length > 0 && (
        <p role="note" data-testid="structure-catalog-retained" style={{ margin: '0 0 8px', fontSize: '13px', color: '#b45309' }}>
          {t('structure.catalogRetained').replace('{names}', retained.map(group => group.name || group.id).join(', '))}
        </p>
      )}
      <CatalogTree selected={catalog} onToggle={onCatalogToggle} t={t} testId="structure-catalog-tree" compact />
    </div>
  )
  const toggle = (
    <SplitToggle
      split={split}
      label={split ? t('structure.unsplit') : t('structure.split')}
      onClick={() => setSplit(value => !value)}
    />
  )

  return (
    <div className="ps-tabbed">
      <Tabs tabs={tabs} active={tab} onChange={setTab} testId="structure-tab" between={split ? undefined : toggle} />
      {/* Split: the whole screen in two halves, the levels and rooms on the left and the Anlagen on the right; the same button gives the normal view back */}
      {split ? (
        <SplitScreen onClose={() => setSplit(false)}>
          <div className="ps-tabs">
            <div className="ps-tab active">{tabs[0].label}</div>
            {toggle}
            <div className="ps-tab active">{tabs[1].label}</div>
          </div>
          <div className="ps-split-body">
            {levelsCard}
            {catalogCard}
          </div>
        </SplitScreen>
      ) : tab === 'levels' ? (
        levelsCard
      ) : (
        catalogCard
      )}
    </div>
  )
}

// The round button between the two tabs: as tall as a tab, with the transfer icon
function SplitToggle({ split, label, onClick }: { split: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className="ps-split-btn" data-testid="structure-split-toggle" aria-pressed={split} title={label} aria-label={label} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />
      </svg>
    </button>
  )
}

// A layer over the whole window (outside the side panel, so it is not cut by it); Escape closes it
function SplitScreen({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="ps-panel ps-split" role="dialog" aria-modal="true" data-testid="structure-split">
      {children}
    </div>,
    document.body,
  )
}
