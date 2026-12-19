// "Best basket": turns a wants list into three ready-to-buy baskets –
// fewest packages, balanced and cheapest – and lets the buyer add one to the cart.
import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { accepts, type PlanKey, type Solution, type Want } from '@/lib/optimizer'
import { COUNTRIES, flag, useMoney } from '@/lib/format'
import { useCart } from '@/lib/store'
import { Badge, Button, CardImage, ConditionBadge, Select, Skeleton, cx, toast } from './ui'
import { fetchOffers, solve, toWants, type OfferRowFull, type WantItem } from './wizard'

export interface Basket {
  wants: Want[]
  offers: OfferRowFull[]
  plans: Record<PlanKey, Solution> | null
  ms: number | null
  loading: boolean
  error: unknown
}

export function useBestBasket(items: WantItem[], country: string, fast = false): Basket {
  const idsKey = useMemo(() => items.map((i) => i.card_id ?? `o:${i.oracle_id}`).sort().join(','), [items])
  const offersQ = useQuery({
    queryKey: ['basket-offers', idsKey, country],
    queryFn: () => fetchOffers(items, country),
    enabled: items.length > 0,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })
  const wants = useMemo(() => toWants(items), [items])
  const wantsKey = useMemo(() => JSON.stringify(wants), [wants])
  const plansQ = useQuery({
    queryKey: ['basket-plans', wantsKey, country, offersQ.dataUpdatedAt, fast],
    queryFn: () => solve(wants, offersQ.data!, country, fast ? 'plans-fast' : 'plans'),
    enabled: Boolean(offersQ.data) && items.length > 0,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  })
  return {
    wants,
    offers: offersQ.data ?? [],
    plans: items.length ? plansQ.data?.result ?? null : null,
    ms: plansQ.data?.ms ?? null,
    loading: items.length > 0 && (offersQ.isLoading || plansQ.isLoading || plansQ.isFetching),
    error: offersQ.error ?? plansQ.error,
  }
}

/** Cheapest acceptable price and number of matching offers per want. */
export function availability(wants: Want[], offers: OfferRowFull[]) {
  return wants.map((w) => {
    const ok = offers.filter((o) => accepts(w, o))
    return { key: w.key, n: ok.reduce((a, o) => a + o.quantity, 0), sellers: new Set(ok.map((o) => o.seller_id)).size, low: ok.length ? Math.min(...ok.map((o) => o.price_cents)) : null }
  })
}

const PLAN_META: Record<PlanKey, { label: string; blurb: string }> = {
  fewest: { label: 'Fewest packages', blurb: 'As few sellers as possible' },
  balanced: { label: 'Balanced', blurb: 'An extra seller only if it saves €2.50+' },
  cheapest: { label: 'Cheapest', blurb: 'Lowest total, any number of sellers' },
}

