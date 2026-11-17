import { useEffect, useState, type ReactNode } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import type { Level } from './planSets'
import { formatUnit, parseUnit, unitOf, type ProjectUnits } from './units'
import { viewRange, type ViewSettings } from './viewSettings'

export const VIEW_SCALES = [20, 50, 100, 200, 500]

interface ViewSettingsDialogProps {
  // Name shown in the title
  title: string
  // A 3D view has no cut and no scale
  is2D: boolean
  // Level of the view, and every level of the project, for the base and top selectors
  own: Level | null
  levels: Level[]
  units: ProjectUnits
  value: ViewSettings
  onApply: (value: ViewSettings) => void
  // The window of a cost group: what its views start with (cut, offsets, scale). No levels of its own, no lock.
  defaultsMode?: boolean
  // Back to what the group takes from its parent (only shown when there is something to go back from)
  onReset?: () => void
}

// Two levels to draw the section with when there are no real ones
const SAMPLE_LEVELS: Level[] = [
  { name: 'N', elevation: 0 },
  { name: 'N+1', elevation: 3 },
]

// One colour per marker, the same in the section drawing and next to its field
const COLOR = { base: '#2563eb', bottom: '#0d9488', top: '#9333ea', topOffset: '#c026d3', cut: '#ea580c' } as const

function Field({ color, label, children }: { color?: string; label: string; children: ReactNode }) {
  return (
    <div className="ps-vd-field">
      <span className="ps-vd-dot" style={{ background: color ?? 'transparent', borderColor: color ?? 'transparent' }} />
      <span className="ps-vd-label">{label}</span>
      {children}
    </div>
  )
}

// A section through the building: the levels as slabs on the left, the range that is drawn as a band, the
// markers on it, and their labels in a column on the right (spread out so none covers another).
// It follows what is typed, so the settings can be seen instead of imagined.
function RangeDiagram({ levels, own, draft, units }: { levels: Level[]; own: Level; draft: ViewSettings; units: ProjectUnits }) {
  const { t } = useLanguage()
  const range = viewRange(draft, own, levels)
  const topLevelAt = range.topLevel ? range.topLevel.elevation : range.base.elevation + 3
  const low = Math.min(range.bottom, range.base.elevation) - 0.6
  const high = Math.max(range.top, range.limit, range.cut, topLevelAt) + 0.6
  const WIDTH = 440
  const HEIGHT = 200
  const PAD = 14
  const y = (elevation: number) => PAD + ((high - elevation) / (high - low)) * (HEIGHT - 2 * PAD)
  const shown = levels.filter(level => level.elevation >= low && level.elevation <= high)
  const length = (metres: number) => {
    const text = formatUnit(metres, units, 'length')
    return `${metres > 0 && !text.startsWith('-') ? '+' : ''}${text} ${unitOf(units, 'length').symbol}`
  }
  const clip = (name: string) => (name.length > 11 ? `${name.slice(0, 10)}…` : name)

  // Labels, top to bottom, pushed apart where the markers are close
  const markers = [
    {
      key: 'topLevel',
      at: range.topLevel ? range.topLevel.elevation : range.base.elevation + 3,
      color: COLOR.top,
      text: `${t('plans.topLevel')} ${range.topLevel ? range.topLevel.name : length(3)}`,
      dashed: false,
    },
    { key: 'topOffset', at: range.limit, color: COLOR.topOffset, text: `${t('plans.topOffset')} ${length(draft.topOffset)}`, dashed: true },
    { key: 'cut', at: range.cut, color: COLOR.cut, text: `${t('plans.cutHeight')} ${length(range.cut - range.base.elevation)}`, dashed: true },
    { key: 'base', at: range.base.elevation, color: COLOR.base, text: `${t('plans.baseLevel')} ${range.base.name}`, dashed: false },
    { key: 'bottom', at: range.bottom, color: COLOR.bottom, text: `${t('plans.bottomOffset')} ${length(range.bottom - range.base.elevation)}`, dashed: false },
  ].sort((a, b) => b.at - a.at)
  const SPACING = 17
  const labelY = markers.map(marker => y(marker.at))
  for (let i = 1; i < labelY.length; i++) labelY[i] = Math.max(labelY[i], labelY[i - 1] + SPACING)
  const overflow = labelY[labelY.length - 1] - (HEIGHT - 8)
  if (overflow > 0) for (let i = labelY.length - 1; i >= 0; i--) labelY[i] = Math.min(labelY[i] - overflow, i === labelY.length - 1 ? HEIGHT - 8 : labelY[i + 1] - SPACING)

  return (
    <svg className="ps-vd-diagram" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={t('plans.diagram')} data-testid="view-diagram">
      <rect x="150" width="84" y={y(range.top)} height={Math.max(y(range.bottom) - y(range.top), 1)} fill="#65a30d" opacity="0.2" />
      {shown.map(level => (
        <g key={level.name}>
          <rect x="82" width="56" y={y(level.elevation) - 3} height="6" rx="2" fill="currentColor" opacity="0.5" />
          <text x="74" y={y(level.elevation) + 4} fontSize="11" textAnchor="end" fill="currentColor" opacity="0.85">
            {clip(level.name)}
          </text>
        </g>
      ))}
      {markers.map((marker, index) => (
        <g key={marker.key}>
          <line x1="144" x2="240" y1={y(marker.at)} y2={y(marker.at)} stroke={marker.color} strokeWidth="2" strokeDasharray={marker.dashed ? '6 4' : undefined} />
          <polyline points={`240,${y(marker.at)} 252,${labelY[index]} 262,${labelY[index]}`} fill="none" stroke={marker.color} strokeWidth="1" opacity="0.7" />
          <circle cx="262" cy={labelY[index]} r="3" fill={marker.color} />
          <text x="270" y={labelY[index] + 4} fontSize="11" fontWeight="600" fill={marker.color}>
            {marker.text}
          </text>
        </g>
      ))}
    </svg>
  )
}

