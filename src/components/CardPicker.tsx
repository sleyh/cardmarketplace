import { useEffect, useId, useState } from 'react'
import { catalogue } from '@/lib/catalogue/client'
import type { CardHit } from '@/lib/catalogue/types'
import { Input, Select } from '@/components/ui'

/** Pick a card by name, then a printing. */
export function CardPicker({ onPick, label = 'Card' }: { onPick: (c: CardHit | null) => void; label?: string }) {
  const id = useId()
  const [q, setQ] = useState('')
  const [sugg, setSugg] = useState<{ name: string; id: string }[]>([])
  const [prints, setPrints] = useState<CardHit[]>([])
  const [sel, setSel] = useState<string>('')

  useEffect(() => {
    if (q.length < 2) { setSugg([]); return }
    let live = true
    const t = setTimeout(() => void catalogue.suggest(q).then((s) => live && setSugg(s.slice(0, 8))), 120)
    return () => { live = false; clearTimeout(t) }
  }, [q])

  const choose = async (cardId: string) => {
    setSugg([])
    const [hit] = await catalogue.byIds([cardId])
    if (!hit) return
    setQ(hit.name)
    const p = await catalogue.printings(hit.oracleId)
    setPrints(p)
    setSel(hit.id)
    onPick(p.find((x) => x.id === hit.id) ?? hit)
  }

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium text-ink-2">{label}</label>
      <div className="relative">
        <Input id={id} value={q} placeholder="Start typing a card name…" autoComplete="off" onChange={(e) => { setQ(e.target.value); setPrints([]); onPick(null) }} role="combobox" aria-expanded={sugg.length > 0} aria-controls={`${id}-list`} />
        {sugg.length > 0 && (
          <ul id={`${id}-list`} role="listbox" className="absolute z-20 mt-1 w-full rounded-xl border border-line bg-surface shadow-[var(--shadow-lift)] py-1 max-h-64 overflow-auto">
            {sugg.map((s) => (
              <li key={s.id} role="option" aria-selected={false}><button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-sunken" onClick={() => void choose(s.id)}>{s.name}</button></li>
            ))}
          </ul>
        )}
      </div>
      {prints.length > 1 && (
        <Select aria-label="Printing" value={sel} onChange={(e) => { setSel(e.target.value); onPick(prints.find((p) => p.id === e.target.value) ?? null) }}>
          {prints.map((p) => <option key={p.id} value={p.id}>{p.setName} ({p.set.toUpperCase()}) #{p.cn}{p.eur != null ? ` · €${(p.eur / 100).toFixed(2)}` : ''}</option>)}
        </Select>
      )}
    </div>
  )
}

/** Resolves CSV/import rows to catalogue printings (Scryfall id, then set+number, then name). */
export async function resolveRows<T extends { name: string; set?: string; cn?: string; scryfall_id?: string; cm_id?: number }>(rows: T[]): Promise<{ row: T; hit: CardHit | null }[]> {
  // Cardmarket product ids map to exact printings (Scryfall carries the id)
  const cmRows = rows.filter((r) => r.cm_id != null && !r.scryfall_id)
  if (cmRows.length) {
    const hits = await catalogue.byCardmarketIds(cmRows.map((r) => r.cm_id!))
    cmRows.forEach((r, i) => { if (hits[i]) { r.scryfall_id = hits[i]!.id; r.name = r.name.startsWith('#') ? hits[i]!.name : r.name } })
  }
  const ids = rows.flatMap((r) => (r.scryfall_id ? [r.scryfall_id] : []))
  const byId = new Map((ids.length ? await catalogue.byIds(ids) : []).map((h) => [h.id, h]))
  const withSet = rows.filter((r) => !byId.has(r.scryfall_id ?? '') && r.set && r.cn)
  const setHits = withSet.length ? await catalogue.bySetNumber(withSet.map((r) => ({ set: r.set!, cn: r.cn! }))) : []
  const bySet = new Map(withSet.map((r, i) => [r, setHits[i]]))
  const rest = rows.filter((r) => !byId.has(r.scryfall_id ?? '') && !bySet.get(r))
  const names = rest.length ? await catalogue.byName([...new Set(rest.map((r) => r.name))]) : {}
  return rows.map((row) => ({ row, hit: byId.get(row.scryfall_id ?? '') ?? bySet.get(row) ?? names[row.name] ?? null }))
}
