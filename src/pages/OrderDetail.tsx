import { useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { OrderDetailSchema, qk, rpc, useApiQuery, type OrderDetail as TOrder } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { formatDate, useMoney, COUNTRIES } from '@/lib/format'
import { usePrefs } from '@/lib/store'
import { RequireAuth, StatusBadge, useTitle } from '@/components/common'
import { Badge, Button, Card, CardImage, ConditionBadge, Dialog, Field, Input, Skeleton, Textarea, toast, toastError, cx } from '@/components/ui'
import { Thread } from './Messages'

const ACTION_LABEL: Record<string, string> = {
  ship: 'Mark as shipped', confirm_arrival: 'Confirm arrival', request_cancel: 'Request cancellation', accept_cancel: 'Accept cancellation',
  reject_cancel: 'Decline cancellation', seller_cancel: 'Cancel & refund', claim_not_arrived: 'Report not arrived', open_dispute: 'Open dispute',
  seller_refund: 'Refund buyer', complete: 'Complete order', resolve_refund: 'Resolve: refund buyer', resolve_release: 'Resolve: release to seller',
}
const DANGER = new Set(['seller_cancel', 'claim_not_arrived', 'open_dispute', 'request_cancel', 'seller_refund'])
const STEPS = ['paid', 'shipped', 'arrived', 'completed']

export default function OrderDetail() {
  const { id } = useParams({ from: '/orders/$id' })
  const t = useT()
  const money = useMoney()
  const lang = usePrefs((p) => p.lang)
  const qc = useQueryClient()
  const o = useApiQuery<TOrder>(qk.order(id), 'order_detail', { p_order: id }, { auth: true, schema: OrderDetailSchema as never })
  useTitle(o.data ? `Order ${o.data.code}` : 'Order')
  const [dialog, setDialog] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [slip, setSlip] = useState(false)
  const [rating, setRating] = useState({ description: 5, packaging: 5, communication: 5, speed: 5, comment: '' })

  const act = async (event: string, payload: Record<string, unknown> = {}) => {
    setBusy(true)
    try {
      await rpc('order_action', { p_order: id, p_event: event, p_payload: payload })
      setDialog(null)
      setText('')
      toast(ACTION_LABEL[event] ?? event, 'Done.', 'good')
      void qc.invalidateQueries({ queryKey: ['order'] })
      void qc.invalidateQueries({ queryKey: ['orders'] })
      void qc.invalidateQueries({ queryKey: qk.me })
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }

  return (
    <RequireAuth>
      {o.isLoading || !o.data ? <Skeleton className="h-64" /> : (() => {
        const d = o.data
        const stepIdx = STEPS.indexOf(d.status)
        return (
          <div>
            <Link to="/orders" search={{ side: d.my_role === 'seller' ? 'seller' : 'buyer' }} className="text-sm text-ink-3 hover:text-ink">← {t('Orders')}</Link>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold">Order <span className="font-mono">#{d.code}</span></h1>
              <StatusBadge status={d.status} />
              <span className="text-sm text-ink-3">{formatDate(d.created_at, lang, true)}</span>
            </div>

            {slip && <PackingSlip d={d} onClose={() => setSlip(false)} />}
            <ol className="mt-6 grid grid-cols-4 gap-2" aria-label="Order progress">
              {STEPS.map((s, i) => (
                <li key={s} className="text-xs">
                  <div className={cx('h-1.5 rounded-full', stepIdx >= i ? 'bg-accent' : 'bg-line')} />
                  <p className={cx('mt-1.5 capitalize', stepIdx >= i ? 'text-ink' : 'text-ink-3')}>{s}</p>
                </li>
              ))}
            </ol>

            <div className="mt-8 grid lg:grid-cols-[1fr_340px] gap-8 items-start">
              <div className="space-y-6">
                {d.actions.length > 0 && (
                  <Card className="p-5">
                    <p className="font-medium mb-3">What’s next</p>
                    <div className="flex flex-wrap gap-2">
                      {d.actions.map((a) => (
                        <Button key={a} variant={DANGER.has(a) ? 'secondary' : 'primary'} disabled={busy}
                          onClick={() => (['ship', 'request_cancel', 'open_dispute', 'claim_not_arrived'].includes(a) ? setDialog(a) : act(a))}>
                          {ACTION_LABEL[a] ?? a}
                        </Button>
                      ))}
                    </div>
                    {d.status === 'paid' && d.my_role === 'seller' && <p className="mt-3 text-xs text-ink-3">Please ship within 7 days, otherwise the order is cancelled automatically and the buyer refunded.</p>}
                    {d.status === 'shipped' && d.my_role === 'buyer' && <p className="mt-3 text-xs text-ink-3">Confirming arrival releases the payment to the seller. Orders are confirmed automatically after 28 days.</p>}
                  </Card>
                )}

                {d.my_role === 'buyer' && ['arrived', 'completed'].includes(d.status) && !d.rating && (
                  <Card className="p-5">
                    <p className="font-medium mb-3">{t('Rate this order')}</p>
                    <div className="grid sm:grid-cols-2 gap-3">
                      {(['description', 'packaging', 'communication', 'speed'] as const).map((k) => (
                        <div key={k}>
                          <p className="text-sm text-ink-2 mb-1">{t(k[0].toUpperCase() + k.slice(1))}</p>
                          <div className="flex gap-1" role="radiogroup" aria-label={k}>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <button key={n} role="radio" aria-checked={rating[k] === n} aria-label={`${n} stars`} onClick={() => setRating({ ...rating, [k]: n })}
                                className={cx('text-xl leading-none', n <= rating[k] ? 'text-accent' : 'text-line-strong')}>★</button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    <Textarea className="mt-3" placeholder="Optional comment" value={rating.comment} onChange={(e) => setRating({ ...rating, comment: e.target.value })} aria-label="Comment" />
                    <Button className="mt-3" loading={busy} onClick={async () => {
                      setBusy(true)
                      try { await rpc('rate_order', { p_order: id, p_rating: rating }); toast('Thanks for your rating', undefined, 'good'); void qc.invalidateQueries({ queryKey: ['order'] }) } catch (e) { toastError(e) } finally { setBusy(false) }
                    }}>Submit rating</Button>
                  </Card>
                )}
                {d.rating && (
                  <Card className="p-5 text-sm">
                    <p className="font-medium">Rating</p>
                    <p className="mt-1 text-ink-2">Description {d.rating.description}★ · Packaging {d.rating.packaging}★ · Communication {d.rating.communication}★ · Speed {d.rating.speed}★</p>
                    {d.rating.comment && <p className="mt-1 text-ink-3">“{d.rating.comment}”</p>}
                  </Card>
                )}

                <Card>
                  <ul className="divide-y divide-line">
                    {d.items.map((it) => (
                      <li key={it.id} className="flex items-center gap-4 px-5 py-3">
                        <Link to="/card/$id" params={{ id: it.card_id }} className="w-11 shrink-0"><CardImage src={it.snapshot.image} alt={it.snapshot.name} size="small" /></Link>
                        <div className="min-w-0 flex-1">
                          <Link to="/card/$id" params={{ id: it.card_id }} className="text-sm font-medium hover:text-accent">{it.snapshot.name}</Link>
                          <div className="mt-1 flex items-center gap-1.5 text-xs text-ink-3">
                            <ConditionBadge c={it.snapshot.condition} /><Badge>{String(it.snapshot.language).toUpperCase()}</Badge>
                            {it.snapshot.finish !== 'nonfoil' && <Badge tone="accent">{it.snapshot.finish}</Badge>}
                            <span>{String(it.snapshot.set_code).toUpperCase()} #{it.snapshot.collector_number}</span>
                          </div>
                        </div>
                        <span className="text-sm text-ink-3">{it.quantity}×</span>
                        <span className="w-20 text-right tabular text-sm">{money(it.unit_price_cents * it.quantity)}</span>
                      </li>
                    ))}
                  </ul>
                </Card>

                {d.conversation_id && (
                  <Card className="p-0 overflow-hidden">
                    <p className="px-5 py-3 border-b border-line font-medium text-sm">Order conversation</p>
                    <div className="h-96"><Thread conversationId={d.conversation_id} /></div>
                  </Card>
                )}
              </div>

              <div className="space-y-4">
                <Card className="p-5 text-sm">
                  <dl className="space-y-2">
                    <div className="flex justify-between"><dt className="text-ink-3">Cards</dt><dd className="tabular">{money(d.items_cents)}</dd></div>
                    <div className="flex justify-between"><dt className="text-ink-3">{d.shipping_method}</dt><dd className="tabular">{money(d.shipping_cents)}</dd></div>
                    <div className="flex justify-between font-semibold border-t border-line pt-2"><dt>{t('Total')}</dt><dd className="tabular">{money(d.total_cents)}</dd></div>
                    {d.my_role === 'seller' && <div className="flex justify-between text-ink-3"><dt>Commission</dt><dd className="tabular">−{money(d.fee_cents)}</dd></div>}
                    {d.my_role === 'seller' && <div className="flex justify-between"><dt>You receive</dt><dd className="tabular font-medium">{money(d.total_cents - d.fee_cents)}</dd></div>}
                  </dl>
                </Card>
                <Card className="p-5 text-sm space-y-3">
                  <div><p className="text-ink-3 text-xs">Seller</p><Link to="/u/$username" params={{ username: d.seller.username }} className="font-medium hover:text-accent">{d.seller.shop_name ?? d.seller.username}</Link> <span className="text-ink-3">· {COUNTRIES[d.seller.country] ?? d.seller.country}</span></div>
                  <div><p className="text-ink-3 text-xs">Buyer</p><span className="font-medium">{d.buyer.username}</span></div>
                  <div><p className="text-ink-3 text-xs">Ship to</p><p>{d.ship_to.name}<br />{d.ship_to.street}<br />{d.ship_to.zip} {d.ship_to.city}<br />{COUNTRIES[d.ship_to.country] ?? d.ship_to.country}</p></div>
                  {d.tracking_code && <div><p className="text-ink-3 text-xs">Tracking (simulated)</p><p className="font-mono">{d.tracking_code}</p></div>}
                  {d.my_role === 'seller' && <Button variant="secondary" size="sm" className="w-full" onClick={() => setSlip(true)}>🖨 Packing slip & label</Button>}
                </Card>
                <Card className="p-5">
                  <p className="font-medium text-sm mb-3">Event log</p>
                  <ol className="space-y-3 text-sm">
                    {d.events.map((e) => (
                      <li key={e.seq} className="relative pl-5">
                        <span className="absolute left-0 top-1.5 size-2 rounded-full bg-accent" aria-hidden />
                        <p className="font-medium">{e.event.replace(/_/g, ' ')} <span className="text-ink-3 font-normal">by {e.actor_role}</span></p>
                        <p className="text-xs text-ink-3">{formatDate(e.at, lang, true)} · {e.from ?? 'new'} → {e.to}</p>
                        {e.payload?.reason && <p className="text-xs text-ink-2">“{e.payload.reason}”</p>}
                      </li>
                    ))}
                  </ol>
                  <p className="mt-3 text-xs text-ink-3">Event-sourced: the status above is rebuilt from this log.</p>
                </Card>
              </div>
            </div>

            <Dialog open={dialog != null} onOpenChange={(v) => !v && setDialog(null)} title={dialog ? ACTION_LABEL[dialog] : ''}>
              <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void act(dialog!, dialog === 'ship' ? { tracking_code: text } : { reason: text }) }}>
                {dialog === 'ship' ? (
                  <Field label={d.tracked ? 'Tracking code (required)' : 'Tracking code (optional)'} htmlFor="trk" hint="Simulated – no carrier is contacted.">
                    <Input id="trk" value={text} onChange={(e) => setText(e.target.value)} required={d.tracked} placeholder="e.g. DEMO123456" />
                  </Field>
                ) : (
                  <Field label="Reason" htmlFor="rsn"><Textarea id="rsn" value={text} onChange={(e) => setText(e.target.value)} required /></Field>
                )}
                <Button type="submit" loading={busy}>Confirm</Button>
              </form>
            </Dialog>
          </div>
        )
      })()}
    </RequireAuth>
  )
}

// Deterministic fake barcode from the order code (purely decorative; not a real postage label).
function Bars({ code }: { code: string }) {
  const bars = [...code].flatMap((ch) => { const n = ch.charCodeAt(0); return [1 + (n % 3), 1 + ((n >> 2) % 2), 1 + ((n >> 3) % 3), 1] })
  return (
    <div className="flex h-12 items-stretch" aria-hidden>
      {bars.map((w, i) => <span key={i} style={{ width: w * 2 }} className={i % 2 ? 'bg-transparent' : 'bg-black'} />)}
    </div>
  )
}

function PackingSlip({ d, onClose }: { d: TOrder; onClose: () => void }) {
  const items = [...d.items].sort((a, b) => String(a.snapshot.set_code).localeCompare(String(b.snapshot.set_code)) || String(a.snapshot.collector_number).localeCompare(String(b.snapshot.collector_number), undefined, { numeric: true }))
  const units = items.reduce((s, it) => s + it.quantity, 0)
  return (
    <Dialog wide open onOpenChange={(o) => { if (!o) onClose() }} title="Packing slip & label" description="Print on A4 or a label printer. Simulated – not valid postage.">
      <div className="print-area bg-white text-black rounded-xl border border-line p-5 text-sm space-y-5">
        <div className="border-2 border-black rounded-lg p-4 grid grid-cols-[1fr_auto] gap-4">
          <div>
            <p className="text-[10px] uppercase tracking-widest">From</p>
            <p className="font-semibold">{d.seller.shop_name ?? d.seller.username}</p>
            <p className="text-xs">{COUNTRIES[d.seller.country] ?? d.seller.country}</p>
            <p className="mt-3 text-[10px] uppercase tracking-widest">To</p>
            <p className="text-base font-semibold leading-tight">{d.ship_to.name}<br />{d.ship_to.street}<br />{d.ship_to.zip} {d.ship_to.city}<br />{(COUNTRIES[d.ship_to.country] ?? d.ship_to.country).toUpperCase()}</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase tracking-widest">{d.tracked ? 'Tracked' : 'Letter'}</p>
            <p className="font-semibold">{d.shipping_method}</p>
            <div className="mt-3"><Bars code={d.code + (d.tracking_code ?? '')} /></div>
            <p className="font-mono text-xs mt-1">#{d.code}</p>
            <p className="mt-2 text-[10px] font-semibold">DEMO · NO POSTAGE</p>
          </div>
        </div>
        <div>
          <div className="flex items-baseline justify-between"><p className="font-semibold">Packing list · order #{d.code}</p><p className="text-xs">{units} card{units > 1 ? 's' : ''}</p></div>
          <table className="mt-2 w-full text-xs">
            <thead><tr className="text-left border-b border-black"><th className="py-1 w-6">✓</th><th>Qty</th><th>Card</th><th>Set</th><th>Cond.</th><th>Lang</th><th>Finish</th></tr></thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className="border-b border-black/20">
                  <td className="py-1"><span className="inline-block size-3 border border-black" /></td>
                  <td>{it.quantity}×</td><td className="font-medium">{it.snapshot.name}</td>
                  <td>{String(it.snapshot.set_code).toUpperCase()} #{it.snapshot.collector_number}</td>
                  <td>{it.snapshot.condition}</td><td>{String(it.snapshot.language).toUpperCase()}</td><td>{it.snapshot.finish}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[10px]">Thank you for your order on Cardloft (demo marketplace). Please confirm arrival in your order page.</p>
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Close</Button>
        <Button onClick={() => window.print()}>Print</Button>
      </div>
    </Dialog>
  )
}
