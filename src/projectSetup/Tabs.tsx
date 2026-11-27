import type { ReactNode } from 'react'

// Two thin tabs on top of a section body (Structure, Views and plans). `between` sits between the first tab and the second one.
export function Tabs<T extends string>({ tabs, active, onChange, testId, between }: { tabs: readonly { id: T; label: string }[]; active: T; onChange: (id: T) => void; testId: string; between?: ReactNode }) {
  return (
    <div className="ps-tabs" role="tablist">
      {tabs.map((item, index) => [
        index === 1 && between ? <span key="between" className="ps-tabs-between">{between}</span> : null,
        <button
          key={item.id}
          role="tab"
          aria-selected={active === item.id}
          className={`ps-tab${active === item.id ? ' active' : ''}`}
          data-testid={`${testId}-${item.id}`}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>,
      ])}
    </div>
  )
}
