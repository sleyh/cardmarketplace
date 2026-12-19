import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { catalogue } from '@/lib/catalogue/client'
import type { SearchParams } from '@/lib/catalogue/types'
import { rpc } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { LANGUAGES, useMoney } from '@/lib/format'
import { CardTile, TileGrid, TileSkeletons, useSets, useTitle } from '@/components/common'
import { Badge, Button, Dialog, Empty, Input, Select, cx } from '@/components/ui'
import type { SearchQuery } from '@/router'

const COLORS: [string, string, string][] = [['W', 'White', '#f3ead0'], ['U', 'Blue', '#a9c9e8'], ['B', 'Black', '#3b3632'], ['R', 'Red', '#e7a58c'], ['G', 'Green', '#a7c9a3'], ['C', 'Colourless', '#d9d4cc']]

export default function Search() {
  const t = useT()
  const s = useSearch({ from: '/search' }) as SearchQuery
  const navigate = useNavigate({ from: '/search' })
  const money = useMoney()
  const sets = useSets()
  const [helpOpen, setHelpOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [q, setQ] = useState(s.q ?? '')
  useEffect(() => setQ(s.q ?? ''), [s.q])
  useTitle(s.q ? `“${s.q}”` : 'Search')

  const update = (patch: Partial<SearchQuery>) => void navigate({ search: (prev: SearchQuery) => ({ ...prev, ...patch, page: patch.page ?? undefined }) as never })

  const params: SearchParams = {
    q: s.q, set: s.set, rarity: s.rarity, colors: s.colors, type: s.type, lang: s.lang, foil: s.foil,
    minPrice: s.min, maxPrice: s.max, unique: s.unique ?? (s.set ? 'prints' : 'cards'), sort: s.sort ?? (s.set ? 'set' : 'relevance'), page: s.page ?? 1, pageSize: 48,
  }
  const res = useQuery({ queryKey: ['search', params], queryFn: () => catalogue.search(params), placeholderData: (p) => p })
  const ids = res.data?.results.map((r) => r.id) ?? []
  const lows = useQuery({
    queryKey: ['lows', ids],
    queryFn: () => rpc<Record<string, { low: number; n: number }>>('market_lows', { p_cards: ids }),
    enabled: ids.length > 0,
  })
  const total = res.data?.total ?? 0
  const pages = Math.ceil(total / 48)
  const setName = s.set ? sets.data?.find((x) => x.code === s.set)?.name : undefined

  const filters = (
    <div className="space-y-5 text-sm">
      <div>
        <label className="block font-medium mb-1.5" htmlFor="f-set">{t('Set')}</label>
        <Select id="f-set" value={s.set ?? ''} onChange={(e) => update({ set: e.target.value || undefined })}>
          <option value="">{t('Any')}</option>
          {(sets.data ?? []).filter((x) => x.count > 5).map((x) => <option key={x.code} value={x.code}>{x.name} ({x.code.toUpperCase()})</option>)}
        </Select>
      </div>
      <div>
        <p className="font-medium mb-1.5">{t('Colour')}</p>
        <div className="flex gap-1.5">
          {COLORS.map(([c, label, bg]) => {
            const on = (s.colors ?? '').includes(c)
            return (
              <button key={c} aria-pressed={on} title={label} aria-label={label} onClick={() => update({ colors: (on ? (s.colors ?? '').replace(c, '') : (s.colors ?? '') + c) || undefined })}
                className={cx('size-8 rounded-full border-2 text-xs font-semibold', on ? 'border-accent scale-110' : 'border-transparent opacity-70 hover:opacity-100')}
                style={{ background: bg, color: c === 'B' ? '#fff' : '#1d1a17' }}>{c}</button>
            )
          })}
        </div>
      </div>
      <div>
        <label className="block font-medium mb-1.5" htmlFor="f-rarity">{t('Rarity')}</label>
        <Select id="f-rarity" value={s.rarity ?? ''} onChange={(e) => update({ rarity: e.target.value || undefined })}>
          <option value="">{t('Any')}</option><option value="common">Common</option><option value="uncommon">Uncommon</option><option value="rare">Rare</option><option value="mythic">Mythic</option><option value="special">Special</option>
        </Select>
      </div>
      <div>
        <label className="block font-medium mb-1.5" htmlFor="f-type">{t('Type')}</label>
        <Select id="f-type" value={s.type ?? ''} onChange={(e) => update({ type: e.target.value || undefined })}>
          <option value="">{t('Any')}</option>
          {['Creature', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Planeswalker', 'Land', 'Legendary', 'Battle', 'Token'].map((x) => <option key={x}>{x}</option>)}
        </Select>
      </div>
      <div>
        <label className="block font-medium mb-1.5" htmlFor="f-lang">Printed {t('Language').toLowerCase()}</label>
        <Select id="f-lang" value={s.lang ?? ''} onChange={(e) => update({ lang: e.target.value || undefined })}>
          <option value="">{t('Any')}</option>
          {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </div>
      <div>
        <label className="block font-medium mb-1.5" htmlFor="f-foil">{t('Foil')}</label>
        <Select id="f-foil" value={s.foil ?? ''} onChange={(e) => update({ foil: (e.target.value || undefined) as never })}>
          <option value="">{t('Any')}</option><option value="foil">Available in foil</option><option value="nonfoil">Available non-foil</option>
        </Select>
      </div>
      <div>
        <p className="font-medium mb-1.5">Reference price (EUR)</p>
        <div className="flex items-center gap-2">
          <Input aria-label="Minimum price" type="number" min={0} step="0.5" placeholder="min" defaultValue={s.min} onBlur={(e) => update({ min: e.target.value ? Number(e.target.value) : undefined })} />
          <span className="text-ink-3">–</span>
          <Input aria-label="Maximum price" type="number" min={0} step="0.5" placeholder="max" defaultValue={s.max} onBlur={(e) => update({ max: e.target.value ? Number(e.target.value) : undefined })} />
        </div>
      </div>
      <p className="text-xs text-ink-3">Condition, seller country and listing language are filtered on each card page.</p>
      <Button variant="ghost" size="sm" onClick={() => void navigate({ search: { q: s.q } as never })}>Reset filters</Button>
    </div>
  )

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); update({ q: q || undefined }) }} className="flex gap-2 mb-6">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder='Try: t:dragon c:r r>=rare  ·  "lightning bolt"  ·  s:ltr is:foil' aria-label="Search query" className="h-12 rounded-full px-5 font-mono text-sm" />
        <Button type="submit" size="lg">{t('Search cards')}</Button>
      </form>

      <div className="grid lg:grid-cols-[240px_1fr] gap-8">
        <aside className="hidden lg:block">{filters}</aside>
        <div>
          <div className="flex flex-wrap items-center gap-3 mb-5">
            <h1 className="text-lg font-semibold mr-auto">
              {setName ?? (s.q ? <>Results for <span className="font-mono">“{s.q}”</span></> : t('Search cards'))}
              <span className="ml-2 text-sm font-normal text-ink-3 tabular">{res.isFetching && !res.data ? '' : `${total.toLocaleString()} ${s.unique === 'prints' || (s.set && !s.unique) ? 'printings' : 'cards'}`}{res.data ? ` · ${res.data.ms} ms` : ''}</span>
            </h1>
            <Button variant="secondary" size="sm" className="lg:hidden" onClick={() => setFiltersOpen(true)}>{t('Filters')}</Button>
            <Button variant="ghost" size="sm" onClick={() => setHelpOpen(true)}>Syntax</Button>
            <Select aria-label="Unique" className="w-auto h-9" value={params.unique} onChange={(e) => update({ unique: e.target.value as 'cards' })}>
              <option value="cards">One per card</option><option value="prints">{t('Show all printings')}</option>
            </Select>
            <Select aria-label={t('Sort')} className="w-auto h-9" value={params.sort} onChange={(e) => update({ sort: e.target.value as 'name' })}>
              <option value="relevance">Relevance</option><option value="popular">Popularity</option><option value="name">Name</option>
              <option value="price_asc">Price ↑</option><option value="price_desc">Price ↓</option><option value="newest">Newest</option><option value="set">Collector number</option>
            </Select>
          </div>

          {res.data?.error && <p className="mb-4 rounded-xl bg-warn-soft text-warn px-4 py-3 text-sm">Query problem: {res.data.error}</p>}
          {res.isLoading ? (
            <div><p className="text-sm text-ink-3 mb-4">{t('Loading catalogue…')}</p><TileSkeletons /></div>
          ) : res.isError ? (
            <Empty title="The catalogue could not be loaded">{String(res.error)}</Empty>
          ) : total === 0 ? (
            <Empty title={t('No cards found.')}>Check the spelling or try fewer filters. <button className="underline" onClick={() => setHelpOpen(true)}>Query syntax</button></Empty>
          ) : (
            <TileGrid className="lg:grid-cols-5 xl:grid-cols-6">
              {res.data!.results.map((c, i) => {
                const low = lows.data?.[c.id]
                return (
                  <CardTile key={c.id} eager={i < 5}
                    c={{ id: c.id, name: c.name, oracle_id: c.oracleId, set_name: `${c.setName} · #${c.cn}`, image: c.hasImage ? undefined : null, price_cents: low?.low ?? null,
                      sub: (
                        <div className="mt-1 flex flex-wrap gap-1 items-center text-xs text-ink-3">
                          {low ? <Badge tone="accent">{low.n} offer{low.n === 1 ? '' : 's'}</Badge> : c.eur || c.eurFoil ? <span title="Scryfall reference price">ref {money(c.eur ?? c.eurFoil)}</span> : null}
                          {params.unique === 'cards' && (c.printCount ?? 0) > 1 && <span>{c.printCount} prints</span>}
                          {c.lang !== 'en' && <Badge>{c.lang}</Badge>}
                        </div>
                      ) }} />
                )
              })}
            </TileGrid>
          )}

          {pages > 1 && (
            <nav className="mt-10 flex items-center justify-center gap-2" aria-label="Pagination">
              <Button variant="secondary" size="sm" disabled={(s.page ?? 1) <= 1} onClick={() => { update({ page: (s.page ?? 1) - 1 }); window.scrollTo({ top: 0 }) }}>← Prev</Button>
              <span className="text-sm text-ink-3 tabular px-2">Page {s.page ?? 1} of {pages}</span>
              <Button variant="secondary" size="sm" disabled={(s.page ?? 1) >= pages} onClick={() => { update({ page: (s.page ?? 1) + 1 }); window.scrollTo({ top: 0 }) }}>Next →</Button>
            </nav>
          )}
        </div>
      </div>

      <Dialog open={filtersOpen} onOpenChange={setFiltersOpen} title={t('Filters')}>{filters}</Dialog>
      <Dialog open={helpOpen} onOpenChange={setHelpOpen} title="Search syntax" description="Scryfall-style queries, evaluated locally on the full catalogue." wide>
        <div className="grid sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
          {[
            ['bolt', 'name contains “bolt”'], ['"lightning bolt"', 'exact phrase'], ['t:goblin', 'type line'], ['o:"draw a card"', 'rules text'],
            ['c:rg / c=w / c<=ub', 'colours (contains / exactly / at most)'], ['id:esper', 'colour identity'], ['cmc>=5 / mv=3', 'mana value'],
            ['pow>4 tou<2', 'power / toughness'], ['r:mythic / r>=rare', 'rarity'], ['s:ltr / e:mh3', 'set code'], ['cn:123', 'collector number'],
            ['lang:de', 'printed language'], ['is:foil is:etched', 'finishes'], ['is:showcase is:borderless is:extended is:fullart', 'special frames'],
            ['is:promo is:serialized is:token', 'special versions'], ['a:"rebecca guay"', 'artist'], ['year<=1995', 'release year'], ['eur<2 / usd>=10', 'reference price'],
            ['-t:land', 'negate any term'], ['t:elf or t:goblin', 'either'],
          ].map(([k, v]) => (
            <div key={k} className="flex gap-3"><Link to="/search" search={{ q: k.split(' / ')[0] }} onClick={() => setHelpOpen(false)} className="font-mono text-accent shrink-0 hover:underline">{k}</Link><span className="text-ink-3">{v}</span></div>
          ))}
        </div>
      </Dialog>
    </div>
  )
}
