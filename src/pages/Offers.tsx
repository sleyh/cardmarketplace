import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { rpc, useApiQuery } from '@/lib/api'
import { timeAgo, useMoney } from '@/lib/format'
import { useCart } from '@/lib/store'
import { RequireAuth, useTitle } from '@/components/common'
import { Badge, Button, Card, CardImage, ConditionBadge, Empty, Input, PageHeader, Skeleton, TabPanel, Tabs, toast, toastError } from '@/components/ui'

interface OfferRow {
  id: string; listing_id: string; my_role: 'buyer' | 'seller'; status: string; quantity: number; price_cents: number; counter_cents: number | null; message: string
  created_at: string; updated_at: string; expires_at: string; name: string; image: string | null; set_code: string; card_id: string; asking_cents: number
  condition: string; finish: string; language: string; listing_quantity: number; seller_id: string; seller_username: string; seller_country: string; counterparty: string
}
const TONE: Record<string, 'good' | 'warn' | 'bad' | 'neutral' | 'accent'> = { open: 'accent', countered: 'warn', accepted: 'good', declined: 'bad', withdrawn: 'neutral', used: 'neutral', expired: 'neutral' }

export default function Offers() {
  useTitle('Offers')
  const money = useMoney()
  const qc = useQueryClient()
  const add = useCart((c) => c.add)
  const q = useApiQuery<OfferRow[]>(['my_offers'], 'my_offers', undefined, { auth: true })
  const [tab, setTab] = useState('received')
  const [counter, setCounter] = useState<Record<string, string>>({})
  const act = async (o: OfferRow, action: string, counterCents?: number) => {
    try {
      await rpc('respond_offer', { p_offer: o.id, p_action: action, p_counter_cents: counterCents ?? null })
      toast(`Offer ${action === 'counter' ? 'countered' : action + (action.endsWith('e') ? 'd' : 'ed')}`, undefined, 'good')
      void qc.invalidateQueries({ queryKey: ['my_offers'] })
    } catch (e) { toastError(e) }
  }
  const received = q.data?.filter((o) => o.my_role === 'seller') ?? []
  const sent = q.data?.filter((o) => o.my_role === 'buyer') ?? []

  const row = (o: OfferRow) => {
    const price = o.status === 'countered' && o.counter_cents ? o.counter_cents : o.price_cents
    return (
      <li key={o.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
        <CardImage src={o.image} alt="" size="small" className="w-10 shrink-0" />
        <div className="min-w-0 flex-1">
          <Link to="/card/$id" params={{ id: o.card_id }} className="font-medium hover:text-accent">{o.quantity}× {o.name}</Link> <span className="text-xs uppercase text-ink-3">{o.set_code}</span>
          <p className="text-xs text-ink-3">{o.my_role === 'seller' ? 'from' : 'to'} {o.counterparty} · asking {money(o.asking_cents)} · {timeAgo(o.updated_at)}{o.message ? ` · “${o.message}”` : ''}</p>
        </div>
        <ConditionBadge c={o.condition} />
        <div className="text-right">
          <p className="tabular font-medium">{money(o.price_cents)}</p>
          {o.counter_cents && <p className="text-xs text-warn tabular">counter {money(o.counter_cents)}</p>}
        </div>
        <Badge tone={TONE[o.status]}>{o.status}</Badge>
        <div className="flex gap-2 w-full sm:w-auto justify-end">
          {o.my_role === 'seller' && o.status === 'open' && (<>
            <Button size="sm" onClick={() => act(o, 'accept')}>Accept</Button>
            <Input aria-label="Counteroffer in EUR" className="w-20 h-8" placeholder="EUR" value={counter[o.id] ?? ''} onChange={(e) => setCounter({ ...counter, [o.id]: e.target.value })} />
            <Button size="sm" variant="secondary" disabled={!counter[o.id]} onClick={() => act(o, 'counter', Math.round(Number(counter[o.id].replace(',', '.')) * 100))}>Counter</Button>
            <Button size="sm" variant="ghost" onClick={() => act(o, 'decline')}>Decline</Button>
          </>)}
          {o.my_role === 'buyer' && o.status === 'countered' && (<>
            <Button size="sm" onClick={() => act(o, 'accept')}>Accept counter</Button>
            <Button size="sm" variant="ghost" onClick={() => act(o, 'decline')}>Decline</Button>
          </>)}
          {o.my_role === 'buyer' && (o.status === 'open' || o.status === 'countered') && <Button size="sm" variant="ghost" onClick={() => act(o, 'withdraw')}>Withdraw</Button>}
          {o.my_role === 'buyer' && o.status === 'accepted' && (
            <Button size="sm" onClick={() => {
              add({ listingId: o.listing_id, cardId: o.card_id, name: o.name, setCode: o.set_code, image: o.image, condition: o.condition, language: o.language, finish: o.finish, priceCents: price, quantity: o.quantity, maxQuantity: o.quantity, sellerId: o.seller_id, sellerName: o.seller_username, sellerCountry: o.seller_country, offerId: o.id })
              toast('Added to cart at the offer price', undefined, 'good')
            }}>Add to cart</Button>
          )}
        </div>
      </li>
    )
  }

  return (
    <RequireAuth>
      <PageHeader title="Offers" subtitle="Make an offer below the asking price on any listing; sellers can accept, decline or counter. Offers expire after 3 days." />
      {q.isLoading ? <Skeleton className="h-40" /> : (
        <Tabs value={tab} onValueChange={setTab} tabs={[{ value: 'received', label: `Received (${received.length})` }, { value: 'sent', label: `Sent (${sent.length})` }]}>
          <TabPanel value="received">{received.length ? <Card><ul className="divide-y divide-line">{received.map(row)}</ul></Card> : <Empty title="No offers received" icon="⇄">When buyers make offers on your listings they show up here.</Empty>}</TabPanel>
          <TabPanel value="sent">{sent.length ? <Card><ul className="divide-y divide-line">{sent.map(row)}</ul></Card> : <Empty title="No offers sent" icon="⇄">Use “Make offer” next to a listing on any product page.</Empty>}</TabPanel>
        </Tabs>
      )}
    </RequireAuth>
  )
}
