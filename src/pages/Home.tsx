import { Link } from '@tanstack/react-router'
import { motion } from 'framer-motion'
import { useApiQuery, qk } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { SearchBox } from '@/components/SearchBox'
import { CardTile, TileGrid, TileSkeletons, useSets, useTitle } from '@/components/common'
import { Section } from '@/components/ui'

interface Overview {
  recent: { id: string; name: string; set_code: string; set_name: string; image: string | null; price_cents: number }[]
  trending: { id: string; name: string; set_code: string; set_name: string; image: string | null; trend_cents: number | null; low_cents: number | null; sales30: number }[]
  stats: { listings: number; sellers: number; cards: number }
}

export default function Home() {
  const t = useT()
  useTitle('Trading card marketplace')
  const ov = useApiQuery<Overview>(qk.overview, 'market_overview', undefined, { staleTime: 60_000 })
  const sets = useSets()
  const newSets = (sets.data ?? []).filter((s) => ['expansion', 'core', 'masters', 'draft_innovation'].includes(s.type) && s.released <= new Date().toISOString().slice(0, 10)).slice(0, 8)

  return (
    <div>
      <section className="pt-4 sm:pt-12 pb-8 text-center">
        <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}
          className="text-3xl sm:text-5xl font-semibold tracking-tight text-balance">
          Every card, from collectors<br className="hidden sm:block" /> who care about them.
        </motion.h1>
        <p className="mt-4 text-ink-3 text-lg max-w-xl mx-auto text-pretty">{t('A calm place to buy and sell trading cards.')} Magic: The Gathering today, more games soon.</p>
        <div className="mt-8 max-w-2xl mx-auto"><SearchBox large /></div>
        <div className="mt-4 flex flex-wrap justify-center gap-2 text-sm">
          {['t:dragon r:mythic', 'is:showcase', 's:ltr', 'c=g t:legendary', 'eur<1 is:foil'].map((q) => (
            <Link key={q} to="/search" search={{ q }} className="rounded-full border border-line px-3 py-1 text-ink-3 hover:text-ink hover:border-line-strong font-mono text-xs">{q}</Link>
          ))}
        </div>
        {ov.data && (
          <p className="mt-8 text-sm text-ink-3 tabular">
            {ov.data.stats.listings.toLocaleString()} offers · {ov.data.stats.cards.toLocaleString()} cards · {ov.data.stats.sellers} demo sellers
          </p>
        )}
      </section>

      <Section title={t('Recently listed')} action={<Link to="/search" className="text-sm text-accent hover:underline">{t('Search cards')} →</Link>}>
        {ov.isLoading ? <TileSkeletons n={6} /> : (
          <TileGrid>
            {(ov.data?.recent ?? []).slice(0, 12).map((c, i) => <CardTile key={c.id} c={c} eager={i < 6} />)}
          </TileGrid>
        )}
      </Section>

      <Section title={t('Trending this month')}>
        {ov.isLoading ? <TileSkeletons n={6} /> : (
          <TileGrid>
            {(ov.data?.trending ?? []).map((c) => <CardTile key={c.id} c={{ ...c, price_cents: c.trend_cents ?? c.low_cents }} />)}
          </TileGrid>
        )}
      </Section>

      <Section title={t('Browse sets')} action={<Link to="/sets" className="text-sm text-accent hover:underline">All sets →</Link>}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {newSets.map((s) => (
            <Link key={s.code} to="/search" search={{ set: s.code, unique: 'prints', sort: 'set' }} className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3 hover:border-line-strong">
              <img src={s.icon} alt="" className="size-7 dark:invert opacity-80" loading="lazy" width={28} height={28} />
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{s.name}</p>
                <p className="text-xs text-ink-3">{s.released.slice(0, 4)} · {s.count} cards</p>
              </div>
            </Link>
          ))}
        </div>
      </Section>

      <section className="mt-16 grid gap-4 sm:grid-cols-3">
        {[
          ['Buy with escrow', 'Your payment is held until you confirm the cards arrived. (Simulated in this demo.)', '/help'],
          ['Shopping wizard', 'Paste a list; we find the cheapest combination of sellers including shipping.', '/wizard'],
          ['Sell in minutes', 'List single cards or import a CSV from your collection app.', '/sell'],
        ].map(([title, body, to]) => (
          <Link key={title} to={to} className="rounded-[var(--radius-card)] border border-line bg-surface p-5 hover:border-line-strong">
            <p className="font-medium">{title}</p>
            <p className="mt-1 text-sm text-ink-3">{body}</p>
          </Link>
        ))}
      </section>
    </div>
  )
}
