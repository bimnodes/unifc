// P2.0 prototype: «Vorlage» from the home screen. Only the Anlagenstruktur: Kategorie > Untergruppe > Objekt (no Anlage / IfcDistributionSystem level),
// with none of the project editor's menu. It starts empty (the «Vorlage» half of the open card) or from a Vorlage IFC file opened from the home screen
// (App recognises it by its content, vorlagen/Vorlage-Anlagenstruktur-HLS.ifc). «Speichern» writes the IFC file; «Schließen» goes back to the home screen. Reached only with the prototype flag.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { canUsePickers, pickSaveTarget, writeToHandle, type IfcFileHandle } from '../fileAccess'
import { addInstance, categoryColorOf, removeInstance, childrenOf, EMPTY_FLAT, foldableIds, instanceLabel, type AnlState } from './model.ts'
import { collapseStep, expandStep } from './fold.ts'
import './anlagen.css'
import { diffStates, type Change } from './changes'
import { useLanguage, type Language } from '../hooks/useLanguage'
import { EditableTitle } from '../EditableTitle'
import { UniFCLogo } from '../UniFCLogo'
import { AnlagenTree } from './AnlagenTree'
import type { GeometryApi } from './GeometryPanel'
import { meshId, type Mesh } from './geometry/mesh.ts'
import { readMeshFile } from './geometry/readFile.ts'
import { searchRows } from './search.ts'
import { ProtectionDialog, type DialogKind } from './ProtectionDialog'
import { DiscardDialog } from './DiscardDialog'
import { appendSpatial, readSpatialIfc, readSpatialInstances, type SpatialRow } from './spatialIfc.ts'
import { spatialInstancesOf } from './instanceFile.ts'
import { createProtection, sealText, unlockProtection, type Inspection, type ProtectionRecord, type Unlocked } from './protection.ts'
import { createMemoryStore } from './store.ts'
import { anlTexts } from './texts.ts'
import { readVorlageIfc, writeVorlageIfc } from './vorlageIfc.ts'
import type { Units } from './units.ts'
import { readUnits, writeUnits } from './unitsStore.ts'
import { UnitSelect } from './UnitSelect'
import { OptionSelect } from './OptionSelect'
import { readAppearance, writeAppearance, type Appearance } from './appearance.ts'

interface Props {
  // The structure a Vorlage file held (null: a new, empty Vorlage)
  initial: AnlState | null
  // The file it came from, and its handle when the browser gave one (null: «Speichern» asks where)
  fileName: string | null
  handle: IfcFileHandle | null
  // Entries of that file that did not fit Kategorie > Untergruppe > Objekt
  skipped: number
  // When the file was last changed on disk (null: a new Vorlage): the «last saved» time until it is saved here
  modified: number | null
  // What the file said about its password protection when it was opened
  protection: Inspection
  // The shapes the file held, by the geometryId of the Objekte that use them
  initialMeshes?: ReadonlyMap<string, Mesh>
  onClose: () => void
  // With it, a «Zurück» button sits before «Speichern» (the Konzept flow: one step back)
  onBack?: () => void
  // The structure is new and nothing is written yet: it counts as unsaved changes until it is saved (the Konzept flow)
  startUnsaved?: boolean
  // With it, the page is a full-screen stage with a rail of round buttons on the left: Projektstruktur (this aside) or Kategorien (the Anlagenstruktur), one at a time (the Konzept flow); it is told whether the Vorlage is locked
  // `headerSlot` is a place in the header, left of the save button, where the aside can put its own buttons (null until the header is drawn)
  aside?: (readOnly: boolean, apply: () => void, headerSlot: HTMLElement | null, units: Units, categories: ProjectCategory[], insert: (nodeId: string, room: { id: string; label: string }, position?: { x: number; y: number }) => void, placed: PlacedInstance[], removeInstances: (ids: string[]) => void) => ReactNode
  // The project structure of a Konzept (Gelände > Gebäude > Ebene > Raum): held by the caller, written into the file with the rest and counted in the unsaved changes
  spatial?: SpatialRow[]
}

const DEFAULT_NAME = 'Vorlage-Anlagenstruktur.ifc'