export function BasketPanel({ basket, country, onCountry, className }: { basket: Basket; country: string; onCountry?: (c: string) => void; className?: string }) {
  const money = useMoney()
  const add = useCart((c) => c.add)
  const [pick, setPick] = useState<PlanKey>('fewest')
  const [open, setOpen] = useState<string | null>(null)
  const { plans, offers, wants } = basket
  const sol = plans?.[pick]
  const byListing = useMemo(() => new Map(offers.map((o) => [o.listing_id, o])), [offers])
  const wantName = useMemo(() => new Map(wants.map((w) => [w.key, w.name])), [wants])
  const units = (s: Solution) => s.picks.reduce((n, p) => n + p.quantity, 0)

  const addAll = () => {
    if (!sol) return
    for (const p of sol.picks) {
      const o = byListing.get(p.listing_id)
      if (!o) continue
      add({ listingId: o.listing_id, cardId: o.card_id, name: o.name, setCode: o.set_code, image: o.image, condition: o.condition, language: o.language, finish: o.finish, priceCents: o.price_cents, quantity: p.quantity, maxQuantity: o.quantity, sellerId: o.seller_id, sellerName: o.username, sellerCountry: o.country })
    }
    toast('Basket added to cart', <span>{units(sol)} cards in {sol.sellers.length} package{sol.sellers.length === 1 ? '' : 's'} · <Link to="/cart" className="underline">Go to cart</Link></span>, 'good')
  }

  const cheapest = plans?.cheapest
  return (
    <section className={cx('rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-soft)] overflow-hidden', className)} aria-label="Best basket">
      <div className="px-5 pt-5 pb-4 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-semibold tracking-tight">Best basket</h2>
          <p className="text-xs text-ink-3">Shipping to {COUNTRIES[country] ?? country} included{basket.ms != null ? ` · solved in ${basket.ms} ms` : ''}</p>
        </div>
        {onCountry && (
          <Select aria-label="Ship to" value={country} onChange={(e) => onCountry(e.target.value)} className="!h-8 !w-auto text-xs !rounded-full">
            {Object.entries(COUNTRIES).map(([code, name]) => <option key={code} value={code}>{flag(code)} {name}</option>)}
          </Select>
        )}
      </div>

      {!wants.length ? (
        <p className="px-5 pb-6 text-sm text-ink-3">Add cards to your wants and your basket is built here automatically.</p>
      ) : !plans ? (
        <div className="px-5 pb-5 space-y-3">
          <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
          <Skeleton className="h-12 rounded-full" />
          <p className="text-xs text-ink-3 text-center">Comparing every seller…</p>
        </div>
      ) : (
        <>
          <div role="radiogroup" aria-label="Basket plan" className={cx('px-5 grid grid-cols-3 gap-2 transition-opacity', basket.loading && 'opacity-60')}>
            {(['fewest', 'balanced', 'cheapest'] as PlanKey[]).map((k) => {
              const s = plans[k]
              const delta = cheapest ? s.total_cents - cheapest.total_cents : 0
              const active = pick === k
              return (
                <button key={k} type="button" role="radio" aria-checked={active} onClick={() => setPick(k)}
                  className={cx('relative text-left rounded-2xl border p-3 transition-[border-color,box-shadow,background-color]',
                    active ? 'border-accent bg-accent-soft/50 shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-accent)_18%,transparent)]' : 'border-line hover:border-line-strong')}>
                  {k === 'fewest' && <span className="absolute -top-2 left-3 rounded-full bg-accent-grad text-on-accent text-[10px] font-semibold px-2 py-0.5">Recommended</span>}
                  <span className="block text-[11px] font-medium text-ink-3 leading-tight">{PLAN_META[k].label}</span>
                  <span className="mt-1.5 flex items-baseline gap-1"><span className="text-2xl font-semibold tabular tracking-tight">{s.sellers.length}</span><span className="text-xs text-ink-3">pkg{s.sellers.length === 1 ? '' : 's'}</span></span>
                  <span className="block text-sm font-semibold tabular">{money(s.total_cents)}</span>
                  <span className={cx('block text-[11px] tabular', delta > 0 ? 'text-ink-3' : 'text-good')}>{delta > 0 ? `+${money(delta)}` : 'lowest'}</span>
                </button>
              )
            })}
          </div>

          {sol && (
            <div className="px-5 pt-4 pb-5">
              <p className="text-xs text-ink-3">{PLAN_META[pick].blurb}.{pick !== 'cheapest' && cheapest && cheapest.sellers.length > sol.sellers.length ? ` ${cheapest.sellers.length - sol.sellers.length} fewer package${cheapest.sellers.length - sol.sellers.length === 1 ? '' : 's'} than the cheapest plan.` : ''}</p>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div className="rounded-xl bg-sunken px-3 py-2"><dt className="text-[11px] text-ink-3">Cards</dt><dd className="font-semibold tabular">{money(sol.items_cents)}</dd></div>
                <div className="rounded-xl bg-sunken px-3 py-2"><dt className="text-[11px] text-ink-3">Shipping</dt><dd className="font-semibold tabular">{sol.shipping_cents ? money(sol.shipping_cents) : 'free'}</dd></div>
                <div className="rounded-xl bg-ink text-bg px-3 py-2"><dt className="text-[11px] opacity-70">Total</dt><dd className="font-semibold tabular">{money(sol.total_cents)}</dd></div>
              </dl>
              {sol.missing.length > 0 && (
                <div className="mt-3 rounded-xl bg-warn-soft text-warn px-3 py-2 text-xs">
                  <span className="font-semibold">Not available right now:</span> {sol.missing.map((m) => `${m.quantity}× ${wantName.get(m.want)}`).join(', ')}
                </div>
              )}
              <Button size="lg" className="mt-4 w-full" onClick={addAll} disabled={!sol.picks.length}>
                Add {units(sol)} card{units(sol) === 1 ? '' : 's'} to cart
              </Button>

              <ul className="mt-5 space-y-2" aria-label="Packages">
                {[...sol.sellers].sort((a, b) => b.items - a.items).map((s) => {
                  const picks = sol.picks.filter((p) => p.seller_id === s.seller_id)
                  const first = byListing.get(picks[0]?.listing_id)
                  const isOpen = open === s.seller_id
                  return (
                    <li key={s.seller_id} className="rounded-2xl border border-line">
                      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.seller_id)} className="w-full flex items-center gap-3 px-3.5 py-2.5 text-sm text-left">
                        <span className="size-8 rounded-full bg-sunken flex items-center justify-center text-base" aria-hidden>{flag(first?.country ?? '')}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium truncate">{first?.username}</span>
                          <span className="block text-xs text-ink-3">{s.items} card{s.items === 1 ? '' : 's'} · {s.shipping_cents ? `${money(s.shipping_cents)} shipping` : 'free shipping'}</span>
                        </span>
                        <span className="tabular font-medium">{money(s.value_cents + s.shipping_cents)}</span>
                        <svg viewBox="0 0 12 8" className={cx('w-3 text-ink-3 transition-transform', isOpen && 'rotate-180')} aria-hidden><path d="M1 1l5 5 5-5" stroke="currentColor" strokeWidth="1.6" fill="none" /></svg>
                      </button>
                      {isOpen && (
                        <ul className="border-t border-line divide-y divide-line anim-fade">
                          {picks.map((p) => {
                            const o = byListing.get(p.listing_id)!
                            return (
                              <li key={p.listing_id} className="flex items-center gap-2.5 px-3.5 py-2 text-sm">
                                <CardImage src={o.image} alt="" size="small" className="w-8 shrink-0" />
                                <Link to="/card/$id" params={{ id: o.card_id }} className="min-w-0 flex-1 truncate hover:text-accent">{p.quantity}× {o.name} <span className="text-ink-3 uppercase text-[11px]">{o.set_code}</span></Link>
                                <ConditionBadge c={o.condition} />
                                {o.finish !== 'nonfoil' && <Badge tone="accent">{o.finish}</Badge>}
                                <span className="tabular w-16 text-right">{money(o.price_cents)}</span>
                              </li>
                            )
                          })}
                          <li className="px-3.5 py-2 text-xs"><Link to="/u/$username" params={{ username: first?.username ?? '' }} className="text-accent hover:underline">Visit {first?.username}’s shop →</Link></li>
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  )
}
