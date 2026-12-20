import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { catalogue, cardRef } from '@/lib/catalogue/client'
import type { CardHit } from '@/lib/catalogue/types'
import { rpc, useMe, type Market } from '@/lib/api'
import { getBackend } from '@/lib/backend'
import { CONDITIONS, CONDITION_LABEL, LANGUAGES, useMoney } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { RequireAuth, useTitle } from '@/components/common'
import { Button, Card, CardImage, Checkbox, Chip, Field, Input, PageHeader, Segmented, Select, Stepper, Textarea, cx, toast, toastError } from '@/components/ui'

export default function Sell() {
  const t = useT()
  useTitle('Sell a card')
  const s = useSearch({ from: '/sell' }) as { card?: string }
  const navigate = useNavigate()
  const money = useMoney()
  const me = useMe()
  const [query, setQuery] = useState('')
  const [card, setCard] = useState<CardHit | null>(null)
  const [f, setF] = useState({ condition: 'NM', language: 'en', finish: 'nonfoil', quantity: 1, price: '', comment: '', signed: false, altered: false, first_edition: false, graded_by: '', grade: '' })
  const [photos, setPhotos] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (s.card) void catalogue.byIds([s.card]).then((r) => r[0] && setCard(r[0]))
  }, [s.card])
  const results = useQuery({ queryKey: ['sell-search', query], queryFn: () => catalogue.search({ q: query, unique: 'prints', pageSize: 24, sort: 'newest' }), enabled: query.length >= 2 })
  const market = useQuery({ queryKey: ['market', card?.id, 'sell'], queryFn: () => rpc<Market>('product_market', { p_card: card!.id }), enabled: Boolean(card) })
  const refEur = card ? (f.finish === 'nonfoil' ? card.eur : card.eurFoil ?? card.eur) : null
  const ref = refEur // catalogue prices are already in cents
  const g = market.data?.guide
  const suggested = (f.finish === 'nonfoil' ? g?.trend_cents : g?.trend_foil_cents) ?? ref

  useEffect(() => {
    if (card) setF((x) => ({ ...x, finish: card.finishes.includes('n') ? 'nonfoil' : card.finishes.includes('f') ? 'foil' : 'etched', language: card.lang }))
  }, [card])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!card) return
    setBusy(true)
    try {
      await rpc('create_listing', {
        p_card: cardRef(card),
        p_listing: { ...f, price_cents: Math.round(Number(f.price) * 100), photos, graded_by: f.graded_by || null, grade: f.grade || null },
      })
      toast(t('Listing published'), `${card.name} · ${money(Math.round(Number(f.price) * 100))}`, 'good')
      void navigate({ to: '/card/$id', params: { id: card.id } })
    } catch (err) { toastError(err) } finally { setBusy(false) }
  }

  const price = Math.round(Number(f.price) * 100) || 0
  const comparable = (market.data?.offers ?? []).filter((o) => o.finish === f.finish)
  const sameCond = comparable.filter((o) => o.condition === f.condition)
  const lowestSame = sameCond.length ? Math.min(...sameCond.map((o) => o.price_cents)) : null
  const lowestAny = comparable.length ? Math.min(...comparable.map((o) => o.price_cents)) : null
  const rank = price ? comparable.filter((o) => o.price_cents < price).length + 1 : null
  const feeBps = me.data?.level_rules.fee_bps ?? 0
  const payout = Math.round(price * f.quantity * (1 - feeBps / 10000))
  const setPrice = (c: number) => setF((x) => ({ ...x, price: (Math.max(2, c) / 100).toFixed(2) }))
  const finishes = card ? ([['n', 'nonfoil', 'Non-foil'], ['f', 'foil', '✦ Foil'], ['e', 'etched', 'Etched']] as const).filter(([k]) => card.finishes.includes(k)) : []

  return (
    <RequireAuth>
      <PageHeader title={t('Sell a card')} subtitle={<>Three steps: find it, describe it, price it. Selling many? Use the <Link to="/seller" search={{ tab: 'import' }} className="text-accent underline">CSV import</Link>. New here? <Link to="/sell-with-us" className="text-accent underline">Why sell on Cardloft</Link>.</>} />
      <ol className="flex items-center gap-2 mb-8 text-sm" aria-label="Progress">
        {['Find the card', 'Condition & price', 'Publish'].map((label, i) => {
          const step = card ? (price ? 2 : 1) : 0
          return (
            <li key={label} className="flex items-center gap-2">
              {i > 0 && <span className={cx('w-6 sm:w-10 h-px', i <= step ? 'bg-accent' : 'bg-line-strong')} aria-hidden />}
              <span className={cx('size-7 rounded-full flex items-center justify-center text-xs font-semibold', i < step ? 'bg-accent text-on-accent' : i === step ? 'bg-ink text-bg' : 'bg-sunken text-ink-3')}>{i < step ? '✓' : i + 1}</span>
              <span className={cx('hidden sm:inline', i === step ? 'font-medium text-ink' : 'text-ink-3')} aria-current={i === step ? 'step' : undefined}>{label}</span>
            </li>
          )
        })}
      </ol>

      {!card ? (
        <div>
          <div className="relative max-w-2xl">
            <svg viewBox="0 0 24 24" className="absolute left-4 top-1/2 -translate-y-1/2 size-5 text-ink-3 pointer-events-none" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" strokeLinecap="round" /></svg>
            <input autoFocus placeholder={t('Which card are you selling? Type a name…')} aria-label="Find card" value={query} onChange={(e) => setQuery(e.target.value)}
              className="w-full h-14 rounded-2xl border border-line-strong bg-surface pl-12 pr-4 text-base placeholder:text-ink-3 focus:outline-none focus:border-accent focus:ring-4 focus:ring-accent/15 shadow-[var(--shadow-soft)]" />
          </div>
          {query.length < 2 ? (
            <p className="mt-6 text-sm text-ink-3">{t('Tip: you can also press “Sell this card” on any card page.')}</p>
          ) : results.isLoading ? (
            <div className="mt-8 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-4">{Array.from({ length: 12 }, (_, i) => <div key={i} className="skeleton card-ratio rounded-xl" />)}</div>
          ) : (
            <>
              <p className="mt-6 text-sm text-ink-3">{results.data?.total ?? 0} printings · pick the exact one you own</p>
              <div className="mt-4 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-x-4 gap-y-6">
                {results.data?.results.map((c) => (
                  <button key={c.id} type="button" onClick={() => setCard(c)} className="text-left group">
                    <div className="lift holo rounded-[4.75%/3.4%]"><CardImage id={c.id} alt={c.name} /></div>
                    <p className="mt-2 text-xs font-medium truncate group-hover:text-accent">{c.name}</p>
                    <p className="text-[11px] text-ink-3 truncate">{c.setName} #{c.cn}{c.lang !== 'en' ? ` · ${c.lang}` : ''}{c.eur ? ` · ref ${money(c.eur)}` : ''}</p>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="grid lg:grid-cols-[300px_minmax(0,1fr)] gap-8 lg:gap-12 items-start">
          <div className="lg:sticky lg:top-24">
            <div className="holo rounded-[4.75%/3.4%] shadow-[0_30px_60px_-25px_rgb(20_18_15/.55)] max-w-[260px] mx-auto lg:max-w-none"><CardImage id={card.id} alt={card.name} /></div>
            <p className="mt-4 font-semibold tracking-tight text-lg text-center lg:text-left">{card.name}</p>
            <p className="text-sm text-ink-3 text-center lg:text-left">{card.setName} · #{card.cn}</p>
            <div className="text-center lg:text-left"><Button type="button" variant="link" onClick={() => { setCard(null); setF((x) => ({ ...x, price: '' })) }}>{t('← Choose another printing')}</Button></div>
          </div>

          <div className="space-y-6 max-w-2xl">
            <Card className="p-5 sm:p-6 space-y-5">
              <div>
                <p className="text-sm font-medium mb-2">{t('Condition')}</p>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5" role="radiogroup" aria-label={t('Condition')}>
                  {CONDITIONS.map((c) => (
                    <button key={c} type="button" role="radio" aria-checked={f.condition === c} onClick={() => setF({ ...f, condition: c })} title={CONDITION_LABEL[c]}
                      className={cx('rounded-xl border px-2 py-2 text-center transition-colors', f.condition === c ? 'border-accent bg-accent-soft/60 text-accent-strong' : 'border-line hover:border-line-strong')}>
                      <span className="block font-mono text-sm font-semibold">{c}</span>
                      <span className="block text-[10px] text-ink-3 leading-tight truncate">{CONDITION_LABEL[c]}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-6">
                {finishes.length > 1 && (
                  <div>
                    <p className="text-sm font-medium mb-2">{t('Finish')}</p>
                    <Segmented label={t('Finish')} value={f.finish} onChange={(v) => setF({ ...f, finish: v })} options={finishes.map(([, v, l]) => ({ value: v, label: l }))} />
                  </div>
                )}
                <div>
                  <p className="text-sm font-medium mb-2"><label htmlFor="lang">{t('Language')}</label></p>
                  <Select id="lang" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} className="!w-44 !rounded-full">{Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
                </div>
                <div>
                  <p className="text-sm font-medium mb-2">{t('Quantity')}</p>
                  <Stepper value={f.quantity} onChange={(v) => setF({ ...f, quantity: v })} max={9999} label="quantity" />
                </div>
              </div>
            </Card>

            <Card className="p-5 sm:p-6">
              <label htmlFor="price" className="text-sm font-medium">{t('Price')} per card</label>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl text-ink-3" aria-hidden>€</span>
                  <input id="price" type="number" min="0.02" step="0.01" required inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="0.00"
                    className="w-44 h-14 rounded-2xl border border-line-strong bg-surface pl-10 pr-3 text-2xl font-semibold tabular focus:outline-none focus:border-accent focus:ring-4 focus:ring-accent/15" />
                </div>
                <div className="flex flex-wrap gap-2">
                  {lowestSame != null && <Chip onClick={() => setPrice(lowestSame)}>Match lowest {f.condition} · {money(lowestSame)}</Chip>}
                  {lowestAny != null && lowestAny !== lowestSame && <Chip onClick={() => setPrice(lowestAny - 1)}>Beat lowest · {money(Math.max(2, lowestAny - 1))}</Chip>}
                  {suggested != null && <Chip onClick={() => setPrice(suggested)}>Trend · {money(suggested)}</Chip>}
                  {lowestAny == null && suggested == null && <span className="text-sm text-ink-3">{t('No market data yet – you set the price.')}</span>}
                </div>
              </div>
              {price > 0 && (
                <div className="mt-5 grid sm:grid-cols-2 gap-3 anim-fade">
                  <div className="rounded-2xl bg-sunken p-4">
                    <p className="text-xs text-ink-3">{t('Your position')}</p>
                    <p className="mt-1 text-lg font-semibold">{rank === 1 ? 'Cheapest offer 🎉' : `#${rank} of ${comparable.length + 1} offers`}</p>
                    <p className="text-xs text-ink-3">{f.finish === 'nonfoil' ? 'non-foil' : f.finish}, all conditions</p>
                  </div>
                  <div className="rounded-2xl bg-sunken p-4">
                    <p className="text-xs text-ink-3">You receive{f.quantity > 1 ? ` for ${f.quantity}` : ''}</p>
                    <p className="mt-1 text-lg font-semibold tabular">{money(payout)}</p>
                    <p className="text-xs text-ink-3">after {feeBps / 100}% commission ({me.data?.seller_level ?? '…'} seller)</p>
                  </div>
                </div>
              )}
            </Card>

            <details className="group rounded-[var(--radius-card)] border border-line bg-surface">
              <summary className="cursor-pointer list-none px-5 sm:px-6 py-4 flex items-center justify-between text-sm font-medium">
                More details <span className="text-ink-3 font-normal">signed, graded, photos, comment</span>
                <svg viewBox="0 0 12 8" className="w-3 text-ink-3 transition-transform group-open:rotate-180" aria-hidden><path d="M1 1l5 5 5-5" stroke="currentColor" strokeWidth="1.6" fill="none" /></svg>
              </summary>
              <div className="px-5 sm:px-6 pb-6 space-y-4">
                <div className="flex flex-wrap gap-4">
                  <Checkbox label={t('Signed')} checked={f.signed} onChange={(v) => setF({ ...f, signed: v })} />
                  <Checkbox label={t('Altered')} checked={f.altered} onChange={(v) => setF({ ...f, altered: v })} />
                  <Checkbox label={t('First edition')} checked={f.first_edition} onChange={(v) => setF({ ...f, first_edition: v })} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={t('Graded by')} htmlFor="grader"><Select id="grader" value={f.graded_by} onChange={(e) => setF({ ...f, graded_by: e.target.value })}><option value="">{t('Not graded')}</option><option>PSA</option><option>BGS</option><option>CGC</option><option>SGC</option></Select></Field>
                  <Field label={t('Grade')} htmlFor="grade"><Input id="grade" type="number" min="1" max="10" step="0.5" disabled={!f.graded_by} value={f.grade} onChange={(e) => setF({ ...f, grade: e.target.value })} /></Field>
                </div>
                <Field label={t('Comment')} htmlFor="cmt"><Textarea id="cmt" maxLength={300} value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} placeholder="e.g. tiny whitening on the back corner" /></Field>
                <div>
                  <p className="text-sm font-medium text-ink-2 mb-1.5">{t('Photos (up to 3)')}</p>
                  <div className="flex gap-2 items-center">
                    {photos.map((p) => <img key={p} src={p} alt="" className="size-16 object-cover rounded-xl" />)}
                    {photos.length < 3 && (
                      <label className="size-16 rounded-xl border border-dashed border-line-strong flex items-center justify-center text-ink-3 cursor-pointer hover:bg-sunken">
                        +<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Add photo" onChange={async (e) => {
                          const file = e.target.files?.[0]; if (!file) return
                          try { const url = await (await getBackend()).uploadImage('listing-photos', file); setPhotos((x) => [...x, url]) } catch (err) { toastError(err) }
                        }} />
                      </label>
                    )}
                  </div>
                </div>
              </div>
            </details>

            <div className="flex flex-wrap items-center gap-4">
              <Button type="submit" size="lg" loading={busy} disabled={!price}>Publish {f.quantity > 1 ? `${f.quantity} cards` : 'listing'}{price ? ` · ${money(price)}` : ''}</Button>
              <p className="text-xs text-ink-3">{t('Demo – no real payments. You can edit or pause the listing anytime in Seller tools.')}</p>
            </div>
          </div>
        </form>
      )}
    </RequireAuth>
  )
}