// The title is the file name without «.ifc»
const titleOf = (name: string) => name.replace(/[.]ifc$/i, '')

// The date written in the IFC header
const timestamp = () => new Date().toISOString().slice(0, 19)

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-step' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

const currentTime = () => new Date()

// «today, 14:32» / «yesterday, 14:32» / «28.11.2026, 14:32»: the day in words when it is near, otherwise the date
function friendlyTime(date: Date, now: Date, language: Language, tx: ReturnType<typeof anlTexts>): string {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  const time = date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })
  const day = days === 0 ? tx.today : days === 1 ? tx.yesterday : date.toLocaleDateString(language, { day: '2-digit', month: '2-digit', year: 'numeric' })
  return tx.atTime.replace('{day}', day).replace('{time}', time)
}

// One line for one change, in the person's words
type Extra = { type: 'file-renamed'; from: string; to: string } | { type: 'protection'; on: boolean; replaces: boolean } | { type: 'spatial' }

function describeChange(change: Change | Extra, tx: ReturnType<typeof anlTexts>): string {
  if (change.type === 'spatial') return tx.changeSpatial
  if (change.type === 'protection') return !change.on ? tx.changeProtectOff : change.replaces ? tx.changeProtectChanged : tx.changeProtectOn
  if (change.type === 'file-renamed') return tx.changeFileRenamed.replace('{from}', change.from).replace('{to}', change.to)
  const kind = tx.kind[change.kind]
  switch (change.type) {
    case 'added': return tx.changeAdded.replace('{kind}', kind).replace('{name}', change.name)
    case 'removed': return tx.changeRemoved.replace('{kind}', kind).replace('{name}', change.name)
    case 'renamed': return tx.changeRenamed.replace('{kind}', kind).replace('{from}', change.from).replace('{to}', change.to)
    case 'moved': return tx.changeMoved.replace('{kind}', kind).replace('{name}', change.name).replace('{from}', change.from ?? tx.topLevel).replace('{to}', change.to ?? tx.topLevel)
    case 'numbered': return tx.changeNumbered.replace('{kind}', kind).replace('{name}', change.name)
    case 'geometry': return tx.changeGeometry.replace('{kind}', kind).replace('{name}', change.name)
  }
}

// The line icons of Einstellungen: one tile per section and one per setting
const settingsIcon = (...paths: string[]) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths.map(d => (
      <path key={d} d={d} />
    ))}
  </svg>
)
const SETTINGS_ICONS = {
  appearance: settingsIcon('M12 3a9 9 0 100 18 4 4 0 010-8 4 4 0 000-8z'),
  cards: settingsIcon('M5 4h14a2 2 0 012 2v2a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z', 'M5 14h14a2 2 0 012 2v2a2 2 0 01-2 2H5a2 2 0 01-2-2v-2a2 2 0 012-2z'),
  theme: settingsIcon('M12 9a3 3 0 100 6 3 3 0 000-6z', 'M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5'),
  units: settingsIcon('M3 17L17 3l4 4L7 21z', 'M7 13l2 2M10 10l2 2M13 7l2 2'),
  height: settingsIcon('M4 20V4M4 6h6M4 12h4M4 18h6'),
  altitude: settingsIcon('M3 19l6-10 4 6 3-4 5 8z'),
}

// A Kategorie of the Anlagenstruktur as the Projektstruktur's views see it: its name, colour and the systems under it
// A node of a Kategorie, down to its Objekte: what the eye menu lists, greyed when there is no Exemplar of it in the view, and where a new Exemplar can be inserted (an Objekt)
export interface ProjectNode {
  id: string
  name: string
  // An Objekt (family): a new Exemplar of it can be inserted into a room
  insertable: boolean
  // The rooms (ids of the Projektstruktur) that hold Exemplare of what is under it
  rooms: string[]
  children: ProjectNode[]
}

// An Exemplar in a room, as the views draw it: a marker on the plan and in 3D, a line in the room of the Schema
export interface PlacedInstance {
  id: string
  // The Objekt it is an Exemplar of (its key in the eye menu is the one of this node)
  nodeId: string
  roomId: string
  label: string
  color?: string
  position?: { x: number; y: number }
  // The shape of its Objekt (metres, Z up, standing on Z = 0), when it has one
  mesh?: Mesh
}

