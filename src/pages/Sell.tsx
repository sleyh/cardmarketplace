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
import { Button, Card, CardImage, Checkbox, Field, Input, PageHeader, Select, Textarea, toast, toastError } from '@/components/ui'

export default function Sell() {
  const t = useT()
  useTitle(t('New listing'))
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
  const ref = card ? (f.finish === 'nonfoil' ? card.eur : card.eurFoil ?? card.eur) : null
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
      toast('Listing published', `${card.name} · ${money(Math.round(Number(f.price) * 100))}`, 'good')
      void navigate({ to: '/card/$id', params: { id: card.id } })
    } catch (err) { toastError(err) } finally { setBusy(false) }
  }

  return (
    <RequireAuth>
      <PageHeader title={t('New listing')} subtitle={<>Selling many cards? Use the <Link to="/seller" search={{ tab: 'import' }} className="text-accent underline">CSV import</Link>.</>} />
      {!card ? (
        <div className="max-w-3xl">
          <Input autoFocus placeholder="Which card are you selling? Type a name…" aria-label="Find card" value={query} onChange={(e) => setQuery(e.target.value)} className="h-12 text-base" />
          <div className="mt-6 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-4">
            {results.data?.results.map((c) => (
              <button key={c.id} onClick={() => setCard(c)} className="text-left group">
                <CardImage id={c.id} alt={c.name} interactive />
                <p className="mt-1 text-xs font-medium truncate">{c.name}</p>
                <p className="text-[11px] text-ink-3 truncate">{c.setName} #{c.cn} {c.lang !== 'en' && `· ${c.lang}`}</p>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="grid md:grid-cols-[260px_1fr] gap-8 max-w-4xl">
          <div>
            <CardImage id={card.id} alt={card.name} />
            <p className="mt-3 font-medium">{card.name}</p>
            <p className="text-sm text-ink-3">{card.setName} · #{card.cn}</p>
            <Button type="button" variant="link" onClick={() => setCard(null)}>Choose another card</Button>
          </div>
          <Card className="p-6 space-y-4">
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label={t('Condition')} htmlFor="cond"><Select id="cond" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}>{CONDITIONS.map((c) => <option key={c} value={c}>{c} – {CONDITION_LABEL[c]}</option>)}</Select></Field>
              <Field label={t('Language')} htmlFor="lang"><Select id="lang" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })}>{Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="Finish" htmlFor="fin"><Select id="fin" value={f.finish} onChange={(e) => setF({ ...f, finish: e.target.value })}>
                {card.finishes.includes('n') && <option value="nonfoil">Non-foil</option>}{card.finishes.includes('f') && <option value="foil">Foil</option>}{card.finishes.includes('e') && <option value="etched">Etched</option>}
              </Select></Field>
            </div>
            <div className="flex flex-wrap gap-4">
              <Checkbox label="Signed" checked={f.signed} onChange={(v) => setF({ ...f, signed: v })} />
              <Checkbox label="Altered" checked={f.altered} onChange={(v) => setF({ ...f, altered: v })} />
              <Checkbox label="First edition" checked={f.first_edition} onChange={(v) => setF({ ...f, first_edition: v })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Graded by (optional)" htmlFor="grader"><Select id="grader" value={f.graded_by} onChange={(e) => setF({ ...f, graded_by: e.target.value })}><option value="">Not graded</option><option>PSA</option><option>BGS</option><option>CGC</option><option>SGC</option></Select></Field>
              <Field label="Grade" htmlFor="grade"><Input id="grade" type="number" min="1" max="10" step="0.5" disabled={!f.graded_by} value={f.grade} onChange={(e) => setF({ ...f, grade: e.target.value })} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Quantity')} htmlFor="qty"><Input id="qty" type="number" min={1} max={9999} required value={f.quantity} onChange={(e) => setF({ ...f, quantity: Number(e.target.value) })} /></Field>
              <Field label={`${t('Price')} per card (EUR)`} htmlFor="price" hint={suggested ? `Trend ${money(suggested)}${g?.low_cents ? ` · lowest ${money(g.low_cents)}` : ''}` : 'No market data yet'}>
                <Input id="price" type="number" min="0.02" step="0.01" required value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
              </Field>
            </div>
            {suggested != null && <Button type="button" variant="link" onClick={() => setF({ ...f, price: (suggested / 100).toFixed(2) })}>Use trend price</Button>}
            <Field label="Comment (optional)" htmlFor="cmt"><Textarea id="cmt" maxLength={300} value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} /></Field>
            <div>
              <p className="text-sm font-medium text-ink-2 mb-1.5">Photos (optional, up to 3)</p>
              <div className="flex gap-2 items-center">
                {photos.map((p) => <img key={p} src={p} alt="" className="size-16 object-cover rounded-lg" />)}
                {photos.length < 3 && (
                  <label className="size-16 rounded-lg border border-dashed border-line-strong flex items-center justify-center text-ink-3 cursor-pointer hover:bg-sunken">
                    +<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Add photo" onChange={async (e) => {
                      const file = e.target.files?.[0]; if (!file) return
                      try { const url = await (await getBackend()).uploadImage('listing-photos', file); setPhotos((x) => [...x, url]) } catch (err) { toastError(err) }
                    }} />
                  </label>
                )}
              </div>
            </div>
            {me.data && <p className="text-xs text-ink-3">Commission at your level ({me.data.seller_level}): {me.data.level_rules.fee_bps / 100}% of the sale price.</p>}
            <Button type="submit" size="lg" loading={busy}>Publish listing</Button>
          </Card>
        </form>
      )}
    </RequireAuth>
  )
}
