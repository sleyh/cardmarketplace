import { Link } from '@tanstack/react-router'
import { rpc } from '@/lib/api'
import { catalogue } from '@/lib/catalogue/client'
import type { DeckLine } from '@/lib/decklist'
import { useMoney, flag } from '@/lib/format'
import type { Offer, Solution, Want } from '@/lib/optimizer'
import { useCart } from '@/lib/store'
import { Badge, Button, Card, CardImage, ConditionBadge, toast } from '@/components/ui'

export interface WantItem {
  card_id?: string | null
  oracle_id?: string | null
  name: string
  quantity: number
  min_condition?: string
  finish?: string | null
  language?: string | null
  max_price_cents?: number | null
}

/** Resolves deck lines to catalogue cards. Lines with set+number pin a printing; others match any printing. */
export async function resolveDeck(lines: DeckLine[]): Promise<{ items: WantItem[]; unknown: string[] }> {
  const pinned = lines.filter((l) => l.set && l.cn)
  const pinnedHits = pinned.length ? await catalogue.bySetNumber(pinned.map((l) => ({ set: l.set!, cn: l.cn! }))) : []
  const byName = await catalogue.byName([...new Set(lines.map((l) => l.name))])
  const items: WantItem[] = []
  const unknown: string[] = []
  for (const l of lines) {
    const pi = pinned.indexOf(l)
    const hit = pi >= 0 ? pinnedHits[pi] : null
    if (hit) {
      items.push({ card_id: hit.id, oracle_id: hit.oracleId, name: hit.name, quantity: l.quantity, finish: l.foil ? 'foil' : null })
      continue
    }
    const any = byName[l.name]
    if (!any) {
      unknown.push(l.name)
      continue
    }
    const existing = items.find((i) => !i.card_id && i.oracle_id === any.oracleId && (i.finish ?? null) === (l.foil ? 'foil' : null))
    if (existing) existing.quantity += l.quantity
    else items.push({ oracle_id: any.oracleId, name: any.name, quantity: l.quantity, finish: l.foil ? 'foil' : null })
  }
  return { items, unknown }
}

export interface OfferRowFull extends Offer {
  name: string
  set_code: string
  image: string | null
  username: string
}

export async function fetchOffers(items: WantItem[], country: string | null) {
  const cardIds = items.flatMap((i) => (i.card_id ? [i.card_id] : []))
  const oracleIds = items.flatMap((i) => (!i.card_id && i.oracle_id ? [i.oracle_id] : []))
  return rpc<OfferRowFull[]>('offers_for_cards', { p_card_ids: cardIds, p_oracle_ids: oracleIds, p_country: country })
}

let worker: Worker | null = null
let seq = 0
export function solve(wants: Want[], offers: Offer[], to: string, mode: 'greedy' | 'exact'): Promise<{ result: Solution; ms: number }> {
  worker ??= new Worker(new URL('../lib/optimizer.worker.ts', import.meta.url), { type: 'module' })
  const id = ++seq
  return new Promise((resolve, reject) => {
    const w = worker!
    const onMsg = (ev: MessageEvent) => {
      if (ev.data.id !== id) return
      w.removeEventListener('message', onMsg)
      if (ev.data.ok) resolve({ result: ev.data.result, ms: ev.data.ms })
      else reject(new Error(ev.data.error))
    }
    w.addEventListener('message', onMsg)
    w.postMessage({ id, wants, offers, to, mode })
  })
}

export const toWants = (items: WantItem[]): Want[] =>
  items.map((i, n) => ({ key: `${n}:${i.card_id ?? i.oracle_id}`, name: i.name, quantity: i.quantity, card_id: i.card_id, oracle_id: i.oracle_id, min_condition: (i.min_condition ?? 'PL') as Want['min_condition'], finish: i.finish, language: i.language, max_price_cents: i.max_price_cents }))

