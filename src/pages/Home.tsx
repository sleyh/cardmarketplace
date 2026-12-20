import { Link } from '@tanstack/react-router'
import { useApiQuery, qk } from '@/lib/api'
import { SearchBox } from '@/components/SearchBox'
import { CardTile, TileGrid, TileSkeletons, useSets, useTitle } from '@/components/common'
import { CardImage, Section } from '@/components/ui'
import { WantHeart } from '@/lib/wants'

interface Overview {
  recent: { id: string; name: string; set_code: string; set_name: string; image: string | null; price_cents: number }[]
  trending: { id: string; name: string; set_code: string; set_name: string; image: string | null; trend_cents: number | null; low_cents: number | null; sales30: number }[]
  stats: { listings: number; sellers: number; cards: number }
}

const FAN = [
  'rotate-[-14deg] translate-x-[-58%] translate-y-6',
  'rotate-[-5deg] translate-x-[-22%] translate-y-1',
  'rotate-[5deg] translate-x-[18%] translate-y-1',
  'rotate-[14deg] translate-x-[54%] translate-y-6',
]

export default function Home() {
  useTitle('Trading card marketplace')
  const ov = useApiQuery<Overview>(qk.overview, 'market_overview', undefined, { staleTime: 60_000 })
  const sets = useSets()
  const newSets = (sets.data ?? []).filter((s) => ['expansion', 'core', 'masters', 'draft_innovation'].includes(s.type) && s.released <= new Date().toISOString().slice(0, 10)).slice(0, 8)
  const fan = (ov.data?.trending ?? []).filter((c) => c.image).slice(0, 4)

  return (
    <div>
      {/* ------------------------------------------------ hero */}
      <section className="hero-night relative overflow-hidden text-white">
        <div className="grid-fade absolute inset-0" aria-hidden />
        <div className="relative mx-auto max-w-7xl px-4 pt-14 pb-16 sm:pt-20 sm:pb-24 grid lg:grid-cols-[1.1fr_1fr] gap-12 items-center">
          <div className="anim-fade">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white/75">
              <span className="size-1.5 rounded-full bg-[#f0a07a]" aria-hidden />Magic: The Gathering · demo marketplace
            </span>
            <h1 className="mt-6 text-[2.6rem] leading-[1.02] sm:text-6xl lg:text-7xl font-semibold tracking-[-0.045em] text-balance">
              Want it. <span className="text-grad">We’ll bundle it.</span>
            </h1>
            <p className="mt-6 text-lg text-white/70 max-w-xl text-pretty">
              Heart the cards you’re after. Cardloft compares every seller and builds the basket with the <strong className="text-white font-semibold">fewest packages</strong> and the lowest total – shipping included.
            </p>
            <div className="mt-8 max-w-xl text-ink"><SearchBox large /></div>
            <div className="mt-4 flex flex-wrap gap-2 text-sm">
              {[['Dragons', 't:dragon r:mythic'], ['Showcase frames', 'is:showcase'], ['Lord of the Rings', 's:ltr'], ['Foils under €1', 'eur<1 is:foil']].map(([label, q]) => (
                <Link key={q} to="/search" search={{ q }} className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-white/75 hover:text-white hover:bg-white/10 transition-colors">{label}</Link>
              ))}
            </div>
            {ov.data && (
              <dl className="mt-10 flex gap-8 sm:gap-12">
                {[['offers', ov.data.stats.listings], ['cards', ov.data.stats.cards], ['demo sellers', ov.data.stats.sellers]].map(([k, v]) => (
                  <div key={k as string}>
                    <dt className="text-xs uppercase tracking-wider text-white/50">{k}</dt>
                    <dd className="mt-1 text-2xl font-semibold tabular tracking-tight">{Number(v).toLocaleString()}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>

          <div className="relative h-[360px] sm:h-[430px] hidden sm:block" aria-hidden>
            <div className="absolute left-1/2 top-4 w-[200px] sm:w-[230px]">
              {fan.map((c, i) => (
                <div key={c.id} className={`absolute inset-x-0 top-0 transition-transform duration-500 hover:-translate-y-3 ${FAN[i]}`} style={{ zIndex: i }}>
                  <div className="holo rounded-[4.75%/3.4%] shadow-[0_30px_60px_-15px_rgb(0_0_0/.7)] ring-1 ring-white/10">
                    <CardImage src={c.image} alt="" eager />
                  </div>
                </div>
              ))}
            </div>
            <div className="float absolute right-0 sm:right-4 bottom-2 w-64 rounded-2xl border border-white/15 bg-white/10 backdrop-blur-xl p-4 text-sm shadow-2xl" style={{ zIndex: 10 }}>
              <p className="text-[11px] uppercase tracking-wider text-white/50">Example · best basket</p>
              <div className="mt-2 flex items-baseline justify-between"><span className="text-white/70">12 cards wanted</span><span className="font-semibold">2 packages</span></div>
              <div className="mt-3 h-1.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full w-4/5 bg-accent-grad rounded-full" /></div>
              <p className="mt-2 text-xs text-white/60">instead of 9 separate sellers</p>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4">
        {/* ------------------------------------------------ how it works */}
        <section className="-mt-8 relative grid gap-3 md:grid-cols-3">
          {[
            ['1', 'Heart what you want', 'Tap the heart on any card, or paste a whole deck list. Any printing, or exactly this one.'],
            ['2', 'We compare every seller', 'An optimiser weighs prices, stock and shipping across all sellers in seconds.'],
            ['3', 'Fewest packages, one click', 'Choose fewest sellers, cheapest, or a balance – then add the whole basket to your cart.'],
          ].map(([n, title, body]) => (
            <div key={n} className="rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-[var(--shadow-soft)]">
              <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent-soft text-accent-strong text-sm font-semibold">{n}</span>
              <p className="mt-4 font-semibold tracking-tight text-lg">{title}</p>
              <p className="mt-1 text-sm text-ink-3 text-pretty">{body}</p>
            </div>
          ))}
        </section>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link to="/wants" className="inline-flex items-center gap-2 h-12 px-7 rounded-full bg-accent-grad text-on-accent font-medium shadow-[var(--shadow-glow)] hover:brightness-110"><WantHeart filled />Start my wants list</Link>
          <Link to="/deck" className="inline-flex items-center h-12 px-6 rounded-full border border-line-strong font-medium hover:bg-sunken">Paste a deck list</Link>
        </div>

        <Section className="mt-16" title="Recently listed" action={<Link to="/search" className="text-sm font-medium text-accent hover:underline">Browse all →</Link>}>
          {ov.isLoading ? <TileSkeletons n={6} /> : (
            <TileGrid>
              {(ov.data?.recent ?? []).slice(0, 12).map((c, i) => <CardTile key={c.id} c={c} eager={i < 6} />)}
            </TileGrid>
          )}
        </Section>

        <Section className="mt-16" title="Trending this month">
          {ov.isLoading ? <TileSkeletons n={6} /> : (
            <TileGrid>
              {(ov.data?.trending ?? []).map((c) => <CardTile key={c.id} c={{ ...c, price_cents: c.trend_cents ?? c.low_cents }} />)}
            </TileGrid>
          )}
        </Section>

        <Section className="mt-16" title="Browse sets" action={<Link to="/sets" className="text-sm font-medium text-accent hover:underline">All sets →</Link>}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {newSets.map((s) => (
              <Link key={s.code} to="/search" search={{ set: s.code, unique: 'prints', sort: 'set' }} className="group flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 hover:border-line-strong hover:shadow-[var(--shadow-soft)] transition-shadow">
                <span className="size-10 rounded-xl bg-sunken flex items-center justify-center shrink-0"><img src={s.icon} alt="" className="size-6 dark:invert opacity-80" loading="lazy" width={24} height={24} /></span>
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate group-hover:text-accent">{s.name}</p>
                  <p className="text-xs text-ink-3">{s.released.slice(0, 4)} · {s.count} cards</p>
                </div>
              </Link>
            ))}
          </div>
        </Section>

        {/* ------------------------------------------------ sell band */}
        <section className="mt-16 rounded-[28px] hero-night text-white p-8 sm:p-12 grid md:grid-cols-[1fr_auto] gap-6 items-center overflow-hidden">
          <div>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.03em]">Selling? Three taps.</h2>
            <p className="mt-2 text-white/70 max-w-xl">Find the card, pick its condition, accept the suggested price. We show where your offer ranks before you publish. Escrow and payouts are simulated in this demo.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/sell" className="inline-flex items-center h-12 px-7 rounded-full bg-white text-ink font-medium hover:bg-white/90">List a card</Link>
            <Link to="/seller" search={{ tab: 'import' }} className="inline-flex items-center h-12 px-6 rounded-full border border-white/20 font-medium hover:bg-white/10">Import CSV</Link>
            <Link to="/sell-with-us" className="inline-flex items-center h-12 px-4 font-medium text-white/80 hover:text-white">For shops →</Link>
          </div>
        </section>
      </div>
    </div>
  )
}
