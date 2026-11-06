import { useEffect, useRef, useState, type ReactNode } from 'react'
import './ProjectSetupPanel.css'

interface SidePanelProps {
  // Stroke path(s) of the 24x24 icon
  icon: string[]
  title: string
  openLabel: string
  closeLabel: string
  defaultOpen?: boolean
  children: ReactNode
}

// Collapsible properties-style panel next to the 3D viewer: Project setup, Structure and
// Documentation are each one of these, side by side in the dock
export function SidePanel({ icon, title, openLabel, closeLabel, defaultOpen = true, children }: SidePanelProps) {
  const [open, setOpen] = useState(defaultOpen)
  const firstRender = useRef(true)

  // The 3D viewer sizes itself on window resize: nudge it once the panel finishes animating
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }

    const timer = setTimeout(() => window.dispatchEvent(new Event('resize')), 260)
    return () => clearTimeout(timer)
  }, [open])

  return (
    <aside className={`ps-panel${open ? '' : ' collapsed'}`}>
      <div className="ps-head">
        <button
          className="ps-icon"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-label={open ? closeLabel : openLabel}
          title={open ? closeLabel : openLabel}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            {icon.map(d => (
              <path key={d} d={d} />
            ))}
          </svg>
        </button>
        <h2>{title}</h2>
        <button
          className="ps-toggle"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => setOpen(o => !o)}
          title={open ? closeLabel : openLabel}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d={open ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
          </svg>
        </button>
      </div>

      <div className="ps-body" hidden={!open}>
        {children}
      </div>
    </aside>
  )
}