export function SolutionView({ solution, offers, wants, ms }: { solution: Solution; offers: OfferRowFull[]; wants: Want[]; ms?: number }) {
  const money = useMoney()
  const add = useCart((c) => c.add)
  const byListing = new Map(offers.map((o) => [o.listing_id, o]))
  const addAll = () => {
    for (const p of solution.picks) {
      const o = byListing.get(p.listing_id)
      if (!o) continue
      add({ listingId: o.listing_id, cardId: o.card_id, name: o.name, setCode: o.set_code, image: o.image, condition: o.condition, language: o.language, finish: o.finish, priceCents: o.price_cents, quantity: p.quantity, maxQuantity: o.quantity, sellerId: o.seller_id, sellerName: o.username, sellerCountry: o.country })
    }
    toast('Added to cart', `${solution.picks.reduce((n, p) => n + p.quantity, 0)} cards from ${solution.sellers.length} sellers`, 'good')
  }
  const wantName = new Map(wants.map((w) => [w.key, w.name]))
  return (
    <div className="space-y-4">
      <Card className="p-5 flex flex-wrap items-center gap-x-8 gap-y-3">
        <div><p className="text-xs text-ink-3">Cards</p><p className="text-lg font-semibold tabular">{money(solution.items_cents)}</p></div>
        <div><p className="text-xs text-ink-3">Shipping ({solution.sellers.length} sellers)</p><p className="text-lg font-semibold tabular">{money(solution.shipping_cents)}</p></div>
        <div><p className="text-xs text-ink-3">Total</p><p className="text-2xl font-semibold tabular text-accent-strong">{money(solution.total_cents)}</p></div>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-xs text-ink-3">{solution.solver}{solution.nodes ? ` · ${solution.nodes.toLocaleString()} nodes` : ''}{ms != null ? ` · ${ms} ms` : ''}</span>
          <Button onClick={addAll} disabled={!solution.picks.length}>Add all to cart</Button>
        </div>
      </Card>
      {solution.missing.length > 0 && (
        <Card className="p-4 border-warn/40 bg-warn-soft text-sm">
          <p className="font-medium">Not available with these filters</p>
          <ul className="mt-1 text-ink-2">{solution.missing.map((m) => <li key={m.want}>{m.quantity}× {wantName.get(m.want)}</li>)}</ul>
        </Card>
      )}
      {solution.sellers.sort((a, b) => b.value_cents - a.value_cents).map((s) => {
        const picks = solution.picks.filter((p) => p.seller_id === s.seller_id)
        const first = byListing.get(picks[0]?.listing_id)
        return (
          <Card key={s.seller_id}>
            <div className="flex items-center gap-3 px-5 py-3 border-b border-line text-sm">
              <span>{flag(first?.country ?? '')}</span>
              <Link to="/u/$username" params={{ username: first?.username ?? '' }} className="font-medium hover:text-accent">{first?.username}</Link>
              <span className="text-ink-3">{s.items} cards</span>
              <span className="ml-auto tabular">{money(s.value_cents)} + {s.shipping_cents ? money(s.shipping_cents) : 'free'} shipping</span>
            </div>
            <ul className="divide-y divide-line">
              {picks.map((p) => {
                const o = byListing.get(p.listing_id)!
                return (
                  <li key={p.listing_id} className="flex items-center gap-3 px-5 py-2 text-sm">
                    <CardImage src={o.image} alt="" size="small" className="w-9 shrink-0" />
                    <Link to="/card/$id" params={{ id: o.card_id }} className="min-w-0 flex-1 truncate hover:text-accent">{p.quantity}× {o.name} <span className="text-ink-3 uppercase text-xs">{o.set_code}</span></Link>
                    <ConditionBadge c={o.condition} />
                    {o.finish !== 'nonfoil' && <Badge tone="accent">{o.finish}</Badge>}
                    <span className="tabular w-20 text-right">{money(o.price_cents)}</span>
                  </li>
                )
              })}
            </ul>
          </Card>
        )
      })}
    </div>
  )
}
