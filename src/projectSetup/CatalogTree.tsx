import { useState } from 'react'
import './CatalogTree.css'
import { CATALOG_TREE, catalogLabel, catalogState, type CatalogNode } from '../newProject/catalog/hlsk.ts'

interface CatalogTreeProps {
  // Ticked service lines
  selected: string[]
  // Ticks or unticks a node (and everything below it); left out, the tree is only shown
  onToggle?: (id: string) => void
  t: (key: string) => string
  // Prefix of the test ids
  testId: string
  // One line per node, cut with "..." (the whole text shows when the mouse rests on it)
  compact?: boolean
}

function Row({ node, depth, selected, onToggle, t, testId, compact }: CatalogTreeProps & { node: CatalogNode; depth: number }) {
  // The top node starts open, and so does every group with something ticked; the rest start folded
  const mark = catalogState(selected, node.id)
  const [open, setOpen] = useState(depth === 0 || mark !== 'none')
  const folds = node.children.length > 0

  return (
    <li className="cat-item" data-testid={`${testId}-node`}>
      <div className="cat-row" style={{ paddingLeft: depth * 18 }}>
        {folds ? (
          <button
            type="button"
            className="cat-fold"
            aria-expanded={open}
            aria-label={`${open ? t('catalog.collapse') : t('catalog.expand')} ${catalogLabel(node)}`}
            data-testid={`${testId}-fold-${node.id}`}
            onClick={() => setOpen(!open)}
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className="cat-fold" aria-hidden="true" />
        )}
        <span title={catalogLabel(node)} className={`cat-name${compact ? ' is-compact' : ''}${folds ? ' is-group' : ''}${depth === 0 ? ' is-root' : ''}`} onClick={folds ? () => setOpen(!open) : onToggle ? () => onToggle(node.id) : undefined}>
          {node.code && <span className="cat-code">{node.code}</span>}
          {node.name}
        </span>
        <button
          type="button"
          role="checkbox"
          aria-checked={mark === 'all' ? true : mark === 'some' ? 'mixed' : false}
          aria-label={`${catalogLabel(node)}`}
          className={`cat-box is-${mark}`}
          disabled={!onToggle}
          data-testid={`${testId}-box-${node.id}`}
          onClick={() => onToggle?.(node.id)}
        >
          {mark === 'some' ? '–' : '✓'}
        </button>
      </div>
      {open && folds && (
        <ul className="cat-list">
          {node.children.map(child => (
            <Row key={child.id} node={child} depth={depth + 1} selected={selected} onToggle={onToggle} t={t} testId={testId} compact={compact} />
          ))}
        </ul>
      )}
    </li>
  )
}

// The HLSK catalog as a folding tree. Each node ends in a square: a green tick when everything below it is chosen,
// a green dash when only part is, a grey tick when nothing is. Clicking the square chooses or clears the node.
export function CatalogTree(props: CatalogTreeProps) {
  return (
    <ul className="cat-list cat-tree" data-testid={props.testId}>
      <Row node={CATALOG_TREE} depth={0} {...props} />
    </ul>
  )
}
