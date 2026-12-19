import { useMemo, useState } from 'react'
import { Link, useParams, useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { MarketSchema, qk, rpc, useApiQuery, useFlag, type Market, type OfferRow } from '@/lib/api'
import { useSession } from '@/lib/session'
import { useCart } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { CONDITIONS, CONDITION_LABEL, LANGUAGES, formatDate, useMoney, COUNTRIES } from '@/lib/format'
import { usePrefs } from '@/lib/store'
import { cardImage } from '@/lib/catalogue/query'
import { SetIcon, useTitle } from '@/components/common'
import { Badge, Button, CardImage, ConditionBadge, DemoTag, Dialog, Empty, Field, Flag, Input, LineChart, Select, Skeleton, Stat, Stars, toast, toastError } from '@/components/ui'

interface ScryCard {
  id: string; oracle_id: string; name: string; mana_cost?: string; type_line?: string; oracle_text?: string; flavor_text?: string
  set: string; set_name: string; collector_number: string; rarity: string; artist?: string; released_at: string; lang: string
  finishes: string[]; prices: { eur: string | null; eur_foil: string | null; usd: string | null }
  image_uris?: { normal: string; large: string }; card_faces?: { name: string; mana_cost?: string; type_line?: string; oracle_text?: string; image_uris?: { normal: string; large: string } }[]
  legalities?: Record<string, string>; prints_search_uri: string; scryfall_uri: string; power?: string; toughness?: string; loyalty?: string
}

async function scry<T>(url: string): Promise<T> {
  const r = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error(`Scryfall ${r.status}`)
  return r.json()
}

export default function Product() {
  const { id } = useParams({ from: '/card/$id' })
  const t = useT()
  const money = useMoney()
  const lang = usePrefs((p) => p.lang)
  const { user } = useSession()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const addToCart = useCart((c) => c.add)

  const card = useQuery({ queryKey: ['scry-card', id], queryFn: () => scry<ScryCard>(`https://api.scryfall.com/cards/${id}`), staleTime: 3600_000, retry: 1 })
  const market = useApiQuery<Market>(qk.market(id), 'product_market', { p_card: id }, { schema: MarketSchema })
  const prints = useQuery({
    queryKey: ['scry-prints', card.data?.oracle_id],
    queryFn: () => scry<{ data: ScryCard[] }>(card.data!.prints_search_uri),
    enabled: Boolean(card.data?.prints_search_uri),
    staleTime: 3600_000,
  })
  const offersOn = useFlag('offers')
  const buylistsOn = useFlag('buylists')
  const buylist = useApiQuery<{ id: string; price_cents: number; shop: string; shop_name: string | null; min_condition: string; max_quantity: number }[]>(['buylist', id], 'buylist_for_card', { p_card: id })

  const dbCard = market.data?.card as Record<string, any> | null | undefined
  const name = card.data?.name ?? dbCard?.name ?? 'Card'
  useTitle(name)

  const [cond, setCond] = useState('')
  const [lng, setLng] = useState('')
  const [fin, setFin] = useState('')
  const [country, setCountry] = useState('')
  const [offerFor, setOfferFor] = useState<OfferRow | null>(null)
  const [alertOpen, setAlertOpen] = useState(false)
  const [flip, setFlip] = useState(false)

  const offers = useMemo(() => (market.data?.offers ?? []).filter((o) =>
    (!cond || CONDITIONS.indexOf(o.condition as never) <= CONDITIONS.indexOf(cond as never)) && (!lng || o.language === lng) && (!fin || o.finish === fin) && (!country || o.seller.country === country)), [market.data, cond, lng, fin, country])

  const g = market.data?.guide
  const chartSeries = useMemo(() => {
    const day = (s: string) => new Date(s + 'T00:00:00Z').getTime()
    const sales = (market.data?.chart ?? []).map((p) => ({ x: day(p.day), y: p.avg_cents }))
    const hist = (market.data?.history ?? []).map((p) => ({ x: day(p.day), y: p.trend_cents }))
    return [
      { label: 'Daily average sold', color: 'var(--color-accent)', points: sales },
      ...(hist.filter((h) => h.y != null).length > 1 ? [{ label: 'Trend', color: 'var(--color-ink-3)', points: hist, dashed: true }] : []),
    ]
  }, [market.data])

  const faces = card.data?.card_faces?.filter((f) => f.image_uris) ?? []
  const img = faces.length > 1 ? faces[flip ? 1 : 0].image_uris!.large : card.data?.image_uris?.large ?? dbCard?.image ?? cardImage(id, 'large')
  const ref = card.data?.prices

  const add = (o: OfferRow) => {
    if (user && o.seller.id === user.id) return toast('That is your own listing')
    addToCart({
      listingId: o.id, cardId: id, name, setCode: card.data?.set ?? dbCard?.set_code ?? '', image: card.data?.image_uris?.normal ?? dbCard?.image ?? cardImage(id),
      condition: o.condition, language: o.language, finish: o.finish, priceCents: o.price_cents, quantity: 1, maxQuantity: o.quantity,
      sellerId: o.seller.id, sellerName: o.seller.username, sellerCountry: o.seller.country,
    })
    toast(t('Added to cart'), <span>{name} · {o.condition} · {money(o.price_cents)} <Link to="/cart" className="text-accent underline ml-1">View cart</Link></span>, 'good')
  }

  const toggleWatch = async () => {
    if (!user) return void navigate({ to: '/auth/sign-in' })
    try {
      const on = await rpc<boolean>('toggle_watch', { p_card: id, p_name: name })
      toast(on ? 'Added to watchlist' : 'Removed from watchlist')
    } catch (e) { toastError(e) }
  }

  return (
    <div>
      <nav className="text-sm text-ink-3 mb-6" aria-label="Breadcrumb">
        <Link to="/search" className="hover:text-ink">{t('Search cards')}</Link>
        {card.data && <> / <Link to="/search" search={{ set: card.data.set, unique: 'prints', sort: 'set' }} className="hover:text-ink">{card.data.set_name}</Link></>}
      </nav>

      <div className="grid md:grid-cols-[minmax(240px,360px)_1fr] gap-8 lg:gap-12">
        <div>
          <motion.div key={img} initial={{ opacity: 0.6, rotateY: 8 }} animate={{ opacity: 1, rotateY: 0 }} transition={{ duration: 0.35 }} className="md:sticky md:top-24">
            <CardImage src={img} alt={name} size="large" eager className="shadow-[var(--shadow-lift)]" />
            {faces.length > 1 && <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={() => setFlip((f) => !f)}>↻ Show other face</Button>}
          </motion.div>
        </div>

        <div className="min-w-0">
          {card.isLoading && !dbCard ? <Skeleton className="h-10 w-2/3" /> : (
            <h1 className="text-3xl font-semibold tracking-tight">{name}</h1>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-3">
            {(card.data?.set ?? dbCard?.set_code) && <SetIcon code={card.data?.set ?? dbCard?.set_code} />}
            <span>{card.data?.set_name ?? dbCard?.set_name}</span>
            <span>· #{card.data?.collector_number ?? dbCard?.collector_number}</span>
            <span className="capitalize">· {card.data?.rarity ?? dbCard?.rarity}</span>
            {card.data?.released_at && <span>· {card.data.released_at.slice(0, 4)}</span>}
            {card.data?.lang && card.data.lang !== 'en' && <Badge>{card.data.lang}</Badge>}
          </div>

          <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label={t('Lowest')} value={money(g?.low_cents ?? null)} hint={g?.low_foil_cents ? `foil ${money(g.low_foil_cents)}` : undefined} />
            <Stat label={t('Trend')} value={money(g?.trend_cents ?? null)} hint={g?.trend_foil_cents ? `foil ${money(g.trend_foil_cents)}` : undefined} />
            <Stat label="Avg. 7 / 30 days" value={<span className="text-base">{money(g?.avg7_cents ?? null)} <span className="text-ink-3">/</span> {money(g?.avg30_cents ?? null)}</span>} hint={g?.avg1_cents ? `1 day ${money(g.avg1_cents)}` : `${g?.sales30 ?? 0} sales in 30 days`} />
            <Stat label={t('Available')} value={g?.available ?? market.data?.offers.length ?? 0} hint={ref?.eur ? `Scryfall ref ${money(Math.round(Number(ref.eur) * 100))}` : undefined} />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={toggleWatch}>☆ Watch</Button>
            <Button variant="secondary" size="sm" onClick={() => (user ? setAlertOpen(true) : navigate({ to: '/auth/sign-in' }))}>🔔 Price alert</Button>
            <Link to="/sell" search={{ card: id }} className="inline-flex items-center h-8 px-3 rounded-full border border-line-strong text-sm hover:bg-sunken">Sell this card</Link>
            {card.data && <a href={card.data.scryfall_uri} target="_blank" rel="noopener" className="inline-flex items-center h-8 px-3 rounded-full text-sm text-ink-3 hover:bg-sunken">View on Scryfall ↗</a>}
          </div>

          <section className="mt-10" aria-labelledby="offers-h">
            <div className="flex flex-wrap items-end gap-3 mb-4">
              <h2 id="offers-h" className="text-lg font-semibold mr-auto">{t('Offers from sellers')} <span className="text-ink-3 font-normal text-sm">({offers.length})</span></h2>
              <Select aria-label="Minimum condition" className="w-auto h-9" value={cond} onChange={(e) => setCond(e.target.value)}>
                <option value="">Any condition</option>{CONDITIONS.map((c) => <option key={c} value={c}>{c} or better</option>)}
              </Select>
              <Select aria-label="Listing language" className="w-auto h-9" value={lng} onChange={(e) => setLng(e.target.value)}>
                <option value="">Any language</option>{Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Select aria-label="Finish" className="w-auto h-9" value={fin} onChange={(e) => setFin(e.target.value)}>
                <option value="">Foil & non-foil</option><option value="nonfoil">Non-foil</option><option value="foil">Foil</option><option value="etched">Etched</option>
              </Select>
              <Select aria-label="Seller country" className="w-auto h-9" value={country} onChange={(e) => setCountry(e.target.value)}>
                <option value="">All countries</option>{['DE', 'AT', 'CH', 'NL', 'FR'].map((c) => <option key={c} value={c}>{COUNTRIES[c]}</option>)}
              </Select>
            </div>
            {market.isLoading ? <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</div> : offers.length === 0 ? (
              <Empty title="No offers right now">Add it to your watchlist or set a price alert to hear when someone lists it.</Empty>
            ) : (
              <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
                {offers.map((o) => (
                  <li key={o.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-2 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm">
                        <Flag country={o.seller.country} />
                        <Link to="/u/$username" params={{ username: o.seller.username }} className="font-medium hover:text-accent truncate">{o.seller.shop_name ?? o.seller.username}</Link>
                        {o.seller.is_demo && <DemoTag />}
                        {o.seller.seller_level !== 'private' && <Badge tone="neutral" title="Seller level">{o.seller.seller_level}</Badge>}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-3">
                        <Stars value={o.seller.score} /> <span>· {o.seller.sales} sales</span>
                        {o.seller.avg_ship_days != null && <span>· ships in ~{o.seller.avg_ship_days}d</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <ConditionBadge c={o.condition} />
                      <Badge title={LANGUAGES[o.language]}>{o.language.toUpperCase()}</Badge>
                      {o.finish !== 'nonfoil' && <Badge tone="accent">{o.finish}</Badge>}
                      {o.signed && <Badge tone="warn">signed</Badge>}
                      {o.altered && <Badge tone="warn">altered</Badge>}
                      {o.first_edition && <Badge>1st ed.</Badge>}
                      {o.graded_by && <Badge tone="good">{o.graded_by} {o.grade}</Badge>}
                      {o.comment && <span className="text-xs text-ink-3 max-w-48 truncate" title={o.comment}>“{o.comment}”</span>}
                      {o.photos.length > 0 && <a href={o.photos[0]} target="_blank" rel="noopener" className="text-xs text-accent">photo</a>}
                    </div>
                    <div className="flex items-center gap-3 ml-auto">
                      <div className="text-right">
                        <div className="font-semibold tabular">{money(o.price_cents)}</div>
                        <div className="text-xs text-ink-3">{o.quantity} available</div>
                      </div>
                      <Button size="sm" onClick={() => add(o)} aria-label={`${t('Add to cart')}: ${o.condition} from ${o.seller.username} for ${money(o.price_cents)}`}>{t('Add to cart')}</Button>
                      {offersOn && <Button size="sm" variant="ghost" title={t('Make an offer')} aria-label={t('Make an offer')} onClick={() => (user ? setOfferFor(o) : navigate({ to: '/auth/sign-in' }))}>⇄</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mt-10">
            <h2 className="text-lg font-semibold mb-4">{t('Price guide')}</h2>
            <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4">
              <LineChart series={chartSeries} format={(v) => money(Math.round(v))} xFormat={(x) => formatDate(new Date(x).toISOString(), lang)} />
              <p className="mt-3 text-xs text-ink-3">Computed from completed demo sales and current offers (NM–EX, non-foil, unsigned). Refreshed every 10 minutes.</p>
            </div>
          </section>

          {buylistsOn && (buylist.data?.length ?? 0) > 0 && (
            <section className="mt-10">
              <h2 className="text-lg font-semibold mb-3">Shops buying this card</h2>
              <ul className="space-y-2">
                {buylist.data!.map((b) => (
                  <li key={b.id} className="flex items-center justify-between rounded-xl border border-line bg-surface px-4 py-3 text-sm">
                    <span>{b.shop_name ?? b.shop} <span className="text-ink-3">· {b.min_condition}+ · up to {b.max_quantity}</span></span>
                    <span className="flex items-center gap-3"><b className="tabular">{money(b.price_cents)}</b><Link to="/buylists" className="text-accent text-sm">Sell →</Link></span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {card.data && (
            <section className="mt-10 grid sm:grid-cols-2 gap-6">
              <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5 text-sm leading-relaxed">
                {(card.data.card_faces && !card.data.oracle_text ? card.data.card_faces : [card.data]).map((f, i) => (
                  <div key={i} className={i ? 'mt-4 pt-4 border-t border-line' : ''}>
                    <p className="flex justify-between gap-2 font-medium"><span>{f.name}</span><span className="mana">{f.mana_cost}</span></p>
                    <p className="text-ink-3 mt-0.5">{f.type_line}</p>
                    <p className="mt-2 whitespace-pre-line">{f.oracle_text}</p>
                  </div>
                ))}
                {card.data.flavor_text && <p className="mt-3 italic text-ink-3">{card.data.flavor_text}</p>}
                {(card.data.power || card.data.loyalty) && <p className="mt-3 font-medium">{card.data.power ? `${card.data.power}/${card.data.toughness}` : `Loyalty ${card.data.loyalty}`}</p>}
                {card.data.artist && <p className="mt-3 text-xs text-ink-3">Illustrated by {card.data.artist}</p>}
              </div>
              <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5 text-sm">
                <p className="font-medium mb-2">Format legality</p>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {Object.entries(card.data.legalities ?? {}).filter(([k]) => ['standard', 'pioneer', 'modern', 'legacy', 'vintage', 'commander', 'pauper', 'pioneer'].includes(k)).map(([k, v]) => (
                    <div key={k} className="contents"><dt className="capitalize text-ink-3">{k}</dt><dd className={v === 'legal' ? 'text-good' : 'text-ink-3'}>{v.replace('_', ' ')}</dd></div>
                  ))}
                </dl>
              </div>
            </section>
          )}

          <section className="mt-10">
            <h2 className="text-lg font-semibold mb-4">{t('All printings')} {prints.data && <span className="text-ink-3 text-sm font-normal">({prints.data.data.length})</span>}</h2>
            {prints.isLoading ? <Skeleton className="h-24" /> : (
              <ul className="grid sm:grid-cols-2 gap-2">
                {(prints.data?.data ?? []).map((p) => (
                  <li key={p.id}>
                    <Link to="/card/$id" params={{ id: p.id }} className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-sm hover:border-line-strong ${p.id === id ? 'border-accent bg-accent-soft' : 'border-line bg-surface'}`}>
                      <SetIcon code={p.set} />
                      <span className="flex-1 min-w-0 truncate">{p.set_name} <span className="text-ink-3">#{p.collector_number}</span></span>
                      <span className="tabular text-ink-3 text-xs">{p.prices.eur ? money(Math.round(Number(p.prices.eur) * 100)) : p.prices.eur_foil ? `${money(Math.round(Number(p.prices.eur_foil) * 100))} ✦` : '–'}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <OfferDialog offer={offerFor} onClose={() => setOfferFor(null)} />
      <AlertDialog open={alertOpen} onClose={() => setAlertOpen(false)} cardId={id} name={name} suggested={g?.low_cents ?? null} onDone={() => qc.invalidateQueries({ queryKey: ['lists'] })} />
    </div>
  )
}

function OfferDialog({ offer, onClose }: { offer: OfferRow | null; onClose: () => void }) {
  const money = useMoney()
  const [price, setPrice] = useState('')
  const [qty, setQty] = useState(1)
  const [busy, setBusy] = useState(false)
  if (!offer) return null
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Make an offer" description={`Asking price ${money(offer.price_cents)} · ${offer.seller.username} can accept, decline or counter.`}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        try {
          await rpc('make_offer', { p_listing: offer.id, p_quantity: qty, p_price_cents: Math.round(Number(price) * 100) })
          toast('Offer sent', 'You will be notified when the seller answers.', 'good')
          onClose()
        } catch (err) { toastError(err) } finally { setBusy(false) }
      }}>
        <Field label="Your price per card (EUR)" htmlFor="offer-price" hint="Must be below the asking price and at least 30 % of it.">
          <Input id="offer-price" type="number" step="0.01" min="0.02" required value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="Quantity" htmlFor="offer-qty"><Input id="offer-qty" type="number" min={1} max={offer.quantity} value={qty} onChange={(e) => setQty(Number(e.target.value))} /></Field>
        <Button type="submit" loading={busy}>Send offer</Button>
      </form>
    </Dialog>
  )
}

function AlertDialog({ open, onClose, cardId, name, suggested, onDone }: { open: boolean; onClose: () => void; cardId: string; name: string; suggested: number | null; onDone: () => void }) {
  const [price, setPrice] = useState(suggested ? ((suggested * 0.9) / 100).toFixed(2) : '')
  const [finish, setFinish] = useState('nonfoil')
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Price alert" description={`We notify you when ${name} is offered at or below your target.`}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        try {
          await rpc('set_price_alert', { p_card: cardId, p_name: name, p_finish: finish, p_target_cents: Math.round(Number(price) * 100) })
          toast('Price alert saved', undefined, 'good')
          onDone()
          onClose()
        } catch (err) { toastError(err) }
      }}>
        <Field label="Target price (EUR)" htmlFor="alert-price"><Input id="alert-price" type="number" step="0.01" min="0.02" required value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label="Finish" htmlFor="alert-finish"><Select id="alert-finish" value={finish} onChange={(e) => setFinish(e.target.value)}><option value="nonfoil">Non-foil</option><option value="foil">Foil</option></Select></Field>
        <Button type="submit">Save alert</Button>
      </form>
    </Dialog>
  )
}

export { CONDITION_LABEL }
