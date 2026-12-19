import { useEffect, useState } from 'react'
import { Command } from 'cmdk'
import { useNavigate } from '@tanstack/react-router'
import { catalogue } from '@/lib/catalogue/client'
import { usePrefs } from '@/lib/store'
import { Dialog } from './ui'

const PAGES: [string, string, string?][] = [
  ['Home', '/'], ['Search cards', '/search'], ['Sets', '/sets'], ['Cart', '/cart', 'c'], ['Orders', '/orders', 'o'],
  ['Messages', '/messages', 'm'], ['Notifications', '/notifications', 'n'], ['Wallet', '/wallet', 'w'], ['Seller tools', '/seller', 's'],
  ['New listing', '/sell'], ['Collection', '/collection'], ['Wants lists', '/wants'], ['Shopping wizard', '/wizard'], ['Deck import', '/deck'],
  ['Offers', '/offers'], ['Buylists', '/buylists'], ['Settings', '/settings'], ['Developers & API', '/developers'], ['Help', '/help'], ['Admin', '/admin'],
]

export function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [help, setHelp] = useState(false)
  const [q, setQ] = useState('')
  const [cards, setCards] = useState<{ name: string; id: string }[]>([])
  const navigate = useNavigate()
  const prefs = usePrefs()

  useEffect(() => {
    let pendingG = false
    let gTimer: ReturnType<typeof setTimeout>
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
        return
      }
      if (typing) return
      if (e.key === '?') setHelp(true)
      if (e.key === 'g') {
        pendingG = true
        clearTimeout(gTimer)
        gTimer = setTimeout(() => (pendingG = false), 800)
        return
      }
      if (pendingG) {
        const hit = PAGES.find((p) => p[2] === e.key)
        if (hit) void navigate({ to: hit[1] })
        pendingG = false
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  useEffect(() => {
    if (!open || q.length < 2) return setCards([])
    let live = true
    void catalogue.suggest(q).then((r) => live && setCards(r)).catch(() => {})
    return () => {
      live = false
    }
  }, [q, open])

  const go = (to: string, params?: Record<string, string>) => {
    setOpen(false)
    setQ('')
    void navigate({ to, params } as never)
  }

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen} title="Command palette">
        <Command label="Command palette" shouldFilter={true} className="text-sm">
          <Command.Input value={q} onValueChange={setQ} autoFocus placeholder="Type a page, action or card name…" className="w-full h-11 rounded-xl border border-line-strong bg-surface px-3 focus:outline-none focus:border-accent" />
          <Command.List className="mt-3 max-h-80 overflow-y-auto">
            <Command.Empty className="p-3 text-ink-3">Nothing found.</Command.Empty>
            {cards.length > 0 && (
              <Command.Group heading="Cards" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-ink-3">
                {cards.map((c) => (
                  <Command.Item key={c.id} value={`card ${c.name}`} onSelect={() => go('/card/$id', { id: c.id })} className="rounded-lg px-3 py-2 cursor-pointer data-[selected=true]:bg-sunken">{c.name}</Command.Item>
                ))}
              </Command.Group>
            )}
            <Command.Group heading="Go to" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-ink-3">
              {PAGES.map(([label, to, key]) => (
                <Command.Item key={to} value={label} onSelect={() => go(to)} className="flex justify-between rounded-lg px-3 py-2 cursor-pointer data-[selected=true]:bg-sunken">
                  {label}{key && <kbd className="text-xs text-ink-3">g {key}</kbd>}
                </Command.Item>
              ))}
            </Command.Group>
            <Command.Group heading="Actions" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-ink-3">
              <Command.Item onSelect={() => { prefs.set({ theme: prefs.theme === 'dark' ? 'light' : 'dark' }); setOpen(false) }} className="rounded-lg px-3 py-2 cursor-pointer data-[selected=true]:bg-sunken">Toggle dark mode</Command.Item>
              <Command.Item onSelect={() => { prefs.set({ lang: prefs.lang === 'de' ? 'en' : 'de' }); setOpen(false) }} className="rounded-lg px-3 py-2 cursor-pointer data-[selected=true]:bg-sunken">Switch language (EN/DE)</Command.Item>
              <Command.Item onSelect={() => { setOpen(false); setHelp(true) }} className="rounded-lg px-3 py-2 cursor-pointer data-[selected=true]:bg-sunken">Keyboard shortcuts</Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </Dialog>
      <Dialog open={help} onOpenChange={setHelp} title="Keyboard shortcuts">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          {[['⌘K / Ctrl K', 'Command palette'], ['/', 'Focus search'], ['?', 'This help'], ...PAGES.filter((p) => p[2]).map((p) => [`g ${p[2]}`, `Go to ${p[0]}`])].map(([k, v]) => (
            <div key={k} className="contents"><dt><kbd className="px-1.5 py-0.5 rounded bg-sunken font-mono text-xs">{k}</kbd></dt><dd className="text-ink-2">{v}</dd></div>
          ))}
        </dl>
      </Dialog>
    </>
  )
}
