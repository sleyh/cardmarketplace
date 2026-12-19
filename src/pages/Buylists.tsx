import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { rpc, useApiQuery } from '@/lib/api'
import { CONDITION_LABEL, timeAgo, useMoney } from '@/lib/format'
import { useSession } from '@/lib/session'
import { useTitle } from '@/components/common'
import { Badge, Button, Card, CardImage, Empty, Input, PageHeader, Skeleton, toast, toastError } from '@/components/ui'

interface Entry { id: string; card_id: string; name: string; image: string | null; set_code: string; finish: string; min_condition: string; price_cents: number; max_quantity: number; shop: string; shop_name: string | null }
interface Submission { id: string; name: string; quantity: number; price_cents: number; status: string; shop: string; seller: string; created_at: string }

export default function Buylists() {
  useTitle('Buylists')
  const money = useMoney()
  const qc = useQueryClient()
  const { user } = useSession()
  const q = useApiQuery<Entry[]>(['buylist_overview'], 'buylist_overview')
  const subs = useApiQuery<Submission[]>(['my_buylist_submissions'], 'my_buylist_submissions', undefined, { auth: true, enabled: !!user })
  const [filter, setFilter] = useState('')
  const [qty, setQty] = useState<Record<string, string>>({})
  const sell = async (e: Entry) => {
    try {
      await rpc('sell_to_buylist', { p_entry: e.id, p_quantity: Number(qty[e.id] ?? 1) })
      toast('Submitted to the shop', 'Send the cards; the shop pays into your wallet once it has checked them (simulated).', 'good')
      void qc.invalidateQueries({ queryKey: ['my_buylist_submissions'] })
    } catch (err) { toastError(err) }
  }
  const list = (q.data ?? []).filter((e) => !filter || e.name.toLowerCase().includes(filter.toLowerCase()))
  const mine = subs.data?.filter((s) => s.seller !== s.shop) ?? []
  return (
    <>
      <PageHeader title="Buylists" subtitle="Shops publish what they buy and at which price. Sell your cards directly to a shop – paid into your wallet after inspection (simulated)." />
      <div className="grid lg:grid-cols-[1fr_340px] gap-8 items-start">
        <Card>
          <div className="px-5 py-3 border-b border-line"><Input aria-label="Filter buylist" placeholder="Filter cards" value={filter} onChange={(e) => setFilter(e.target.value)} className="max-w-xs" /></div>
          {q.isLoading ? <div className="p-5"><Skeleton className="h-60" /></div> : !list.length ? <div className="p-5"><Empty title="No buylist entries" /></div> : (
            <ul className="divide-y divide-line text-sm">
              {list.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                  <CardImage src={e.image} alt="" size="small" className="w-9 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <Link to="/card/$id" params={{ id: e.card_id }} className="font-medium hover:text-accent">{e.name}</Link> <span className="text-xs uppercase text-ink-3">{e.set_code}</span>
                    <p className="text-xs text-ink-3">{e.shop_name ?? e.shop} · {CONDITION_LABEL[e.min_condition]} or better · up to {e.max_quantity}</p>
                  </div>
                  {e.finish !== 'nonfoil' && <Badge tone="accent">{e.finish}</Badge>}
                  <span className="tabular font-semibold w-20 text-right">{money(e.price_cents)}</span>
                  {user && (
                    <span className="flex gap-2">
                      <Input aria-label={`Quantity of ${e.name} to sell`} type="number" min={1} max={e.max_quantity} className="w-16 h-8" value={qty[e.id] ?? '1'} onChange={(ev) => setQty({ ...qty, [e.id]: ev.target.value })} />
                      <Button size="sm" variant="secondary" onClick={() => sell(e)}>Sell</Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <p className="font-medium">Your submissions</p>
          {!user ? <p className="text-sm text-ink-3 mt-2"><Link to="/auth/sign-in" className="text-accent">Sign in</Link> to sell to a buylist.</p> : !mine.length ? <p className="text-sm text-ink-3 mt-2">Nothing submitted yet.</p> : (
            <ul className="mt-3 space-y-2 text-sm">
              {mine.map((s) => (
                <li key={s.id} className="flex items-center gap-2"><span className="flex-1 truncate">{s.quantity}× {s.name} → {s.shop}</span><Badge tone={s.status === 'paid' ? 'good' : s.status === 'rejected' ? 'bad' : 'neutral'}>{s.status}</Badge><span className="text-xs text-ink-3">{timeAgo(s.created_at)}</span></li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}
