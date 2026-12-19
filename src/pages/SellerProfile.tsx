import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { rpc, useApiQuery, useMe } from '@/lib/api'
import { WantsAtSeller } from '@/components/basket'
import { useSession } from '@/lib/session'
import { useCart } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { COUNTRIES, formatDate, useMoney } from '@/lib/format'
import { usePrefs } from '@/lib/store'
import { useTitle } from '@/components/common'
import { Badge, Button, CardImage, ConditionBadge, DemoTag, Dialog, Empty, Flag, Input, Skeleton, Stat, Stars, Textarea, toast, toastError } from '@/components/ui'

interface Prof {
  profile: { id: string; username: string; display_name: string; bio: string; avatar_url: string | null; country: string; seller_level: string; vacation: boolean; vacation_note: string | null; is_demo: boolean; shop_name: string | null; created_at: string; kyc: string; free_shipping_from: number | null }
  stats: { sales: number; ratings: number; score: number | null; positive_pct: number | null; avg_ship_days: number | null; active_listings: number } | null
  ratings: { description: number; packaging: number; communication: number; speed: number; comment: string; created_at: string; rater: string }[]
  listings: { id: string; condition: string; language: string; finish: string; quantity: number; price_cents: number; card_id: string; name: string; set_code: string; set_name: string; image: string | null }[]
  following: boolean
}

