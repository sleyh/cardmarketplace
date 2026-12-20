import { useMemo, useState } from 'react'
import { Link, useSearch } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { qk, rpc, useApiQuery, useMe } from '@/lib/api'
import { cardRef } from '@/lib/catalogue/client'
import type { CardHit } from '@/lib/catalogue/types'
import { normaliseImportRows, parseCsv } from '@/lib/decklist'
import { CONDITIONS, CONDITION_LABEL, formatDate, timeAgo, useMoney } from '@/lib/format'
import { usePrefs } from '@/lib/store'
import { RequireAuth, useTitle } from '@/components/common'
import { CardPicker, resolveRows } from '@/components/CardPicker'
import { Badge, Button, Card, CardImage, Checkbox, ConditionBadge, Empty, Field, Input, LineChart, PageHeader, Select, Skeleton, Stat, TabPanel, Tabs, toast, toastError, cx } from '@/components/ui'

interface Dash {
  stats: { sales: number; ratings: number; score: number | null; positive_pct: number | null; avg_ship_days: number | null; active_listings: number } | null
  revenue_by_day: { day: string; revenue: number; orders: number }[]
  to_ship: number; open_offers: number; stock_value: number
  top_cards: { name: string; sold: number; revenue: number }[]
  level: { level: string; vacation: boolean; rules: { fee_bps: number; max_listings: number; max_order_cents: number } }
}
interface Listing { id: string; card_id: string; name: string; set_code: string; collector_number: string; image: string | null; condition: string; language: string; finish: string; quantity: number; price_cents: number; status: string; low_cents: number | null; trend_cents: number | null; trend_foil_cents: number | null; source: string; created_at: string }

export default function SellerDashboard() {
  useTitle('Seller tools')
  const initial = (useSearch({ strict: false }) as { tab?: string }).tab
  const [tab, setTab] = useState(initial && ['overview', 'listings', 'import', 'buylist'].includes(initial) ? initial : 'overview')
  const me = useMe()
  return (
    <RequireAuth>
      <PageHeader title="Seller tools" subtitle="Inventory, pricing, imports, buylist and statistics." actions={<Link to="/sell" className="inline-flex items-center h-10 px-4 rounded-full bg-accent text-white text-sm font-medium">New listing</Link>} />
      <Tabs value={tab} onValueChange={setTab} tabs={[
        { value: 'overview', label: 'Overview' }, { value: 'listings', label: 'Inventory' }, { value: 'import', label: 'CSV import' },
        ...(me.data?.seller_level !== 'private' ? [{ value: 'buylist', label: 'Buylist' }] : []),
      ]}>
        <TabPanel value="overview"><Overview /></TabPanel>
        <TabPanel value="listings"><Inventory /></TabPanel>
        <TabPanel value="import"><Import onDone={() => setTab('listings')} /></TabPanel>
        <TabPanel value="buylist"><BuylistAdmin /></TabPanel>
      </Tabs>
    </RequireAuth>
  )
}

