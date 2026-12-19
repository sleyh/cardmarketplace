import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useSets, useTitle } from '@/components/common'
import { Input, PageHeader, Select, Skeleton } from '@/components/ui'
import { useT } from '@/lib/i18n'

const TYPES: Record<string, string> = { expansion: 'Expansions', core: 'Core sets', masters: 'Masters', draft_innovation: 'Draft innovation', commander: 'Commander', funny: 'Un-sets', promo: 'Promos', token: 'Tokens', memorabilia: 'Memorabilia', box: 'Box sets', duel_deck: 'Duel decks', starter: 'Starter', alchemy: 'Alchemy', masterpiece: 'Masterpieces', spellbook: 'Spellbooks', from_the_vault: 'From the Vault', premium_deck: 'Premium decks', planechase: 'Planechase', archenemy: 'Archenemy', arsenal: 'Arsenal', vanguard: 'Vanguard', minigame: 'Minigames', treasure_chest: 'Treasure chest' }

export default function Sets() {
  const t = useT()
  useTitle(t('Sets'))
  const sets = useSets()
  const [q, setQ] = useState('')
  const [type, setType] = useState('main')
  const list = useMemo(() => (sets.data ?? []).filter((s) =>
    (type === 'all' || (type === 'main' ? ['expansion', 'core', 'masters', 'draft_innovation', 'commander'].includes(s.type) : s.type === type)) &&
    (s.name.toLowerCase().includes(q.toLowerCase()) || s.code.includes(q.toLowerCase()))), [sets.data, q, type])
  const byYear = useMemo(() => {
    const m = new Map<string, typeof list>()
    for (const s of list) { const y = s.released.slice(0, 4) || '—'; m.set(y, [...(m.get(y) ?? []), s]) }
    return [...m.entries()]
  }, [list])

  return (
    <div>
      <PageHeader title={t('Sets')} subtitle={`${sets.data?.length ?? '…'} sets from Scryfall`} actions={
        <div className="flex gap-2">
          <Input aria-label="Filter sets" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} className="w-48" />
          <Select aria-label="Set type" value={type} onChange={(e) => setType(e.target.value)} className="w-44">
            <option value="main">Main sets</option><option value="all">All types</option>
            {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </div>} />
      {sets.isLoading ? <Skeleton className="h-96" /> : byYear.map(([year, items]) => (
        <section key={year} className="mb-8">
          <h2 className="text-sm font-semibold text-ink-3 mb-3 tabular">{year}</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {items.map((s) => (
              <Link key={s.code} to="/search" search={{ set: s.code, unique: 'prints', sort: 'set' }} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 hover:border-line-strong">
                <img src={s.icon} alt="" className="size-6 dark:invert opacity-80" loading="lazy" width={24} height={24} />
                <span className="flex-1 min-w-0 truncate text-sm font-medium">{s.name}</span>
                <span className="text-xs text-ink-3 font-mono uppercase">{s.code}</span>
                <span className="text-xs text-ink-3 tabular w-10 text-right">{s.count}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
