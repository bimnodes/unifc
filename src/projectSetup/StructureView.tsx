import { useMemo } from 'react'
import { useLanguage } from '../hooks/useLanguage'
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

export function StructureView({ ifcBytes }: { ifcBytes: Uint8Array }) {
  const { t } = useLanguage()
  const roots = useMemo(() => readStructure(ifcBytes), [ifcBytes])

  if (roots.length === 0) return <p className="ps-empty">{t('structure.empty')}</p>

  return (
    <div className="ps-card">
      <ul className="ps-tree">
        {roots.map(root => (
          <Node key={root.id} node={root} level={0} />
        ))}
      </ul>
    </div>
  )
}
