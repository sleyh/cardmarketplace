// "Best basket": turns a wants list into three ready-to-buy baskets –
// fewest packages, balanced and cheapest – and lets the buyer add one to the cart.
import { useMemo, useState } from 'react'
import { useT } from '@/lib/i18n'
import { Link } from '@tanstack/react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { accepts, sellerShipping, suggestCartPlan, type PlanKey, type Solution, type Want } from '@/lib/optimizer'
import { COUNTRIES, flag, useMoney } from '@/lib/format'
import { useCart, type CartLine } from '@/lib/store'
import { useApiQuery } from '@/lib/api'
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

// English keys; translated at render time with useT().
const PLAN_META: Record<PlanKey, { label: string; blurb: string }> = {
  fewest: { label: 'Fewest packages', blurb: 'As few sellers as possible' },
  balanced: { label: 'Balanced', blurb: 'An extra seller only if it saves €2.50+' },
  cheapest: { label: 'Cheapest', blurb: 'Lowest total, any number of sellers' },
}

export function BasketPanel({ basket, country, onCountry, className }: { basket: Basket; country: string; onCountry?: (c: string) => void; className?: string }) {
  const money = useMoney()
  const t = useT()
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
    addSolutionToCart(sol, byListing, add)
    toast(t('Basket added to cart'), <span>{t('{n} cards in {p} packages', { n: units(sol), p: sol.sellers.length })} · <Link to="/cart" className="underline">{t('Go to cart')}</Link></span>, 'good')
  }

  const cheapest = plans?.cheapest
  return (
    <section className={cx('rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-soft)] overflow-hidden', className)} aria-label="Best basket">
      <div className="px-5 pt-5 pb-4 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-semibold tracking-tight">{t('Best basket')}</h2>
          <p className="text-xs text-ink-3">{t('Shipping to {c} included', { c: COUNTRIES[country] ?? country })}{basket.ms != null ? ` · ${basket.ms} ms` : ''}</p>
        </div>
        {onCountry && (
          <Select aria-label={t('Ship to')} value={country} onChange={(e) => onCountry(e.target.value)} className="!h-8 !w-auto text-xs !rounded-full">
            {Object.entries(COUNTRIES).map(([code, name]) => <option key={code} value={code}>{flag(code)} {name}</option>)}
          </Select>
        )}
      </div>

      {!wants.length ? (
        <p className="px-5 pb-6 text-sm text-ink-3">{t('Add cards to your wants and your basket is built here automatically.')}</p>
      ) : !plans ? (
        <div className="px-5 pb-5 space-y-3">
          <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
          <Skeleton className="h-12 rounded-full" />
          <p className="text-xs text-ink-3 text-center">{t('Comparing every seller…')}</p>
        </div>
      ) : (
        <>
          <div role="radiogroup" aria-label={t('Basket plan')} className={cx('px-5 grid grid-cols-3 gap-2 transition-opacity', basket.loading && 'opacity-60')}>
            {(['fewest', 'balanced', 'cheapest'] as PlanKey[]).map((k) => {
              const s = plans[k]
              const delta = cheapest ? s.total_cents - cheapest.total_cents : 0
              const active = pick === k
              return (
                <button key={k} type="button" role="radio" aria-checked={active} onClick={() => setPick(k)}
                  className={cx('relative text-left rounded-2xl border p-3 transition-[border-color,box-shadow,background-color]',
                    active ? 'border-accent bg-accent-soft/50 shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-accent)_18%,transparent)]' : 'border-line hover:border-line-strong')}>
                  {k === 'fewest' && <span className="absolute -top-2 left-3 rounded-full bg-accent-grad text-on-accent text-[10px] font-semibold px-2 py-0.5">{t('Recommended')}</span>}
                  <span className="block text-[11px] font-medium text-ink-3 leading-tight">{t(PLAN_META[k].label)}</span>
                  <span className="mt-1.5 flex items-baseline gap-1"><span className="text-2xl font-semibold tabular tracking-tight">{s.sellers.length}</span><span className="text-xs text-ink-3">{t(s.sellers.length === 1 ? 'pkg' : 'pkgs')}</span></span>
                  <span className="block text-sm font-semibold tabular">{money(s.total_cents)}</span>
                  <span className={cx('block text-[11px] tabular', delta > 0 ? 'text-ink-3' : 'text-good')}>{delta > 0 ? `+${money(delta)}` : t('lowest')}</span>
                </button>
              )
            })}
          </div>

          {sol && (
            <div className="px-5 pt-4 pb-5">
              <p className="text-xs text-ink-3">{t(PLAN_META[pick].blurb)}.{pick !== 'cheapest' && cheapest && cheapest.sellers.length > sol.sellers.length ? ' ' + t('{n} fewer packages than the cheapest plan.', { n: cheapest.sellers.length - sol.sellers.length }) : ''}</p>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div className="rounded-xl bg-sunken px-3 py-2"><dt className="text-[11px] text-ink-3">{t('Cards')}</dt><dd className="font-semibold tabular">{money(sol.items_cents)}</dd></div>
                <div className="rounded-xl bg-sunken px-3 py-2"><dt className="text-[11px] text-ink-3">{t('Shipping')}</dt><dd className="font-semibold tabular">{sol.shipping_cents ? money(sol.shipping_cents) : t('free')}</dd></div>
                <div className="rounded-xl bg-ink text-bg px-3 py-2"><dt className="text-[11px] opacity-70">{t('Total')}</dt><dd className="font-semibold tabular">{money(sol.total_cents)}</dd></div>
              </dl>
              {sol.missing.length > 0 && (
                <div className="mt-3 rounded-xl bg-warn-soft text-warn px-3 py-2 text-xs">
                  <span className="font-semibold">{t('Not available right now:')}</span> {sol.missing.map((m) => `${m.quantity}× ${wantName.get(m.want)}`).join(', ')}
                </div>
              )}
              <Button size="lg" className="mt-4 w-full" onClick={addAll} disabled={!sol.picks.length}>
                {t(units(sol) === 1 ? 'Add 1 card to cart' : 'Add {n} cards to cart', { n: units(sol) })}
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

type AddFn = ReturnType<typeof useCart.getState>['add']
export function offerToLine(o: OfferRowFull, quantity: number): Parameters<AddFn>[0] {
  return { listingId: o.listing_id, cardId: o.card_id, name: o.name, setCode: o.set_code, image: o.image, condition: o.condition, language: o.language, finish: o.finish, priceCents: o.price_cents, quantity, maxQuantity: o.quantity, sellerId: o.seller_id, sellerName: o.username, sellerCountry: o.country }
}
export function addSolutionToCart(sol: Solution, byListing: Map<string, OfferRowFull>, add: AddFn) {
  for (const p of sol.picks) {
    const o = byListing.get(p.listing_id)
    if (o) add(offerToLine(o, p.quantity))
  }
}

/** The cart as a wants list: the same printing, at least the same condition, same finish and language. */
export function cartToItems(lines: CartLine[]): WantItem[] {
  return lines.map((l) => ({ card_id: l.cardId, name: l.name, quantity: l.quantity, min_condition: l.condition, finish: l.finish, language: l.language }))
}

/** Suggests re-buying the same cart from fewer sellers or for less. */
export function CartOptimizer({ lines, country, currentTotal, currentPackages }: { lines: CartLine[]; country: string; currentTotal: number; currentPackages: number }) {
  const money = useMoney()
  const t = useT()
  const cart = useCart()
  const eligible = lines.length > 1 && !lines.some((l) => l.offerId)
  const items = useMemo(() => (eligible ? cartToItems(lines) : []), [eligible, lines])
  const basket = useBestBasket(items, country)
  if (!eligible || !basket.plans || basket.loading) return null
  // price the current cart with the same rules as the plans (incl. free-shipping thresholds)
  const free = new Map(basket.offers.map((o) => [o.seller_id, o.free_shipping_from ?? null]))
  if (lines.some((l) => !free.has(l.sellerId))) return null
  const per = new Map<string, { country: string; n: number; v: number }>()
  for (const l of lines) {
    const g = per.get(l.sellerId) ?? { country: l.sellerCountry, n: 0, v: 0 }
    g.n += l.quantity
    g.v += l.quantity * l.priceCents
    per.set(l.sellerId, g)
  }
  currentTotal = [...per].reduce((a, [sid, g]) => a + g.v + sellerShipping(g.country, country, g.n, g.v, free.get(sid)), 0)
  const best = suggestCartPlan(basket.plans, currentTotal, currentPackages)
  if (!best) return null
  const saving = currentTotal - best.sol.total_cents
  const byListing = new Map(basket.offers.map((o) => [o.listing_id, o]))
  return (
    <div className="rounded-[var(--radius-card)] hero-night text-white p-5 flex flex-wrap items-center gap-4 anim-fade" role="status">
      <span className="size-10 rounded-full bg-accent-grad flex items-center justify-center text-lg shrink-0" aria-hidden>✦</span>
      <div className="flex-1 min-w-48">
        <p className="font-semibold">Same cards, {best.label}{saving > 0 ? ` · save ${money(saving)}` : saving < 0 ? ` · ${money(-saving)} more` : ''}</p>
        <p className="text-sm text-white/70">{best.sol.sellers.length} package{best.sol.sellers.length === 1 ? '' : 's'} for {money(best.sol.total_cents)} instead of {currentPackages} for {money(currentTotal)}. Same printings, same or better condition.</p>
      </div>
      <Button className="!bg-white !bg-none !text-ink !shadow-none" onClick={() => {
        cart.clear()
        addSolutionToCart(best.sol, byListing, cart.add)
        toast(t('Cart optimised'), `${best.sol.sellers.length} package${best.sol.sellers.length === 1 ? '' : 's'} · ${money(best.sol.total_cents)} incl. shipping`, 'good')
      }}>{t('Optimise my cart')}</Button>
    </div>
  )
}

interface MyLists { wants: { id: string; name: string; items: WantItem[] }[] }

/** All my wants with their current offers (for "complete this package" suggestions). */
export function useMyWantsOffers(country: string) {
  const lists = useApiQuery<MyLists>(['my_lists'], 'my_lists', undefined, { auth: true })
  const items = useMemo(() => (lists.data?.wants ?? []).flatMap((w) => w.items), [lists.data])
  const idsKey = useMemo(() => items.map((i) => i.card_id ?? `o:${i.oracle_id}`).sort().join(','), [items])
  const offers = useQuery({ queryKey: ['basket-offers', idsKey, country], queryFn: () => fetchOffers(items, country), enabled: items.length > 0, staleTime: 60_000 })
  const wants = useMemo(() => toWants(items), [items])
  return { wants, offers: offers.data ?? [] }
}

/** Wants available from one seller: cheapest acceptable offer per want, minus what is already in the cart. */
export function WantsAtSeller({ sellerId, country, variant = 'cart' }: { sellerId: string; country: string; variant?: 'cart' | 'profile' }) {
  const money = useMoney()
  const t = useT()
  const cart = useCart()
  const { wants, offers } = useMyWantsOffers(country)
  const inCart = new Set(cart.lines.map((l) => l.cardId))
  const mine = offers.filter((o) => o.seller_id === sellerId)
  const hits = wants.flatMap((w) => {
    const ok = mine.filter((o) => accepts(w, o) && !inCart.has(o.card_id)).sort((a, b) => a.price_cents - b.price_cents)
    return ok.length ? [{ want: w, offer: ok[0], qty: Math.min(w.quantity, ok[0].quantity) }] : []
  })
  const seen = new Set<string>()
  const unique = hits.filter((h) => (seen.has(h.offer.listing_id) ? false : (seen.add(h.offer.listing_id), true)))
  if (!unique.length) return null
  const sum = unique.reduce((a, h) => a + h.offer.price_cents * h.qty, 0)
  const addAll = () => {
    for (const h of unique) cart.add(offerToLine(h.offer, h.qty))
    toast(`${unique.length} wanted card${unique.length === 1 ? '' : 's'} added`, variant === 'cart' ? 'They ship in the same package.' : undefined, 'good')
  }
  return (
    <div className={cx(variant === 'cart' ? 'border-t border-line bg-accent-soft/40 px-5 py-3' : 'rounded-[var(--radius-card)] border border-accent/30 bg-accent-soft/40 p-5')}>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm flex-1 min-w-48">
          <span className="font-semibold text-accent-strong">♥ {t('{n} of your wants', { n: unique.length })}</span>{' '}
          {variant === 'cart' ? t('are available from this seller – add them to the same package, no extra shipping fee.') : t('are available in this shop.')}
        </p>
        <Button size="sm" onClick={addAll}>{t('Add all')} · {money(sum)}</Button>
      </div>
      <ul className="mt-2 flex gap-2 overflow-x-auto no-scrollbar">
        {unique.slice(0, 12).map((h) => (
          <li key={h.offer.listing_id} className="shrink-0 w-[68px]" title={`${h.qty}× ${h.offer.name} · ${h.offer.condition} · ${money(h.offer.price_cents)}`}>
            <CardImage src={h.offer.image} alt={h.offer.name} size="small" />
            <p className="mt-1 text-[11px] tabular text-center">{money(h.offer.price_cents)}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}