function Overview() {
  const money = useMoney()
  const lang = usePrefs((p) => p.lang)
  const qc = useQueryClient()
  const d = useApiQuery<Dash>(['seller_dashboard'], 'seller_dashboard', undefined, { auth: true })
  if (d.isLoading || !d.data) return <Skeleton className="h-60" />
  const x = d.data
  const lvl = x.level
  const toggleVacation = async () => {
    try {
      await rpc('update_profile', { p: { vacation: !lvl.vacation } })
      toast(lvl.vacation ? 'Welcome back – your listings are visible again' : 'Vacation mode on – your listings are hidden', undefined, 'good')
      void qc.invalidateQueries({ queryKey: ['seller_dashboard'] })
      void qc.invalidateQueries({ queryKey: qk.me })
    } catch (e) { toastError(e) }
  }
  return (
    <div className="space-y-6">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="To ship" value={<Link to="/orders" className="hover:text-accent">{x.to_ship}</Link>} hint="Paid orders waiting for you" />
        <Stat label="Open offers" value={<Link to="/offers" className="hover:text-accent">{x.open_offers}</Link>} />
        <Stat label="Active listings" value={`${x.stats?.active_listings ?? 0} / ${lvl.rules.max_listings.toLocaleString()}`} />
        <Stat label="Stock value" value={money(x.stock_value)} />
        <Stat label="Sales" value={x.stats?.sales ?? 0} />
        <Stat label="Rating" value={x.stats?.score != null ? `${x.stats.score} / 5` : '—'} hint={x.stats?.ratings ? `${x.stats.ratings} ratings · ${x.stats.positive_pct}% positive` : undefined} />
        <Stat label="Average time to ship" value={x.stats?.avg_ship_days != null ? `${x.stats.avg_ship_days} days` : '—'} />
        <Stat label="Seller level" value={<span className="capitalize">{lvl.level}</span>} hint={`${lvl.rules.fee_bps / 100}% commission · max order ${money(lvl.rules.max_order_cents)}`} />
      </div>
      <div className="grid lg:grid-cols-[1fr_320px] gap-6 items-start">
        <Card className="p-5">
          <p className="font-medium mb-3">Revenue, last 60 days</p>
          <LineChart series={[{ label: 'Revenue', color: 'var(--color-accent)', points: x.revenue_by_day.map((r) => ({ x: new Date(r.day).getTime(), y: r.revenue })) }]} format={(v) => money(Math.round(v))} xFormat={(t) => formatDate(new Date(t).toISOString(), lang)} />
        </Card>
        <div className="space-y-4">
          <Card className="p-5">
            <p className="font-medium">Vacation mode</p>
            <p className="text-sm text-ink-3 mt-1">Hides all your listings from search and carts. Open orders are not affected.</p>
            <Button className="mt-3" variant={lvl.vacation ? 'primary' : 'secondary'} onClick={toggleVacation}>{lvl.vacation ? 'End vacation' : 'Start vacation'}</Button>
          </Card>
          <Card className="p-5">
            <p className="font-medium">Best sellers</p>
            {!x.top_cards.length ? <p className="text-sm text-ink-3 mt-2">No sales yet.</p> : (
              <ol className="mt-2 space-y-1 text-sm">{x.top_cards.map((t) => <li key={t.name} className="flex gap-2"><span className="flex-1 truncate">{t.name}</span><span className="text-ink-3">{t.sold}×</span><span className="tabular w-20 text-right">{money(t.revenue)}</span></li>)}</ol>
            )}
          </Card>
          <Card className="p-5 text-sm">
            <p className="font-medium">Levels</p>
            <p className="text-ink-3 mt-1">Private 5% · Professional 4% · Power 3%. Higher levels raise listing and order limits and need (simulated) identity verification.</p>
            <Link to="/settings" className="text-accent mt-2 inline-block">Change level in settings →</Link>
          </Card>
        </div>
      </div>
    </div>
  )
}

