// P2.0 prototype: the Anlagenstruktur tree (replaces the Kostengruppen tab / wizard step when the prototype flag is on).
// Kategorie > Anlage > Untergruppe > Objekt; each Objekt owns its Exemplare (managed in a panel, each with its own Raum or "Im Modell").
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import './anlagen.css'
import { useLanguage } from '../hooks/useLanguage'
import {
  addNode,
  applyInstancePlan,
  canContain,
  categoryColorOf,
  childrenOf,
  codePrefix,
  countsOf,
  deleteCascade,
  duplicateNode,
  formatSerial,
  IFC_CLASSES,
  instanceLabel,
  instancesOfNode,
  moveNode,
  previewDelete,
  removeInstance,
  renameNode,
  segmentOf,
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
import { getLegacy, setState, useAnlagen } from './store.ts'
import { anlTexts } from './texts.ts'
import type { Room } from './rooms.ts'

type Tx = ReturnType<typeof anlTexts>

type Ui =
  | { kind: 'add'; parentId: string | null; nodeKind: NodeKind }
  | { kind: 'rename'; id: string }
  | { kind: 'move'; id: string }
  | { kind: 'place'; id: string }
  | { kind: 'delete'; id: string }
  | null

interface Props {
  // The IfcSpace of the open file (or the demo rooms); empty in the wizard, where the project does not exist yet: Exemplare then simply stay "Im Modell"
  rooms: Room[]
  testId: string
}

const NODE_KINDS: NodeKind[] = ['category', 'system', 'group', 'family']

export function AnlagenTree({ rooms, testId }: Props) {
  const { language } = useLanguage()
  const tx = anlTexts(language)
  const state = useAnlagen()
  const [ui, setUi] = useState<Ui>(null)
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState('')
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

  const addKinds = (kind: NodeKind | null): NodeKind[] => NODE_KINDS.filter(child => canContain(kind, child))

  const renderPanel = (node: AnlNode | null) => {
    if (!ui) return null
    if (ui.kind === 'add' && (ui.parentId ?? null) === (node?.id ?? null)) return <AddForm key={`add-${ui.nodeKind}`} nodeKind={ui.nodeKind} tx={tx} onCancel={() => setUi(null)} onSubmit={(name, ifcClass) => apply(addNode(state, ui.parentId, ui.nodeKind === 'family' ? { kind: 'family', name, ifcClass } : { kind: ui.nodeKind, name })) && setUi(null)} />
    if (node && ui.kind === 'rename' && ui.id === node.id) return <NameForm initial={node.name} tx={tx} label={tx.rename} onCancel={() => setUi(null)} onSubmit={name => apply(renameNode(state, node.id, name)) && setUi(null)} />
    if (node && ui.kind === 'move' && ui.id === node.id) {
      const blocked = new Set(subtreeIds(state, node.id))
      const targets = [...(canContain(null, node.kind) ? [{ id: '', name: tx.root }] : []), ...Object.values(state.nodes).filter(other => !blocked.has(other.id) && canContain(other.kind, node.kind)).map(other => ({ id: other.id, name: pathOf(state, other.id) }))]
      return (
        <div className="anl-panel" data-testid={`${testId}-move-panel`}>
          <label>
            {tx.moveTo}
            <select data-testid={`${testId}-move-select`} defaultValue="" onChange={event => apply(moveNode(state, node.id, event.target.value === '' ? null : event.target.value)) && setUi(null)}>
              <option value="" disabled hidden />
              {targets.map(target => (
                <option key={target.id} value={target.id}>
                  {target.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="anl-link" onClick={() => setUi(null)}>
            {tx.cancel}
          </button>
        </div>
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
    return content && <div className="anl-panel-slot" style={{ marginLeft: Math.max(0, depth + 1) * 16 }}>{content}</div>
  }

  const row = (node: AnlNode, depth: number) => {
    const kids = childrenOf(state, node.id)
    const isFamily = node.kind === 'family'
    const counts = countsOf(state, node.id)
    const count = isFamily ? counts.total : 0
    const open = !closed.has(node.id)
    const folds = kids.length > 0 || (isFamily && count > 0)
    const color = categoryColorOf(state, node.id)
    const style = { paddingLeft: depth * 16, '--cat': color ?? 'transparent' } as CSSProperties
    return (
      <li key={node.id} data-testid={`${testId}-node-${node.name}`} data-kind={node.kind} data-category-color={color ?? ''}>
        <div className="anl-row anl-cat-row" style={style}>
          {folds ? (
            <button type="button" className="anl-fold" aria-expanded={open} aria-label={node.name} onClick={() => toggle(node.id)}>
              {open ? '▾' : '▸'}
            </button>
          ) : (
            <span className="anl-fold" aria-hidden="true" />
          )}
          <CodeBox key={`${node.id}-${segmentOf(state, node.id)}`} prefix={codePrefix(state, node.id)} value={segmentOf(state, node.id)} custom={node.code !== undefined} color={node.kind === 'category' ? color : undefined} label={`${tx.code}: ${node.name}`} testId={`${testId}-code-${node.name}`} onCommit={text => apply(setNodeCode(state, node.id, text))} />
          {isFamily && <span className={`anl-dot ${count > 0 ? 'is-placed' : 'is-empty'}`} data-testid={`${testId}-family-icon-${node.name}`} data-state={count > 0 ? 'placed' : 'empty'} title={count > 0 ? `${count} ${tx.placedN}` : tx.placedZero} />}
          <span className="anl-name">{node.name}</span>
          {isFamily && (
            <span className="anl-count" data-testid={`${testId}-count-${node.name}`} title={`${counts.total} ${tx.total} · ${counts.withRoom} ${tx.withRoom} · ${counts.withoutRoom} ${tx.withoutRoom}`}>
              {counts.total}
            </span>
          )}
          <RowMenu
            label={node.name}
            tx={tx}
            testId={`${testId}-menu-${node.name}`}
            items={[
              ...addKinds(node.kind).map((kind, _, kinds) => ({ key: `add-${kind}`, icon: '＋', text: kinds.length > 1 ? `${tx.new}: ${tx.kind[kind]}` : tx.new, run: () => setUi({ kind: 'add', parentId: node.id, nodeKind: kind }) })),
              ...(isFamily ? [{ key: 'exemplare', icon: '▣', text: tx.manage, run: () => setUi({ kind: 'place', id: node.id }) }] : []),
              { key: 'rename', icon: '✎', text: tx.rename, run: () => setUi({ kind: 'rename', id: node.id }) },
              { key: 'move', icon: '⇄', text: tx.move, run: () => setUi({ kind: 'move', id: node.id }) },
              { key: 'duplicate', icon: '⧉', text: tx.duplicate, run: () => apply(duplicateNode(state, node.id, tx.copySuffix)) },
              { key: 'delete', icon: '🗑', text: tx.remove, danger: true, run: () => setUi({ kind: 'delete', id: node.id }) },
            ]}
          />
        </div>
        {panel(node, depth)}
        {open && (
          <ul className="anl-list">
            {isFamily &&
              instancesOfNode(state, node.id).map(instance => (
                <li key={instance.id} className="anl-instance anl-cat-row" data-testid={`${testId}-instance-${instance.id}`} data-room={instance.roomId ?? ''} data-placement={instance.placement} style={{ paddingLeft: (depth + 1) * 16 + 22, '--cat': color ?? 'transparent' } as CSSProperties}>
                  <span className="anl-dot is-placed" />
                  <span className="anl-name">{instanceLabel(state, instance)}</span>
                  <span className={`anl-room-label${instance.roomId === null ? ' is-none' : ''}`}>{placeText(instance, tx)}</span>
                  <button type="button" className="anl-icon" title={tx.roomRemove} aria-label={`${tx.roomRemove}: ${instanceLabel(state, instance)}`} onClick={() => apply(removeInstance(state, instance.id))}>
                    ✕
                  </button>
                </li>
              ))}
            {kids.map(kid => row(kid, depth + 1))}
          </ul>
        )}
      </li>
    )
  }

  const roots = childrenOf(state, null)
  return (
    <div className="anl" data-testid={testId}>
      <p className="anl-proto" role="note" data-testid={`${testId}-proto-note`}>
        {tx.proto}
      </p>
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
      {error && (
        <p className="anl-error" role="alert">
          {error}
        </p>
      )}
      {roots.length === 0 && <p className="anl-note">{tx.empty}</p>}
      <ul className="anl-list">{roots.map(node => row(node, 0))}</ul>
      {panel(null, -1)}
      <button type="button" className="anl-btn anl-add-root" data-testid={`${testId}-add-category`} onClick={() => setUi({ kind: 'add', parentId: null, nodeKind: 'category' })}>
        + {tx.addCategory}
      </button>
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
function CodeBox({ prefix, value, custom, color, label, testId, onCommit }: { prefix: string; value: string; custom: boolean; color?: string; label: string; testId: string; onCommit: (text: string) => void }) {
  const [text, setText] = useState(value)
  const commit = () => {
    if (text.trim() !== value || (text.trim() === '' && custom)) onCommit(text)
    if (text.trim() === '') setText(value)
  }
  return (
    <span className={`anl-code${color ? ' is-category' : ''}`} style={color ? { background: color, borderColor: color } : undefined}>
      {prefix !== '' && <span className="anl-code-prefix">{prefix}.</span>}
      <input
        aria-label={label}
        data-testid={testId}
        value={text}
        style={{ width: `${Math.max(2, text.length + 1)}ch` }}
        onChange={event => setText(event.target.value)}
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

function NameForm({ initial, label, tx, onSubmit, onCancel }: { initial: string; label: string; tx: Tx; onSubmit: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial)
  return (
    <form
      className="anl-panel"
      onSubmit={event => {
        event.preventDefault()
        if (name.trim() !== '') onSubmit(name)
      }}
    >
      <label>
        {label}
        <input data-testid="anl-name-input" value={name} onChange={event => setName(event.target.value)} autoFocus />
      </label>
      <div className="anl-actions">
        <button type="submit" className="anl-btn" data-testid="anl-name-confirm" disabled={name.trim() === ''}>
          {tx.confirm}
        </button>
        <button type="button" className="anl-btn" onClick={onCancel}>
          {tx.cancel}
        </button>
      </div>
    </form>
  )
}

function AddForm({ nodeKind, tx, onSubmit, onCancel }: { nodeKind: NodeKind; tx: Tx; onSubmit: (name: string, ifcClass: IfcClass) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [ifcClass, setIfcClass] = useState<IfcClass>('IfcPump')
  return (
    <form
      className="anl-panel"
      data-testid="anl-add-form"
      onSubmit={event => {
        event.preventDefault()
        if (name.trim() !== '') onSubmit(name, ifcClass)
      }}
    >
      <label>
        {tx.kind[nodeKind]}: {tx.name}
        <input data-testid="anl-name-input" value={name} onChange={event => setName(event.target.value)} autoFocus />
      </label>
      {nodeKind === 'family' && (
        <label>
          {tx.ifcClass}
          <select data-testid="anl-class-select" value={ifcClass} onChange={event => setIfcClass(event.target.value as IfcClass)}>
            {IFC_CLASSES.map(item => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
      )}
      <div className="anl-actions">
        <button type="submit" className="anl-btn" data-testid="anl-add-confirm" disabled={name.trim() === ''}>
          {tx.confirm}
        </button>
        <button type="button" className="anl-btn" onClick={onCancel}>
          {tx.cancel}
        </button>
      </div>
    </form>
  )
}
