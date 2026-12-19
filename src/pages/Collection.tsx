import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { rpc, useApiQuery } from '@/lib/api'
import { cardRef } from '@/lib/catalogue/client'
import type { CardHit } from '@/lib/catalogue/types'
import { normaliseImportRows, parseCsv } from '@/lib/decklist'
import { CONDITIONS, CONDITION_LABEL, formatDate, useMoney } from '@/lib/format'
import { usePrefs } from '@/lib/store'
import { RequireAuth, useTitle } from '@/components/common'
import { CardPicker, resolveRows } from '@/components/CardPicker'
import { Badge, Button, Card, CardImage, ConditionBadge, Dialog, Empty, Field, Input, LineChart, PageHeader, Select, Skeleton, Stat, toast, toastError } from '@/components/ui'

interface Item { id: string; card_id: string; name: string; set_code: string; set_name: string; image: string | null; rarity: string; collector_number: string; quantity: number; finish: string; condition: string; language: string; purchase_cents: number | null; unit_value_cents: number | null }
interface Summary { value: { value_cents: number; cards: number }; history: { day: string; value_cents: number; cards: number }[]; items: Item[] }

export default function Collection() {
  useTitle('Collection')
  const money = useMoney()
  const lang = usePrefs((p) => p.lang)
  const qc = useQueryClient()
  const q = useApiQuery<Summary>(['collection'], 'collection_summary', undefined, { auth: true })
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState<'value' | 'name' | 'gain'>('value')
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['collection'] })

  const items = useMemo(() => {
    const list = (q.data?.items ?? []).filter((i) => !filter || i.name.toLowerCase().includes(filter.toLowerCase()) || i.set_code === filter.toLowerCase())
    const val = (i: Item) => (i.unit_value_cents ?? 0) * i.quantity
    const gain = (i: Item) => (i.purchase_cents != null ? ((i.unit_value_cents ?? 0) - i.purchase_cents) * i.quantity : -Infinity)
    return [...list].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'gain' ? gain(b) - gain(a) : val(b) - val(a))
  }, [q.data, filter, sort])

  const d = q.data
  const cost = d?.items.reduce((s, i) => s + (i.purchase_cents ?? 0) * i.quantity, 0) ?? 0
  const valueWithCost = d?.items.filter((i) => i.purchase_cents != null).reduce((s, i) => s + (i.unit_value_cents ?? 0) * i.quantity, 0) ?? 0
  const history = d?.history ?? []

  return (
    <RequireAuth>
      <PageHeader title="Collection" subtitle="Track what you own and what it’s worth, valued at the Cardloft price trend." actions={<>
        <Button variant="secondary" onClick={() => setImporting(true)}>Import CSV</Button>
        <Button onClick={() => setAdding(true)}>Add card</Button>
      </>} />
      {q.isLoading ? <Skeleton className="h-60" /> : !d?.items.length ? (
        <Empty title="Your collection is empty" icon="▤">Add cards one by one or import a CSV export from ManaBox, Sorted or a spreadsheet.</Empty>
      ) : (
        <>
          <div className="grid sm:grid-cols-4 gap-3">
            <Stat label="Value" value={money(d.value.value_cents)} />
            <Stat label="Cards" value={d.value.cards.toLocaleString()} />
            <Stat label="Unique printings" value={d.items.length.toLocaleString()} />
            <Stat label="Gain on tracked cost" value={cost ? `${valueWithCost - cost >= 0 ? '+' : ''}${money(valueWithCost - cost)}` : '—'} hint={cost ? `Cost ${money(cost)}` : 'Add purchase prices to see gains'} />
          </div>
          <Card className="p-5 mt-6">
            <p className="font-medium mb-3">Portfolio value</p>
            <LineChart series={[{ label: 'Value', color: 'var(--color-accent)', points: history.map((h) => ({ x: new Date(h.day).getTime(), y: h.value_cents })) }]} format={(v) => money(Math.round(v))} xFormat={(x) => formatDate(new Date(x).toISOString(), lang)} />
            <p className="text-xs text-ink-3 mt-2">A snapshot is taken daily and whenever you change the collection.</p>
          </Card>
          <Card className="mt-6">
            <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-b border-line">
              <Input aria-label="Filter" placeholder="Filter by name or set code" value={filter} onChange={(e) => setFilter(e.target.value)} className="max-w-xs" />
              <Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as 'value')} className="max-w-44">
                <option value="value">Highest value</option><option value="gain">Biggest gain</option><option value="name">Name</option>
              </Select>
              <span className="ml-auto text-sm text-ink-3">{items.length} rows</span>
            </div>
            <ul className="divide-y divide-line text-sm">
              {items.slice(0, 300).map((i) => (
                <li key={i.id} className="flex items-center gap-3 px-5 py-2">
                  <CardImage src={i.image} alt="" size="small" className="w-9 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <Link to="/card/$id" params={{ id: i.card_id }} className="font-medium hover:text-accent truncate block">{i.name}</Link>
                    <span className="text-xs text-ink-3">{i.set_name} · #{i.collector_number} · {i.language.toUpperCase()}</span>
                  </div>
                  <ConditionBadge c={i.condition} />
                  {i.finish !== 'nonfoil' && <Badge tone="accent">{i.finish}</Badge>}
                  <span className="w-10 text-right tabular">{i.quantity}×</span>
                  <span className="w-24 text-right tabular">{i.unit_value_cents != null ? money(i.unit_value_cents * i.quantity) : '—'}</span>
                  <button className="text-ink-3 hover:text-bad px-1" aria-label={`Remove ${i.name}`} onClick={async () => { try { await rpc('collection_remove', { p_id: i.id }); void refresh() } catch (e) { toastError(e) } }}>✕</button>
                </li>
              ))}
            </ul>
            {items.length > 300 && <p className="px-5 py-3 text-xs text-ink-3">Showing the first 300 rows – use the filter to narrow down.</p>}
          </Card>
        </>
      )}
      <AddDialog open={adding} onClose={() => setAdding(false)} onDone={refresh} />
      <ImportDialog open={importing} onClose={() => setImporting(false)} onDone={refresh} />
    </RequireAuth>
  )
}

function AddDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [card, setCard] = useState<CardHit | null>(null)
  const [qty, setQty] = useState('1')
  const [cond, setCond] = useState('NM')
  const [foil, setFoil] = useState('nonfoil')
  const [price, setPrice] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!card) return
    setBusy(true)
    try {
      await rpc('collection_add', { p_items: [{ card: cardRef(card), quantity: Number(qty), condition: cond, finish: foil, language: card.lang, purchase_cents: price ? Math.round(Number(price.replace(',', '.')) * 100) : null }] })
      toast('Added to collection', card.name, 'good')
      onDone()
      onClose()
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Add to collection">
      <div className="space-y-4">
        <CardPicker onPick={setCard} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quantity" htmlFor="c-q"><Input id="c-q" type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label="Condition" htmlFor="c-c"><Select id="c-c" value={cond} onChange={(e) => setCond(e.target.value)}>{CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}</Select></Field>
          <Field label="Finish" htmlFor="c-f"><Select id="c-f" value={foil} onChange={(e) => setFoil(e.target.value)}><option value="nonfoil">Non-foil</option><option value="foil">Foil</option><option value="etched">Etched</option></Select></Field>
          <Field label="Paid per card (EUR, optional)" htmlFor="c-p"><Input id="c-p" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        </div>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!card} loading={busy}>Add</Button></div>
      </div>
    </Dialog>
  )
}

function ImportDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      const rows = normaliseImportRows(parseCsv(text))
      if (!rows.length) throw new Error('No rows found. The first line must be a header (Name, Set code, Collector number, Quantity, …).')
      const resolved = await resolveRows(rows)
      const ok = resolved.filter((r) => r.hit)
      for (let i = 0; i < ok.length; i += 400) {
        await rpc('collection_add', { p_items: ok.slice(i, i + 400).map(({ row, hit }) => ({ card: cardRef(hit!), quantity: row.quantity, condition: row.condition, finish: row.foil ? 'foil' : 'nonfoil', language: row.language, purchase_cents: row.price_cents ?? null })) })
      }
      toast('Import finished', `${ok.length} rows imported${resolved.length - ok.length ? `, ${resolved.length - ok.length} not recognised` : ''}`, ok.length === resolved.length ? 'good' : 'warn')
      onDone()
      onClose()
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Import collection CSV" description="ManaBox, Sorted and generic CSV exports are supported. Columns are matched by name." wide>
      <div className="space-y-4">
        <input type="file" accept=".csv,text/csv" aria-label="CSV file" className="text-sm" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()) }} />
        <textarea aria-label="CSV content" rows={10} className="w-full rounded-xl border border-line-strong bg-surface p-3 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Name,Set code,Collector number,Foil,Quantity,Condition,Language,Purchase price\nSol Ring,cmm,410,normal,1,near_mint,English,1.20'} />
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={run} loading={busy} disabled={!text.trim()}>Import</Button></div>
      </div>
    </Dialog>
  )
}
