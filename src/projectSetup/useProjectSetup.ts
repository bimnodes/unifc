import { useCallback, useEffect, useRef, useState } from 'react'

export type SetupValues = Record<string, string>

const STORAGE_KEY = 'unifc.projectSetup'

// A new project starts blank: forget whatever the previous one stored
export function clearProjectSetup() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore: nothing to clear if storage is unavailable
  }
}

function load(): SetupValues {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    const result: SetupValues = {}

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === 'string') result[key] = value
      }
    }

    return result
  } catch {
    // localStorage unavailable or corrupt JSON: start empty
    return {}
  }
}

export function useProjectSetup() {
  const [values, setValues] = useState<SetupValues>(load)
  const [justSaved, setJustSaved] = useState(false)
  const dirty = useRef(false)
  const latest = useRef(values)

  useEffect(() => {
    latest.current = values
  }, [values])

  // Auto-save shortly after the last keystroke
  useEffect(() => {
    if (!dirty.current) return

    let hideTimer: ReturnType<typeof setTimeout> | undefined

    const timer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(values))
        setJustSaved(true)
        hideTimer = setTimeout(() => setJustSaved(false), 1800)
      } catch {
        // ignore: persistence is best-effort
      }
    }, 400)

    return () => {
      clearTimeout(timer)
      clearTimeout(hideTimer)
    }
  }, [values])

  // Leaving the editor within the debounce window must not drop the last edit
  useEffect(() => {
    return () => {
      if (!dirty.current) return

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(latest.current))
      } catch {
        // ignore: persistence is best-effort
      }
    }
  }, [])

  const setValue = useCallback((id: string, value: string) => {
    dirty.current = true
    setValues(prev => ({ ...prev, [id]: value }))
  }, [])

  return { values, setValue, justSaved }
}
