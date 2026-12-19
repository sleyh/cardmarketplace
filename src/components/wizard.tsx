import { rpc } from '@/lib/api'
import { catalogue } from '@/lib/catalogue/client'
import type { DeckLine } from '@/lib/decklist'
import type { Offer, PlanKey, Solution, Want } from '@/lib/optimizer'

export interface WantItem {
  id?: string
  preview_card_id?: string | null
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
    else items.push({ oracle_id: any.oracleId, preview_card_id: any.id, name: any.name, quantity: l.quantity, finish: l.foil ? 'foil' : null })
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
export function solve(wants: Want[], offers: Offer[], to: string, mode: 'plans' | 'plans-fast'): Promise<{ result: Record<PlanKey, Solution>; ms: number }>
export function solve(wants: Want[], offers: Offer[], to: string, mode: 'greedy' | 'exact'): Promise<{ result: Solution; ms: number }>
export function solve(wants: Want[], offers: Offer[], to: string, mode: string): Promise<{ result: unknown; ms: number }> {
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
