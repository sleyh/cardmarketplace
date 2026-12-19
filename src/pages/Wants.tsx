import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { rpc, useApiQuery } from '@/lib/api'
import { parseDeckList } from '@/lib/decklist'
import { CONDITION_LABEL, flag, useMoney } from '@/lib/format'
import { RequireAuth, useTitle } from '@/components/common'
import { Badge, Button, Card, CardImage, Checkbox, Dialog, Empty, Field, Input, PageHeader, Skeleton, TabPanel, Tabs, Textarea, toast, toastError } from '@/components/ui'
import { resolveDeck, type WantItem } from '@/components/wizard'

interface Lists {
  wants: { id: string; name: string; alerts: boolean; items: (WantItem & { id: string })[] }[]
  watchlist: { card_id: string; name: string; low: number | null; created_at: string }[]
  alerts: { id: string; card_id: string; name: string; finish: string | null; target_cents: number; triggered_at: string | null }[]
  follows: { id: string; username: string; country: string; shop_name: string | null }[]
  feed: { id: string; card_id: string; name: string; image: string | null; set_code: string; price_cents: number; condition: string; username: string }[]
}

export default function Wants() {
  useTitle('Wants & watchlist')
  const money = useMoney()
  const qc = useQueryClient()
  const q = useApiQuery<Lists>(['my_lists'], 'my_lists', undefined, { auth: true })
  const [tab, setTab] = useState('wants')
  const [edit, setEdit] = useState<{ id: string | null; name: string; text: string; alerts: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['my_lists'] })

  const save = async () => {
    if (!edit) return
    setBusy(true)
    try {
      const { items, unknown } = await resolveDeck(parseDeckList(edit.text))
      await rpc('save_want_list', { p_id: edit.id, p_name: edit.name || 'Wants', p_items: items.map((i) => ({ ...i, min_condition: 'EX' })), p_alerts: edit.alerts })
      toast('Wants list saved', unknown.length ? `Not recognised: ${unknown.join(', ')}` : `${items.length} cards`, unknown.length ? 'warn' : 'good')
      setEdit(null)
      void refresh()
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }

  const d = q.data
  return (
    <RequireAuth>
      <PageHeader title="Wants & watchlist" subtitle="Get notified when cards you want are listed, and buy them in one go with the shopping wizard." actions={<Button onClick={() => setEdit({ id: null, name: '', text: '', alerts: true })}>New wants list</Button>} />
      <Tabs value={tab} onValueChange={setTab} tabs={[
        { value: 'wants', label: `Wants lists${d ? ` (${d.wants.length})` : ''}` },
        { value: 'watch', label: `Watchlist${d ? ` (${d.watchlist.length})` : ''}` },
        { value: 'alerts', label: `Price alerts${d ? ` (${d.alerts.length})` : ''}` },
        { value: 'follows', label: `Following${d ? ` (${d.follows.length})` : ''}` },
      ]}>
        <TabPanel value="wants">
          {q.isLoading ? <Skeleton className="h-40" /> : !d?.wants.length ? (
            <Empty title="No wants lists yet" icon="✦">Paste a deck list or a few card names. You’ll get a notification when a matching card is listed.</Empty>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {d.wants.map((w) => (
                <Card key={w.id} className="p-5">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{w.name}</p>
                      <p className="text-xs text-ink-3">{w.items.reduce((n, i) => n + i.quantity, 0)} cards · {w.alerts ? 'alerts on' : 'alerts off'}</p>
                    </div>
                    <Link to="/wizard" search={{ list: w.id }} className="inline-flex items-center h-8 px-3 rounded-full bg-accent text-white text-sm font-medium">Buy with wizard</Link>
                  </div>
                  <ul className="mt-3 text-sm text-ink-2 columns-2 gap-4">
                    {w.items.slice(0, 16).map((i) => <li key={i.id} className="truncate">{i.quantity}× {i.name}</li>)}
                    {w.items.length > 16 && <li className="text-ink-3">+{w.items.length - 16} more</li>}
                  </ul>
                  <div className="mt-4 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setEdit({ id: w.id, name: w.name, alerts: w.alerts, text: w.items.map((i) => `${i.quantity} ${i.name}`).join('\n') })}>Edit</Button>
                    <Button size="sm" variant="ghost" onClick={async () => { try { await rpc('delete_want_list', { p_id: w.id }); void refresh() } catch (e) { toastError(e) } }}>Delete</Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </TabPanel>
        <TabPanel value="watch">
          {!d?.watchlist.length ? <Empty title="Your watchlist is empty" icon="☆">Use “Watch” on a product page to keep an eye on a card.</Empty> : (
            <Card><ul className="divide-y divide-line">
              {d.watchlist.map((w) => (
                <li key={w.card_id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <CardImage id={w.card_id} alt="" size="small" className="w-9" />
                  <Link to="/card/$id" params={{ id: w.card_id }} className="flex-1 font-medium hover:text-accent">{w.name}</Link>
                  <span className="text-ink-3">from</span><span className="tabular w-20 text-right">{w.low != null ? money(w.low) : '—'}</span>
                  <Button size="sm" variant="ghost" onClick={async () => { await rpc('toggle_watch', { p_card: w.card_id, p_name: w.name }); void refresh() }}>Remove</Button>
                </li>
              ))}
            </ul></Card>
          )}
        </TabPanel>
        <TabPanel value="alerts">
          {!d?.alerts.length ? <Empty title="No price alerts" icon="⏰">Set an alert on a product page and we’ll notify you when a listing drops below your target.</Empty> : (
            <Card><ul className="divide-y divide-line">
              {d.alerts.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <Link to="/card/$id" params={{ id: a.card_id }} className="flex-1 font-medium hover:text-accent">{a.name}</Link>
                  {a.finish && a.finish !== 'nonfoil' && <Badge tone="accent">{a.finish}</Badge>}
                  <span>below <span className="tabular font-medium">{money(a.target_cents)}</span></span>
                  {a.triggered_at ? <Badge tone="good">triggered</Badge> : <Badge>watching</Badge>}
                  <Button size="sm" variant="ghost" onClick={async () => { await rpc('delete_price_alert', { p_id: a.id }); void refresh() }}>Delete</Button>
                </li>
              ))}
            </ul></Card>
          )}
        </TabPanel>
        <TabPanel value="follows">
          {!d?.follows.length ? <Empty title="You don’t follow any sellers" icon="♡">Follow a seller from their profile to see their new listings here.</Empty> : (
            <div className="grid md:grid-cols-[260px_1fr] gap-6 items-start">
              <Card><ul className="divide-y divide-line">
                {d.follows.map((f) => <li key={f.id} className="px-4 py-2.5 text-sm">{flag(f.country)} <Link to="/u/$username" params={{ username: f.username }} className="font-medium hover:text-accent">{f.shop_name ?? f.username}</Link></li>)}
              </ul></Card>
              <Card>
                <p className="px-5 py-3 border-b border-line font-medium">New from sellers you follow</p>
                <ul className="divide-y divide-line">
                  {d.feed.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 px-5 py-2 text-sm">
                      <CardImage src={l.image} alt="" size="small" className="w-9" />
                      <Link to="/card/$id" params={{ id: l.card_id }} className="flex-1 truncate hover:text-accent">{l.name} <span className="text-xs uppercase text-ink-3">{l.set_code}</span></Link>
                      <span className="text-ink-3 text-xs">{CONDITION_LABEL[l.condition]} · {l.username}</span>
                      <span className="tabular w-20 text-right">{money(l.price_cents)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          )}
        </TabPanel>
      </Tabs>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? 'Edit wants list' : 'New wants list'} description="One card per line. Any printing matches unless you add a set code and number." wide>
        {edit && (
          <div className="space-y-4">
            <Field label="Name" htmlFor="wl-name"><Input id="wl-name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Commander upgrades" /></Field>
            <Field label="Cards" htmlFor="wl-text"><Textarea id="wl-text" rows={10} className="font-mono text-sm" value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} placeholder={'4 Lightning Bolt\n1 Sol Ring (CMM) 410'} /></Field>
            <Checkbox label="Notify me when a matching card is listed" checked={edit.alerts} onChange={(v) => setEdit({ ...edit, alerts: v })} />
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></div>
          </div>
        )}
      </Dialog>
    </RequireAuth>
  )
}
