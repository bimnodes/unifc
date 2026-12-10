// P2.0 prototype: the Anlagenstruktur tree (replaces the Kostengruppen tab / wizard step when the prototype flag is on).
// Kategorie > Anlage > Untergruppe > Objekt; each Objekt owns its Exemplare (managed in a panel, each with its own Raum or "Im Modell").
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import './anlagen.css'
import { useLanguage } from '../hooks/useLanguage'
import { classLabel, classLabelWithIfc } from './classNames.ts'
import { GeometryPanel, GeometryThumb, type GeometryApi } from './GeometryPanel'
import { estimateIfcBytes } from './geometry/mesh'
import {
  setFamilyGeometry,
  addNode,
  applyInstancePlan,
  canContain,
  associationOf,
  categoryColorOf,
  childrenOf,
  codePrefix,
  countsOf,
  deleteCascade,
  foldableIds,
  duplicateNode,
  instancesUnder,
  formatSerial,
  IFC_CLASS_GROUPS,
  PREDEFINED_TYPES,
  instanceLabel,
  instancesOfNode,
  moveNode,
  previewDelete,
  removeInstance,
  renameNode,
  segmentOf,
  darken,
  shadeAtDepth,
  setNodeCode,
  subtreeIds,
  type AnlNode,
  type AnlState,
  type IfcClass,
  type InstancePlan,
  type NodeKind,
  type Place,
  type RoomRef,
} from './model.ts'
import { anlagenStore, type AnlStore } from './store.ts'
import { anlTexts } from './texts.ts'
import type { Room } from './rooms.ts'
import { NameInline } from '../NameInline'
import { ROOM_DRAG_MIME } from './roomDrop'

type Tx = ReturnType<typeof anlTexts>

type Ui =
  | { kind: 'add'; parentId: string | null; nodeKind: NodeKind }
  | { kind: 'rename'; id: string }
  | { kind: 'move'; id: string }
  | { kind: 'place'; id: string }
  | { kind: 'delete'; id: string }
  | { kind: 'duplicate'; id: string }
  | { kind: 'geometry'; id: string }
  | null

interface Props {
  // The IfcSpace of the open file (or the demo rooms); empty in the wizard, where the project does not exist yet: Exemplare then simply stay "Im Modell"
  rooms: Room[]
  testId: string
  // The split view is open: Objekte and Exemplare can be dragged onto a room of Geschosse und Räume
  roomDrag?: boolean
  // Where the structure lives; the project flow's store by default, the Vorlage view brings its own (without the Anlage level)
  store?: AnlStore
  // The green / orange / grey circle of each Objekt and its legend (how many Exemplare sit in a room). Off in the Vorlage view: it holds no Exemplare.
  showAssignment?: boolean
  // The folded rows (ids), when the caller keeps them (the Vorlage view, for its «expand all» / «collapse all»); without them the tree keeps its own
  closed?: ReadonlySet<string>
  onClosedChange?: (next: ReadonlySet<string>) => void
  // The yellow note that the state lives only in this browser. Off in the Vorlage view: it is saved in its own IFC file.
  showPrototypeNote?: boolean
  // Show only this Kategorie (its id); null or an id that is not there (any more): all of them
  onlyCategory?: string | null
  // Nothing can be changed: no menu, no drag, no rename, no add (a locked Vorlage); folding and reading still work
  readOnly?: boolean
  // The shapes of the Objekte (the Vorlage view): without it there is no geometry menu and no badge
  geometry?: GeometryApi
  // Only these rows are shown (the search of the Vorlage view: what matches, what is inside it and what it sits in); null or absent: all
  visibleIds?: ReadonlySet<string> | null
  // The text being searched: where it appears in a name it is marked
  highlight?: string
  // The selected element (its node id; any level): pressing an Objekt, or the arrow of any row, selects it, and the tree turns into a page about it, whose first line is a path that can be walked: its path (Kategorie > Untergruppe > IFC-Typ > Objekt) on the first line,
  // its properties under it, and under those the rest of the Objekte of its IFC type and then the Untergruppen and Kategorien that follow, in order.
  // Selecting changes nothing in the structure, so it also works in a locked Vorlage. Without `onSelect` nothing can be selected.
  selectedId?: string | null
  onSelect?: (id: string | null) => void
}

// The text with the part that matches the search marked
function markText(text: string, query: string) {
  const at = query === '' ? -1 : text.toLowerCase().indexOf(query.toLowerCase())
  if (at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      <mark className="anl-mark">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  )
}

const NODE_KINDS: NodeKind[] = ['category', 'system', 'group', 'type', 'family']

// The icon tile of each level, in the style of Projektstruktur (smaller): a tinted square with a line icon
const TILE_ICONS: Record<NodeKind, string[]> = {
  category: ['M12 3l9 5-9 5-9-5z', 'M3 13l9 5 9-5'],
  system: ['M12 4v5M12 15v5M4 12h5M15 12h5', 'M12 9a3 3 0 100 6 3 3 0 000-6z'],
  group: ['M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z'],
  type: ['M20 12l-8 8-9-9V4h7z', 'M7.5 8.5h.01'],
  family: ['M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M4 7.5l8 4.5 8-4.5M12 12v9'],
}
const Tile = ({ kind }: { kind: NodeKind }) => (
  <span className="anl-tile" aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      {TILE_ICONS[kind].map(d => (
        <path key={d} d={d} />
      ))}
    </svg>
  </span>
)
const DRAGGABLE: NodeKind[] = ['group', 'type', 'family']

// Weight as a person reads it: always KB (decimal, as file managers show it), MB only from one megabyte up
const formatBytes = (bytes: number): string => (bytes < 1e6 ? `${(bytes / 1e3).toFixed(1)} KB` : `${(bytes / 1e6).toFixed(2)} MB`)