// Centered over the viewer. Pressing outside it, Escape or Apply closes it and keeps the changes.
// A locked view shows its settings but changes nothing until it is unlocked.
export function ViewSettingsDialog({ title, is2D, own: ownLevel, levels: allLevels, units, value, onApply, defaultsMode = false, onReset }: ViewSettingsDialogProps) {
  const { t } = useLanguage()
  const own = defaultsMode ? SAMPLE_LEVELS[0] : ownLevel
  const levels = defaultsMode ? SAMPLE_LEVELS : allLevels
  const length = unitOf(units, 'length')
  const wasLocked = value.locked
  const [locked, setLocked] = useState(value.locked)
  const [cut, setCut] = useState(formatUnit(value.cut, units, 'length'))
  const [bottom, setBottom] = useState(formatUnit(value.bottomOffset, units, 'length'))
  const [topOffset, setTopOffset] = useState(formatUnit(value.topOffset, units, 'length'))
  const [baseLevel, setBaseLevel] = useState(value.baseLevel ?? '')
  const [topLevel, setTopLevel] = useState(value.topLevel ?? '')
  const [scale, setScale] = useState<number | null>(value.scale)

  const draft: ViewSettings = {
    cut: Math.max(parseUnit(cut, units, 'length') ?? value.cut, 0.01),
    bottomOffset: parseUnit(bottom, units, 'length') ?? value.bottomOffset,
    topOffset: parseUnit(topOffset, units, 'length') ?? value.topOffset,
    baseLevel: baseLevel || null,
    topLevel: topLevel || null,
    scale,
    locked,
  }

  // It was locked and still is: nothing typed counts, the saved settings stay as they were
  const apply = () => onApply(wasLocked && locked ? value : draft)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && apply()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const number = (id: string, state: string, set: (text: string) => void) => (
    <span className="ps-vd-input">
      <input type="text" inputMode="decimal" value={state} disabled={locked} data-testid={id} onChange={event => set(event.target.value)} />
      <em>{length.symbol}</em>
    </span>
  )
  const levelSelect = (id: string, state: string, set: (text: string) => void, automatic: string) => (
    <select className="ps-vd-select" value={state} disabled={locked} data-testid={id} onChange={event => set(event.target.value)}>
      <option value="">{automatic}</option>
      {levels.map(level => (
        <option key={level.name} value={level.name}>
          {level.name}
        </option>
      ))}
    </select>
  )

  return (
    <div className="ps-vd-backdrop" data-testid="view-settings-backdrop" onMouseDown={apply}>
      <div className={`ps-vd${locked ? ' locked' : ''}`} role="dialog" aria-label={t('plans.settings')} data-testid="view-settings" onMouseDown={event => event.stopPropagation()}>
        <header className="ps-vd-head">
          <span className="ps-vd-badge">{defaultsMode ? 'KG' : is2D ? '2D' : '3D'}</span>
          <div>
            <h3>{title}</h3>
            <p>{defaultsMode ? t('settings.views.defaults') : t('plans.settings')}</p>
          </div>
          {!defaultsMode && (
          <button
            type="button"
            role="radio"
            aria-checked={locked}
            className={`ps-vd-lock${locked ? ' on' : ''}`}
            data-testid="view-lock"
            title={t('plans.lockHint')}
            onClick={() => setLocked(current => !current)}
          >
            <span className="ps-vd-radio" />
            {locked ? t('plans.locked') : t('plans.lock')}
          </button>
          )}
        </header>

        {is2D && own ? (
          <div className="ps-vd-body">
            <RangeDiagram levels={levels} own={own} draft={draft} units={units} />
            <Field color={COLOR.cut} label={t('plans.cutHeight')}>
              {number('view-cut', cut, setCut)}
            </Field>
            {!defaultsMode && (
              <Field color={COLOR.base} label={t('plans.baseLevel')}>
                {levelSelect('view-base', baseLevel, setBaseLevel, `${own.name} · ${t('plans.auto')}`)}
              </Field>
            )}
            <Field color={COLOR.bottom} label={t('plans.bottomOffset')}>
              {number('view-bottom', bottom, setBottom)}
            </Field>
            {!defaultsMode && (
              <Field color={COLOR.top} label={t('plans.topLevel')}>
                {levelSelect('view-top', topLevel, setTopLevel, t('plans.autoNext'))}
              </Field>
            )}
            <Field color={COLOR.topOffset} label={t('plans.topOffset')}>
              {number('view-top-offset', topOffset, setTopOffset)}
            </Field>
            <Field label={t('plans.scale')}>
              <span className="ps-vd-chips" data-testid="view-scale">
                {[null, ...VIEW_SCALES].map(n => (
                  <button key={n ?? 'fit'} type="button" disabled={locked} className={scale === n ? 'on' : ''} onClick={() => setScale(n)}>
                    {n === null ? t('plans.scaleFitShort') : `1:${n}`}
                  </button>
                ))}
              </span>
            </Field>
            {defaultsMode && <p className="ps-vd-lockinfo">{t('settings.views.levels')}</p>}
          </div>
        ) : (
          <p className="ps-vd-note">{t('plans.only2d')}</p>
        )}

        <footer className="ps-vd-foot">
          {onReset && (
            <button type="button" className="ps-vd-reset" data-testid="view-reset" onClick={onReset}>
              {t('settings.views.reset')}
            </button>
          )}
          {locked && <span className="ps-vd-lockinfo">{t('plans.lockedInfo')}</span>}
          <button className="ps-vd-apply" data-testid="view-apply" onClick={apply}>
            {t('plans.apply')}
          </button>
        </footer>
      </div>
    </div>
  )
}
