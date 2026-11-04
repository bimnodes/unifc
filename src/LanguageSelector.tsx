import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { LANGUAGES, useLanguage, type Language } from './hooks/useLanguage'
import './LanguageSelector.css'

const LANGUAGE_NAMES: Record<Language, string> = {
  de: 'Deutsch',
  en: 'English',
  es: 'Español'
}

// SVG flags: emoji flags are not rendered on Windows (they show as "DE", "ES"...)
const CLIP_ID = 'unifc-union-jack-clip'

function Flag({ language }: { language: Language }) {
  return (
    <svg
      className="language-flag"
      viewBox="0 0 24 16"
      width="24"
      height="16"
      aria-hidden="true"
      focusable="false"
    >
      {language === 'de' && (
        <>
          <rect width="24" height="16" fill="#000" />
          <rect y="5.33" width="24" height="5.34" fill="#dd0000" />
          <rect y="10.67" width="24" height="5.33" fill="#ffce00" />
        </>
      )}
      {language === 'es' && (
        <>
          <rect width="24" height="16" fill="#aa151b" />
          <rect y="4" width="24" height="8" fill="#f1bf00" />
        </>
      )}
      {language === 'en' && (
        <svg viewBox="0 0 60 30" width="24" height="16" preserveAspectRatio="xMidYMid slice">
          <clipPath id={CLIP_ID}>
            <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
          </clipPath>
          <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
          <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
          <path
            d="M0,0 L60,30 M60,0 L0,30"
            clipPath={`url(#${CLIP_ID})`}
            stroke="#c8102e"
            strokeWidth="4"
          />
          <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
          <path d="M30,0 v30 M0,15 h60" stroke="#c8102e" strokeWidth="6" />
        </svg>
      )}
    </svg>
  )
}

export function LanguageSelector() {
  const { language, setLanguage, t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const labelId = useId()
  const buttonId = useId()
  const listId = useId()

  useEffect(() => {
    if (!open) return

    listRef.current?.focus()

    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }

    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const openList = () => {
    setActiveIndex(LANGUAGES.indexOf(language))
    setOpen(true)
  }

  const close = () => {
    setOpen(false)
    buttonRef.current?.focus()
  }

  const select = (lang: Language) => {
    setLanguage(lang)
    close()
  }

  const onButtonKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      openList()
    }
  }

  const onListKeyDown = (e: KeyboardEvent) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActiveIndex(i => (i + 1) % LANGUAGES.length)
        break
      case 'ArrowUp':
        e.preventDefault()
        setActiveIndex(i => (i - 1 + LANGUAGES.length) % LANGUAGES.length)
        break
      case 'Home':
        e.preventDefault()
        setActiveIndex(0)
        break
      case 'End':
        e.preventDefault()
        setActiveIndex(LANGUAGES.length - 1)
        break
      case 'Enter':
        e.preventDefault()
        select(LANGUAGES[activeIndex])
        break
      case ' ':
        e.preventDefault() // selected on keyup, see onListKeyUp
        break
      case 'Escape':
        e.preventDefault()
        close()
        break
      case 'Tab':
        close() // refocus the button; the default Tab action then moves on from it
        break
    }
  }

  const onListKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ') {
      e.preventDefault()
      select(LANGUAGES[activeIndex])
    }
  }

  return (
    <div className="language-selector" ref={rootRef}>
      <span id={labelId} className="language-label">
        {t('language')}:
      </span>

      <div className="language-dropdown">
        <button
          ref={buttonRef}
          id={buttonId}
          type="button"
          className="language-select"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-labelledby={`${labelId} ${buttonId}`}
          onClick={() => (open ? close() : openList())}
          onKeyDown={onButtonKeyDown}
        >
          <Flag language={language} />
          <span>{LANGUAGE_NAMES[language]}</span>
          <svg className="language-chevron" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>

        {open && (
          <ul
            id={listId}
            ref={listRef}
            className="language-options"
            role="listbox"
            tabIndex={-1}
            aria-labelledby={labelId}
            aria-activedescendant={`${listId}-${LANGUAGES[activeIndex]}`}
            onKeyDown={onListKeyDown}
            onKeyUp={onListKeyUp}
          >
            {LANGUAGES.map((lang, index) => (
              <li
                key={lang}
                id={`${listId}-${lang}`}
                role="option"
                aria-selected={lang === language}
                className={`language-option${index === activeIndex ? ' active' : ''}`}
                onPointerEnter={() => setActiveIndex(index)}
                onClick={() => select(lang)}
              >
                <Flag language={lang} />
                <span>{LANGUAGE_NAMES[lang]}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
