// P2.0 prototype: the Anlagenstruktur tree (replaces the Kostengruppen tab / wizard step when the prototype flag is on).
import { useState } from 'react'
import './anlagen.css'
import { useLanguage } from '../hooks/useLanguage'
import { addInstance, addNode, childrenOf, deleteCascade, IFC_CLASSES, instancesOfNode, moveNode, placedCount, previewDelete, removeInstance, renameNode, subtreeIds, VORLAGEN, canContain, type AnlNode, type AnlState, type IfcClass, type NodeKind } from './model.ts'
import { reset, setState, useAnlagen } from './store.ts'
import { anlTexts } from './texts.ts'
import type { Room } from './rooms.ts'

type Ui =
  | { kind: 'add'; parentId: string | null; nodeKind: NodeKind }
  | { kind: 'rename'; id: string }
  | { kind: 'move'; id: string }
  | { kind: 'place'; id: string }
  | { kind: 'delete'; id: string }
  | null

interface Props {
  rooms: Room[]
  // The wizard shows the tree before the project exists: there are no rooms to place in yet
  canPlace: boolean
  testId: string
}

export function AnlagenTree({ rooms, canPlace, testId }: Props) {
  const { language } = useLanguage()
  const tx = anlTexts(language)
  const state = useAnlagen()
  const [ui, setUi] = useState<Ui>(null)
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState('')
  const [vorlage, setVorlage] = useState(VORLAGEN[0].id)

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

  const addKinds = (kind: NodeKind | null): NodeKind[] => (['category', 'system', 'group', 'family'] as NodeKind[]).filter(child => canContain(kind, child))

  const panel = (node: AnlNode | null) => {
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
    if (node && ui.kind === 'place' && ui.id === node.id) {
      const byStorey = new Map<string, Room[]>()
      for (const room of rooms) byStorey.set(room.storey, [...(byStorey.get(room.storey) ?? []), room])
      return (
        <div className="anl-panel" data-testid={`${testId}-room-picker`}>
          <strong>{tx.chooseRoom}</strong>
          {rooms.some(room => room.demo) && <p className="anl-note">{tx.demoRooms}</p>}
          {rooms.length === 0 && <p className="anl-note">{tx.noRooms}</p>}
          {[...byStorey].map(([storey, list]) => (
            <div key={storey} className="anl-rooms">
              <span className="anl-storey">{storey}</span>
              {list.map(room => (
                <button key={room.id} type="button" className="anl-room" data-testid={`${testId}-room-${room.id}`} onClick={() => apply(addInstance(state, node.id, { id: room.id, label: room.label })) && setUi(null)}>
                  {room.label}
                </button>
              ))}
            </div>
          ))}
          <button type="button" className="anl-link" onClick={() => setUi(null)}>
            {tx.cancel}
          </button>
        </div>
      )
    }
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
          </ul>
          {preview.instances.length > 0 ? (
            <p data-testid={`${testId}-delete-rooms`}>
              {tx.deleteRooms}: {preview.rooms.map(room => room.label).join(', ')}
            </p>
          ) : (
            <p>{tx.deleteNone}</p>
          )}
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

  const row = (node: AnlNode, depth: number) => {
    const kids = childrenOf(state, node.id)
    const isFamily = node.kind === 'family'
    const count = isFamily ? placedCount(state, node.id) : 0
    const open = !closed.has(node.id)
    const folds = kids.length > 0 || (isFamily && count > 0)
    return (
      <li key={node.id} data-testid={`${testId}-node-${node.name}`} data-kind={node.kind}>
        <div className="anl-row" style={{ paddingLeft: depth * 16 }}>
          {folds ? (
            <button type="button" className="anl-fold" aria-expanded={open} aria-label={node.name} onClick={() => toggle(node.id)}>
              {open ? '▾' : '▸'}
            </button>
          ) : (
            <span className="anl-fold" aria-hidden="true" />
          )}
          {isFamily ? (
            <span className={`anl-dot ${count > 0 ? 'is-placed' : 'is-empty'}`} data-testid={`${testId}-family-icon-${node.name}`} data-state={count > 0 ? 'placed' : 'empty'} title={count > 0 ? `${count} ${tx.placedN}` : tx.placedZero} />
          ) : (
            <span className={`anl-kind anl-kind-${node.kind}`} title={tx.kind[node.kind]}>
              {node.kind === 'category' ? 'K' : node.kind === 'system' ? 'A' : 'G'}
            </span>
          )}
          <span className="anl-name">{node.name}</span>
          {isFamily && (
            <span className="anl-count" data-testid={`${testId}-count-${node.name}`} title={`${count} ${tx.placedN}`}>
              {count}
            </span>
          )}
          <span className="anl-tools">
            {isFamily ? (
              <button type="button" className="anl-plus" data-testid={`${testId}-plus-${node.name}`} title={canPlace ? tx.placeIn : tx.noRooms} aria-label={`${tx.placeIn}: ${node.name}`} disabled={!canPlace} onClick={() => setUi({ kind: 'place', id: node.id })}>
                +
              </button>
            ) : (
              addKinds(node.kind).length > 0 && (
                <AddMenu label={node.name} kinds={addKinds(node.kind)} tx={tx} testId={`${testId}-plus-${node.name}`} onPick={kind => setUi({ kind: 'add', parentId: node.id, nodeKind: kind })} />
              )
            )}
            <button type="button" className="anl-icon" title={tx.rename} aria-label={`${tx.rename}: ${node.name}`} data-testid={`${testId}-rename-${node.name}`} onClick={() => setUi({ kind: 'rename', id: node.id })}>
              ✎
            </button>
            <button type="button" className="anl-icon" title={tx.move} aria-label={`${tx.move}: ${node.name}`} data-testid={`${testId}-move-${node.name}`} onClick={() => setUi({ kind: 'move', id: node.id })}>
              ⇄
            </button>
            <button type="button" className="anl-icon" title={tx.remove} aria-label={`${tx.remove}: ${node.name}`} data-testid={`${testId}-delete-${node.name}`} onClick={() => setUi({ kind: 'delete', id: node.id })}>
              🗑
            </button>
          </span>
        </div>
        {panel(node)}
        {open && (
          <ul className="anl-list">
            {isFamily &&
              instancesOfNode(state, node.id).map(instance => (
                <li key={instance.id} className="anl-instance" data-testid={`${testId}-instance-${instance.id}`} style={{ paddingLeft: (depth + 1) * 16 + 22 }}>
                  <span className="anl-dot is-placed" />
                  <span className="anl-name">{instance.label}</span>
                  <span className="anl-room-label">{instance.roomLabel}</span>
                  <button type="button" className="anl-icon" title={tx.roomRemove} aria-label={`${tx.roomRemove}: ${instance.label}`} onClick={() => apply(removeInstance(state, instance.id))}>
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
      <div className="anl-bar">
        <label>
          {tx.vorlage}
          <select value={vorlage} data-testid={`${testId}-vorlage`} onChange={event => setVorlage(event.target.value)}>
            {VORLAGEN.map(item => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="anl-btn" data-testid={`${testId}-reset`} onClick={() => reset(vorlage)}>
          {tx.reset}
        </button>
      </div>
      {error && (
        <p className="anl-error" role="alert">
          {error}
        </p>
      )}
      {roots.length === 0 && <p className="anl-note">{tx.empty}</p>}
      <ul className="anl-list">{roots.map(node => row(node, 0))}</ul>
      {panel(null)}
      <button type="button" className="anl-btn anl-add-root" data-testid={`${testId}-add-category`} onClick={() => setUi({ kind: 'add', parentId: null, nodeKind: 'category' })}>
        + {tx.addCategory}
      </button>
    </div>
  )
}

function pathOf(state: AnlState, id: string): string {
  const names: string[] = []
  for (let node: AnlNode | undefined = state.nodes[id]; node; node = node.parentId ? state.nodes[node.parentId] : undefined) names.unshift(node.name)
  return names.join(' › ')
}

function AddMenu({ label, kinds, tx, testId, onPick }: { label: string; kinds: NodeKind[]; tx: ReturnType<typeof anlTexts>; testId: string; onPick: (kind: NodeKind) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <span className="anl-menu">
      <button type="button" className="anl-plus" data-testid={testId} aria-label={`${tx.add}: ${label}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        +
      </button>
      {open && (
        <span className="anl-menu-list" role="menu">
          {kinds.map(kind => (
            <button
              key={kind}
              type="button"
              role="menuitem"
              data-testid={`${testId}-${kind}`}
              onClick={() => {
                setOpen(false)
                onPick(kind)
              }}
            >
              {tx.kind[kind]}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

function NameForm({ initial, label, tx, onSubmit, onCancel }: { initial: string; label: string; tx: ReturnType<typeof anlTexts>; onSubmit: (name: string) => void; onCancel: () => void }) {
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

function AddForm({ nodeKind, tx, onSubmit, onCancel }: { nodeKind: NodeKind; tx: ReturnType<typeof anlTexts>; onSubmit: (name: string, ifcClass: IfcClass) => void; onCancel: () => void }) {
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
