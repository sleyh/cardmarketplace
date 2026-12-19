import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { rpc } from '@/lib/api'
import { parseDeckList, type DeckLine } from '@/lib/decklist'
import { useMoney } from '@/lib/format'
import { useSession } from '@/lib/session'
import { useTitle } from '@/components/common'
import { Badge, Button, Card, Checkbox, Field, PageHeader, Textarea, toastError } from '@/components/ui'
import { resolveDeck, type WantItem } from '@/components/wizard'
import { catalogue } from '@/lib/catalogue/client'
import { WIZARD_HANDOFF } from './Wizard'

interface Row { line: DeckLine; item: WantItem | null; owned: number; eur: number | null }

const SAMPLE = `Deck
4 Lightning Bolt
4 Monastery Swiftspear
4 Lava Spike
4 Rift Bolt
4 Skewer the Critics
4 Light Up the Stage
20 Mountain

Sideboard
3 Smash to Smithereens
2 Pyroblast`

export default function DeckImport() {
  useTitle('Deck import')
  const money = useMoney()
  const navigate = useNavigate()
  const { user } = useSession()
  const [text, setText] = useState(SAMPLE)
  const [useCollection, setUseCollection] = useState(true)
  const [side, setSide] = useState(true)
  const [skipBasics, setSkipBasics] = useState(true)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busy, setBusy] = useState(false)

  const analyse = async () => {
    setBusy(true)
    try {
      const lines = parseDeckList(text).filter((l) => (side || l.board !== 'side') && !(skipBasics && /^(Plains|Island|Swamp|Mountain|Forest|Wastes)$/i.test(l.name)))
      const { items } = await resolveDeck(lines)
      const owned = new Map<string, number>()
      if (useCollection && user) {
        const c = await rpc<{ items: { card_id: string; quantity: number; name: string }[] }>('collection_summary')
        for (const i of c.items) owned.set(i.name.toLowerCase(), (owned.get(i.name.toLowerCase()) ?? 0) + i.quantity)
      }
      const byName = await catalogue.byName(lines.map((l) => l.name))
      setRows(lines.map((line) => {
        const hit = byName[line.name]
        const item = items.find((i) => i.name.toLowerCase() === (hit?.name ?? line.name).toLowerCase()) ?? null
        return { line, item, owned: owned.get((hit?.name ?? line.name).toLowerCase()) ?? 0, eur: hit?.eur ?? null }
      }))
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }

  const missing = rows?.filter((r) => r.item && r.line.quantity > r.owned) ?? []
  const estimate = missing.reduce((s, r) => s + (r.eur ?? 0) * (r.line.quantity - r.owned), 0)
  const buyMissing = () => {
    sessionStorage.setItem(WIZARD_HANDOFF, missing.map((r) => `${r.line.quantity - r.owned} ${r.item!.name}`).join('\n'))
    void navigate({ to: '/wizard' })
  }

  return (
    <>
      <PageHeader title="Deck import" subtitle="Paste a deck list, see what you already own, and buy the rest in one go." />
      <div className="grid lg:grid-cols-[380px_1fr] gap-8 items-start">
        <Card className="p-5 space-y-4">
          <Field label="Deck list" htmlFor="deck" hint="Arena, MTGO, Moxfield and plain “4 Card Name” formats work.">
            <Textarea id="deck" rows={14} className="font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="flex flex-col gap-2">
            <Checkbox label="Subtract cards in my collection" checked={useCollection} onChange={setUseCollection} />
            <Checkbox label="Include sideboard" checked={side} onChange={setSide} />
            <Checkbox label="Skip basic lands" checked={skipBasics} onChange={setSkipBasics} />
          </div>
          <Button className="w-full" onClick={analyse} loading={busy}>Check deck</Button>
        </Card>
        {rows && (
          <Card>
            <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-b border-line">
              <p className="font-medium">{rows.length} cards · {missing.length} to buy</p>
              <span className="text-sm text-ink-3">≈ {money(Math.round(estimate * 100))} at reference prices</span>
              <Button className="ml-auto" onClick={buyMissing} disabled={!missing.length}>Buy missing</Button>
            </div>
            <ul className="divide-y divide-line text-sm">
              {rows.map((r, i) => (
                <li key={i} className="flex items-center gap-3 px-5 py-2">
                  <span className="w-8 tabular text-ink-3">{r.line.quantity}×</span>
                  <span className="flex-1 truncate">{r.item?.name ?? r.line.name}</span>
                  {r.line.board === 'side' && <Badge>side</Badge>}
                  {!r.item ? <Badge tone="bad">not found</Badge> : r.owned >= r.line.quantity ? <Badge tone="good">owned</Badge> : r.owned > 0 ? <Badge tone="warn">own {r.owned}</Badge> : <Badge tone="accent">buy {r.line.quantity}</Badge>}
                  <span className="tabular w-20 text-right text-ink-3">{r.eur != null ? money(Math.round(r.eur * 100)) : '—'}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  )
}
