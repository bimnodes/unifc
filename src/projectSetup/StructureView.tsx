import { useMemo } from 'react'
import { useLanguage } from '../hooks/useLanguage'
import { readCatalog, type CatalogGroup } from './ifcCatalog'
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

// A group of the HLSK catalog the project asked for (and the groups and services under it)
function CatalogNode({ group, level }: { group: CatalogGroup; level: number }) {
  return (
    <li>
      <div className="ps-node" style={{ paddingLeft: 10 + level * 14 }} data-testid="catalog-node">
        <span className="ps-node-dot ps-node-ifcspace" aria-hidden="true" />
        <span className="ps-node-name">{group.name}</span>
      </div>
      {group.children.length > 0 && (
        <ul className="ps-tree">
          {group.children.map(child => (
            <CatalogNode key={child.id} group={child} level={level + 1} />
          ))}
        </ul>
      )}
    </li>
  )
}

export function StructureView({ ifcBytes }: { ifcBytes: Uint8Array }) {
  const { t } = useLanguage()
  const roots = useMemo(() => readStructure(ifcBytes), [ifcBytes])
  const catalog = useMemo(() => readCatalog(ifcBytes), [ifcBytes])

  if (roots.length === 0 && catalog.length === 0) return <p className="ps-empty">{t('structure.empty')}</p>

  return (
    <>
      {roots.length > 0 && (
        <div className="ps-card">
          <ul className="ps-tree">
            {roots.map(root => (
              <Node key={root.id} node={root} level={0} />
            ))}
          </ul>
        </div>
      )}
      {catalog.length > 0 && (
        <div className="ps-card" data-testid="structure-catalog">
          <h3 className="ps-catalog-title">{t('structure.catalog')}</h3>
          <ul className="ps-tree">
            {catalog.map(group => (
              <CatalogNode key={group.id} group={group} level={0} />
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