export function AnlagenTree({ rooms, testId, roomDrag = false, store = anlagenStore, showAssignment = true, closed: closedProp, onClosedChange, onlyCategory = null, showPrototypeNote = true, readOnly = false, geometry, visibleIds, highlight = '', selectedId = null, onSelect }: Props) {
  const { setState, getLegacy } = store
  const { language } = useLanguage()
  const tx = anlTexts(language)
  const state = store.use()
  const [ui, setUi] = useState<Ui>(null)
  const [ownClosed, setOwnClosed] = useState<ReadonlySet<string>>(new Set())
  const closed = closedProp ?? ownClosed
  const setClosed = (update: (current: ReadonlySet<string>) => ReadonlySet<string>) => (onClosedChange ?? setOwnClosed)(update(closed))
  const [error, setError] = useState('')
  // Drag and drop: the Untergruppe or Objekt being dragged, and the row it is over (only when it may go there)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  // The row whose number or name is being typed in: it is not draggable meanwhile, so the text can be selected with the mouse
  const [typingId, setTypingId] = useState<string | null>(null)
  // A click on a name that can be renamed by double-click waits a moment: the first click of a double-click must not already take the person to another page
  const nameClick = useRef<number | undefined>(undefined)
  const [legacyHidden, setLegacyHidden] = useState(false)
  const legacy = getLegacy()

  const apply = (result: { ok: true; state: AnlState } | { ok: false; reason: string }): boolean => {
    if (!result.ok) {
      setError(tx.reasons[result.reason] ?? result.reason)
      return false
    }
    setError('')
    setState(result.state)
    return true
  }
  const toggle = (id: string) =>
    setClosed(current => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })

  // Making an element the selected one folds everything below it at the same time: what it holds is listed under it (a Kategorie its Untergruppen, an Untergruppe its IFC-Typen, an IFC-Typ its Objekte),
  // each one folded, so the person picks the next one to go to
  const choose = (id: string) => {
    setClosed(current => new Set([...current, ...foldableIds(state, [id])]))
    onSelect?.(id)
  }

  const legendText = { placed: tx.legendPlaced, partial: tx.legendPartial, empty: tx.legendEmpty }
  const legendTip = { placed: tx.legendPlacedTip, partial: tx.legendPartialTip, empty: tx.legendEmptyTip }
  // An Untergruppe goes onto an Anlage, a Objekt (with its Exemplare) onto an Untergruppe: in the same Kategorie or in another one
  const canDropOn = (target: AnlNode): boolean => {
    const dragged = dragId ? state.nodes[dragId] : undefined
    return !readOnly && !!dragged && DRAGGABLE.includes(dragged.kind) && canContain(target.kind, dragged.kind, state.levels) && dragged.parentId !== target.id && !subtreeIds(state, dragged.id).includes(target.id)
  }
  const drop = (target: AnlNode) => {
    const moved = dragId && canDropOn(target) ? apply(moveNode(state, dragId, target.id)) : false
    if (moved)
      setClosed(current => {
        const next = new Set(current)
        next.delete(target.id)
        return next
      })
    setDragId(null)
    setOverId(null)
  }
  const addKinds = (kind: NodeKind | null): NodeKind[] => NODE_KINDS.filter(child => canContain(kind, child, state.levels))

  const renderPanel = (node: AnlNode | null) => {
    // a panel that was open when the Vorlage got locked must not stay usable
    if (readOnly) return null
    if (!ui) return null
    if (ui.kind === 'add' && (ui.parentId ?? null) === (node?.id ?? null)) return <AddForm key={`add-${ui.nodeKind}`} nodeKind={ui.nodeKind} fixedClass={node?.kind === 'type' ? node.ifcClass : undefined} tx={tx} onCancel={() => setUi(null)} onSubmit={(name, ifcClass, predefined) => apply(addNode(state, ui.parentId, ui.nodeKind === 'family' ? { kind: 'family', name, ifcClass, ...(predefined ? { predefined } : {}) } : ui.nodeKind === 'type' ? { kind: 'type', ifcClass } : { kind: ui.nodeKind, name })) && setUi(null)} />
    if (node && ui.kind === 'move' && ui.id === node.id) {
      const blocked = new Set(subtreeIds(state, node.id))
      // Where it can go, grouped by Kategorie so that a place in another Kategorie is as easy to find as one in its own
      const places = Object.values(state.nodes).filter(other => !blocked.has(other.id) && canContain(other.kind, node.kind, state.levels))
      const groups = childrenOf(state, null).map(category => ({ key: category.id, label: category.name, options: places.filter(other => (other.kind === 'category' ? other.id : categoryOf(state, other.id)) === category.id).sort((a, b) => pathOf(state, a.id).localeCompare(pathOf(state, b.id), 'de', { numeric: true })).map(other => ({ id: other.id, name: pathOf(state, other.id).split(' › ').slice(1).join(' › ') || other.name })) })).filter(group => group.options.length > 0)
      const toRoot = canContain(null, node.kind, state.levels)
      return (
        <div className="anl-panel" data-testid={`${testId}-move-panel`}>
          <label>
            {tx.moveTo}
            <select data-testid={`${testId}-move-select`} defaultValue="" onChange={event => apply(moveNode(state, node.id, event.target.value === '__root' ? null : event.target.value)) && setUi(null)}>
              <option value="" disabled hidden />
              {toRoot && <option value="__root">{tx.root}</option>}
              {groups.map(group => (
                <optgroup key={group.key} label={group.label}>
                  {group.options.map(target => (
                    <option key={target.id} value={target.id}>
                      {target.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <button type="button" className="anl-link" onClick={() => setUi(null)}>
            {tx.cancel}
          </button>
        </div>
      )
    }
    if (node && geometry && ui.kind === 'geometry' && ui.id === node.id) {
      const geometryId = node.familyId ? state.families[node.familyId]?.geometryId : undefined
      return (
        <GeometryPanel
          key={node.id}
          name={node.name}
          tx={tx}
          testId={testId}
          current={geometryId ? geometry.meshOf(geometryId) : undefined}
          readOnly={readOnly}
          api={geometry}
          onApply={mesh => apply(setFamilyGeometry(state, node.id, geometry.attach(mesh)))}
          onRemove={() => apply(setFamilyGeometry(state, node.id, null))}
          onClose={() => setUi(null)}
        />
      )
    }
    if (node && ui.kind === 'place' && ui.id === node.id)
      return <ExemplarPanel key={node.id} state={state} node={node} rooms={rooms} tx={tx} testId={testId} onApply={plan => apply(applyInstancePlan(state, node.id, plan)) && setUi(null)} onClose={() => setUi(null)} />
    if (node && ui.kind === 'delete' && ui.id === node.id) {
      const preview = previewDelete(state, node.id)
      if (!preview) return null
      return (
        <div className="anl-panel anl-danger" role="alertdialog" aria-label={tx.deleteTitle} data-testid={`${testId}-delete-panel`}>
          <strong>{tx.deleteTitle}</strong>
          <p>{tx.deleteIntro.replace('{name}', node.name)}</p>
          <ul>
            <li>
              {tx.deleteNodes}: {preview.nodes.length}
            </li>
            <li>
              {tx.deleteFamilies}: {preview.families.length}
            </li>
            <li data-testid={`${testId}-delete-instances`}>
              {tx.deleteInstances}: {preview.instances.length}
            </li>
            {preview.unassigned > 0 && (
              <li data-testid={`${testId}-delete-unassigned`}>
                {tx.deleteUnassigned}: {preview.unassigned}
              </li>
            )}
          </ul>
          {preview.rooms.length > 0 && (
            <p data-testid={`${testId}-delete-rooms`}>
              {tx.deleteRooms}: {preview.rooms.map(room => room.label).join(', ')}
            </p>
          )}
          {preview.instances.length === 0 && <p>{tx.deleteNone}</p>}
          <p className="anl-note">{tx.deleteKeep}</p>
          <div className="anl-actions">
            <button type="button" className="anl-btn anl-btn-danger" data-testid={`${testId}-delete-confirm`} onClick={() => apply(deleteCascade(state, node.id)) && setUi(null)}>
              {tx.deleteConfirm}
            </button>
            <button type="button" className="anl-btn" onClick={() => setUi(null)}>
              {tx.cancel}
            </button>
          </div>
        </div>
      )
    }
    return null
  }

  // A panel sits at the margins of the node it belongs to (one step in, where that node's children start), so it adapts to Untergruppe, Anlage or Kategorie alike
  const panel = (node: AnlNode | null, depth: number) => {
    const content = renderPanel(node)
    return content && <div className="anl-panel-slot" style={{ marginLeft: depth < 0 ? 0 : 12 }}>{content}</div>
  }

  // `indent`: the margin on the left of a row that is not drawn inside its parents (the list after the properties), so its level can still be told apart
  const row = (node: AnlNode, depth: number, indent = 0) => {
    const kids = childrenOf(state, node.id).filter(kid => !visibleIds || visibleIds.has(kid.id))
    const isFamily = node.kind === 'family'
    const counts = countsOf(state, node.id)
    const count = isFamily ? counts.total : 0
    const association = associationOf(state, node.id)
    const open = !closed.has(node.id)
    const folds = kids.length > 0 || (isFamily && count > 0)
    const color = categoryColorOf(state, node.id)
    const style = { '--cat': color ? shadeAtDepth(color, depth) : 'transparent', '--tone': color ?? 'var(--primary, #2563eb)' } as CSSProperties
    return (
      <li key={node.id} data-testid={`${testId}-node-${node.name}`} data-kind={node.kind} data-category-color={color ?? ''} style={indent > 0 ? { marginLeft: indent } : undefined}>
        <div
          className={`anl-row anl-cat-row${folds ? ' is-foldable' : ''}${onSelect && (isFamily || selectedNode) ? ' is-selectable' : ''}${dragId === node.id ? ' is-dragging' : ''}${overId === node.id ? ' is-drop-target' : ''}`}
          // Like Projektstruktur: the whole row folds and unfolds, except what has a function of its own (buttons, the number and the name being typed, the menu)
          onClick={event => {
            const target = event.target as HTMLElement
            if (target.closest('button, input, select, .anl-code, .anl-menu')) return
            const act = () => {
              // With a selection active, any row takes the person there (a selected id that is gone does not count)
              if (onSelect && selectedNode) {
                choose(node.id)
                return
              }
              if (isFamily && onSelect) onSelect(node.id)
              if (folds) toggle(node.id)
            }
            window.clearTimeout(nameClick.current)
            if (onSelect && !readOnly && node.kind !== 'type' && target.closest('.anl-name')) nameClick.current = window.setTimeout(act, 250)
            else act()
          }}
          style={style}
          draggable={!readOnly && DRAGGABLE.includes(node.kind) && typingId !== node.id}
          onFocusCapture={event => event.target instanceof HTMLInputElement && setTypingId(node.id)}
          onBlurCapture={event => event.target instanceof HTMLInputElement && setTypingId(null)}
          onDragStart={event => {
            if (!DRAGGABLE.includes(node.kind)) return
            event.dataTransfer.effectAllowed = 'copyMove'
            event.dataTransfer.setData('text/plain', node.id)
            if (node.kind === 'family') event.dataTransfer.setData(ROOM_DRAG_MIME, JSON.stringify({ kind: 'family', nodeId: node.id }))
            setDragId(node.id)
          }}
          onDragEnd={() => {
            setDragId(null)
            setOverId(null)
          }}
          onDragOver={event => {
            if (!canDropOn(node)) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            if (overId !== node.id) setOverId(node.id)
          }}
          onDragLeave={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null) && overId === node.id) setOverId(null)
          }}
          onDrop={event => {
            if (!canDropOn(node)) return
            event.preventDefault()
            drop(node)
          }}
        >
          {folds ? (
            <button type="button" className={`anl-fold${open ? ' is-open' : ''}`} aria-expanded={open} aria-label={node.name} onClick={() => toggle(node.id)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          ) : (
            <span className="anl-fold" aria-hidden="true" />
          )}
          <Tile kind={node.kind} />
          <span className="anl-text">
            <span className="anl-kindline">
              {tx.kind[node.kind]}
              <span className="anl-dash" aria-hidden="true" />
              <span className="anl-id-label">ID:&nbsp;</span>
              <CodeBox key={`${node.id}-${segmentOf(state, node.id)}`} prefix={codePrefix(state, node.id)} value={segmentOf(state, node.id)} custom={node.code !== undefined} label={`${tx.code}: ${node.name}`} testId={`${testId}-code-${node.name}`} readOnly={readOnly} onCommit={text => !readOnly && apply(setNodeCode(state, node.id, text))} />
            </span>
            <span className="anl-nameline">
              {isFamily && showAssignment && <span className={`anl-dot is-${association}`} data-testid={`${testId}-family-icon-${node.name}`} data-state={association} title={legendTip[association]} />}
              {ui?.kind === 'rename' && ui.id === node.id ? (
                <NameInline key={node.id} initial={node.name} label={tx.rename} testId={`${testId}-name-edit-${node.name}`} onCancel={() => setUi(null)} onSubmit={name => apply(renameNode(state, node.id, name)) && setUi(null)} />
              ) : (
                <span className={`anl-name${folds ? ' is-foldable' : ''}`} title={readOnly || node.kind === 'type' ? undefined : tx.renameHint} onDoubleClick={readOnly || node.kind === 'type' ? undefined : () => { window.clearTimeout(nameClick.current); setUi({ kind: 'rename', id: node.id }) }}>
                  {node.kind === 'type' ? (
                    <>
                      {markText(classLabel(node.ifcClass ?? node.name, language), highlight)}
                      <span className="anl-ifc"> ({node.ifcClass ?? node.name})</span>
                    </>
                  ) : (
                    markText(node.name, highlight)
                  )}
                </span>
              )}
            </span>
          </span>
          {isFamily && geometry && node.familyId && state.families[node.familyId]?.geometryId && (
            <button type="button" className="anl-geom-badge" title={tx.geomBadge} aria-label={`${tx.geomBadge}: ${node.name}`} data-testid={`${testId}-geometry-badge-${node.name}`} onClick={() => setUi({ kind: 'geometry', id: node.id })}>
              ◈
            </button>
          )}
          {isFamily && (
            <span className="anl-count" data-testid={`${testId}-count-${node.name}`} title={`${counts.total} ${tx.total} · ${counts.withRoom} ${tx.withRoom} · ${counts.withoutRoom} ${tx.withoutRoom}`}>
              {counts.total}
            </span>
          )}
          {onSelect && (
            <button type="button" className="anl-icon anl-open" title={tx.openNode} aria-label={`${tx.openNode}: ${node.name}`} data-testid={`${testId}-open-${node.name}`} onClick={() => choose(node.id)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 17L17 7M9 7h8v8" />
              </svg>
            </button>
          )}
          {!readOnly && (
          <RowMenu
            label={node.name}
            tx={tx}
            testId={`${testId}-menu-${node.name}`}
            items={[
              ...addKinds(node.kind).map((kind, _, kinds) => ({ key: `add-${kind}`, icon: '＋', text: kinds.length > 1 ? `${tx.new}: ${tx.kind[kind]}` : tx.new, run: () => setUi({ kind: 'add', parentId: node.id, nodeKind: kind }) })),
              ...(isFamily ? [{ key: 'exemplare', icon: '▣', text: tx.manage, run: () => setUi({ kind: 'place', id: node.id }) }] : []),
              ...(node.kind === 'type' ? [] : [{ key: 'rename', icon: '✎', text: tx.rename, run: () => setUi({ kind: 'rename', id: node.id }) }]),
              { key: 'move', icon: '⇄', text: tx.move, run: () => setUi({ kind: 'move', id: node.id }) },
              ...(node.kind === 'type' ? [] : [{ key: 'duplicate', icon: '⧉', text: tx.duplicate, run: () => (instancesUnder(state, node.id) > 0 ? setUi({ kind: 'duplicate', id: node.id }) : apply(duplicateNode(state, node.id, tx.copySuffix))) }]),
              { key: 'delete', icon: '🗑', text: tx.remove, danger: true, run: () => setUi({ kind: 'delete', id: node.id }) },
            ]}
          />
          )}
        </div>
        {panel(node, depth)}
        {open && (
          <ul className="anl-list">
            {isFamily &&
              instancesOfNode(state, node.id).map(instance => (
                <li key={instance.id} className="anl-instance anl-cat-row" data-testid={`${testId}-instance-${instance.id}`} data-room={instance.roomId ?? ''} data-placement={instance.placement} style={{ '--tone': color ?? 'var(--primary, #2563eb)' } as CSSProperties}
                  draggable={roomDrag}
                  onDragStart={
                    roomDrag
                      ? event => {
                          event.dataTransfer.effectAllowed = 'copyMove'
                          event.dataTransfer.setData(ROOM_DRAG_MIME, JSON.stringify({ kind: 'instance', id: instance.id }))
                        }
                      : undefined
                  }
                >
                  <span className={`anl-dot ${instance.placement === 'pending' ? 'is-empty' : 'is-placed'}`} />
                  <span className="anl-name">{instanceLabel(state, instance)}</span>
                  <span className={`anl-room-label${instance.roomId === null ? ' is-none' : ''}`}>{placeText(instance, tx)}</span>
                  {!readOnly && <button type="button" className="anl-icon" title={tx.roomRemove} aria-label={`${tx.roomRemove}: ${instanceLabel(state, instance)}`} onClick={() => apply(removeInstance(state, instance.id))}>
                    ✕
                  </button>}
                </li>
              ))}
            {kids.map(kid => row(kid, depth + 1))}
          </ul>
        )}
      </li>
    )
  }

  const roots = childrenOf(state, null)
  const rootVisible = (node: AnlNode) => (!visibleIds || visibleIds.has(node.id)) && (onlyCategory === null || !roots.some(other => other.id === onlyCategory) || node.id === onlyCategory)
  // The selected Objekt and its path, from its Kategorie down to it (nothing when none is selected or it is gone)
  const selectedNode = selectedId ? state.nodes[selectedId] : undefined
  const path: AnlNode[] = []
  if (selectedNode) for (let node: AnlNode | undefined = selectedNode; node; node = node.parentId ? state.nodes[node.parentId] : undefined) path.unshift(node)
  const selectedDef = selectedNode?.familyId ? state.families[selectedNode.familyId] : undefined
  const selectedColor = path[0]?.color
  // What follows the selected element: what it holds (a Kategorie, Untergruppe or IFC-Typ); then what comes after it in its parent, after the parent in its own, and so on up to the last Kategorie,
  // all in the tree's own order. What sits above it in that order is not listed: for an Objekt, only the Objekte of its IFC type that come after it.
  const rest: AnlNode[] = []
  const shown = (other: AnlNode) => !visibleIds || visibleIds.has(other.id)
  if (selectedNode && selectedNode.kind !== 'family') rest.push(...childrenOf(state, selectedNode.id).filter(shown))
  for (let level = path.length - 1; level >= 0; level--) {
    const node = path[level]
    const siblings = childrenOf(state, node.parentId)
    const after = siblings.slice(siblings.findIndex(other => other.id === node.id) + 1)
    for (const other of after) if (node.parentId === null ? rootVisible(other) : shown(other)) rest.push(other)
  }
  const selectedCounts = selectedNode ? countsOf(state, selectedNode.id) : undefined
  const previewMesh = geometry && selectedDef?.geometryId ? geometry.meshOf(selectedDef.geometryId) : undefined
  // The number of the selected Objekt, in the title line as « | ID: 1.1.2.1 » like in the tree: editable, same rules (unique among siblings, empty gives the automatic number back)
  const idLine =
    selectedNode?.kind === 'family' ? (
      <>
        <span className="anl-dash" aria-hidden="true" />
        <span className="anl-id-label">ID:&nbsp;</span>
        <CodeBox key={`${selectedNode.id}-${segmentOf(state, selectedNode.id)}`} prefix={codePrefix(state, selectedNode.id)} value={segmentOf(state, selectedNode.id)} custom={selectedNode.code !== undefined} label={`${tx.code}: ${selectedNode.name}`} testId={`${testId}-properties-code`} readOnly={readOnly} onCommit={text => !readOnly && apply(setNodeCode(state, selectedNode.id, text))} />
      </>
    ) : null
  // The properties are those of an Objekt: any other element (Kategorie, Anlage, Untergruppe, IFC-Typ) has no properties window
  const properties: [string, ReactNode][] =
    selectedNode?.kind === 'family' && selectedDef
      ? [
          [tx.name, selectedNode.name],
          [tx.ifcClass, classLabelWithIfc(selectedDef.ifcClass, language)],
          [tx.predefined, selectedDef.predefined ?? tx.predefinedNone],
          ...(geometry
            ? ([
                [
                  tx.geometry,
                  <button key="geometry" type="button" className="anl-geom-open" title={tx.geomOpen} aria-label={`${tx.geometry}: ${tx.geomOpen}`} data-testid={`${testId}-properties-geometry`} onClick={() => setUi({ kind: 'geometry', id: selectedNode.id })}>
                    {selectedDef.geometryId ? '◈' : '—'}
                  </button>,
                ],
              ] as [string, ReactNode][])
            : []),
          ...(geometry ? ([[tx.propWeight, previewMesh ? formatBytes(estimateIfcBytes(previewMesh)) : '—']] as [string, ReactNode][]) : []),
          ...(showAssignment && selectedCounts ? ([[tx.count, `${selectedCounts.total} (${selectedCounts.withRoom} ${tx.withRoom} · ${selectedCounts.withoutRoom} ${tx.withoutRoom})`]] as [string, ReactNode][]) : []),
        ]
      : []
  // The shape of the selected Objekt, only to look at
  const shape = !!geometry && selectedNode?.kind === 'family'
  // Selecting an Objekt takes the person to the top of the page about it
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selectedId) top.current?.closest<HTMLElement>('.vorlage-card')?.scrollTo({ top: 0 })
  }, [selectedId])
  return (
    <div className="anl" data-testid={testId} ref={top}>
      {showPrototypeNote && (
        <p className="anl-proto" role="note" data-testid={`${testId}-proto-note`}>
          {tx.proto}
        </p>
      )}
      {legacy && !legacyHidden && (
        <p className="anl-proto" role="note" data-testid={`${testId}-legacy-note`}>
          {tx.legacyNote.replace('{n}', String(legacy.violations))}{' '}
          <button type="button" className="anl-link" data-testid={`${testId}-legacy-download`} onClick={() => downloadJson('unifc-anlagen-prototype-v1.json', legacy.raw)}>
            {tx.legacyDownload}
          </button>{' '}
          <button type="button" className="anl-link" onClick={() => setLegacyHidden(true)}>
            {tx.legacyHide}
          </button>
        </p>
      )}
      {ui?.kind === 'duplicate' && state.nodes[ui.id] && (
        <DuplicateDialog
          tx={tx}
          testId={testId}
          text={tx.dupQuestion.replace('{name}', state.nodes[ui.id].name).replace('{n}', String(instancesUnder(state, ui.id)))}
          onChoose={withInstances => apply(duplicateNode(state, ui.id, tx.copySuffix, undefined, withInstances)) && setUi(null)}
          onCancel={() => setUi(null)}
        />
      )}
      {error && (
        <p className="anl-error" role="alert">
          {error}
        </p>
      )}
      {roots.length === 0 && <p className="anl-note">{tx.empty}</p>}
      {path.length > 0 && selectedNode ? (
        <>
          <nav className="anl-crumbs" aria-label={tx.path} data-testid={`${testId}-crumbs`} style={{ '--tone': selectedColor ?? 'var(--primary, #2563eb)' } as CSSProperties}>
            {onSelect && (
              <button type="button" className="anl-icon anl-crumbs-close" title={tx.close} aria-label={tx.close} data-testid={`${testId}-selection-close`} onClick={() => onSelect(null)}>
                ✕
              </button>
            )}
            <ol>
              {path.map((node, index) => (
                <li key={node.id} className={node.id === selectedId ? 'is-last' : undefined} data-kind={node.kind}>
                  {index > 0 && (
                    <span className="anl-crumb-sep" aria-hidden="true">
                      ›
                    </span>
                  )}
                  <button type="button" className="anl-crumb" title={`${tx.kind[node.kind]}: ${node.name}`} aria-current={node.id === selectedId ? 'page' : undefined} data-testid={`${testId}-crumb-${node.kind}`} disabled={!onSelect || node.id === selectedId} onClick={() => choose(node.id)}>
                    <Tile kind={node.kind} />
                    <span className="anl-crumb-name">{node.kind === 'type' ? classLabel(node.ifcClass ?? node.name, language) : node.name}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          {properties.length > 0 && (
            <section className={`anl-props${shape ? ' has-shape' : ''}`} aria-label={tx.properties} data-testid={`${testId}-properties`} style={{ '--tone': selectedColor ?? 'var(--primary, #2563eb)', marginLeft: (path.length - 1) * 28 } as CSSProperties}>
              {shape ? (
                // The shape is a square at the left that spans from the label «Eigenschaften» down to the Name; the properties sit beside each other in the same row as the Name
                <>
                  <div className="anl-props-shape" data-testid={`${testId}-properties-shape`}>
                    {previewMesh ? (
                      // With a shape the square opens the same geometry window as without one
                      <button type="button" className="anl-props-shape-open" aria-label={`${tx.geometry}: ${tx.geomOpen}`} title={tx.geomOpen} data-testid={`${testId}-properties-shape-open`} onClick={() => setUi({ kind: 'geometry', id: selectedNode.id })}>
                        <GeometryThumb mesh={previewMesh} label={tx.geomTitle.replace('{name}', selectedNode.name)} />
                      </button>
                    ) : <button type="button" className="anl-props-shape-none" aria-label={`${tx.geomPreviewNone}: ${tx.geomOpen}`} title={`${tx.geomPreviewNone}: ${tx.geomOpen}`} data-testid={`${testId}-properties-shape-open`} onClick={() => setUi({ kind: 'geometry', id: selectedNode.id })}>◈</button>}
                  </div>
                  <div className="anl-props-head">
                    <h3 className="anl-props-title">
                      {tx.properties}
                      {idLine}
                    </h3>
                    <dl>
                      {properties.map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="anl-props-title">
                      {tx.properties}
                      {idLine}
                    </h3>
                  <dl>
                    {properties.map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
            </section>
          )}
          {selectedNode.kind === 'family' && <div style={{ marginLeft: (path.length - 1) * 28 }}>{panel(selectedNode, -1)}</div>}
          <ul className="anl-list anl-rest" data-testid={`${testId}-rest`}>
            {rest.map(node => {
              // The level the element has in the whole tree: its margin is that of the nested lists (14 + 2 + 12 px per level)
              let level = 0
              for (let up = node.parentId ? state.nodes[node.parentId] : undefined; up; up = up.parentId ? state.nodes[up.parentId] : undefined) level++
              return row(node, level, level * 28)
            })}
          </ul>
        </>
      ) : (
        <>
          <ul className="anl-list">{roots.filter(rootVisible).map(node => row(node, 0))}</ul>
          {panel(null, -1)}
          {!readOnly && (
            <button type="button" className="anl-btn anl-add-root" data-testid={`${testId}-add-category`} onClick={() => setUi({ kind: 'add', parentId: null, nodeKind: 'category' })}>
              + {tx.addCategory}
            </button>
          )}
        </>
      )}
      {showAssignment && (
        <ul className="anl-legend" aria-label={tx.legend} data-testid={`${testId}-legend`}>
          {(['placed', 'partial', 'empty'] as const).map(key => (
            <li key={key} data-state={key} title={legendTip[key]}>
              <span className={`anl-dot is-${key}`} />
              {legendText[key]}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const PENDING = '@pending'

// The select value of where an Exemplar (or a chosen place) is: PENDING, '' (in the model, no room) or the room id
function valueOf(place: Place | { placement: string; roomId: string | null }): string {
  if (place === 'pending') return PENDING
  if (place === null) return ''
  if ('placement' in place) return place.placement === 'pending' ? PENDING : (place.roomId ?? '')
  return place.id
}

function placeText(instance: { placement: string; roomLabel: string | null }, tx: Tx): string {
  return instance.placement === 'pending' ? tx.pending : instance.placement === 'model' ? tx.noRoom : (instance.roomLabel ?? '')
}

// The number rectangle of a node: the numbers of its ancestors in front (read only), then its own segment, which can be typed over (a number or any text).
// An empty text gives the automatic number back.
function CodeBox({ prefix, value, custom, color, label, testId, readOnly = false, onCommit }: { prefix: string; value: string; custom: boolean; color?: string; label: string; testId: string; readOnly?: boolean; onCommit: (text: string) => boolean }) {
  const [text, setText] = useState(value)
  const commit = () => {
    if ((text.trim() !== value || (text.trim() === '' && custom)) && !onCommit(text)) setText(value)
    else if (text.trim() === '') setText(value)
  }
  return (
    <span className={`anl-code${color ? ' is-category' : ''}${readOnly ? ' is-readonly' : ''}`} style={color ? ({ background: color, '--edge': darken(color), '--ring': darken(color) } as CSSProperties) : undefined}>
      {prefix !== '' && <span className="anl-code-prefix">{prefix}.</span>}
      <span className="anl-code-fit" data-value={text}>
        <input
          aria-label={label}
          data-testid={testId}
          readOnly={readOnly}
          tabIndex={readOnly ? -1 : undefined}
          value={text}
          onChange={event => setText(event.target.value)}
          onFocus={event => event.currentTarget.select()}
          onBlur={commit}
          onKeyDown={event => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') {
              setText(value)
              event.currentTarget.blur()
            }
          }}
        />
      </span>
    </span>
  )
}

interface MenuItem {
  key: string
  icon: string
  text: string
  danger?: boolean
  run: () => void
}

// One dropdown with every action of a node (replaces the separate add / rename / move / delete buttons)
function RowMenu({ label, items, tx, testId }: { label: string; items: MenuItem[]; tx: Tx; testId: string }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <span className="anl-menu" ref={box}>
      <button type="button" className="anl-icon anl-menu-btn" data-testid={testId} title={tx.actions} aria-label={`${tx.actions}: ${label}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        ⋯
      </button>
      {open && (
        <span className="anl-menu-list" role="menu">
          {items.map(item => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className={item.danger ? 'is-danger' : undefined}
              data-testid={`${testId}-${item.key}`}
              onClick={() => {
                setOpen(false)
                item.run()
              }}
            >
              <span className="anl-menu-ico" aria-hidden="true">
                {item.icon}
              </span>
              {item.text}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

function downloadJson(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

// A popup that asks whether the Exemplare go along with the copy
function DuplicateDialog({ tx, testId, text, onChoose, onCancel }: { tx: Tx; testId: string; text: string; onChoose: (withInstances: boolean) => void; onCancel: () => void }) {
  return (
    <div className="anl-modal-backdrop" onClick={onCancel}>
      <div className="anl-modal" role="dialog" aria-modal="true" aria-label={tx.dupTitle} data-testid={`${testId}-duplicate-dialog`} onClick={event => event.stopPropagation()} onKeyDown={event => event.key === 'Escape' && onCancel()}>
        <strong>{tx.dupTitle}</strong>
        <p>{text}</p>
        <div className="anl-actions">
          <button type="button" className="anl-btn" autoFocus data-testid={`${testId}-duplicate-with`} onClick={() => onChoose(true)}>
            {tx.dupWith}
          </button>
          <button type="button" className="anl-btn" data-testid={`${testId}-duplicate-without`} onClick={() => onChoose(false)}>
            {tx.dupWithout}
          </button>
          <button type="button" className="anl-btn" onClick={onCancel}>
            {tx.cancel}
          </button>
        </div>
      </div>
    </div>
  )
}

function categoryOf(state: AnlState, id: string): string | undefined {
  for (let node: AnlNode | undefined = state.nodes[id]; node; node = node.parentId ? state.nodes[node.parentId] : undefined) if (node.kind === 'category') return node.id
  return undefined
}

function pathOf(state: AnlState, id: string): string {
  const names: string[] = []
  for (let node: AnlNode | undefined = state.nodes[id]; node; node = node.parentId ? state.nodes[node.parentId] : undefined) names.unshift(node.name)
  return names.join(' › ')
}

// "Anzahl Exemplare" + one row per Exemplar with its own Raum. Everything is a draft until "Übernehmen": the count, the rooms and the deletions go through as one plan.
function ExemplarPanel({ state, node, rooms, tx, testId, onApply, onClose }: { state: AnlState; node: AnlNode; rooms: Room[]; tx: Tx; testId: string; onApply: (plan: InstancePlan) => void; onClose: () => void }) {
  const existing = instancesOfNode(state, node.id)
  const [countText, setCountText] = useState(String(existing.length))
  // Room choice per existing Exemplar ('' = Im Modell) and per new row (by position); only what the user changed is in `picked`
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [newRooms, setNewRooms] = useState<string[]>([])  // values as in the selects: PENDING, '' (in the model) or a room id
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const [confirming, setConfirming] = useState(false)

  const parsed = Number(countText)
  const valid = countText.trim() !== '' && Number.isInteger(parsed) && parsed >= 0 && parsed <= 500
  const target = valid ? parsed : existing.length
  const need = Math.max(0, existing.length - target)
  const markedIds = need > 0 ? existing.filter(instance => marked.has(instance.id)).map(instance => instance.id) : []
  const placeOf = (value: string): Place => {
    if (value === PENDING) return 'pending'
    const room = rooms.find(candidate => candidate.id === value)
    return room ? ({ id: room.id, label: room.label } satisfies RoomRef) : null
  }
  const byStorey = new Map<string, Room[]>()
  for (const room of rooms) byStorey.set(room.storey, [...(byStorey.get(room.storey) ?? []), room])

  const setCount = (text: string) => {
    setCountText(text)
    setConfirming(false)
    const n = Number(text)
    if (text.trim() === '' || !Number.isInteger(n) || n < 0 || n > 500) return
    const fresh = Math.max(0, n - existing.length)
    setNewRooms(current => Array.from({ length: fresh }, (_, index) => current[index] ?? PENDING))
    // Marked deletions only survive while they are exactly what the new count asks for: no Exemplar is chosen for the user
    setMarked(current => (existing.length - n > 0 && current.size <= existing.length - n ? current : new Set()))
  }
  const mark = (id: string, on: boolean) =>
    setMarked(current => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const ready = valid && (need === 0 || markedIds.length === need)
  const submit = () => {
    if (!ready) return
    if (markedIds.length > 0 && !confirming) {
      setConfirming(true)
      return
    }
    const assign: Record<string, Place> = {}
    for (const instance of existing) {
      if (markedIds.includes(instance.id) || picked[instance.id] === undefined) continue
      const next = placeOf(picked[instance.id])
      if (valueOf(next) !== valueOf(instance)) assign[instance.id] = next
    }
    onApply({ assign, removeIds: markedIds, add: newRooms.map(placeOf) })
  }

  // The first option is "not assigned yet", then "in the model", then the rooms by level
  const select = (value: string, onChange: (value: string) => void, index: number, disabled: boolean, orphan: { id: string; label: string } | null) => (
    <select aria-label={`${tx.roomOf} ${index + 1}`} data-testid={`${testId}-ex-room-${index}`} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
      <option value={PENDING}>{tx.pending}</option>
      <option value="">{tx.noRoom}</option>
      {orphan && <option value={orphan.id}>{orphan.label}</option>}
      {[...byStorey].map(([storey, list]) => (
        <optgroup key={storey} label={storey}>
          {list.map(room => (
            <option key={room.id} value={room.id}>
              {room.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )

  return (
    <div className="anl-panel anl-exemplare" role="dialog" aria-label={tx.panelTitle.replace('{name}', node.name)} data-testid={`${testId}-ex-panel`}>
      <div className="anl-ex-head">
        <strong>{tx.panelTitle.replace('{name}', node.name)}</strong>
        <span className="anl-stepper" role="group" aria-label={tx.count}>
          <button type="button" className="anl-step" aria-label={tx.fewer} title={tx.fewer} data-testid={`${testId}-ex-minus`} disabled={target <= 0} onClick={() => setCount(String(target - 1))}>
            −
          </button>
          <input type="number" min={0} max={500} step={1} aria-label={tx.count} data-testid={`${testId}-ex-count`} value={countText} onChange={event => setCount(event.target.value)} />
          <button type="button" className="anl-step" aria-label={tx.more} title={tx.more} data-testid={`${testId}-ex-plus`} disabled={target >= 500} onClick={() => setCount(String(target + 1))}>
            +
          </button>
        </span>
      </div>
      {rooms.length === 0 && <p className="anl-note">{tx.noRooms}</p>}
      {need > 0 && !confirming && (
        <p className="anl-warn" role="alert" data-testid={`${testId}-ex-pick`}>
          {tx.pickRemoval.replace('{n}', String(need))} ({markedIds.length}/{need})
        </p>
      )}
      <ol className="anl-ex-rows">
        {existing.map((instance, index) => {
          const isMarked = markedIds.includes(instance.id)
          const value = picked[instance.id] ?? valueOf(instance)
          const orphan = instance.roomId !== null && !rooms.some(room => room.id === instance.roomId) ? { id: instance.roomId, label: instance.roomLabel ?? instance.roomId } : null
          return (
            <li key={instance.id} className={`anl-ex-row${isMarked ? ' is-marked' : ''}`} data-testid={`${testId}-ex-row-${instance.id}`}>
              <span className="anl-ex-id">
                {tx.exemplar} {formatSerial(instance.serial)}
              </span>
              {select(value, next => setPicked(current => ({ ...current, [instance.id]: next })), index, isMarked || confirming, orphan)}
              {need > 0 && !confirming && (
                <label className="anl-ex-mark">
                  <input type="checkbox" data-testid={`${testId}-ex-mark-${instance.id}`} checked={isMarked} disabled={!isMarked && markedIds.length >= need} onChange={event => mark(instance.id, event.target.checked)} />
                  {tx.remove}
                </label>
              )}
            </li>
          )
        })}
        {newRooms.map((value, index) => (
          <li key={`new-${index}`} className="anl-ex-row" data-testid={`${testId}-ex-newrow-${index}`}>
            <span className="anl-ex-id">
              {tx.exemplar} {formatSerial(Math.max(0, ...existing.map(instance => instance.serial)) + index + 1)} <em>({tx.newOne})</em>
            </span>
            {select(value, next => setNewRooms(current => current.map((old, position) => (position === index ? next : old))), existing.length + index, confirming, null)}
          </li>
        ))}
      </ol>
      {confirming && (
        <div className="anl-danger anl-confirm" role="alertdialog" data-testid={`${testId}-ex-confirm-panel`}>
          <strong>{tx.removalConfirm}</strong>
          <ul>
            {existing
              .filter(instance => markedIds.includes(instance.id))
              .map(instance => (
                <li key={instance.id}>
                  {instanceLabel(state, instance)} — {placeText(instance, tx)}
                </li>
              ))}
          </ul>
        </div>
      )}
      <div className="anl-actions">
        <button type="button" className={`anl-btn${confirming ? ' anl-btn-danger' : ''}`} data-testid={`${testId}-ex-apply`} disabled={!ready} onClick={submit}>
          {confirming ? tx.removalConfirmBtn : tx.apply}
        </button>
        <button type="button" className="anl-btn" onClick={() => (confirming ? setConfirming(false) : onClose())}>
          {confirming ? tx.back : tx.close}
        </button>
      </div>
    </div>
  )
}



function AddForm({ nodeKind, fixedClass, tx, onSubmit, onCancel }: { nodeKind: NodeKind; fixedClass?: IfcClass; tx: Tx; onSubmit: (name: string, ifcClass: IfcClass, predefined?: string) => void; onCancel: () => void }) {
  const { language } = useLanguage()
  const [name, setName] = useState('')
  const [ifcClass, setIfcClass] = useState<IfcClass>(fixedClass ?? 'IfcPumpType')
  const [predefined, setPredefined] = useState('')
  const isType = nodeKind === 'type'
  const chosen = fixedClass ?? ifcClass
  const predefinedOptions = nodeKind === 'family' ? (PREDEFINED_TYPES[chosen] ?? []) : []
  const classSelect = (
    <label>
      {tx.ifcClass}
      <select data-testid="anl-class-select" value={ifcClass} onChange={event => setIfcClass(event.target.value as IfcClass)}>
        {IFC_CLASS_GROUPS.map(group => (
          <optgroup key={group.id} label={tx.ifcGroups[group.id]}>
            {group.classes.map(item => (
              <option key={item} value={item}>{classLabelWithIfc(item, language)}</option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  )
  return (
    <form
      className="anl-panel"
      data-testid="anl-add-form"
      onSubmit={event => {
        event.preventDefault()
        if (isType) onSubmit(ifcClass, ifcClass)
        else if (name.trim() !== '') onSubmit(name, chosen, predefined === '' ? undefined : predefined)
      }}
    >
      {isType ? (
        classSelect
      ) : (
        <label>
          {tx.kind[nodeKind]}: {tx.name}
          <input data-testid="anl-name-input" value={name} onChange={event => setName(event.target.value)} autoFocus />
        </label>
      )}
      {nodeKind === 'family' && fixedClass === undefined && classSelect}
      {predefinedOptions.length > 0 && (
        <label>
          {tx.predefined}
          <select data-testid="anl-predefined-select" value={predefined} onChange={event => setPredefined(event.target.value)}>
            <option value="">{tx.predefinedNone}</option>
            {predefinedOptions.map(item => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
      )}
      <div className="anl-actions">
        <button type="submit" className="anl-btn" data-testid="anl-add-confirm" disabled={!isType && name.trim() === ''}>
          {tx.confirm}
        </button>
        <button type="button" className="anl-btn" onClick={onCancel}>
          {tx.cancel}
        </button>
      </div>
    </form>
  )
}
