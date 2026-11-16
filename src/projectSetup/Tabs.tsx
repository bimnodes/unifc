// Two thin tabs on top of a section body (Structure, Views and plans)
export function Tabs<T extends string>({ tabs, active, onChange, testId }: { tabs: readonly { id: T; label: string }[]; active: T; onChange: (id: T) => void; testId: string }) {
  return (
    <div className="ps-tabs" role="tablist">
      {tabs.map(item => (
        <button
          key={item.id}
          role="tab"
          aria-selected={active === item.id}
          className={`ps-tab${active === item.id ? ' active' : ''}`}
          data-testid={`${testId}-${item.id}`}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
