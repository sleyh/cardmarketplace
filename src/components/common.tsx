import { useEffect, type ReactNode } from 'react'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/lib/session'
import { dataUrl } from '@/lib/env'
import type { SetInfo } from '@/lib/catalogue/types'
import { useMoney } from '@/lib/format'
import { CardImage, Skeleton, Spinner, cx } from './ui'
import { WantFab } from '@/lib/wants'

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready } = useSession()
  const navigate = useNavigate()
  const loc = useRouterState({ select: (s) => s.location })
  useEffect(() => {
    // redirect once; never from an auth page (avoids loops while a sign-out navigation is in flight)
    if (ready && !user && !loc.pathname.includes('/auth/')) void navigate({ to: '/auth/sign-in', search: { next: loc.href } as never, replace: true })
  }, [ready, user, navigate, loc.pathname, loc.href])
  if (!ready || !user) return <div className="py-24 flex justify-center"><Spinner /></div>
  return <>{children}</>
}

export function useTitle(title: string | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} · Cardloft`
  }, [title])
}

/** sets.json is small (~20 kB gz) and lets pages show set names without the full catalogue. */
export function useSets() {
  return useQuery({
    queryKey: ['sets-json'],
    queryFn: async () => {
      const r = await fetch(dataUrl('sets.json'))
      if (!r.ok) return [] as SetInfo[]
      return ((await r.json()) as any[]).map((x) => ({ code: x.c, name: x.n, released: x.r, type: x.t, icon: x.i, count: x.k, parent: x.p })) as SetInfo[]
    },
    staleTime: Infinity,
  })
}

export function SetIcon({ code, className }: { code: string; className?: string }) {
  const sets = useSets()
  const s = sets.data?.find((x) => x.code === code)
  if (!s?.icon) return null
  return <img src={s.icon} alt="" className={cx('inline-block size-4 dark:invert opacity-80', className)} loading="lazy" width={16} height={16} />
}

export interface TileCard {
  id: string
  name: string
  oracle_id?: string | null
  set_code?: string
  set_name?: string
  image?: string | null
  price_cents?: number | null
  sub?: ReactNode
}
export function CardTile({ c, eager, want = true }: { c: TileCard; eager?: boolean; want?: boolean }) {
  const money = useMoney()
  return (
    <div className="group relative">
      <Link to="/card/$id" params={{ id: c.id }} className="block">
        <div className="lift holo rounded-[4.75%/3.4%]">
          <CardImage id={c.id} src={c.image ?? undefined} alt={c.name} eager={eager} />
        </div>
        <div className="mt-2.5 px-0.5">
          <p className="text-sm font-medium leading-snug truncate group-hover:text-accent transition-colors">{c.name}</p>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-ink-3">
            <span className="truncate">{c.set_name ?? c.set_code?.toUpperCase()}</span>
            {c.price_cents != null && <span className="tabular text-ink font-semibold">{money(c.price_cents)}</span>}
          </div>
          {c.sub}
        </div>
      </Link>
      {want && (
        <WantFab card={{ id: c.id, name: c.name, oracleId: c.oracle_id }}
          className="absolute top-2 right-2 z-10 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 sm:scale-90 sm:group-hover:scale-100" />
      )}
    </div>
  )
}

export function TileGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-x-4 sm:gap-x-5 gap-y-7', className)}>{children}</div>
}

export function TileSkeletons({ n = 12 }: { n?: number }) {
  return (
    <TileGrid>
      {Array.from({ length: n }, (_, i) => (
        <div key={i}><Skeleton className="card-ratio w-full" /><Skeleton className="h-4 mt-2 w-3/4" /><Skeleton className="h-3 mt-1 w-1/2" /></div>
      ))}
    </TileGrid>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const tone: Record<string, string> = {
    paid: 'bg-accent-soft text-accent-strong', shipped: 'bg-sunken text-ink-2', arrived: 'bg-good-soft text-good', completed: 'bg-good-soft text-good',
    cancellation_requested: 'bg-warn-soft text-warn', cancelled: 'bg-sunken text-ink-3', not_arrived: 'bg-warn-soft text-warn', disputed: 'bg-bad-soft text-bad', refunded: 'bg-sunken text-ink-3',
  }
  return <span className={cx('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', tone[status] ?? 'bg-sunken')}>{status.replace(/_/g, ' ')}</span>
}
