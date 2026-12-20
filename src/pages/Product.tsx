import { useMemo, useState } from 'react'
import { Link, useParams, useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MarketSchema, qk, rpc, useApiQuery, useFlag, useMe, type Market, type OfferRow } from '@/lib/api'
import { shippingQuote } from '@/lib/optimizer'
import { useSession } from '@/lib/session'
import { groupBySeller, useCart } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { CONDITIONS, CONDITION_LABEL, LANGUAGES, formatDate, useMoney, COUNTRIES } from '@/lib/format'
import { usePrefs } from '@/lib/store'
import { cardImage } from '@/lib/catalogue/query'
import { SetIcon, useTitle } from '@/components/common'
import { Badge, Button, CardImage, Chip, ConditionBadge, DemoTag, Dialog, Empty, Field, Flag, Input, LineChart, Segmented, Select, Skeleton, Stat, Stars, TabPanel, Tabs, cx, toast, toastError } from '@/components/ui'
import { WantHeart, isWanted, useAddWant, useWantKeys } from '@/lib/wants'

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
  const addWant = useAddWant()
  const wantKeys = useWantKeys()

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

  const me = useMe()
  const myCountry = me.data?.country ?? 'DE'
  const cartLines = useCart((c) => c.lines)
  const [trust, setTrust] = useState<{ local: boolean; pro: boolean; rated: boolean }>({ local: false, pro: false, rated: false })
  const [sortBy, setSortBy] = useState<'delivered' | 'price'>('delivered')
  const offers = useMemo(() => (market.data?.offers ?? []).filter((o) =>
    (!cond || CONDITIONS.indexOf(o.condition as never) <= CONDITIONS.indexOf(cond as never)) && (!lng || o.language === lng) && (!fin || o.finish === fin) && (!country || o.seller.country === country)
    && (!trust.local || o.seller.country === myCountry) && (!trust.pro || o.seller.seller_level !== 'private') && (!trust.rated || (o.seller.score ?? 0) >= 4.5)), [market.data, cond, lng, fin, country, trust, myCountry])
  // shipping this offer adds for me: a new package, or the extra cost of adding it to a package already in my cart
  const shipFor = useMemo(() => {
    const groups = new Map(groupBySeller(cartLines).map((g) => [g.sellerId, g]))
    return (o: OfferRow) => {
      const g = groups.get(o.seller.id)
      if (!g) return { cents: shippingQuote(o.seller.country, myCountry, 1, o.price_cents).price_cents, joins: false }
      const before = shippingQuote(o.seller.country, myCountry, g.count, g.itemsCents).price_cents
      const after = shippingQuote(o.seller.country, myCountry, g.count + 1, g.itemsCents + o.price_cents).price_cents
      return { cents: Math.max(0, after - before), joins: true }
    }
  }, [cartLines, myCountry])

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
    if (user && o.seller.id === user.id) return toast(t('That is your own listing'))
    addToCart({
      listingId: o.id, cardId: id, name, setCode: card.data?.set ?? dbCard?.set_code ?? '', image: card.data?.image_uris?.normal ?? dbCard?.image ?? cardImage(id),
      condition: o.condition, language: o.language, finish: o.finish, priceCents: o.price_cents, quantity: 1, maxQuantity: o.quantity,
      sellerId: o.seller.id, sellerName: o.seller.username, sellerCountry: o.seller.country,
    })
    toast(t('Added to cart'), <span>{name} · {o.condition} · {money(o.price_cents)} <Link to="/cart" className="text-accent underline ml-1">{t('View cart')}</Link></span>, 'good')
  }

  const toggleWatch = async () => {
    if (!user) return void navigate({ to: '/auth/sign-in' })
    try {
      const on = await rpc<boolean>('toggle_watch', { p_card: id, p_name: name })
      toast(on ? 'Added to watchlist' : 'Removed from watchlist')
    } catch (e) { toastError(e) }
  }

  const all = market.data?.offers ?? []
  const langsPresent = [...new Set(all.map((o) => o.language))]
  const countriesPresent = [...new Set(all.map((o) => o.seller.country))].sort()
  const delivered = (o: OfferRow) => o.price_cents + shipFor(o).cents
  const cheapest = offers.reduce<OfferRow | null>((b, o) => (!b || o.price_cents < b.price_cents ? o : b), null)
  const bestDelivered = offers.reduce<OfferRow | null>((b, o) => (!b || delivered(o) < delivered(b) ? o : b), null)
  const sorted = [...offers].sort((a, b) => (sortBy === 'delivered' ? delivered(a) - delivered(b) : a.price_cents - b.price_cents))
  const wanted = isWanted(wantKeys.data, id, card.data?.oracle_id ?? dbCard?.oracle_id)
  const [tab, setTab] = useState('guide')

  return (
    <div>
      <nav className="text-sm text-ink-3 mb-6 flex items-center gap-1.5" aria-label="Breadcrumb">
        <Link to="/search" className="hover:text-ink">Marketplace</Link>
        {card.data && <><span aria-hidden>›</span><Link to="/search" search={{ set: card.data.set, unique: 'prints', sort: 'set' }} className="hover:text-ink">{card.data.set_name}</Link></>}
      </nav>

      <div className="grid md:grid-cols-[minmax(240px,380px)_1fr] gap-8 lg:gap-14">
        <div>
          <div className="md:sticky md:top-24">
            <div key={img} className="anim-fade holo rounded-[4.75%/3.4%] shadow-[0_40px_80px_-30px_rgb(20_18_15/.55)]">
              <CardImage src={img} alt={name} size="large" eager />
            </div>
            {faces.length > 1 && <Button variant="secondary" size="sm" className="mt-4 w-full" onClick={() => setFlip((f) => !f)}>{t('↻ Show other face')}</Button>}
            <div className="mt-4 flex flex-wrap justify-center gap-1.5 text-xs">
              <button type="button" onClick={toggleWatch} className="h-8 px-3 rounded-full border border-line-strong hover:bg-sunken">{t('☆ Watch')}</button>
              <button type="button" onClick={() => (user ? setAlertOpen(true) : navigate({ to: '/auth/sign-in' }))} className="h-8 px-3 rounded-full border border-line-strong hover:bg-sunken">🔔 Price alert</button>
              {card.data && <a href={card.data.scryfall_uri} target="_blank" rel="noopener" className="inline-flex items-center h-8 px-3 rounded-full text-ink-3 hover:bg-sunken">Scryfall ↗</a>}
            </div>
          </div>
        </div>

        <div className="min-w-0">
          {card.isLoading && !dbCard ? <Skeleton className="h-12 w-2/3" /> : (
            <h1 className="text-4xl sm:text-5xl font-semibold tracking-[-0.035em] text-balance">{name}</h1>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3">
            {(card.data?.set ?? dbCard?.set_code) && <SetIcon code={card.data?.set ?? dbCard?.set_code} />}
            <span className="text-ink-2 font-medium">{card.data?.set_name ?? dbCard?.set_name}</span>
            <span>#{card.data?.collector_number ?? dbCard?.collector_number}</span>
            <span aria-hidden>·</span><span className="capitalize">{card.data?.rarity ?? dbCard?.rarity}</span>
            {card.data?.released_at && <><span aria-hidden>·</span><span>{card.data.released_at.slice(0, 4)}</span></>}
            {card.data?.lang && card.data.lang !== 'en' && <Badge>{card.data.lang}</Badge>}
          </div>

          {/* ---------------------------------------------- buy box */}
          <div className="mt-7 rounded-[var(--radius-card)] border border-line bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)]">
            <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-ink-3">{market.isLoading ? 'Loading offers' : cheapest ? 'From' : 'No offers yet'}</p>
                {market.isLoading ? <Skeleton className="h-10 w-28 mt-1" /> : <p className="text-4xl font-semibold tabular tracking-tight">{cheapest ? money(cheapest.price_cents) : '—'}</p>}
              </div>
              <dl className="flex gap-6 text-sm pb-1">
                {bestDelivered && <div><dt className="text-xs text-ink-3">{t('Delivered to you')}</dt><dd className="font-semibold tabular text-accent-strong">{money(delivered(bestDelivered))}</dd></div>}
                <div><dt className="text-xs text-ink-3">Trend</dt><dd className="font-medium tabular">{money(g?.trend_cents ?? null)}</dd></div>
                <div><dt className="text-xs text-ink-3">30-day avg</dt><dd className="font-medium tabular">{money(g?.avg30_cents ?? null)}</dd></div>
                <div><dt className="text-xs text-ink-3">Available</dt><dd className="font-medium tabular">{g?.available ?? all.length}</dd></div>
              </dl>
            </div>
            <div className="mt-5 grid sm:grid-cols-2 gap-2.5">
              <Button size="lg" disabled={!bestDelivered} onClick={() => bestDelivered && add(bestDelivered)} title={t('Cheapest including shipping to you')}>Buy best deal{bestDelivered ? ` · ${money(bestDelivered.price_cents)}` : ''}</Button>
              <Button size="lg" variant="secondary" onClick={() => void addWant({ id, name, oracleId: card.data?.oracle_id ?? dbCard?.oracle_id })} className={wanted ? '!border-accent !text-accent' : ''}>
                <WantHeart filled={wanted} />{wanted ? 'On your wants · add 1' : 'Add to wants'}
              </Button>
            </div>
            <p className="mt-3 text-xs text-ink-3">
              Buying several cards? Add them to your wants – we bundle them into the fewest packages.{' '}
              <button type="button" className="text-accent hover:underline" onClick={() => void addWant({ id, name }, { exact: true })}>{t('Want only this printing')}</button>
              {' · '}<Link to="/sell" search={{ card: id }} className="text-accent hover:underline">{t('Sell this card')}</Link>
            </p>
          </div>

          {/* ---------------------------------------------- offers */}
          <section className="mt-10" aria-labelledby="offers-h">
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <h2 id="offers-h" className="text-xl font-semibold tracking-tight mr-auto">{t('Offers from sellers')} <span className="text-ink-3 font-normal text-base tabular">{offers.length}</span></h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <Segmented size="sm" label={t('Minimum condition')} value={cond} onChange={setCond} options={[{ value: '', label: 'Any condition' }, { value: 'EX', label: 'EX+' }, { value: 'NM', label: 'NM+' }]} />
              <Chip className="!h-8" active={fin === 'nonfoil'} onClick={() => setFin(fin === 'nonfoil' ? '' : 'nonfoil')}>{t('Non-foil')}</Chip>
              <Chip className="!h-8" active={fin === 'foil'} onClick={() => setFin(fin === 'foil' ? '' : 'foil')}>{t('✦ Foil')}</Chip>
              {langsPresent.length > 1 && (
                <Select aria-label={t('Listing language')} className="!w-auto !h-8 !rounded-full text-sm" value={lng} onChange={(e) => setLng(e.target.value)}>
                  <option value="">{t('All languages')}</option>{langsPresent.map((k) => <option key={k} value={k}>{LANGUAGES[k] ?? k}</option>)}
                </Select>
              )}
              {countriesPresent.length > 1 && (
                <Select aria-label={t('Seller country')} className="!w-auto !h-8 !rounded-full text-sm" value={country} onChange={(e) => setCountry(e.target.value)}>
                  <option value="">{t('Ships from anywhere')}</option>{countriesPresent.map((c) => <option key={c} value={c}>{COUNTRIES[c] ?? c}</option>)}
                </Select>
              )}
              <Chip className="!h-8" active={trust.local} onClick={() => setTrust({ ...trust, local: !trust.local })} title={`Sellers in ${COUNTRIES[myCountry] ?? myCountry}: cheapest shipping`}>Ships from {myCountry}</Chip>
              <Chip className="!h-8" active={trust.pro} onClick={() => setTrust({ ...trust, pro: !trust.pro })}>{t('Pro sellers')}</Chip>
              <Chip className="!h-8" active={trust.rated} onClick={() => setTrust({ ...trust, rated: !trust.rated })}>★ 4.5+</Chip>
              {(cond || fin || lng || country || trust.local || trust.pro || trust.rated) && <button type="button" className="text-sm text-ink-3 hover:text-ink px-2" onClick={() => { setCond(''); setFin(''); setLng(''); setCountry(''); setTrust({ local: false, pro: false, rated: false }) }}>{t('Reset')}</button>}
              <Segmented size="sm" className="ml-auto" label={t('Sort offers')} value={sortBy} onChange={setSortBy} options={[{ value: 'delivered', label: 'Incl. shipping', hint: `Price plus shipping to ${COUNTRIES[myCountry] ?? myCountry}` }, { value: 'price', label: 'Card price' }]} />
            </div>
            {market.isLoading ? <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div> : sorted.length === 0 ? (
              <Empty title={t('No offers match')} icon="♡">{t('Add it to your wants and we’ll notify you when someone lists it.')}</Empty>
            ) : (
              <ul className="space-y-2">
                {sorted.map((o, i) => (
                  <li key={o.id} className={cx('rounded-2xl border bg-surface px-4 py-3.5 flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-3 transition-colors hover:border-line-strong', i === 0 ? 'border-accent/50' : 'border-line')}>
                    <span className="size-10 shrink-0 rounded-full bg-sunken flex items-center justify-center text-lg"><Flag country={o.seller.country} /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm">
                        <Link to="/u/$username" params={{ username: o.seller.username }} className="font-semibold hover:text-accent truncate">{o.seller.shop_name ?? o.seller.username}</Link>
                        {o.seller.is_demo && <DemoTag />}
                        {o.seller.seller_level !== 'private' && <Badge tone="neutral" title="Seller level">{o.seller.seller_level}</Badge>}
                        {i === 0 && <Badge tone="accent">{sortBy === 'delivered' ? 'Best deal' : 'Best price'}</Badge>}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
                        <Stars value={o.seller.score} /><span>· {o.seller.sales} sales</span>
                        {o.seller.avg_ship_days != null && <span>· ships in ~{o.seller.avg_ship_days}d</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <ConditionBadge c={o.condition} />
                      <Badge title={LANGUAGES[o.language]}>{o.language.toUpperCase()}</Badge>
                      {o.finish !== 'nonfoil' && <Badge tone="accent">✦ {o.finish}</Badge>}
                      {o.signed && <Badge tone="warn">signed</Badge>}
                      {o.altered && <Badge tone="warn">altered</Badge>}
                      {o.first_edition && <Badge>1st ed.</Badge>}
                      {o.graded_by && <Badge tone="good">{o.graded_by} {o.grade}</Badge>}
                      {o.comment && <span className="text-xs text-ink-3 max-w-40 truncate" title={o.comment}>“{o.comment}”</span>}
                      {o.photos.length > 0 && <a href={o.photos[0]} target="_blank" rel="noopener" className="text-xs text-accent">photo</a>}
                    </div>
                    <div className="flex items-center gap-3 ml-auto">
                      <div className="text-right">
                        <div className="text-lg font-semibold tabular leading-tight">{money(o.price_cents)}</div>
                        {(() => { const sh = shipFor(o); return sh.joins
                          ? <div className="text-[11px] text-good font-medium" title={t('This seller is already in your cart: it ships in the same package')}>+{money(sh.cents)} · joins your package</div>
                          : <div className="text-[11px] text-ink-3" title={`Estimated shipping to ${COUNTRIES[myCountry] ?? myCountry}`}>+{money(sh.cents)} shipping · {o.quantity} avail.</div> })()}
                      </div>
                      <Button size="sm" onClick={() => add(o)} aria-label={`${t('Add to cart')}: ${o.condition} from ${o.seller.username} for ${money(o.price_cents)}`}>
                        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 5v14M5 12h14" strokeLinecap="round" /></svg>Cart
                      </Button>
                      {offersOn && <Button size="sm" variant="ghost" title={t('Make an offer')} aria-label={t('Make an offer')} onClick={() => (user ? setOfferFor(o) : navigate({ to: '/auth/sign-in' }))}>⇄</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ---------------------------------------------- details */}
          <section className="mt-12">
            <Tabs value={tab} onValueChange={setTab} tabs={[
              { value: 'guide', label: t('Price guide') },
              { value: 'details', label: 'Card details' },
              { value: 'prints', label: `${t('All printings')}${prints.data ? ` · ${prints.data.data.length}` : ''}` },
              ...(buylistsOn && (buylist.data?.length ?? 0) > 0 ? [{ value: 'buylist', label: `Shops buying · ${buylist.data!.length}` }] : []),
            ]}>
              <TabPanel value="guide">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                  <Stat label={t('Lowest')} value={money(g?.low_cents ?? null)} hint={g?.low_foil_cents ? `foil ${money(g.low_foil_cents)}` : undefined} />
                  <Stat label={t('Trend')} value={money(g?.trend_cents ?? null)} hint={g?.trend_foil_cents ? `foil ${money(g.trend_foil_cents)}` : undefined} />
                  <Stat label="Avg. 7 / 30 days" value={<span className="text-base">{money(g?.avg7_cents ?? null)} <span className="text-ink-3">/</span> {money(g?.avg30_cents ?? null)}</span>} hint={g?.avg1_cents ? `1 day ${money(g.avg1_cents)}` : `${g?.sales30 ?? 0} sales in 30 days`} />
                  <Stat label={t('Available')} value={g?.available ?? all.length} hint={ref?.eur ? `Scryfall ref ${money(Math.round(Number(ref.eur) * 100))}` : undefined} />
                </div>
                <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4">
                  <LineChart series={chartSeries} format={(v) => money(Math.round(v))} xFormat={(x) => formatDate(new Date(x).toISOString(), lang)} />
                  <p className="mt-3 text-xs text-ink-3">Computed from completed demo sales and current offers (NM–EX, non-foil, unsigned). Refreshed every 10 minutes.</p>
                </div>
              </TabPanel>
              <TabPanel value="details">
                {card.data ? (
                  <div className="grid sm:grid-cols-2 gap-4">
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
                      <p className="font-medium mb-2">{t('Format legality')}</p>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                        {Object.entries(card.data.legalities ?? {}).filter(([k]) => ['standard', 'pioneer', 'modern', 'legacy', 'vintage', 'commander', 'pauper'].includes(k)).map(([k, v]) => (
                          <div key={k} className="contents"><dt className="capitalize text-ink-3">{k}</dt><dd className={v === 'legal' ? 'text-good' : 'text-ink-3'}>{v.replace('_', ' ')}</dd></div>
                        ))}
                      </dl>
                    </div>
                  </div>
                ) : <p className="text-sm text-ink-3">Card details are loaded from Scryfall and are unavailable right now.</p>}
              </TabPanel>
              <TabPanel value="prints">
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
              </TabPanel>
              <TabPanel value="buylist">
                <ul className="space-y-2">
                  {(buylist.data ?? []).map((b) => (
                    <li key={b.id} className="flex items-center justify-between rounded-xl border border-line bg-surface px-4 py-3 text-sm">
                      <span>{b.shop_name ?? b.shop} <span className="text-ink-3">· {b.min_condition}+ · up to {b.max_quantity}</span></span>
                      <span className="flex items-center gap-3"><b className="tabular">{money(b.price_cents)}</b><Link to="/buylists" className="text-accent text-sm">{t('Sell →')}</Link></span>
                    </li>
                  ))}
                </ul>
              </TabPanel>
            </Tabs>
          </section>
        </div>
      </div>

      <OfferDialog offer={offerFor} onClose={() => setOfferFor(null)} />
      <AlertDialog open={alertOpen} onClose={() => setAlertOpen(false)} cardId={id} name={name} suggested={g?.low_cents ?? null} onDone={() => qc.invalidateQueries({ queryKey: ['lists'] })} />
    </div>
  )
}

function OfferDialog({ offer, onClose }: { offer: OfferRow | null; onClose: () => void }) {
  const t = useT()
  const money = useMoney()
  const [price, setPrice] = useState('')
  const [qty, setQty] = useState(1)
  const [busy, setBusy] = useState(false)
  if (!offer) return null
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t('Make an offer')} description={`Asking price ${money(offer.price_cents)} · ${offer.seller.username} can accept, decline or counter.`}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        try {
          await rpc('make_offer', { p_listing: offer.id, p_quantity: qty, p_price_cents: Math.round(Number(price) * 100) })
          toast(t('Offer sent'), 'You will be notified when the seller answers.', 'good')
          onClose()
        } catch (err) { toastError(err) } finally { setBusy(false) }
      }}>
        <Field label={t('Your price per card (EUR)')} htmlFor="offer-price" hint="Must be below the asking price and at least 30 % of it.">
          <Input id="offer-price" type="number" step="0.01" min="0.02" required value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="Quantity" htmlFor="offer-qty"><Input id="offer-qty" type="number" min={1} max={offer.quantity} value={qty} onChange={(e) => setQty(Number(e.target.value))} /></Field>
        <Button type="submit" loading={busy}>{t('Send offer')}</Button>
      </form>
    </Dialog>
  )
}

function AlertDialog({ open, onClose, cardId, name, suggested, onDone }: { open: boolean; onClose: () => void; cardId: string; name: string; suggested: number | null; onDone: () => void }) {
  const t = useT()
  const [price, setPrice] = useState(suggested ? ((suggested * 0.9) / 100).toFixed(2) : '')
  const [finish, setFinish] = useState('nonfoil')
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={t('Price alert')} description={`We notify you when ${name} is offered at or below your target.`}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        try {
          await rpc('set_price_alert', { p_card: cardId, p_name: name, p_finish: finish, p_target_cents: Math.round(Number(price) * 100) })
          toast(t('Price alert saved'), undefined, 'good')
          onDone()
          onClose()
        } catch (err) { toastError(err) }
      }}>
        <Field label={t('Target price (EUR)')} htmlFor="alert-price"><Input id="alert-price" type="number" step="0.01" min="0.02" required value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label="Finish" htmlFor="alert-finish"><Select id="alert-finish" value={finish} onChange={(e) => setFinish(e.target.value)}><option value="nonfoil">{t('Non-foil')}</option><option value="foil">Foil</option></Select></Field>
        <Button type="submit">{t('Save alert')}</Button>
      </form>
    </Dialog>
  )
}

export { CONDITION_LABEL }
