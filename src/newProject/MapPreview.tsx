// The map of the first screen (instead of the building): it follows what the user types or pastes.
// The map is the public embed of Google Maps, so it needs a connection and Google sees the place asked for.

import { useEffect, useState } from 'react'
import { embedUrl, type MapTarget } from './address.ts'

// Typing changes the address on every key: the map moves once the user pauses
const PAUSE_MS = 700

export function MapPreview({ target, title }: { target: MapTarget; title: string }) {
  const [shown, setShown] = useState(target)

  useEffect(() => {
    if (target.query === shown.query && target.zoom === shown.zoom) return
    const timer = window.setTimeout(() => setShown(target), PAUSE_MS)
    return () => window.clearTimeout(timer)
  }, [target, shown])

  return (
    <div className="journey-preview-canvas journey-map" data-testid="journey-map" data-query={shown.query} data-zoom={shown.zoom}>
      <iframe title={title} src={embedUrl(shown)} loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen />
    </div>
  )
}
