// Sealed Magic products: browse, offers and selling. Products come from data/sealed.json (generated
// from the Scryfall set list) and live in public.cards with kind = 'sealed', so cart and checkout are shared.
import { useMemo, useState } from 'react'
import { useT } from '@/lib/i18n'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MarketSchema, qk, rpc, useApiQuery, type Market, type OfferRow } from '@/lib/api'
import { useSession } from '@/lib/session'
import { useCart } from '@/lib/store'
import { useMoney } from '@/lib/format'
import { useTitle } from '@/components/common'
import { Badge, Button, Card, Chip, Empty, Field, Flag, Input, PageHeader, Select, Skeleton, Stepper, cx, toast, toastError } from '@/components/ui'

export interface SealedProduct {
  id: string; kind: 'sealed'; name: string; set_code: string; set_name: string; type_line: string
  rarity: string; finishes: string[]; eur: number; icon: string; released: string
}

export function useSealedCatalogue() {
  return useQuery({
    queryKey: ['sealed-catalogue'],
    queryFn: async () => {
      const r = await fetch(`${import.meta.env.BASE_URL}data/sealed.json`)
      return (r.ok ? await r.json() : []) as SealedProduct[]
    },
    staleTime: Infinity,
  })
}

const GROUPS: [string, (t: string) => boolean][] = [
  ['Boosters', (t) => /Booster$/.test(t)],
  ['Displays', (t) => /Display/.test(t)],
  ['Bundles', (t) => t === 'Bundle'],
  ['Commander', (t) => t === 'Commander Deck'],
]

// A drawn product box: set symbol on a tinted pack/box (we have no product photos).
export function SealedArt({ p, className }: { p: Pick<SealedProduct, 'icon' | 'type_line' | 'set_code'>; className?: string }) {
  const hue = [...p.set_code].reduce((h, c) => h + c.charCodeAt(0) * 37, 0) % 360
  const box = /Display|Bundle|Deck/.test(p.type_line)
  return (
    <div className={cx('relative flex aspect-[4/5] items-center justify-center rounded-2xl bg-sunken', className)} aria-hidden>
      <div className={cx('relative flex items-center justify-center overflow-hidden shadow-[0_18px_30px_-12px_rgba(0,0,0,.45)]', box ? 'w-[86%] h-[66%] rounded-xl' : 'w-[56%] h-[84%] rounded-[10px]')}
        style={{ background: `linear-gradient(150deg, hsl(${hue} 45% 34%), hsl(${(hue + 40) % 360} 50% 14%))` }}>
        <div className="absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-white/20 to-transparent" />
        {!box && <><div className="absolute inset-x-0 top-0 h-2.5 bg-[repeating-linear-gradient(90deg,rgba(255,255,255,.25)_0_3px,transparent_3px_6px)]" /><div className="absolute inset-x-0 bottom-0 h-2.5 bg-[repeating-linear-gradient(90deg,rgba(255,255,255,.25)_0_3px,transparent_3px_6px)]" /></>}
        <img src={p.icon} alt="" className="w-2/5 max-w-20 invert opacity-90" loading="lazy" />
        <span className="absolute bottom-3 inset-x-2 text-center text-[9px] font-semibold uppercase tracking-widest text-white/80 truncate">{p.type_line}</span>
      </div>
    </div>
  )
}

