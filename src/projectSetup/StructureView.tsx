import { useMemo, useState } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { CatalogTree } from './CatalogTree'
import { Tabs } from './Tabs'
import { readStructure, type StructureNode } from './ifcStructure'

function Node({ node, level }: { node: StructureNode; level: number }) {
  const { t } = useLanguage()
  const typeLabel = t(`structure.type.${node.type}`)

  return (
    <li>
      <div className="ps-node" style={{ paddingLeft: 10 + level * 14 }}>
        <span className={`ps-node-dot ps-node-${node.type.toLowerCase()}`} aria-hidden="true" />
        {node.type === 'IFCBUILDINGSTOREY' ? (
          // Levels are the only rows with a box: name and number, and under them height and rooms
          <div className="ps-level">
            <div className="ps-level-head">
              <span className="ps-node-name">{node.name || typeLabel}</span>
              {node.number !== null && <span className="ps-level-number">{node.number}</span>}
            </div>
            <div className="ps-level-meta">
              {node.elevation !== null && (
                <span>
                  {t('structure.height')} <b>{node.elevation.toFixed(2)} m</b>
                </span>
              )}
              <span>
                {t('structure.rooms')} <b>{node.rooms}</b>
              </span>
            </div>
          </div>
        ) : (
          <>
            <span className="ps-node-name">{node.name || typeLabel}</span>
            {node.name && <span className="ps-node-type">{typeLabel}</span>}
          </>
        )}
      </div>
      {node.children.length > 0 && (
        <ul className="ps-tree">
          {node.children.map(child => (
            <Node key={child.id} node={child} level={level + 1} />
          ))}
        </ul>
      )}
    </li>
  )
}

interface StructureViewProps {
  ifcBytes: Uint8Array
  // The ticked service lines of the HLSK catalog, and how to tick one (left out: shown only)
  catalog: string[]
  onCatalogToggle?: (id: string) => void
}

export function StructureView({ ifcBytes, catalog, onCatalogToggle }: StructureViewProps) {
  const { t } = useLanguage()
  const roots = useMemo(() => readStructure(ifcBytes), [ifcBytes])
  // Two tabs on top, one body below that takes all the room there is
  const [tab, setTab] = useState<'levels' | 'catalog'>('levels')
  const tabs = [
    { id: 'levels', label: t('structure.tab.levels') },
    { id: 'catalog', label: t('structure.catalog') },
  ] as const

  return (
    <div className="ps-tabbed">
      <Tabs tabs={tabs} active={tab} onChange={setTab} testId="structure-tab" />
      {tab === 'levels' ? (
        roots.length > 0 ? (
          <div className="ps-card ps-full" data-testid="structure-levels">
            <ul className="ps-tree">
              {roots.map(root => (
                <Node key={root.id} node={root} level={0} />
              ))}
            </ul>
          </div>
        ) : (
          <p className="ps-empty">{t('structure.empty')}</p>
        )
      ) : (
        <div className="ps-card ps-full" data-testid="structure-catalog">
          <CatalogTree selected={catalog} onToggle={onCatalogToggle} t={t} testId="structure-catalog-tree" compact />
        </div>
      )}
    </div>
  )
}
