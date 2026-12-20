import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { rpc, useMe } from '@/lib/api'
import { useSession } from '@/lib/session'
import { groupBySeller, useCart } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { COUNTRIES, useMoney } from '@/lib/format'
import { useTitle } from '@/components/common'
import { CartOptimizer, WantsAtSeller } from '@/components/basket'
import { Badge, Button, Card, CardImage, Checkbox, ConditionBadge, Empty, Field, Flag, Input, PageHeader, Select, Stepper, toast, toastError } from '@/components/ui'

interface Quote { zone: string; method: string; price_cents: number; tracked: boolean }

export default function Cart() {
  const t = useT()
  useTitle(t('Cart'))
  const money = useMoney()
  const cart = useCart()
  const { user } = useSession()
  const me = useMe()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const groups = useMemo(() => groupBySeller(cart.lines), [cart.lines])
  const [addr, setAddr] = useState({ name: '', street: '', zip: '', city: '', country: 'DE' })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (me.data) setAddr((a) => ({ ...a, name: a.name || me.data!.display_name, country: me.data!.country }))
  }, [me.data])

  const quotes = useQueries({
    queries: groups.map((g) => ({
      queryKey: ['quote', g.sellerCountry, addr.country, g.count, g.itemsCents, cart.tracked.includes(g.sellerId)],
      queryFn: () => rpc<Quote>('shipping_quote', { p_from: g.sellerCountry, p_to: addr.country, p_items: g.count, p_value_cents: g.itemsCents, p_tracked: cart.tracked.includes(g.sellerId) }),
      staleTime: Infinity,
    })),
  })
  const sellerIds = groups.map((g) => g.sellerId).sort()
  const freeInfo = useQuery({
    queryKey: ['seller_shipping_info', sellerIds],
    queryFn: () => rpc<{ id: string; free_shipping_from: number | null }[]>('seller_shipping_info', { p_ids: sellerIds }),
    enabled: sellerIds.length > 0, staleTime: 5 * 60_000,
  })
  const freeFrom = (id: string) => freeInfo.data?.find((x) => x.id === id)?.free_shipping_from ?? null
  // Same rule as checkout: shipping is free once the seller's threshold is reached.
  const shipFor = (i: number) => {
    const g = groups[i], f = freeFrom(g.sellerId)
    return f != null && g.itemsCents >= f ? 0 : (quotes[i]?.data?.price_cents ?? 0)
  }
  const shipping = groups.reduce((s, _g, i) => s + shipFor(i), 0)
  const items = groups.reduce((s, g) => s + g.itemsCents, 0)
  const total = items + shipping
  const balance = me.data?.balance ?? 0
  const short = Math.max(0, total - balance)

  const checkout = async () => {
    if (!user) return void navigate({ to: '/auth/sign-in', search: { next: '/cart' } as never })
    if (!addr.name || !addr.street || !addr.city || !addr.zip) return toast(t('Please complete your shipping address'), undefined, 'bad')
    setBusy(true)
    try {
      if (short > 0) await rpc('wallet_topup', { p_amount_cents: Math.ceil(short / 100) * 100 })
      const res = await rpc<{ order_id: string; code: string; seller: string; total_cents: number }[]>('checkout', {
        p_items: cart.lines.map((l) => ({ listing_id: l.listingId, quantity: l.quantity, offer_id: l.offerId ?? null })),
        p_ship_to: addr,
        p_tracked: cart.tracked,
      })
      cart.clear()
      void qc.invalidateQueries()
      toast(`Order${res.length > 1 ? 's' : ''} placed`, `${res.length} order${res.length > 1 ? 's' : ''} · paid into escrow (simulated)`, 'good')
      void navigate(res.length === 1 ? { to: '/orders/$id', params: { id: res[0].order_id } } : { to: '/orders' })
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }

  if (!cart.lines.length) {
    return (
      <div>
        <PageHeader title={t('Cart')} />
        <Empty title={t('Your cart is empty.')} icon="🛒">
          Find cards with the <Link to="/search" className="underline">search</Link> or let the <Link to="/wizard" className="underline">shopping wizard</Link> build a cart from a list.
        </Empty>
      </div>
    )
  }

  return (
    <div>
      <PageHeader title={t('Cart')} subtitle={`${cart.lines.length} offers from ${groups.length} seller${groups.length > 1 ? 's' : ''} · one shipment per seller`} />
      <div className="grid lg:grid-cols-[1fr_360px] gap-8 items-start">
        <div className="space-y-6">
          {quotes.every((q) => q.data) && <CartOptimizer lines={cart.lines} country={addr.country} currentTotal={total} currentPackages={groups.length} />}
          {groups.map((g, i) => {
            const q = quotes[i]?.data
            const ff = freeFrom(g.sellerId)
            const free = ff != null && g.itemsCents >= ff
            const missing = ff != null && !free ? ff - g.itemsCents : 0
            return (
              <Card key={g.sellerId} className="overflow-hidden">
                <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-b border-line bg-sunken/50">
                  <Flag country={g.sellerCountry} />
                  <Link to="/u/$username" params={{ username: g.sellerName }} className="font-medium hover:text-accent">{g.sellerName}</Link>
                  <span className="text-sm text-ink-3">{g.count} card{g.count > 1 ? 's' : ''}</span>
                  <span className="ml-auto text-sm text-ink-3">{q ? (free ? <><span className="line-through">{money(q.price_cents)}</span> <b className="text-good">{t('Free shipping')}</b></> : `${q.method} · ${money(q.price_cents)}`) : '…'}</span>
                </div>
                <ul className="divide-y divide-line">
                  {g.lines.map((l) => (
                    <li key={l.listingId} className="flex items-center gap-4 px-5 py-3">
                      <Link to="/card/$id" params={{ id: l.cardId }} className="w-12 shrink-0"><CardImage src={l.image} alt={l.name} size="small" /></Link>
                      <div className="min-w-0 flex-1">
                        <Link to="/card/$id" params={{ id: l.cardId }} className="font-medium text-sm hover:text-accent">{l.name}</Link>
                        <div className="mt-1 flex items-center gap-1.5 text-xs">
                          <ConditionBadge c={l.condition} /><Badge>{l.language.toUpperCase()}</Badge>{l.finish !== 'nonfoil' && <Badge tone="accent">{l.finish}</Badge>}
                          <span className="text-ink-3">{l.setCode.toUpperCase()}</span>{l.offerId && <Badge tone="good">offer price</Badge>}
                        </div>
                      </div>
                      {l.offerId ? <span className="text-sm tabular w-24 text-center">{l.quantity}×</span> : <Stepper size="sm" value={l.quantity} min={1} max={l.maxQuantity} onChange={(v) => cart.setQty(l.listingId, v)} label={`quantity of ${l.name}`} />}
                      <div className="w-20 text-right tabular font-medium">{money(l.priceCents * l.quantity)}</div>
                      <button className="text-ink-3 hover:text-bad text-sm" onClick={() => cart.remove(l.listingId)} aria-label={`Remove ${l.name}`}>✕</button>
                    </li>
                  ))}
                </ul>
                {missing > 0 && q && missing <= Math.max(1500, q.price_cents * 4) && (
                  <div className="px-5 py-2.5 border-t border-line bg-good/5 text-sm flex flex-wrap items-center gap-2">
                    <span aria-hidden>🚚</span>
                    <span>Add <b className="tabular">{money(missing)}</b> more from {g.sellerName} for <b>free shipping</b> (saves {money(q.price_cents)}).</span>
                    <div className="ml-auto h-1.5 w-32 rounded-full bg-sunken overflow-hidden" aria-hidden><div className="h-full bg-good" style={{ width: `${Math.round((g.itemsCents / ff!) * 100)}%` }} /></div>
                  </div>
                )}
                {user && <WantsAtSeller sellerId={g.sellerId} country={addr.country} />}
                <div className="px-5 py-3 border-t border-line flex flex-wrap items-center gap-4 text-sm">
                  <Checkbox label={t('Tracked shipping')} checked={cart.tracked.includes(g.sellerId) || Boolean(q?.tracked)} onChange={() => cart.toggleTracked(g.sellerId)} />
                  {q?.tracked && !cart.tracked.includes(g.sellerId) && <span className="text-xs text-ink-3">{t('Required above €25 or for parcels')}</span>}
                  <span className="ml-auto">Subtotal <b className="tabular">{money(g.itemsCents + shipFor(i))}</b></span>
                </div>
              </Card>
            )
          })}
        </div>

        <div className="space-y-4 lg:sticky lg:top-24">
          <Card className="p-5 space-y-3">
            <p className="font-medium">{t('Shipping address')}</p>
            <Field label="Name" htmlFor="a-name"><Input id="a-name" autoComplete="name" value={addr.name} onChange={(e) => setAddr({ ...addr, name: e.target.value })} /></Field>
            <Field label={t('Street')} htmlFor="a-street"><Input id="a-street" autoComplete="street-address" value={addr.street} onChange={(e) => setAddr({ ...addr, street: e.target.value })} /></Field>
            <div className="grid grid-cols-[100px_1fr] gap-2">
              <Field label={t('ZIP')} htmlFor="a-zip"><Input id="a-zip" autoComplete="postal-code" value={addr.zip} onChange={(e) => setAddr({ ...addr, zip: e.target.value })} /></Field>
              <Field label={t('City')} htmlFor="a-city"><Input id="a-city" autoComplete="address-level2" value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} /></Field>
            </div>
            <Field label={t('Country')} htmlFor="a-country">
              <Select id="a-country" value={addr.country} onChange={(e) => setAddr({ ...addr, country: e.target.value })}>
                {Object.entries(COUNTRIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
          </Card>
          <Card className="p-5">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-ink-3">{t('Cards')}</dt><dd className="tabular">{money(items)}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-3">{t('Shipping')} ({groups.length}×)</dt><dd className="tabular">{money(shipping)}</dd></div>
              <div className="flex justify-between text-base font-semibold pt-2 border-t border-line"><dt>{t('Total')}</dt><dd className="tabular">{money(total)}</dd></div>
              {user && <div className="flex justify-between text-xs text-ink-3"><dt>{t('Wallet balance')}</dt><dd className="tabular">{money(balance)}</dd></div>}
            </dl>
            {user && short > 0 && <p className="mt-3 text-xs rounded-lg bg-warn-soft text-warn px-3 py-2">Your demo wallet will be topped up by {money(Math.ceil(short / 100) * 100)} (simulated, no real money).</p>}
            <Button className="w-full mt-4" size="lg" onClick={checkout} loading={busy}>{user ? t('Place order') : t('Sign in') + ' to check out'}</Button>
            <p className="mt-3 text-xs text-ink-3">{t('Payment is held in escrow until you confirm arrival. Demo – no real payments.')}</p>
          </Card>
        </div>
      </div>
    </div>
  )
}