export default function SellerProfile() {
  const { username } = useParams({ from: '/u/$username' })
  const t = useT()
  const money = useMoney()
  const lang = usePrefs((p) => p.lang)
  const { user } = useSession()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const add = useCart((c) => c.add)
  const me = useMe()
  const q = useApiQuery<Prof | null>(['seller', username], 'seller_profile', { p_username: username }, { auth: true })
  useTitle(q.data?.profile.shop_name ?? username)
  const [filter, setFilter] = useState('')
  const [report, setReport] = useState(false)
  const [reason, setReason] = useState('')
  const listings = useMemo(() => (q.data?.listings ?? []).filter((l) => l.name.toLowerCase().includes(filter.toLowerCase())), [q.data, filter])

  if (q.isLoading) return <Skeleton className="h-64" />
  if (!q.data) return <Empty title="Seller not found" />
  const p = q.data.profile, s = q.data.stats
  const own = user?.id === p.id

  return (
    <div>
      <div className="flex flex-wrap items-start gap-5">
        <div className="size-20 rounded-full bg-accent-soft overflow-hidden flex items-center justify-center text-2xl font-semibold text-accent-strong uppercase">
          {p.avatar_url ? <img src={p.avatar_url} alt="" className="size-full object-cover" /> : p.username.slice(0, 2)}
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-semibold flex flex-wrap items-center gap-2">{p.shop_name ?? p.display_name ?? p.username} {p.is_demo && <DemoTag />}</h1>
          <p className="text-ink-3 text-sm mt-1"><Flag country={p.country} /> {COUNTRIES[p.country]} · @{p.username} · <span className="capitalize">{p.seller_level}</span> seller · since {formatDate(p.created_at, lang)} {p.kyc === 'verified' && <Badge tone="good">verified</Badge>}</p>
          {p.bio && <p className="mt-3 text-sm max-w-2xl text-ink-2">{p.bio}</p>}
          {p.vacation && <p className="mt-3 inline-block rounded-lg bg-warn-soft text-warn text-sm px-3 py-1.5">On vacation{p.vacation_note ? ` – ${p.vacation_note}` : ''}. Listings are hidden.</p>}
          {p.free_shipping_from && <p className="mt-2 text-sm text-good">Free standard shipping from {money(p.free_shipping_from)}</p>}
        </div>
        {!own && (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={async () => {
              if (!user) return void navigate({ to: '/auth/sign-in' })
              try { await rpc('toggle_follow', { p_seller: p.id }); void qc.invalidateQueries({ queryKey: ['seller', username] }) } catch (e) { toastError(e) }
            }}>{q.data.following ? t('Following') + ' ✓' : t('Follow')}</Button>
            <Button size="sm" onClick={async () => {
              if (!user) return void navigate({ to: '/auth/sign-in' })
              try { const c = await rpc<string>('start_conversation', { p_user: p.id }); void navigate({ to: '/messages/$id', params: { id: c } }) } catch (e) { toastError(e) }
            }}>{t('Write a message')}</Button>
            <Button variant="ghost" size="sm" onClick={() => (user ? setReport(true) : navigate({ to: '/auth/sign-in' }))}>Report</Button>
          </div>
        )}
      </div>

      <div className="mt-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Sales" value={s?.sales ?? 0} />
        <Stat label="Rating" value={<Stars value={s?.score} />} hint={`${s?.ratings ?? 0} ratings`} />
        <Stat label="Positive" value={s?.positive_pct != null ? `${s.positive_pct}%` : '–'} />
        <Stat label="Ships in" value={s?.avg_ship_days != null ? `~${s.avg_ship_days} days` : '–'} />
      </div>
      {user && !own && <div className="mt-6"><WantsAtSeller sellerId={p.id} country={me.data?.country ?? 'DE'} variant="profile" /></div>}

      <div className="mt-10 grid lg:grid-cols-[1fr_320px] gap-8">
        <section>
          <div className="flex items-center justify-between gap-4 mb-4">
            <h2 className="text-lg font-semibold">Offers ({q.data.listings.length})</h2>
            <Input aria-label="Filter offers" placeholder="Filter by name" className="max-w-xs h-9" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          {listings.length === 0 ? <Empty title="No offers" /> : (
            <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
              {listings.slice(0, 300).map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-4 py-2.5">
                  <Link to="/card/$id" params={{ id: l.card_id }} className="w-9 shrink-0"><CardImage src={l.image} alt={l.name} size="small" /></Link>
                  <div className="min-w-0 flex-1">
                    <Link to="/card/$id" params={{ id: l.card_id }} className="text-sm font-medium hover:text-accent truncate block">{l.name}</Link>
                    <div className="flex items-center gap-1.5 text-xs text-ink-3"><ConditionBadge c={l.condition} /><Badge>{l.language.toUpperCase()}</Badge>{l.finish !== 'nonfoil' && <Badge tone="accent">{l.finish}</Badge>}<span className="truncate">{l.set_name}</span></div>
                  </div>
                  <span className="text-xs text-ink-3">{l.quantity}×</span>
                  <span className="w-20 text-right tabular text-sm font-medium">{money(l.price_cents)}</span>
                  {!own && !p.vacation && (
                    <Button size="sm" variant="secondary" onClick={() => {
                      add({ listingId: l.id, cardId: l.card_id, name: l.name, setCode: l.set_code, image: l.image, condition: l.condition, language: l.language, finish: l.finish, priceCents: l.price_cents, quantity: 1, maxQuantity: l.quantity, sellerId: p.id, sellerName: p.username, sellerCountry: p.country })
                      toast(t('Added to cart'), l.name, 'good')
                    }} aria-label={`${t('Add to cart')}: ${l.name}`}>+</Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {listings.length > 300 && <p className="mt-2 text-sm text-ink-3">Showing 300 of {listings.length}. Use the filter to narrow down.</p>}
        </section>
        <section>
          <h2 className="text-lg font-semibold mb-4">Recent ratings</h2>
          {q.data.ratings.length === 0 ? <p className="text-sm text-ink-3">No ratings yet.</p> : (
            <ul className="space-y-3">
              {q.data.ratings.map((r, i) => (
                <li key={i} className="rounded-xl border border-line bg-surface p-3 text-sm">
                  <div className="flex justify-between"><Stars value={(r.description + r.packaging + r.communication + r.speed) / 4} /><span className="text-xs text-ink-3">{formatDate(r.created_at, lang)}</span></div>
                  {r.comment && <p className="mt-1 text-ink-2">“{r.comment}”</p>}
                  <p className="mt-1 text-xs text-ink-3">by {r.rater}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <Dialog open={report} onOpenChange={setReport} title={`Report ${p.username}`}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); try { await rpc('report', { p_type: 'user', p_id: p.id, p_reason: reason }); toast('Report sent to moderation'); setReport(false) } catch (err) { toastError(err) } }}>
          <Textarea aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} />
          <Button type="submit">Send report</Button>
        </form>
      </Dialog>
    </div>
  )
}