export interface ProjectCategory {
  id: string
  name: string
  color?: string
  // The rooms (ids of the Projektstruktur) that hold Exemplare of the Objekte under it
  rooms: string[]
  children: ProjectNode[]
}

// The tree under a node with the rooms of the Exemplare under each part (one pass over the Exemplare)
function projectTree(state: AnlState, id: string): ProjectNode {
  const own = new Map<string, Set<string>>()
  for (const instance of Object.values(state.instances)) {
    if (instance.roomId === null) continue
    if (!own.has(instance.nodeId)) own.set(instance.nodeId, new Set())
    own.get(instance.nodeId)!.add(instance.roomId)
  }
  const build = (nodeId: string): ProjectNode => {
    const node = state.nodes[nodeId]
    const children = childrenOf(state, nodeId).map(child => build(child.id))
    const rooms = new Set([...(own.get(nodeId) ?? []), ...children.flatMap(child => child.rooms)])
    return { id: nodeId, name: node?.name ?? '', insertable: node?.kind === 'family', rooms: [...rooms], children }
  }
  return build(id)
}

export function VorlageView({ initial, fileName, handle, skipped, modified, protection, initialMeshes, onClose, onBack, startUnsaved, aside, spatial }: Props) {
  const { language, t } = useLanguage()
  const tx = anlTexts(language)
  const [start] = useState(() => initial ?? EMPTY_FLAT)
  // The shapes of the Objekte live here, in memory, beside the state (which only holds their ids); the IFC file is what keeps them
  const [bank] = useState(() => new Map<string, Mesh>(initialMeshes ?? []))
  const geometry = useMemo<GeometryApi>(
    () => ({
      meshOf: id => bank.get(id),
      attach: mesh => {
        const id = meshId(mesh)
        bank.set(id, mesh)
        return id
      },
      read: readMeshFile,
    }),
    [bank],
  )
  // Each open Vorlage has its own state, in memory: what is kept is the IFC file
  const [store] = useState(() => createMemoryStore(start))
  const state = store.use()
  // The state last written (or opened): the Vorlage has unsaved changes when the current one is another
  const [saved, setSaved] = useState(startUnsaved ? EMPTY_FLAT : start)
  const [target, setTarget] = useState<{ name: string; handle: IfcFileHandle | null }>({ name: fileName ?? DEFAULT_NAME, handle })
  // The file name last written (or opened): a new name is a change too
  const [savedName, setSavedName] = useState(target.name)
  // Password protection: 'none' · 'locked' (read-only until the password is given) · 'unlocked' (editable; saving signs the file)
  const [mode, setMode] = useState<'none' | 'locked' | 'unlocked'>(protection.status === 'none' ? 'none' : 'locked')
  const [lockedRecord, setLockedRecord] = useState<ProtectionRecord | null>(protection.status === 'none' ? null : protection.record)
  const [unlocked, setUnlocked] = useState<Unlocked | null>(null)
  // Whether the file as last written (or opened) is protected, and whether it still matches its signature
  // Which key the file as last written (or opened) is protected with (its public half); 'broken': protected but unreadable; null: not protected
  const [savedKey, setSavedKey] = useState<string | null>(protection.status === 'none' ? null : (protection.record?.pub ?? 'broken'))
  const [integrity, setIntegrity] = useState(protection.status)
  const [dialog, setDialog] = useState<DialogKind | null>(null)
  const readOnly = mode === 'locked'
  // Protecting, removing the protection or protecting again with another password: all differ from what the file holds
  const protectionChanged = mode !== 'locked' && (mode === 'unlocked' ? (unlocked?.record.pub ?? null) : null) !== savedKey
  // The structure last written (or opened): a new one is a change too
  const [savedSpatial, setSavedSpatial] = useState(spatial)
  const spatialChanged = spatial !== savedSpatial
  const dirty = state !== saved || target.name !== savedName || protectionChanged || spatialChanged
  const changes = useMemo(() => {
    const list: (Change | Extra)[] = []
    if (target.name !== savedName) list.push({ type: 'file-renamed', from: titleOf(savedName), to: titleOf(target.name) })
    if (protectionChanged) list.push({ type: 'protection', on: mode === 'unlocked', replaces: savedKey !== null })
    if (spatialChanged) list.push({ type: 'spatial' })
    return [...list, ...diffStates(saved, state)]
  }, [saved, state, savedName, target.name, protectionChanged, mode, savedKey, spatialChanged])
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(skipped > 0 ? { kind: 'error', text: tx.openIfcSkipped.replace('{n}', String(skipped)) } : null)
  // When this Vorlage was last written in this session (null: not yet)
  const [savedAt, setSavedAt] = useState<Date | null>(() => (modified === null ? null : new Date(modified)))
  // «today» / «yesterday» are judged against the moment the person hovers
  const [now, setNow] = useState(currentTime)
  const [category, setCategory] = useState('')
  // The Objekt selected in the tree: the tree then shows its path, its properties and what follows
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const categories = childrenOf(state, null)
  // The Kategorien as the Projektstruktur's views see them, down to the Objekte (greyed in the eye menu while they have no Exemplar in the view)
  const projectCategories = useMemo<ProjectCategory[]>(() => childrenOf(state, null).map(node => { const tree = projectTree(state, node.id); return { id: node.id, name: node.name, color: node.color, rooms: tree.rooms, children: tree.children } }), [state])
  const placedInstances = useMemo<PlacedInstance[]>(() => Object.values(state.instances).filter(instance => instance.roomId !== null).map(instance => ({ id: instance.id, nodeId: instance.nodeId, roomId: instance.roomId as string, label: instanceLabel(state, instance), color: categoryColorOf(state, instance.nodeId), ...(instance.position ? { position: instance.position } : {}), ...(bank.get(state.families[instance.familyId]?.geometryId ?? '') ? { mesh: bank.get(state.families[instance.familyId]?.geometryId ?? '') } : {}) })), [state, bank])
  // Deleting Exemplare (from the menu of a view, or the selection in it)
  const removeInstances = (ids: string[]) => {
    let next = store.getState()
    for (const id of ids) {
      const result = removeInstance(next, id)
      if (result.ok) next = result.state
    }
    if (next !== store.getState()) store.setState(next)
  }
  // A new Exemplar of an Objekt, in the room the person is looking at: the room is what the Schema and the Projektstruktur read
  const insertInstance = (nodeId: string, room: { id: string; label: string }, position?: { x: number; y: number }) => {
    const result = addInstance(store.getState(), nodeId, room, undefined, position)
    if (result.ok) store.setState(result.state)
  }
  // '' is «all»; a Kategorie that was deleted since goes back to «all» by itself
  const selected = categories.some(node => node.id === category) ? category : ''
  // The Konzept page opens with everything folded: Kategorien, Untergruppen and IFC-Typen
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => (aside ? new Set(foldableIds(start, childrenOf(start, null).map(node => node.id))) : new Set()))
  // «Expand all» / «collapse all» act on what the filter shows; each is off when there is nothing for it to do
  const foldable = foldableIds(state, (selected === '' ? categories : categories.filter(node => node.id === selected)).map(node => node.id))
  const allOpen = foldable.every(id => !closed.has(id))
  const allClosed = foldable.every(id => closed.has(id))
  // On the Konzept page the buttons go one level at a time, and are off only when there is no level left to open or close
  const opened = expandStep(state, foldable, closed)
  const closedOne = collapseStep(state, foldable, closed)
  // The search box: only what matches is shown, with the rows it sits in held open
  const [query, setQuery] = useState('')
  const found = useMemo(() => searchRows(state, query, language), [state, query, language])
  const shownClosed = useMemo(() => (found ? new Set([...closed].filter(id => !found.ancestors.has(id))) : closed), [found, closed])

  async function save() {
    if (readOnly) return
    const sealWith = mode === 'unlocked' ? unlocked : null
    const snapshot = state
    const snapshotSpatial = spatial
    const name = target.name
    let text = writeVorlageIfc(snapshot, name.replace(/[.]ifc$/i, ''), name, timestamp(), bank)
    try {
      // Nothing is written that does not read back as the same structure: a file that cannot be read again would damage the Vorlage it replaces
      if (childrenOf(snapshot, null).length > 0) {
        const back = readVorlageIfc(text)
        const objects = Object.values(snapshot.nodes).filter(node => node.kind === 'family').length
        const nodes = Object.keys(snapshot.nodes).length
        if (!back.ok || back.skipped > 0 || back.objects !== objects || Object.keys(back.state.nodes).length !== nodes) throw new Error('The structure does not read back from the IFC it was written to')
        // and every shape that was written is read back: a shape that is lost on the way would be lost for good once the file is replaced
        const withShape = Object.values(snapshot.nodes).filter(node => node.kind === 'family' && node.familyId && bank.has(snapshot.families[node.familyId]?.geometryId ?? '')).length
        const shapesBack = Object.values(back.state.nodes).filter(node => node.kind === 'family' && node.familyId && back.state.families[node.familyId]?.geometryId).length
        if (withShape !== shapesBack) throw new Error('The shapes do not read back from the IFC they were written to')
      }
      // The project structure goes into the same file, and is read back like the rest
      if (snapshotSpatial) {
        const placedHere = spatialInstancesOf(snapshot, snapshotSpatial)
        text = appendSpatial(text, snapshotSpatial, placedHere)
        if (readSpatialIfc(text).length !== snapshotSpatial.length) throw new Error('The project structure does not read back from the IFC it was written to')
        // and so is every Exemplar in a Raum: one lost on the way would be lost for good once the file is replaced
        if (readSpatialInstances(text).length !== placedHere.length) throw new Error('The Exemplare do not read back from the IFC they were written to')
      }
      // A protected Vorlage is signed as written: the signature covers exactly these bytes
      if (sealWith) text = await sealText(text, sealWith)
      let file = target.handle
      // No handle (opened with the plain file input): ask once where, with the same name; saving over that file keeps its name, and the next saves go straight to it
      if (!file && canUsePickers()) {
        file = await pickSaveTarget(name)
        if (!file) return
      }
      if (file) {
        // writeToHandle writes into a swap file and the browser replaces the real one only when it closes: a write that fails leaves the original as it was
        await writeToHandle(file, new TextEncoder().encode(text))
        setTarget({ name: file.name, handle: file })
        setMessage(null)
      } else {
        download(name, text)
        setMessage(null)
      }
      setSaved(snapshot)
      setSavedSpatial(snapshotSpatial)
      setSavedName(file ? file.name : name)
      setSavedKey(sealWith ? sealWith.record.pub : null)
      setIntegrity(sealWith ? 'valid' : 'none')
      setSavedAt(currentTime())
    } catch (error) {
      console.error('Saving the Vorlage failed:', error)
      setMessage({ kind: 'error', text: tx.saveFailed })
    }
  }

  // Renaming the Vorlage renames the file it is saved to. The browser cannot rename a file it opened, so the next save asks where to put the one with the new name.
  function rename(value: string) {
    const next = titleOf(value.trim())
    if (next === '' || `${next}.ifc` === target.name) return
    setTarget({ name: `${next}.ifc`, handle: null })
  }

  async function protect(password: string) {
    setUnlocked(await createProtection(password))
    setMode('unlocked')
    setDialog(null)
  }

  async function unlock(password: string): Promise<boolean> {
    if (!lockedRecord) return false
    const opened = await unlockProtection(lockedRecord, password)
    if (!opened) return false
    setUnlocked(opened)
    setMode('unlocked')
    setDialog(null)
    return true
  }

  // Only without pending changes: what is saved was signed with this key, and without the key a later change could not be
  function lockAgain() {
    if (dirty || !unlocked) return
    setLockedRecord({ ...unlocked.record, sig: '' })
    setUnlocked(null)
    setMode('locked')
    setDialog(null)
  }

  function removeProtection() {
    setIntegrity('none')
    setUnlocked(null)
    setLockedRecord(null)
    setMode('none')
    setDialog(null)
  }

  function openLockDialog() {
    setDialog(mode === 'none' ? 'protect' : mode === 'unlocked' ? 'manage' : lockedRecord ? 'unlock' : 'broken')
  }

  // What is built here is not lost without asking: with unsaved changes, the X and «Zurück» first ask (in the dialog's own style)
  const [leaving, setLeaving] = useState<'close' | 'back' | null>(null)
  const leave = (how: 'close' | 'back') => (dirty ? setLeaving(how) : how === 'close' ? onClose() : onBack?.())
  const close = () => leave('close')
  const back = () => leave('back')

  // Closing or reloading the tab with unsaved changes: the browser asks (its own wording, which a page cannot change)
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // The Konzept page shows one view at a time, full screen: the Kategorien (the Anlagenstruktur), the Projektstruktur (the aside) or the Einstellungen (empty for now), in the order of the rail. Both stay mounted, so nothing the person set up in one is lost.
  // «Übernehmen» in the Projektstruktur takes the person to the Kategorien.
  // The buttons the Projektstruktur puts in the header (the view of a level: 3D / Esquema, back to the structure) belong to that view only: in Kategorien they are not given the header's slot, so they are gone.
  const [view, setView] = useState<'project' | 'categories' | 'settings'>('project')
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  // Einstellungen › Einheiten: how heights and the altitude are written and typed. A way of looking, not part of the structure: it is kept in this browser (not in the IFC) and does not count as a change.
  const [units, setUnitsNow] = useState<Units>(() => readUnits())
  // Kept in this browser: the file opens again with the units chosen
  const setUnits = (update: (current: Units) => Units) => {
    const next = update(units)
    setUnitsNow(next)
    writeUnits(next)
  }
  // Einstellungen › Aussehen: size of the cards and light / dark. Kept in this browser; not part of the structure either.
  const [appearance, setAppearance] = useState<Appearance>(() => readAppearance())
  const setLook = (change: Partial<Appearance>) => {
    const next = { ...appearance, ...change }
    setAppearance(next)
    writeAppearance(next)
  }

  const foldButtons = (
    <span className="vorlage-fold-buttons">
      <button type="button" className="anl-btn" data-testid="vorlage-expand-all" disabled={aside ? !opened : allOpen} onClick={() => setClosed(aside ? (opened ?? closed) : new Set([...closed].filter(id => !foldable.includes(id))))}>
              {aside ? tx.expandLevel : tx.expandAll}
      </button>
      <button type="button" className="anl-btn" data-testid="vorlage-collapse-all" disabled={aside ? !closedOne : allClosed} onClick={() => setClosed(aside ? (closedOne ?? closed) : new Set([...closed, ...foldable]))}>
              {aside ? tx.collapseLevel : tx.collapseAll}
      </button>
    </span>
  )

  return (
    <div className={aside ? `vorlage-shell is-cards-${appearance.cards} is-${appearance.theme}` : undefined}>
      <header className="vorlage-header" data-testid="vorlage-header">
        <div className="vorlage-header-id">
          <UniFCLogo size={40} />
          <div className="vorlage-header-text">
            {readOnly ? <h1 className="vorlage-title-static">{titleOf(target.name)}</h1> : <EditableTitle value={titleOf(target.name)} tooltip={tx.editName} onCommit={rename} />}
            <p className="vorlage-subtitle" data-testid="vorlage-hint">
              {tx.vorlageTitle}
              {mode !== 'none' && ` · ${mode === 'locked' ? tx.stateLocked : tx.stateUnlocked}`}
            </p>
          </div>
        </div>
        <div className="vorlage-head-actions">
          {message && (
            <span className={`vorlage-message is-${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'} data-testid="vorlage-message">
              {message.text}
            </span>
          )}
          {aside && <span className="vorlage-slot" ref={setSlot} />}
          {onBack && (
            <button type="button" className="anl-btn" data-testid="vorlage-back" onClick={back}>
              ← {t('conceptBack')}
            </button>
          )}
          <span className="vorlage-save-wrap" onMouseEnter={() => setNow(currentTime())}>
            <span className="vorlage-save-info" role="tooltip" data-testid="vorlage-save-info">
              <span className="vorlage-save-head">
                <strong>{dirty ? tx.hasChanges : tx.noChanges}</strong>
                {(savedAt || dirty) && <span className="vorlage-save-when">{savedAt ? tx.lastSaved.replace('{when}', friendlyTime(savedAt, now, language, tx)) : tx.neverSaved}</span>}
              </span>
              {changes.length > 0 && (
                <ol className="vorlage-save-changes" data-testid="vorlage-changes">
                  {changes.map((change, index) => (
                    <li key={index}>{describeChange(change, tx)}</li>
                  ))}
                </ol>
              )}
            </span>
            <button type="button" className="anl-btn vorlage-icon-btn" data-testid="vorlage-save" aria-label={tx.save} disabled={!dirty} onClick={() => void save()}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 3h11l4 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
                <path d="M7 3v5h8V3" />
                <rect x="7" y="13" width="10" height="8" />
              </svg>
            </button>
          </span>
          <button type="button" className={`anl-btn vorlage-icon-btn vorlage-lock-btn${readOnly ? ' is-locked' : ''}`} data-testid="vorlage-lock" aria-label={mode === 'none' ? tx.protectHint : mode === 'locked' ? tx.lockedHint : tx.unlockedHint} onClick={openLockDialog}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d={mode === 'locked' ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.5-2'} />
            </svg>
          </button>
          <button type="button" className="anl-btn vorlage-icon-btn" data-testid="vorlage-close" aria-label={tx.close} title={tx.close} onClick={close}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </header>
      {(integrity === 'tampered' || integrity === 'unreadable') && (
        <p className="vorlage-tampered" role="alert" data-testid="vorlage-tampered">
          {integrity === 'tampered' ? tx.tampered : tx.protectionBroken}
        </p>
      )}
      <div className={aside ? 'vorlage-split' : undefined} data-testid={aside ? 'vorlage-split' : undefined}>
      {aside && (
        <nav className="vorlage-rail" aria-label={tx.showStructure} data-testid="vorlage-rail">
          {(
            [
              { id: 'categories', label: tx.viewCategories, path: ['M12 3l9 5-9 5-9-5z', 'M3 13l9 5 9-5', 'M3 17.5l9 5 9-5'] },
              { id: 'project', label: tx.showStructure, path: ['M5 3h14v18H5z', 'M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4'] },
              { id: 'settings', label: tx.viewSettings, path: ['M12 9a3 3 0 100 6 3 3 0 000-6z', 'M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3h0a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5h0a1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9v0a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z'] },
            ] as const
          ).map(item => (
            <button key={item.id} type="button" className={`vorlage-rail-btn${view === item.id ? ' is-on' : ''}`} data-label={item.label} title={item.label} aria-label={item.label} aria-pressed={view === item.id} data-testid={`vorlage-rail-${item.id}`} onClick={() => setView(item.id)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {item.path.map(d => (
                  <path key={d} d={d} />
                ))}
              </svg>
            </button>
          ))}
        </nav>
      )}
      <div className={aside ? 'vorlage-stage' : 'vorlage-plain'}>
      <div className="vorlage-view" data-testid="vorlage-view" hidden={aside !== undefined && view !== 'categories'}>
        <div className="vorlage-fold">
          <span className="vorlage-filters">
            <select className="vorlage-filter" aria-label={tx.categoryFilter} data-testid="vorlage-category-filter" value={selected} onChange={event => setCategory(event.target.value)}>
              <option value="">{tx.allCategories}</option>
              {categories.map(node => (
                <option key={node.id} value={node.id}>
                  {node.name}
                </option>
              ))}
            </select>
            <input
              type="search"
              className="vorlage-search"
              placeholder={tx.searchPlaceholder}
              aria-label={tx.searchByName}
              title={tx.searchByName}
              data-testid="vorlage-search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => event.key === 'Escape' && setQuery('')}
            />
          </span>
          {foldButtons}
        </div>
        {found && found.visible.size === 0 && (
          <p className="anl-note" role="status" data-testid="vorlage-search-empty">
            {tx.searchNothing}
          </p>
        )}
        <div className="vorlage-card">
          <AnlagenTree rooms={[]} testId="vorlage-anlagen" store={store} showAssignment={false} showPrototypeNote={false} closed={shownClosed} onClosedChange={setClosed} visibleIds={found ? found.visible : null} highlight={query.trim()} onlyCategory={selected === '' ? null : selected} readOnly={readOnly} geometry={geometry} selectedId={selectedId} onSelect={setSelectedId} />
        </div>
      </div>
      {aside && <section className="vorlage-aside" data-testid="vorlage-aside" hidden={view !== 'project'}>{aside(readOnly, () => setView('categories'), view === 'project' ? slot : null, units, projectCategories, insertInstance, placedInstances, removeInstances)}</section>}
      {aside && (
        <section className="vorlage-aside" data-testid="vorlage-settings" hidden={view !== 'settings'}>
          <h2 className="vorlage-settings-title">{tx.viewSettings}</h2>
          <div className="vorlage-settings-grid">
            <section className="vorlage-settings-section is-appearance" data-testid="vorlage-settings-appearance" aria-label={tx.settingsAppearance}>
              <header className="vorlage-settings-head">
                <span className="vorlage-settings-tile">{SETTINGS_ICONS.appearance}</span>
                <h3>{tx.settingsAppearance}</h3>
                <small>{tx.settingsCount.replace('{n}', '2')}</small>
              </header>
              {(
                [
                  { key: 'cards', icon: SETTINGS_ICONS.cards, label: tx.appearanceCards, hint: tx.appearanceCardsHint, options: [{ value: 'large', text: tx.appearanceCardsLarge }, { value: 'small', text: tx.appearanceCardsSmall }] },
                  { key: 'theme', icon: SETTINGS_ICONS.theme, label: tx.appearanceTheme, hint: tx.appearanceThemeHint, options: [{ value: 'light', text: tx.appearanceLight }, { value: 'dark', text: tx.appearanceDark }] },
                ] as const
              ).map(item => (
                <div key={item.key} className="vorlage-unit-row" role="group" aria-label={item.label} data-testid={`vorlage-look-${item.key}`}>
                  <span className="vorlage-settings-tile">{item.icon}</span>
                  <span className="vorlage-unit-text">
                    <span className="vorlage-unit-label">{item.label}</span>
                    <em>{item.hint}</em>
                  </span>
                  <OptionSelect value={appearance[item.key]} options={item.options} onChange={value => setLook({ [item.key]: value })} label={item.label} testId={`vorlage-look-${item.key}-select`} />
                </div>
              ))}
            </section>
            <section className="vorlage-settings-section is-units" data-testid="vorlage-settings-units" aria-label={tx.settingsUnits}>
              <header className="vorlage-settings-head">
                <span className="vorlage-settings-tile">{SETTINGS_ICONS.units}</span>
                <h3>{tx.settingsUnits}</h3>
                <small>{tx.settingsCount.replace('{n}', '2')}</small>
              </header>
              {(
                [
                  { key: 'height', icon: SETTINGS_ICONS.height, label: tx.unitHeights, hint: tx.unitHeightsHint },
                  { key: 'altitude', icon: SETTINGS_ICONS.altitude, label: tx.unitAltitude, hint: tx.unitAltitudeHint },
                ] as const
              ).map(item => (
                <div key={item.key} className="vorlage-unit-row" role="group" aria-label={item.label} data-testid={`vorlage-unit-${item.key}`}>
                  <span className="vorlage-settings-tile">{item.icon}</span>
                  <span className="vorlage-unit-text">
                    <span className="vorlage-unit-label">{item.label}</span>
                    <em>{item.hint}</em>
                  </span>
                  <UnitSelect value={units[item.key]} onChange={unit => setUnits(current => ({ ...current, [item.key]: unit }))} label={item.label} names={tx.unitNames} metricLabel={tx.unitMetric} imperialLabel={tx.unitImperial} testId={`vorlage-unit-${item.key}-select`} />
                </div>
              ))}
            </section>
          </div>
        </section>
      )}
      </div>
      </div>
      {leaving && <DiscardDialog tx={tx} onStay={() => setLeaving(null)} onLeave={() => (leaving === 'close' ? onClose() : onBack?.())} />}
      {dialog && <ProtectionDialog kind={dialog} tx={tx} dirty={dirty} onProtect={protect} onUnlock={unlock} onLock={lockAgain} onRemove={removeProtection} onClose={() => setDialog(null)} />}
    </div>
  )
}
