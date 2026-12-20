import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '@/lib/i18n'
import { Link } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { rpc, useApiQuery, useMe } from '@/lib/api'
import { parseDeckList } from '@/lib/decklist'
import { catalogue } from '@/lib/catalogue/client'
import { cardImage } from '@/lib/catalogue/query'
import { CONDITION_LABEL, LANGUAGES, flag, useMoney } from '@/lib/format'
import { useAddWant, useInvalidateWants } from '@/lib/wants'
import { RequireAuth, useTitle } from '@/components/common'
import { Badge, Button, Card, CardImage, Checkbox, Chip, Dialog, Empty, Field, Input, PageHeader, Segmented, Select, Skeleton, Stepper, TabPanel, Tabs, Textarea, cx, toast, toastError } from '@/components/ui'
import { resolveDeck, type WantItem } from '@/components/wizard'
import { BasketPanel, availability, useBestBasket } from '@/components/basket'

type Item = WantItem & { id: string }
interface WantList { id: string; name: string; alerts: boolean; items: Item[] }
interface Lists {
  wants: WantList[]
  watchlist: { card_id: string; name: string; low: number | null; created_at: string }[]
  alerts: { id: string; card_id: string; name: string; finish: string | null; target_cents: number; triggered_at: string | null }[]
  follows: { id: string; username: string; country: string; shop_name: string | null }[]
  feed: { id: string; card_id: string; name: string; image: string | null; set_code: string; price_cents: number; condition: string; username: string }[]
}

const MIN_COND = [['NM', 'Near Mint+'], ['EX', 'Excellent+'], ['GD', 'Good+'], ['LP', 'Light Played+'], ['PL', 'Played+'], ['PO', 'Any condition']] as const