export default function Sealed() {
  const t = useT()
  useTitle('Sealed products')
  const money = useMoney()
  const cat = useSealedCatalogue()
  const market = useQuery({ queryKey: ['sealed-market'], queryFn: () => rpc<{ id: string; low_cents: number; offers: number; sellers: number }[]>('sealed_market') })
  const [group, setGroup] = useState('all')
  const [set, setSet] = useState('')
  const [onlyStock, setOnlyStock] = useState(true)
  const byId = useMemo(() => new Map((market.data ?? []).map((m) => [m.id, m])), [market.data])
  const sets = useMemo(() => [...new Map((cat.data ?? []).map((p) => [p.set_code, p.set_name])).entries()], [cat.data])
  const shown = (cat.data ?? []).filter((p) =>
    (group === 'all' || GROUPS.find(([g]) => g === group)![1](p.type_line)) && (!set || p.set_code === set) && (!onlyStock || byId.has(p.id)))

  return (
    <div>
      <PageHeader title={t('Sealed products')} subtitle={t('Boosters, displays, bundles and Commander decks – shipped by shops, combined with your singles in one basket.')} />
      <div className="flex flex-wrap items-center gap-2">
        {['all', ...GROUPS.map(([g]) => g)].map((g) => <Chip key={g} active={group === g} onClick={() => setGroup(g)}>{g === 'all' ? 'All' : g}</Chip>)}
        <Select aria-label="Set" value={set} onChange={(e) => setSet(e.target.value)} className="max-w-56 ml-auto">
          <option value="">{t('All sets')}</option>
          {sets.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
        </Select>
        <Chip active={onlyStock} onClick={() => setOnlyStock((v) => !v)}>{t('In stock')}</Chip>
      </div>
      {cat.isLoading ? <Skeleton className="mt-6 h-80" /> : !shown.length ? (
        <div className="mt-6"><Empty title={t('No sealed products match')} icon="📦">Try another set or turn off “In stock”.</Empty></div>
      ) : (
        <ul className="mt-6 grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map((p) => {
            const m = byId.get(p.id)
            return (
              <li key={p.id}>
                <Link to="/sealed/$id" params={{ id: p.id }} className="group block lift">
                  <SealedArt p={p} />
                  <p className="mt-2 text-sm font-medium leading-snug group-hover:text-accent line-clamp-2">{p.name}</p>
                  <p className="text-sm">{m ? <><span className="text-ink-3">from</span> <b className="tabular">{money(m.low_cents)}</b> <span className="text-xs text-ink-3">· {m.sellers} shop{m.sellers > 1 ? 's' : ''}</span></> : <span className="text-ink-3">{t('No offers yet')}</span>}</p>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      <p className="mt-8 text-xs text-ink-3">Product list generated from Scryfall’s set data. Reference prices and all stock are fictional demo data.</p>
    </div>
  )
}

export function SealedDetail() {
  const t = useT()
  const { id } = useParams({ from: '/sealed/$id' })
  const money = useMoney()
  const { user } = useSession()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const cat = useSealedCatalogue()
  const p = cat.data?.find((x) => x.id === id)
  useTitle(p?.name ?? 'Sealed product')
  const market = useApiQuery<Market>(qk.market(id), 'product_market', { p_card: id }, { schema: MarketSchema })
  const addToCart = useCart((c) => c.add)
  const [price, setPrice] = useState('')
  const [qty, setQty] = useState(1)
  const [lang, setLang] = useState('en')
  const [busy, setBusy] = useState(false)

  if (cat.isLoading) return <Skeleton className="h-80" />
  if (!p) return <Empty title="Product not found" icon="📦"><Link to="/sealed" className="underline">All sealed products</Link></Empty>
  const offers = (market.data?.offers ?? []) as OfferRow[]

  const add = (o: OfferRow) => {
    if (user && o.seller.id === user.id) return toast('That is your own listing')
    addToCart({
      listingId: o.id, cardId: id, name: p.name, setCode: p.set_code, image: null, condition: o.condition, language: o.language, finish: 'nonfoil',
      priceCents: o.price_cents, quantity: 1, maxQuantity: o.quantity, sellerId: o.seller.id, sellerName: o.seller.username, sellerCountry: o.seller.country,
    })
    toast('Added to cart', <span>{p.name} · {money(o.price_cents)} <Link to="/cart" className="text-accent underline ml-1">View cart</Link></span>, 'good')
  }
  const sell = async () => {
    if (!user) return void navigate({ to: '/auth/sign-in' })
    const cents = Math.round(Number(price.replace(',', '.')) * 100)
    if (!(cents >= 2)) return toast('Enter a price', undefined, 'bad')
    setBusy(true)
    try {
      await rpc('create_listing', {
        p_card: { id: p.id, kind: 'sealed', name: p.name, set_code: p.set_code, set_name: p.set_name, type_line: p.type_line, rarity: p.rarity, finishes: ['nonfoil'], eur: p.eur },
        p_listing: { price_cents: cents, quantity: qty, condition: 'NM', language: lang, comment: 'Factory sealed' },
      })
      toast('Listed', `${qty}× ${p.name}`, 'good')
      setPrice('')
      void qc.invalidateQueries({ queryKey: qk.market(id) })
      void qc.invalidateQueries({ queryKey: ['sealed-market'] })
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }

  return (
    <div>
      <Link to="/sealed" className="text-sm text-ink-3 hover:text-ink">← Sealed products</Link>
      <div className="mt-4 grid gap-8 lg:grid-cols-[320px_1fr] items-start">
        <div>
          <SealedArt p={p} className="shadow-[var(--shadow-soft)]" />
          <p className="mt-3 text-xs text-ink-3">Illustration – no product photo. Released {p.released}.</p>
        </div>
        <div className="space-y-6">
          <div>
            <Badge>Sealed · {p.type_line}</Badge>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">{p.name}</h1>
            <p className="mt-1 text-ink-3"><Link to="/search" search={{ set: p.set_code, unique: 'prints', sort: 'set' } as never} className="hover:text-accent">{p.set_name}</Link> · indicative reference {money(p.eur)} (demo)</p>
          </div>
          <Card>
            <div className="px-5 py-3 border-b border-line flex items-center"><p className="font-medium">{t('Offers')}</p><span className="ml-auto text-sm text-ink-3">{offers.length}</span></div>
            {market.isLoading ? <div className="p-5"><Skeleton className="h-24" /></div> : !offers.length ? <p className="p-5 text-sm text-ink-3">No offers yet – be the first to list one below.</p> : (
              <ul className="divide-y divide-line">
                {offers.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 px-5 py-3">
                    <Flag country={o.seller.country} />
                    <Link to="/u/$username" params={{ username: o.seller.username }} className="font-medium text-sm hover:text-accent">{o.seller.shop_name ?? o.seller.username}</Link>
                    <Badge>{o.language.toUpperCase()}</Badge>
                    <span className="text-xs text-ink-3">{o.quantity} available</span>
                    <span className="ml-auto tabular font-semibold">{money(o.price_cents)}</span>
                    <Button size="sm" onClick={() => add(o)} aria-label={`Add to cart: ${p.name} from ${o.seller.username} for ${money(o.price_cents)}`}>{t('Add')}</Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-5">
            <p className="font-medium">{t('Sell yours')}</p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <Field label="Price (€)" htmlFor="sp-price"><Input id="sp-price" inputMode="decimal" placeholder={(p.eur / 100).toFixed(2)} value={price} onChange={(e) => setPrice(e.target.value)} className="w-28" /></Field>
              <Field label={t('Language')} htmlFor="sp-lang">
                <Select id="sp-lang" value={lang} onChange={(e) => setLang(e.target.value)}><option value="en">English</option><option value="de">German</option><option value="fr">French</option><option value="it">Italian</option><option value="es">Spanish</option><option value="ja">Japanese</option></Select>
              </Field>
              <div><p className="text-sm font-medium mb-1.5">{t('Quantity')}</p><Stepper value={qty} min={1} max={99} onChange={setQty} label="quantity" /></div>
              <Button onClick={sell} loading={busy}>{t('List sealed product')}</Button>
            </div>
            <p className="mt-2 text-xs text-ink-3">Sealed products are always listed as factory sealed. Demo – no real payments.</p>
          </Card>
        </div>
      </div>
    </div>
  )
}
