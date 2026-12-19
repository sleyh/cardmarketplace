import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { catalogue, initCatalogue } from '@/lib/catalogue/client'
import { cardImage } from '@/lib/catalogue/query'
import { useT } from '@/lib/i18n'
import { cx } from './ui'

export function SearchBox({ autoFocus, large }: { autoFocus?: boolean; large?: boolean }) {
  const t = useT()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [items, setItems] = useState<{ name: string; id: string }[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (q.trim().length < 2 || q.includes(':')) {
      setItems([])
      return
    }
    let live = true
    const h = setTimeout(() => void catalogue.suggest(q).then((r) => live && setItems(r)).catch(() => {}), 80)
    return () => {
      live = false
      clearTimeout(h)
    }
  }, [q])

  const go = (value: string) => {
    setOpen(false)
    inputRef.current?.blur()
    void navigate({ to: '/search', search: { q: value || undefined } })
  }

  return (
    <form role="search" className="relative" onSubmit={(e) => { e.preventDefault(); if (active >= 0 && items[active]) { setOpen(false); void navigate({ to: '/card/$id', params: { id: items[active].id } }) } else go(q.trim()) }}>
      <label htmlFor={`${listId}-input`} className="sr-only">{t('Search cards')}</label>
      <svg viewBox="0 0 24 24" className={cx('absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none', large ? 'size-5' : 'size-4')} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" strokeLinecap="round" /></svg>
      <input
        id={`${listId}-input`}
        ref={inputRef}
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(-1) }}
        onFocus={() => { void initCatalogue(); setOpen(true) }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)) }
          if (e.key === 'Escape') setOpen(false)
        }}
        placeholder={t('Search 110,000 printings…')}
        autoComplete="off"
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        className={cx('w-full rounded-full border text-ink placeholder:text-ink-3 focus:outline-none focus:border-accent focus:ring-4 focus:ring-accent/15 transition-colors',
          large ? 'h-14 pl-11 pr-5 text-base bg-surface border-transparent shadow-[0_10px_40px_-10px_rgb(0_0_0/.5)]' : 'h-10 pl-10 pr-4 text-sm bg-sunken border-transparent hover:border-line-strong focus:bg-surface')}
      />
      {open && items.length > 0 && (
        <ul id={listId} role="listbox" className="absolute z-40 mt-2 w-full rounded-2xl border border-line bg-surface p-1.5 shadow-[var(--shadow-lift)]">
          {items.map((it, i) => (
            <li key={it.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setOpen(false); setQ(''); void navigate({ to: '/card/$id', params: { id: it.id } }) }}
                className={cx('w-full flex items-center gap-3 rounded-xl px-2 py-1.5 text-left text-sm', i === active ? 'bg-sunken' : 'hover:bg-sunken')}>
                <img src={cardImage(it.id, 'small')} alt="" className="w-7 rounded-[3px]" loading="lazy" width={146} height={204} />
                <span className="truncate">{it.name}</span>
              </button>
            </li>
          ))}
          <li>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => go(q)} className="w-full text-left rounded-xl px-3 py-2 text-sm text-accent hover:bg-sunken">
              All results for “{q}” →
            </button>
          </li>
        </ul>
      )}
    </form>
  )
}