function QuickAdd({ list }: { list: string | null }) {
  const t = useT()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const add = useAddWant()
  const inputRef = useRef<HTMLInputElement>(null)
  const sugg = useQuery({ queryKey: ['want-suggest', q], queryFn: () => catalogue.suggest(q), enabled: q.trim().length >= 2, staleTime: 60_000 })
  const items = q.trim().length >= 2 ? (sugg.data ?? []).slice(0, 6) : []
  const pick = async (it: { id: string; name: string }) => {
    setQ('')
    await add({ id: it.id, name: it.name }, { list, silent: true })
    toast(t('Added to your wants'), it.name, 'good')
    inputRef.current?.focus()
  }
  return (
    <div className="relative">
      <svg viewBox="0 0 24 24" className="absolute left-4 top-1/2 -translate-y-1/2 size-5 text-ink-3 pointer-events-none" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 5v14M5 12h14" strokeLinecap="round" /></svg>
      <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setActive(0) }} placeholder={t('Add a card – type a name…')} aria-label="Add a card to wants"
        role="combobox" aria-expanded={items.length > 0} aria-controls="want-suggest" aria-autocomplete="list"
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
          if (e.key === 'Enter' && items[active]) { e.preventDefault(); void pick(items[active]) }
          if (e.key === 'Escape') setQ('')
        }}
        className="w-full h-14 rounded-2xl border border-line-strong bg-surface pl-12 pr-4 text-base placeholder:text-ink-3 focus:outline-none focus:border-accent focus:ring-4 focus:ring-accent/15 shadow-[var(--shadow-soft)]" />
      {items.length > 0 && (
        <ul id="want-suggest" role="listbox" className="absolute z-30 mt-2 w-full rounded-2xl border border-line bg-surface p-1.5 shadow-[var(--shadow-lift)] anim-pop">
          {items.map((it, i) => (
            <li key={it.id} role="option" aria-selected={i === active}>
              <button type="button" onMouseEnter={() => setActive(i)} onClick={() => void pick(it)}
                className={cx('w-full flex items-center gap-3 rounded-xl px-2 py-1.5 text-left text-sm', i === active ? 'bg-sunken' : '')}>
                <img src={cardImage(it.id, 'small')} alt="" className="w-8 rounded-[3px]" loading="lazy" width={146} height={204} />
                <span className="flex-1 truncate font-medium">{it.name}</span>
                <span className="text-xs text-accent font-medium">+ Want</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function MaxPrice({ value, name, onChange }: { value: number | null; name: string; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value != null ? (value / 100).toFixed(2) : '')
  useEffect(() => setText(value != null ? (value / 100).toFixed(2) : ''), [value])
  const commit = () => {
    const v = text.trim() ? Math.round(Number(text.replace(',', '.')) * 100) : null
    if (v !== value && (v == null || v > 0)) onChange(v)
  }
  return (
    <label className={cx('inline-flex items-center h-8 rounded-full border px-3 text-xs gap-1', value != null ? 'border-ink' : 'border-line-strong')}>
      <span className="text-ink-3">max €</span>
      <input aria-label={`Maximum price for ${name}`} inputMode="decimal" value={text} placeholder="any" onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className="w-12 bg-transparent outline-none tabular" />
    </label>
  )
}

function ItemRow({ item, avail, onPatch, onRemove }: {
  item: Item; avail?: { n: number; sellers: number; low: number | null }
  onPatch: (patch: Record<string, unknown>) => void; onRemove: () => void
}) {
  const t = useT()
  const money = useMoney()
  const img = item.preview_card_id ?? item.card_id ?? undefined
  const exact = Boolean(item.card_id)
  return (
    <li className="group flex gap-4 p-4 anim-fade">
      <Link to="/card/$id" params={{ id: img ?? '' }} className="shrink-0 w-16 sm:w-[72px]" tabIndex={-1} aria-hidden>
        <div className="holo rounded-[4.75%/3.4%]"><CardImage id={img} alt="" size="small" /></div>
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <Link to="/card/$id" params={{ id: img ?? '' }} className="font-semibold tracking-tight hover:text-accent truncate block">{item.name}</Link>
            <p className="text-xs mt-0.5">
              {!avail ? <span className="text-ink-3">checking offers…</span> : avail.low == null
                ? <span className="text-warn font-medium">{t('No matching offers right now – we’ll notify you')}</span>
                : <span className="text-ink-3">from <span className="text-ink font-semibold tabular">{money(avail.low)}</span> · {avail.sellers} seller{avail.sellers === 1 ? '' : 's'}</span>}
            </p>
          </div>
          <Stepper size="sm" value={item.quantity} onChange={(v) => onPatch({ quantity: v })} max={999} label={`quantity of ${item.name}`} />
          <button type="button" onClick={onRemove} aria-label={`Remove ${item.name}`} className="size-8 rounded-full flex items-center justify-center text-ink-3 hover:bg-sunken hover:text-bad">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {item.oracle_id && (
            <Segmented size="sm" label={`Printing for ${item.name}`} value={exact ? 'exact' : 'any'} onChange={(v) => onPatch({ exact: v === 'exact' })}
              options={[{ value: 'any', label: 'Any printing' }, { value: 'exact', label: 'This printing' }]} />
          )}
          <Select aria-label={`Minimum condition for ${item.name}`} value={item.min_condition ?? 'EX'} onChange={(e) => onPatch({ min_condition: e.target.value })} className="!h-8 !w-auto !rounded-full text-xs">
            {MIN_COND.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <Chip className="!h-8 !text-xs" active={item.finish === 'foil'} onClick={() => onPatch({ finish: item.finish === 'foil' ? '' : 'foil' })}>✦ Foil only</Chip>
          <Select aria-label={`Language for ${item.name}`} value={item.language ?? ''} onChange={(e) => onPatch({ language: e.target.value })} className="!h-8 !w-auto !rounded-full text-xs">
            <option value="">{t('Any language')}</option>{Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <MaxPrice value={item.max_price_cents ?? null} name={item.name} onChange={(v) => onPatch({ max_price_cents: v ?? '' })} />
        </div>
      </div>
    </li>
  )
}

export default function Wants() {
  const t = useT()
  useTitle('Wants')
  const money = useMoney()
  const qc = useQueryClient()
  const me = useMe()
  const invalidate = useInvalidateWants()
  const q = useApiQuery<Lists>(['my_lists'], 'my_lists', undefined, { auth: true })
  const [tab, setTab] = useState('wants')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [country, setCountry] = useState('DE')
  const [paste, setPaste] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ id: string | null; name: string; alerts: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['my_lists'] })
  useEffect(() => { if (me.data?.country) setCountry(me.data.country) }, [me.data?.country])

  const d = q.data
  const list = d?.wants.find((w) => w.id === activeId) ?? d?.wants[0] ?? null
  const rawItems = useMemo(() => list?.items ?? [], [list])
  // older items without a preview printing: look one up by name for the image
  const missingNames = useMemo(() => [...new Set(rawItems.filter((i) => !i.preview_card_id && !i.card_id).map((i) => i.name))], [rawItems])
  const previews = useQuery({ queryKey: ['want-previews', missingNames], queryFn: () => catalogue.byName(missingNames), enabled: missingNames.length > 0, staleTime: Infinity })
  const items = useMemo(() => rawItems.map((i) => (i.preview_card_id || i.card_id || !previews.data?.[i.name] ? i : { ...i, preview_card_id: previews.data[i.name].id })), [rawItems, previews.data])
  const basket = useBestBasket(items, country)
  const avail = useMemo(() => (basket.offers.length || !basket.loading ? availability(basket.wants, basket.offers) : []), [basket.wants, basket.offers, basket.loading])

  const patchItem = async (id: string, patch: Record<string, unknown>) => {
    // optimistic: update the cached list immediately, then persist
    qc.setQueriesData<Lists>({ queryKey: ['my_lists'] }, (old) => old && {
      ...old,
      wants: old.wants.map((w) => ({ ...w, items: w.items.map((i) => {
        if (i.id !== id) return i
        const n = { ...i, ...patch } as Item & { exact?: boolean }
        if ('exact' in patch) n.card_id = patch.exact ? i.card_id ?? i.preview_card_id ?? null : null
        if ('finish' in patch) n.finish = (patch.finish as string) || null
        if ('language' in patch) n.language = (patch.language as string) || null
        if ('max_price_cents' in patch) n.max_price_cents = patch.max_price_cents === '' ? null : (patch.max_price_cents as number)
        delete n.exact
        return n
      }) })),
    })
    try { await rpc('update_want_item', { p_id: id, p_patch: patch }); invalidate() } catch (e) { toastError(e); void refresh() }
  }
  const removeItem = async (it: Item) => {
    qc.setQueriesData<Lists>({ queryKey: ['my_lists'] }, (old) => old && { ...old, wants: old.wants.map((w) => ({ ...w, items: w.items.filter((i) => i.id !== it.id) })) })
    try {
      await rpc('remove_want_item', { p_id: it.id })
      invalidate()
      toast(t('Removed from wants'), it.name)
    } catch (e) { toastError(e); void refresh() }
  }

  const importPaste = async () => {
    if (paste == null) return
    setBusy(true)
    try {
      const { items: found, unknown } = await resolveDeck(parseDeckList(paste))
      const merged = new Map<string, WantItem>()
      const key = (i: WantItem) => `${i.card_id ?? 'o:' + i.oracle_id}:${i.finish ?? ''}`
      for (const i of [...items, ...found.map((f) => ({ ...f, min_condition: 'EX' }))]) {
        const k = key(i)
        const prev = merged.get(k)
        if (prev) prev.quantity += i.quantity
        else merged.set(k, { ...i })
      }
      const lid = await rpc<string>('save_want_list', { p_id: list?.id ?? null, p_name: list?.name ?? 'My wants', p_items: [...merged.values()].map(({ id: _id, ...rest }) => rest), p_alerts: list?.alerts ?? true })
      setActiveId(lid)
      toast(`${found.reduce((n, i) => n + i.quantity, 0)} cards added`, unknown.length ? `Not recognised: ${unknown.join(', ')}` : undefined, unknown.length ? 'warn' : 'good')
      setPaste(null)
      invalidate()
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }

  const saveList = async () => {
    if (!edit) return
    setBusy(true)
    try {
      const cur = d?.wants.find((w) => w.id === edit.id)
      const lid = await rpc<string>('save_want_list', { p_id: edit.id, p_name: edit.name.trim() || 'My wants', p_items: (cur?.items ?? []).map(({ id: _id, ...rest }) => rest), p_alerts: edit.alerts })
      setActiveId(lid)
      setEdit(null)
      invalidate()
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }

  const units = items.reduce((n, i) => n + i.quantity, 0)
  return (
    <RequireAuth>
      <PageHeader title={t('Wants')} subtitle={t('Everything you’re looking for, in one place. We keep the best basket ready – with as few packages as possible.')} />
      <Tabs value={tab} onValueChange={setTab} tabs={[
        { value: 'wants', label: `Wants${d ? ` · ${d.wants.reduce((n, w) => n + w.items.length, 0)}` : ''}` },
        { value: 'watch', label: `Watchlist${d ? ` · ${d.watchlist.length}` : ''}` },
        { value: 'alerts', label: `Price alerts${d ? ` · ${d.alerts.length}` : ''}` },
        { value: 'follows', label: `Following${d ? ` · ${d.follows.length}` : ''}` },
      ]}>
        <TabPanel value="wants">
          {q.isLoading ? <Skeleton className="h-64 rounded-[var(--radius-card)]" /> : (
            <div className="grid lg:grid-cols-[minmax(0,1fr)_420px] gap-6 items-start">
              <div className="space-y-4 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {(d?.wants.length ?? 0) > 1 && (
                    <Segmented label="Wants list" value={list?.id ?? ''} onChange={setActiveId} options={d!.wants.map((w) => ({ value: w.id, label: `${w.name} · ${w.items.length}` }))} />
                  )}
                  <div className="ml-auto flex gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setPaste('')}>{t('Paste a list')}</Button>
                    {list && <Button variant="ghost" size="sm" onClick={() => setEdit({ id: list.id, name: list.name, alerts: list.alerts })}>{t('List settings')}</Button>}
                    <Button variant="ghost" size="sm" onClick={() => setEdit({ id: null, name: '', alerts: true })}>{t('New list')}</Button>
                  </div>
                </div>
                <QuickAdd list={list?.id ?? null} />
                {!items.length ? (
                  <div className="rounded-[var(--radius-card)] border border-dashed border-line-strong p-10 text-center">
                    <div className="mx-auto size-14 rounded-2xl bg-accent-soft text-accent flex items-center justify-center text-2xl" aria-hidden>♥</div>
                    <p className="mt-4 text-lg font-semibold tracking-tight">{t('Your wants list is empty')}</p>
                    <p className="mt-1 text-sm text-ink-3 max-w-md mx-auto">{t('Add cards above, tap the heart on any card in the marketplace, or paste a deck list. We build the basket with the fewest packages for you.')}</p>
                    <div className="mt-5 flex justify-center gap-2">
                      <Link to="/search" className="inline-flex items-center h-10 px-5 rounded-full bg-ink text-bg text-sm font-medium">{t('Browse cards')}</Link>
                      <Button variant="secondary" onClick={() => setPaste('')}>{t('Paste a deck list')}</Button>
                    </div>
                  </div>
                ) : (
                  <Card className="overflow-hidden">
                    <div className="flex items-center gap-3 px-4 py-3 border-b border-line text-sm">
                      <span className="font-semibold">{list?.name}</span>
                      <span className="text-ink-3">{units} card{units === 1 ? '' : 's'} · {items.length} different</span>
                      <span className="ml-auto text-xs text-ink-3">{list?.alerts ? '🔔 alerts on' : 'alerts off'}</span>
                    </div>
                    <ul className="divide-y divide-line">
                      {items.map((it, i) => <ItemRow key={it.id} item={it} avail={avail[i]} onPatch={(p) => void patchItem(it.id, p)} onRemove={() => void removeItem(it)} />)}
                    </ul>
                  </Card>
                )}
              </div>
              <div className="lg:sticky lg:top-24">
                <BasketPanel basket={basket} country={country} onCountry={setCountry} />
                {list && items.length > 0 && <p className="mt-3 text-xs text-ink-3 text-center">Prefer to tweak filters? <Link to="/wizard" search={{ list: list.id }} className="text-accent hover:underline">{t('Open in the shopping wizard')}</Link></p>}
              </div>
            </div>
          )}
        </TabPanel>
        <TabPanel value="watch">
          {!d?.watchlist.length ? <Empty title={t('Your watchlist is empty')} icon="☆">Use “Watch” on a product page to keep an eye on a card.</Empty> : (
            <Card><ul className="divide-y divide-line">
              {d.watchlist.map((w) => (
                <li key={w.card_id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <CardImage id={w.card_id} alt="" size="small" className="w-9" />
                  <Link to="/card/$id" params={{ id: w.card_id }} className="flex-1 font-medium hover:text-accent">{w.name}</Link>
                  <span className="text-ink-3">from</span><span className="tabular w-20 text-right">{w.low != null ? money(w.low) : '—'}</span>
                  <Button size="sm" variant="ghost" onClick={async () => { await rpc('toggle_watch', { p_card: w.card_id, p_name: w.name }); void refresh() }}>{t('Remove')}</Button>
                </li>
              ))}
            </ul></Card>
          )}
        </TabPanel>
        <TabPanel value="alerts">
          {!d?.alerts.length ? <Empty title={t('No price alerts')} icon="⏰">Set an alert on a product page and we’ll notify you when a listing drops below your target.</Empty> : (
            <Card><ul className="divide-y divide-line">
              {d.alerts.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <Link to="/card/$id" params={{ id: a.card_id }} className="flex-1 font-medium hover:text-accent">{a.name}</Link>
                  {a.finish && a.finish !== 'nonfoil' && <Badge tone="accent">{a.finish}</Badge>}
                  <span>below <span className="tabular font-medium">{money(a.target_cents)}</span></span>
                  {a.triggered_at ? <Badge tone="good">triggered</Badge> : <Badge>watching</Badge>}
                  <Button size="sm" variant="ghost" onClick={async () => { await rpc('delete_price_alert', { p_id: a.id }); void refresh() }}>{t('Delete')}</Button>
                </li>
              ))}
            </ul></Card>
          )}
        </TabPanel>
        <TabPanel value="follows">
          {!d?.follows.length ? <Empty title={t('You don’t follow any sellers')} icon="♡">Follow a seller from their profile to see their new listings here.</Empty> : (
            <div className="grid md:grid-cols-[260px_1fr] gap-6 items-start">
              <Card><ul className="divide-y divide-line">
                {d.follows.map((f) => <li key={f.id} className="px-4 py-2.5 text-sm">{flag(f.country)} <Link to="/u/$username" params={{ username: f.username }} className="font-medium hover:text-accent">{f.shop_name ?? f.username}</Link></li>)}
              </ul></Card>
              <Card>
                <p className="px-5 py-3 border-b border-line font-medium">{t('New from sellers you follow')}</p>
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

      <Dialog open={paste != null} onOpenChange={(o) => !o && setPaste(null)} title={t('Paste a list')} description={`Adds to “${list?.name ?? 'My wants'}”. One card per line – any printing matches unless you add a set code and number.`} wide>
        <div className="space-y-4">
          <Textarea aria-label="Cards" rows={10} className="font-mono text-sm" value={paste ?? ''} onChange={(e) => setPaste(e.target.value)} placeholder={'4 Lightning Bolt\n1 Sol Ring (CMM) 410\n2 Counterspell'} />
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setPaste(null)}>{t('Cancel')}</Button><Button onClick={importPaste} loading={busy} disabled={!paste?.trim()}>{t('Add to wants')}</Button></div>
        </div>
      </Dialog>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? 'List settings' : 'New wants list'}>
        {edit && (
          <div className="space-y-4">
            <Field label={t('Name')} htmlFor="wl-name"><Input id="wl-name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Commander upgrades" /></Field>
            <Checkbox label={t('Notify me when a matching card is listed')} checked={edit.alerts} onChange={(v) => setEdit({ ...edit, alerts: v })} />
            <div className="flex justify-between gap-2">
              {edit.id ? <Button variant="ghost" className="text-bad" onClick={async () => { try { await rpc('delete_want_list', { p_id: edit.id }); setEdit(null); setActiveId(null); invalidate() } catch (e) { toastError(e) } }}>{t('Delete list')}</Button> : <span />}
              <div className="flex gap-2"><Button variant="ghost" onClick={() => setEdit(null)}>{t('Cancel')}</Button><Button onClick={saveList} loading={busy}>{t('Save')}</Button></div>
            </div>
          </div>
        )}
      </Dialog>
    </RequireAuth>
  )
}
