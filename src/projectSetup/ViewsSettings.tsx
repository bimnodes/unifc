import { useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { CATALOG_TREE, catalogLabel, nodesToWrite, type CatalogNode } from '../newProject/catalog/hlsk'
import { ViewGearButton } from './ViewGearButton'
import type { ViewDefaults } from './viewSettings'

interface ViewsSettingsProps {
  // Ticked service lines of the catalog: they decide which groups, subgroups and lines exist
  catalog: string[]
  // What each group starts with; a group that is not here takes its parent's, up to the standard
  defaults: Record<string, ViewDefaults>
  // The gear of a group was pressed (undefined: not editable)
  onConfigure?: (id: string) => void
}

// Subgroup "Views" of the Settings section: the cost groups, their subgroups and lines that exist in the project,
// each with the gear of the views. Its window sets what the views under it start with.
export function ViewsSettings({ catalog, defaults, onConfigure }: ViewsSettingsProps) {
  const { t } = useLanguage()
  // Folded until the user opens it; the groups inside start folded too
  const [open, setOpen] = useState(false)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  // 400 always exists; the rest only where something is ticked
  const exists = new Set(nodesToWrite(catalog).map(node => node.id))

  const flip = (id: string) =>
    setUnfolded(current => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const row = (node: CatalogNode) => {
    const children = node.children.filter(child => exists.has(child.id))
    const fold = unfolded.has(node.id)

    return (
      <li key={node.id} className={`ps-view-item${fold ? ' open' : ''}`} data-testid={`settings-views-node-${node.id}`}>
        <div className="ps-view-line">
          <button className="ps-obj-row" aria-expanded={children.length > 0 ? fold : undefined} onClick={() => children.length > 0 && flip(node.id)}>
            {children.length > 0 ? (
              <svg className="ps-obj-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true" style={{ transform: fold ? 'rotate(90deg)' : undefined }}>
                <path d="M9 6l6 6-6 6" />
              </svg>
            ) : null}
            <span className="ps-node-name">{catalogLabel(node)}</span>
          </button>
          {onConfigure && (
            <ViewGearButton label={t('plans.settings')} testId={`settings-views-config-${node.id}`} custom={node.id in defaults} onClick={() => onConfigure(node.id)} />
          )}
        </div>
        {fold && children.length > 0 && <ul className="ps-tree ps-obj-children">{children.map(row)}</ul>}
      </li>
    )
  }

  return (
    <div className="ps-card ps-set-group" data-testid="settings-views">
      <button type="button" className="ps-set-head" aria-expanded={open} data-testid="settings-views-head" onClick={() => setOpen(current => !current)}>
        <svg className="ps-obj-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true" style={{ transform: open ? 'rotate(90deg)' : undefined, marginTop: 0 }}>
          <path d="M9 6l6 6-6 6" />
        </svg>
        {t('settings.views')}
      </button>

      {open && (
        <div className="ps-set-body">
          <p className="ps-set-hint">{t('settings.views.desc')}</p>
          <ul className="ps-tree">{row(CATALOG_TREE)}</ul>
        </div>
      )}
    </div>
  )
}