function Inventory() {
  const money = useMoney()
  const qc = useQueryClient()
  const q = useApiQuery<Listing[]>(['my_listings'], 'my_listings', undefined, { auth: true })
  const [filter, setFilter] = useState('')
  const [status, setStatus] = useState('active')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [edits, setEdits] = useState<Record<string, { price?: string; qty?: string }>>({})
  const [basis, setBasis] = useState<'trend' | 'current'>('trend')
  const [pct, setPct] = useState('0')
  const [busy, setBusy] = useState(false)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['my_listings'] }); void qc.invalidateQueries({ queryKey: ['seller_dashboard'] }) }

  const rows = useMemo(() => (q.data ?? []).filter((l) => (status === 'all' || l.status === status) && (!filter || l.name.toLowerCase().includes(filter.toLowerCase()) || l.set_code === filter.toLowerCase())), [q.data, filter, status])
  const shown = rows.slice(0, 400)

  const saveRow = async (l: Listing) => {
    const e = edits[l.id]
    if (!e) return
    try {
      await rpc('update_listing', { p_id: l.id, p_patch: { ...(e.price ? { price_cents: Math.round(Number(e.price.replace(',', '.')) * 100) } : {}), ...(e.qty ? { quantity: Number(e.qty) } : {}) } })
      setEdits((x) => { const n = { ...x }; delete n[l.id]; return n })
      refresh()
    } catch (err) { toastError(err) }
  }
  const setStatusFor = async (ids: string[], s: string) => {
    try {
      for (const id of ids) await rpc('update_listing', { p_id: id, p_patch: { status: s } })
      toast(`${ids.length} listing(s) ${s === 'removed' ? 'removed' : s === 'paused' ? 'paused' : 'activated'}`, undefined, 'good')
      setSel(new Set())
      refresh()
    } catch (err) { toastError(err) }
  }
  const mass = async () => {
    setBusy(true)
    try {
      const r = await rpc<{ updated: number }>('mass_price_update', { p_basis: basis, p_pct: Number(pct), p_listing_ids: sel.size ? [...sel] : null })
      toast('Prices updated', `${r.updated} listings`, 'good')
      refresh()
    } catch (err) { toastError(err) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <Repricer selected={[...sel]} onDone={refresh} />
      <Card className="p-4 flex flex-wrap items-end gap-3">
        <Field label="Mass price update" htmlFor="mp-basis">
          <Select id="mp-basis" value={basis} onChange={(e) => setBasis(e.target.value as 'trend')}><option value="trend">Price trend</option><option value="current">Current price</option></Select>
        </Field>
        <Field label="Adjust by %" htmlFor="mp-pct"><Input id="mp-pct" type="number" min={-90} max={500} value={pct} onChange={(e) => setPct(e.target.value)} className="w-24" /></Field>
        <Button onClick={mass} loading={busy}>Apply to {sel.size ? `${sel.size} selected` : 'all listings'}</Button>
        <p className="text-xs text-ink-3 basis-full">Example: “Price trend −5%” undercuts the market slightly. Listings without a trend keep their current price as the basis.</p>
      </Card>
      <Card>
        <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-b border-line">
          <Input aria-label="Filter listings" placeholder="Filter by name or set code" value={filter} onChange={(e) => setFilter(e.target.value)} className="max-w-xs" />
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="max-w-36">
            <option value="active">Active</option><option value="paused">Paused</option><option value="sold_out">Sold out</option><option value="all">All</option>
          </Select>
          {sel.size > 0 && (<>
            <Button size="sm" variant="secondary" onClick={() => setStatusFor([...sel], 'paused')}>Pause</Button>
            <Button size="sm" variant="secondary" onClick={() => setStatusFor([...sel], 'active')}>Activate</Button>
            <Button size="sm" variant="ghost" onClick={() => setStatusFor([...sel], 'removed')}>Remove</Button>
          </>)}
          <span className="ml-auto text-sm text-ink-3">{rows.length} listings</span>
        </div>
        {q.isLoading ? <div className="p-5"><Skeleton className="h-60" /></div> : !rows.length ? <div className="p-5"><Empty title="No listings here" icon="▦">Create a listing or import a CSV.</Empty></div> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-ink-3"><tr className="border-b border-line">
                <th className="px-3 py-2"><input type="checkbox" aria-label="Select all" checked={sel.size === shown.length && shown.length > 0} onChange={(e) => setSel(e.target.checked ? new Set(shown.map((l) => l.id)) : new Set())} /></th>
                <th className="py-2">Card</th><th>Cond.</th><th className="text-right">Low / trend</th><th className="text-right">Price</th><th className="text-right">Qty</th><th></th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {shown.map((l) => {
                  const trend = l.finish === 'nonfoil' ? l.trend_cents : l.trend_foil_cents
                  const e = edits[l.id]
                  return (
                    <tr key={l.id} className={cx(l.status !== 'active' && 'opacity-60')}>
                      <td className="px-3"><input type="checkbox" aria-label={`Select ${l.name}`} checked={sel.has(l.id)} onChange={(ev) => { const n = new Set(sel); if (ev.target.checked) n.add(l.id); else n.delete(l.id); setSel(n) }} /></td>
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-2 min-w-48">
                          <CardImage src={l.image} alt="" size="small" className="w-8 shrink-0" />
                          <div className="min-w-0"><Link to="/card/$id" params={{ id: l.card_id }} className="font-medium hover:text-accent truncate block">{l.name}</Link><span className="text-xs text-ink-3 uppercase">{l.set_code} #{l.collector_number} · {l.language}{l.finish !== 'nonfoil' ? ` · ${l.finish}` : ''}</span></div>
                        </div>
                      </td>
                      <td><ConditionBadge c={l.condition} /></td>
                      <td className="text-right tabular text-ink-3 whitespace-nowrap">{l.low_cents != null ? money(l.low_cents) : '—'} / {trend != null ? money(trend) : '—'}</td>
                      <td className="text-right"><Input aria-label={`Price of ${l.name}`} className="w-24 h-8 text-right ml-auto" value={e?.price ?? (l.price_cents / 100).toFixed(2)} onChange={(ev) => setEdits({ ...edits, [l.id]: { ...e, price: ev.target.value } })} onBlur={() => void saveRow(l)} /></td>
                      <td className="text-right"><Input aria-label={`Quantity of ${l.name}`} type="number" min={0} className="w-16 h-8 text-right ml-auto" value={e?.qty ?? String(l.quantity)} onChange={(ev) => setEdits({ ...edits, [l.id]: { ...e, qty: ev.target.value } })} onBlur={() => void saveRow(l)} /></td>
                      <td className="px-3 text-right">{l.source !== 'manual' && <Badge>{l.source}</Badge>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {rows.length > shown.length && <p className="px-5 py-3 text-xs text-ink-3">Showing 400 of {rows.length}. Use the filter to find more.</p>}
          </div>
        )}
      </Card>
    </div>
  )
}

function Import({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [pricing, setPricing] = useState<'csv' | 'trend'>('csv')
  const [preview, setPreview] = useState<{ ok: number; missing: string[]; rows: { card: ReturnType<typeof cardRef>; listing: Record<string, unknown> }[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const analyse = async () => {
    setBusy(true)
    try {
      const rows = normaliseImportRows(parseCsv(text))
      if (!rows.length) throw new Error('No rows found. The first line must be a header.')
      const resolved = await resolveRows(rows)
      const out: { card: ReturnType<typeof cardRef>; listing: Record<string, unknown> }[] = []
      const missing: string[] = []
      for (const { row, hit } of resolved) {
        if (!hit) { missing.push(row.name); continue }
        const ref = row.foil ? hit.eurFoil ?? hit.eur : hit.eur
        const price = pricing === 'csv' && row.price_cents ? row.price_cents : ref ? Math.max(2, ref) : row.price_cents ?? 0
        if (!price) { missing.push(`${row.name} (no price)`); continue }
        out.push({ card: cardRef(hit), listing: { condition: row.condition, language: row.language, finish: row.foil ? 'foil' : 'nonfoil', quantity: row.quantity, price_cents: price, signed: Boolean(row.signed), altered: Boolean(row.altered), comment: row.comment ?? '' } })
      }
      setPreview({ ok: out.length, missing, rows: out })
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  const commit = async () => {
    if (!preview) return
    setBusy(true)
    try {
      let n = 0
      for (let i = 0; i < preview.rows.length; i += 1000) {
        const r = await rpc<{ imported: number }>('bulk_import_listings', { p_rows: preview.rows.slice(i, i + 1000) })
        n += r.imported
      }
      toast('Import complete', `${n} listings created`, 'good')
      setPreview(null)
      setText('')
      void qc.invalidateQueries({ queryKey: ['my_listings'] })
      onDone()
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  return (
    <div className="grid lg:grid-cols-[1fr_320px] gap-6 items-start">
      <Card className="p-5 space-y-4">
        <p className="text-sm rounded-xl bg-accent-soft/60 text-accent-strong px-3 py-2"><b>Moving your shop?</b> Export your stock from your current marketplace and upload it here – a Cardmarket stock export (semicolon CSV with <code className="font-mono text-xs">idProduct</code>) is matched to the exact printing.</p>
        <p className="text-sm text-ink-2">Also works with ManaBox, Sorted, Moxfield or a spreadsheet. Columns are recognised by name: <code className="font-mono text-xs">Name, Set code, Collector number, Quantity, Condition, Language, Foil, Price</code>. A Scryfall ID column is used when present.</p>
        <input type="file" accept=".csv,text/csv" aria-label="CSV file" className="text-sm" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setText(await f.text()); setPreview(null) } }} />
        <textarea aria-label="CSV content" rows={12} className="w-full rounded-xl border border-line-strong bg-surface p-3 font-mono text-xs" value={text} onChange={(e) => { setText(e.target.value); setPreview(null) }} placeholder={'Name,Set code,Collector number,Foil,Quantity,Condition,Language,Price\nSol Ring,cmm,410,normal,2,near_mint,English,1.50'} />
        <div className="flex flex-wrap items-center gap-4">
          <Checkbox label="Use Scryfall reference price instead of the CSV price" checked={pricing === 'trend'} onChange={(v) => setPricing(v ? 'trend' : 'csv')} />
          <Button className="ml-auto" variant="secondary" onClick={analyse} loading={busy && !preview} disabled={!text.trim()}>Check file</Button>
        </div>
      </Card>
      <Card className="p-5">
        <p className="font-medium">Preview</p>
        {!preview ? <p className="text-sm text-ink-3 mt-2">Check a file to see what will be imported.</p> : (
          <div className="mt-2 space-y-3 text-sm">
            <p><span className="font-semibold">{preview.ok}</span> listings ready</p>
            {preview.missing.length > 0 && <div><p className="text-warn">{preview.missing.length} rows skipped</p><p className="text-xs text-ink-3 max-h-32 overflow-auto">{preview.missing.slice(0, 50).join(', ')}</p></div>}
            <Button className="w-full" onClick={commit} loading={busy} disabled={!preview.ok}>Create {preview.ok} listings</Button>
          </div>
        )}
      </Card>
    </div>
  )
}

interface BEntry { id: string; card_id: string; name: string; image: string | null; set_code: string; finish: string; min_condition: string; price_cents: number; max_quantity: number }
interface BSub { id: string; name: string; quantity: number; price_cents: number; status: string; shop: string; seller: string; created_at: string }

function BuylistAdmin() {
  const money = useMoney()
  const qc = useQueryClient()
  const me = useMe()
  const entries = useApiQuery<BEntry[]>(['my_buylist_entries'], 'my_buylist_entries', undefined, { auth: true })
  const subs = useApiQuery<BSub[]>(['my_buylist_submissions'], 'my_buylist_submissions', undefined, { auth: true })
  const [card, setCard] = useState<CardHit | null>(null)
  const [price, setPrice] = useState('')
  const [max, setMax] = useState('4')
  const [cond, setCond] = useState('EX')
  const [foil, setFoil] = useState('nonfoil')
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['my_buylist_entries'] }); void qc.invalidateQueries({ queryKey: ['my_buylist_submissions'] }); void qc.invalidateQueries({ queryKey: qk.me }) }
  const add = async () => {
    if (!card) return
    try {
      await rpc('save_buylist_entry', { p_card: cardRef(card), p_finish: foil, p_min_condition: cond, p_price_cents: Math.round(Number(price.replace(',', '.')) * 100), p_max_quantity: Number(max) })
      toast('Buylist entry saved', card.name, 'good')
      refresh()
    } catch (e) { toastError(e) }
  }
  const incoming = subs.data?.filter((s) => s.shop === me.data?.username) ?? []
  return (
    <div className="grid lg:grid-cols-[340px_1fr] gap-6 items-start">
      <Card className="p-5 space-y-3">
        <p className="font-medium">Add a card you buy</p>
        <CardPicker onPick={setCard} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="You pay (EUR)" htmlFor="b-p"><Input id="b-p" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={card?.eur ? ((card.eur * 0.6) / 100).toFixed(2) : ''} /></Field>
          <Field label="Max quantity" htmlFor="b-m"><Input id="b-m" type="number" min={1} value={max} onChange={(e) => setMax(e.target.value)} /></Field>
          <Field label="Min condition" htmlFor="b-c"><Select id="b-c" value={cond} onChange={(e) => setCond(e.target.value)}>{CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}</Select></Field>
          <Field label="Finish" htmlFor="b-f"><Select id="b-f" value={foil} onChange={(e) => setFoil(e.target.value)}><option value="nonfoil">Non-foil</option><option value="foil">Foil</option></Select></Field>
        </div>
        <Button className="w-full" onClick={add} disabled={!card || !price}>Save entry</Button>
      </Card>
      <div className="space-y-6">
        <Card>
          <p className="px-5 py-3 border-b border-line font-medium">Incoming submissions</p>
          {!incoming.length ? <p className="px-5 py-4 text-sm text-ink-3">No submissions yet.</p> : (
            <ul className="divide-y divide-line text-sm">
              {incoming.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                  <span className="flex-1">{s.quantity}× {s.name} <span className="text-ink-3">from {s.seller} · {timeAgo(s.created_at)}</span></span>
                  <span className="tabular">{money(s.quantity * s.price_cents)}</span>
                  {s.status === 'submitted' ? (<>
                    <Button size="sm" onClick={async () => { try { await rpc('buylist_settle', { p_submission: s.id, p_accept: true }); toast('Paid (simulated)', undefined, 'good'); refresh() } catch (e) { toastError(e) } }}>Received – pay</Button>
                    <Button size="sm" variant="ghost" onClick={async () => { try { await rpc('buylist_settle', { p_submission: s.id, p_accept: false }); refresh() } catch (e) { toastError(e) } }}>Reject</Button>
                  </>) : <Badge tone={s.status === 'paid' ? 'good' : 'bad'}>{s.status}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <p className="px-5 py-3 border-b border-line font-medium">Your buylist ({entries.data?.length ?? 0})</p>
          <ul className="divide-y divide-line text-sm">
            {entries.data?.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-5 py-2">
                <CardImage src={e.image} alt="" size="small" className="w-8" />
                <span className="flex-1 truncate">{e.name} <span className="text-xs uppercase text-ink-3">{e.set_code}</span></span>
                {e.finish !== 'nonfoil' && <Badge tone="accent">{e.finish}</Badge>}
                <span className="text-xs text-ink-3">{e.min_condition}+ · max {e.max_quantity}</span>
                <span className="tabular w-20 text-right">{money(e.price_cents)}</span>
                <button className="text-ink-3 hover:text-bad px-1" aria-label={`Remove ${e.name}`} onClick={async () => { await rpc('delete_buylist_entry', { p_id: e.id }); refresh() }}>✕</button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  )
}

interface RepriceRow { id: string; name: string; set_code: string; condition: string; finish: string; old_cents: number; new_cents: number; low_cents: number | null; trend_cents: number | null }

// Competitor-aware repricing with a preview before anything changes.
function Repricer({ selected, onDone }: { selected: string[]; onDone: () => void }) {
  const money = useMoney()
  const [mode, setMode] = useState<'undercut' | 'match' | 'trend'>('undercut')
  const [undercut, setUndercut] = useState('0.05')
  const [floor, setFloor] = useState('0.20')
  const [pct, setPct] = useState('100')
  const [preview, setPreview] = useState<{ changed: number; rows: RepriceRow[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const cents = (v: string) => Math.max(0, Math.round(Number(v.replace(',', '.')) * 100) || 0)
  const run = async (apply: boolean) => {
    setBusy(true)
    try {
      const r = await rpc<{ changed: number; rows: RepriceRow[] }>('reprice_listings', {
        p_mode: mode, p_undercut_cents: cents(undercut), p_floor_cents: Math.max(2, cents(floor)), p_trend_pct: Number(pct) || 100,
        p_only_ids: selected.length ? selected : null, p_apply: apply,
      })
      if (apply) { toast('Prices updated', `${r.changed} listings repriced`, 'good'); setPreview(null); onDone() } else setPreview(r)
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  return (
    <Card className="p-4 space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Repricing rule" htmlFor="rp-mode">
          <Select id="rp-mode" value={mode} onChange={(e) => { setMode(e.target.value as 'undercut'); setPreview(null) }}>
            <option value="undercut">Undercut the cheapest comparable offer</option>
            <option value="match">Match the cheapest comparable offer</option>
            <option value="trend">Follow the price trend</option>
          </Select>
        </Field>
        {mode === 'undercut' && <Field label="By (€)" htmlFor="rp-under"><Input id="rp-under" inputMode="decimal" value={undercut} onChange={(e) => { setUndercut(e.target.value); setPreview(null) }} className="w-24" /></Field>}
        {mode === 'trend' && <Field label="% of trend" htmlFor="rp-pct"><Input id="rp-pct" type="number" min={1} max={500} value={pct} onChange={(e) => { setPct(e.target.value); setPreview(null) }} className="w-24" /></Field>}
        <Field label="Never below (€)" htmlFor="rp-floor"><Input id="rp-floor" inputMode="decimal" value={floor} onChange={(e) => { setFloor(e.target.value); setPreview(null) }} className="w-24" /></Field>
        <Button variant="secondary" onClick={() => run(false)} loading={busy && !preview}>Preview {selected.length ? `${selected.length} selected` : 'all listings'}</Button>
        {preview && preview.changed > 0 && <Button onClick={() => run(true)} loading={busy}>Apply {preview.changed} change{preview.changed > 1 ? 's' : ''}</Button>}
      </div>
      <p className="text-xs text-ink-3">Comparable = same printing, finish and language, in the same or better condition, from other sellers. Listings without a comparable offer keep their price.</p>
      {preview && (preview.changed === 0 ? <p className="text-sm text-ink-2">Nothing to change – your prices already follow this rule.</p> : (
        <div className="max-h-72 overflow-auto rounded-xl border border-line">
          <table className="w-full text-sm">
            <thead className="bg-sunken text-left text-xs text-ink-3 sticky top-0"><tr><th className="px-3 py-2">Card</th><th className="px-3 py-2 text-right">Cheapest other</th><th className="px-3 py-2 text-right">Now</th><th className="px-3 py-2 text-right">New</th></tr></thead>
            <tbody className="divide-y divide-line">
              {preview.rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-1.5"><span className="font-medium">{r.name}</span> <span className="text-ink-3 text-xs">{r.set_code.toUpperCase()} · {r.condition}{r.finish !== 'nonfoil' ? ` · ${r.finish}` : ''}</span></td>
                  <td className="px-3 py-1.5 text-right tabular text-ink-3">{r.low_cents != null ? money(r.low_cents) : '—'}</td>
                  <td className="px-3 py-1.5 text-right tabular text-ink-3 line-through">{money(r.old_cents)}</td>
                  <td className={cx('px-3 py-1.5 text-right tabular font-medium', r.new_cents < r.old_cents ? 'text-good' : 'text-accent-strong')}>{money(r.new_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {preview.changed > preview.rows.length && <p className="px-3 py-2 text-xs text-ink-3">Showing {preview.rows.length} of {preview.changed}.</p>}
        </div>
      ))}
    </Card>
  )
}
