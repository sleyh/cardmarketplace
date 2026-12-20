import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/lib/session'
import { useApiQuery, useMe, qk } from '@/lib/api'
import { useCart, usePrefs } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { getBackend, onBackendProgress } from '@/lib/backend'
import { env } from '@/lib/env'
import { useMoney } from '@/lib/format'
import { Toaster, cx, Spinner } from './ui'
import { SearchBox } from './SearchBox'
const CommandPalette = lazy(() => import('./CommandPalette').then((m) => ({ default: m.CommandPalette })))
import { CookieConsent } from './CookieConsent'
import { Logo } from './Logo'
import { useWantKeys } from '@/lib/wants'

function useTheme() {
  const theme = usePrefs((p) => p.theme)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && mq.matches))
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
  const lang = usePrefs((p) => p.lang)
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
}

function useRealtime() {
  const qc = useQueryClient()
  const { user } = useSession()
  useEffect(() => {
    if (!user) return
    let unsub = () => {}
    let timer: ReturnType<typeof setTimeout> | undefined
    void getBackend().then((b) => {
      unsub = b.subscribe('any', () => {
        clearTimeout(timer)
        timer = setTimeout(() => {
          for (const k of [qk.unread, qk.conversations, ['messages'], ['orders'], ['order'], ['notifications'], qk.wallet, qk.me]) void qc.invalidateQueries({ queryKey: k })
        }, 150)
      })
    })
    return () => unsub()
  }, [user, qc])
}

function Badge({ n }: { n?: number }) {
  if (!n) return null
  return <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-accent text-on-accent text-[10px] font-semibold flex items-center justify-center tabular">{n > 99 ? '99+' : n}</span>
}

function IconLink({ to, label, children, n }: { to: string; label: string; children: React.ReactNode; n?: number }) {
  return (
    <Link to={to} className="relative p-2 rounded-full text-ink-2 hover:bg-sunken hover:text-ink" aria-label={n ? `${label} (${n})` : label} title={label}>
      {children}
      <Badge n={n} />
    </Link>
  )
}

const icons = {
  cart: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2" strokeLinecap="round" strokeLinejoin="round" /><circle cx="10" cy="20" r="1.3" /><circle cx="17" cy="20" r="1.3" /></svg>,
  chat: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d="M4 5h16v11H9l-5 4V5z" strokeLinejoin="round" /></svg>,
  heart: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" strokeLinejoin="round" /></svg>,
  home: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" strokeLinejoin="round" /></svg>,
  search: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" strokeLinecap="round" /></svg>,
  plus: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 5v14M5 12h14" strokeLinecap="round" /></svg>,
  bell: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2z" strokeLinejoin="round" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>,
}

export function Layout() {
  useTheme()
  useRealtime()
  const t = useT()
  const { user, ready } = useSession()
  const me = useMe()
  const money = useMoney()
  const unread = useApiQuery<{ messages: number; notifications: number }>(qk.unread, 'unread_counts', undefined, { auth: true, refetchInterval: env.mode === 'supabase' ? 60_000 : false })
  const cartCount = useCart((c) => c.lines.reduce((s, l) => s + l.quantity, 0))
  const wantUnits = useWantKeys().data?.units ?? 0
  const [progress, setProgress] = useState<string | null>(null)
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const isHome = pathname === env.base || pathname === env.base.replace(/\/$/, '') || pathname === '/'

  useEffect(() => {
    onBackendProgress(setProgress)
  }, [])
  useEffect(() => {
    if (ready) setProgress(null)
  }, [ready])

  const signOut = async () => {
    await (await getBackend()).signOut()
    void navigate({ to: '/' })
  }

  return (
    <div className="min-h-dvh flex flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 bg-surface px-3 py-2 rounded-lg">Skip to content</a>
      <div className="bg-night text-white/90 text-xs text-center py-1.5 px-4">
        <span className="inline-flex items-center gap-1.5 font-medium"><span className="size-1.5 rounded-full bg-[#f0a07a]" aria-hidden />{t('Demo – no real payments')}</span>
        <span className="text-white/55"> · fictional sellers · {env.mode === 'supabase' ? 'live database' : 'local mode (in-browser database)'}</span>
      </div>
      <header className="sticky top-0 z-30 glass border-b border-line/70">
        <div className="mx-auto max-w-7xl px-4 h-16 flex items-center gap-3 lg:gap-5">
          <Link to="/" className="flex items-center gap-2 shrink-0" aria-label="Cardloft home">
            <Logo className="size-8" />
            <span className="hidden sm:inline font-semibold tracking-[-0.03em] text-xl">Cardloft</span>
          </Link>
          <nav className="hidden lg:flex items-center gap-1 text-sm font-medium" aria-label="Primary">
            {[['/search', 'Marketplace'], ['/sets', 'Sets'], ['/sealed', 'Sealed'], ['/wants', 'Wants']].map(([to, label]) => (
              <Link key={to} to={to} className="relative h-9 px-3 rounded-full inline-flex items-center gap-1.5 text-ink-2 hover:text-ink hover:bg-sunken [&.active]:text-ink [&.active]:bg-sunken">
                {t(label)}
                {to === '/wants' && wantUnits > 0 && <span className="min-w-5 h-5 px-1.5 rounded-full bg-accent text-on-accent text-[11px] font-semibold inline-flex items-center justify-center tabular">{wantUnits}</span>}
              </Link>
            ))}
          </nav>
          <div className={cx('flex-1 min-w-0', isHome && 'max-sm:hidden')}>
            <SearchBox />
          </div>
          <nav className="flex items-center gap-0.5 ml-auto" aria-label="Account">
            <Link to="/sell" className="hidden md:inline-flex items-center gap-1.5 h-9 px-4 mr-1 rounded-full bg-ink text-bg text-sm font-medium hover:opacity-90">{icons.plus}<span>{t('Sell')}</span></Link>
            <span className="lg:hidden"><IconLink to="/wants" label={t('Wants')} n={wantUnits}>{icons.heart}</IconLink></span>
            <IconLink to="/cart" label={t('Cart')} n={cartCount}>{icons.cart}</IconLink>
            {user && <IconLink to="/messages" label={t('Messages')} n={unread.data?.messages}>{icons.chat}</IconLink>}
            {user && <IconLink to="/notifications" label={t('Notifications')} n={unread.data?.notifications}>{icons.bell}</IconLink>}
            {user ? (
              <Menu.Root>
                <Menu.Trigger className="ml-1 flex items-center gap-2 rounded-full pl-1 pr-3 h-9 hover:bg-sunken" aria-label="Account menu">
                  <span className="size-7 rounded-full bg-accent-soft text-accent-strong flex items-center justify-center text-xs font-semibold uppercase overflow-hidden">
                    {me.data?.avatar_url ? <img src={me.data.avatar_url} alt="" className="size-full object-cover" /> : (me.data?.username ?? '?').slice(0, 2)}
                  </span>
                  <span className="hidden md:inline text-sm tabular text-ink-2">{me.data ? money(me.data.balance) : ''}</span>
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Content align="end" sideOffset={8} className="z-50 min-w-56 rounded-xl border border-line bg-surface p-1.5 shadow-[var(--shadow-lift)] text-sm">
                    <div className="px-3 py-2 text-ink-3 text-xs">Signed in as <span className="text-ink font-medium">{me.data?.username}</span></div>
                    {[
                      ['/orders', t('Orders')], ['/wallet', t('Wallet')], ['/seller', t('Seller tools')], ['/sell', t('New listing')],
                      ['/collection', t('Collection')], ['/wants', t('Wants lists')], ['/offers', t('Offers')],
                      [`/u/${me.data?.username ?? ''}`, t('Profile')], ['/settings', t('Settings')],
                      ...(me.data?.role === 'admin' || me.data?.role === 'moderator' ? [['/admin', t('Admin')]] : []),
                    ].map(([to, label]) => (
                      <Menu.Item key={to} asChild>
                        <Link to={to} className="block rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-sunken">{label}</Link>
                      </Menu.Item>
                    ))}
                    <Menu.Separator className="my-1 h-px bg-line" />
                    <Menu.Item onSelect={signOut} className="rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-sunken cursor-pointer text-ink-2">{t('Sign out')}</Menu.Item>
                  </Menu.Content>
                </Menu.Portal>
              </Menu.Root>
            ) : (
              <Link to="/auth/sign-in" className="ml-1 inline-flex items-center h-9 px-4 rounded-full border border-line-strong text-sm font-medium hover:bg-sunken">{t('Sign in')}</Link>
            )}
          </nav>
        </div>
      </header>

      {progress && !ready && (
        <div className="fixed inset-x-0 top-24 z-40 flex justify-center pointer-events-none">
          <div className="flex items-center gap-2 rounded-full bg-surface border border-line px-4 py-2 shadow-[var(--shadow-soft)] text-sm text-ink-2"><Spinner className="size-4" />{progress}</div>
        </div>
      )}

      {ready && <span data-testid="backend-ready" hidden />}
      <main id="main" className={cx('flex-1 mx-auto w-full', isHome ? '' : 'max-w-7xl px-4 py-6 sm:py-10')}>
        <Outlet />
      </main>

      <MobileTabs wantUnits={wantUnits} cartCount={cartCount} />

      <Footer />
      <Toaster />
      <Suspense fallback={null}><CommandPalette /></Suspense>
      <CookieConsent />
    </div>
  )
}

function MobileTabs({ wantUnits, cartCount }: { wantUnits: number; cartCount: number }) {
  const t = useT()
  const tabs: [string, string, React.ReactNode, number?][] = [
    ['/', 'Home', icons.home], ['/search', 'Search', icons.search], ['/sell', 'Sell', icons.plus], ['/wants', 'Wants', icons.heart, wantUnits], ['/cart', 'Basket', icons.cart, cartCount],
  ]
  return (
    <>
      <div className="h-16 md:hidden" aria-hidden />
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 glass border-t border-line/70 pb-[env(safe-area-inset-bottom)]" aria-label="Mobile">
        <div className="grid grid-cols-5 h-16">
          {tabs.map(([to, label, icon, n]) => (
            <Link key={to} to={to} activeOptions={{ exact: to === '/' }} className="relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-ink-3 [&.active]:text-accent">
              {to === '/sell' ? <span className="size-9 -mt-1 rounded-full bg-accent-grad text-on-accent flex items-center justify-center shadow-[var(--shadow-glow)]">{icon}</span> : <span className="relative">{icon}{!!n && <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-accent text-on-accent text-[10px] font-semibold flex items-center justify-center tabular">{n > 99 ? '99+' : n}</span>}</span>}
              {t(label)}
            </Link>
          ))}
        </div>
      </nav>
    </>
  )
}

function Footer() {
  const t = useT()
  const prefs = usePrefs()
  return (
    <footer className="border-t border-line mt-20 bg-surface/60">
      <div className="mx-auto max-w-7xl px-4 py-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 text-sm">
        <div>
          <div className="flex items-center gap-2 font-semibold"><Logo className="size-5" />Cardloft</div>
          <p className="mt-2 text-ink-3">{t('A calm place to buy and sell trading cards.')}</p>
          <p className="mt-2 text-ink-3">{t('Demo – no real payments')}. All shops and users are fictional.</p>
        </div>
        <div className="space-y-2">
          <p className="font-medium">Marketplace</p>
          <ul className="space-y-1.5 text-ink-3">
            <li><Link to="/search" className="hover:text-ink">{t('Search cards')}</Link></li>
            <li><Link to="/sets" className="hover:text-ink">{t('Sets')}</Link></li>
            <li><Link to="/sealed" className="hover:text-ink">{t('Sealed products')}</Link></li>
            <li><Link to="/wizard" className="hover:text-ink">{t('Shopping wizard')}</Link></li>
            <li><Link to="/deck" className="hover:text-ink">{t('Deck import')}</Link></li>
            <li><Link to="/buylists" className="hover:text-ink">{t('Buylists')}</Link></li>
            <li><Link to="/sell-with-us" className="hover:text-ink">{t('Sell on Cardloft')}</Link></li>
          </ul>
        </div>
        <div className="space-y-2">
          <p className="font-medium">About</p>
          <ul className="space-y-1.5 text-ink-3">
            <li><Link to="/help" className="hover:text-ink">{t('Help')}</Link></li>
            <li><Link to="/developers" className="hover:text-ink">{t('Developers')}</Link></li>
            <li><Link to="/legal/$doc" params={{ doc: 'imprint' }} className="hover:text-ink">{t('Imprint')}</Link></li>
            <li><Link to="/legal/$doc" params={{ doc: 'terms' }} className="hover:text-ink">{t('Terms')}</Link></li>
            <li><Link to="/legal/$doc" params={{ doc: 'privacy' }} className="hover:text-ink">{t('Privacy')}</Link></li>
          </ul>
        </div>
        <div className="space-y-3">
          <p className="font-medium">Preferences</p>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Language" className="h-8 rounded-lg border border-line-strong bg-surface px-2 text-sm" value={prefs.lang} onChange={(e) => prefs.set({ lang: e.target.value as 'en' | 'de' })}>
              <option value="en">English</option><option value="de">Deutsch</option>
            </select>
            <select aria-label="Currency" className="h-8 rounded-lg border border-line-strong bg-surface px-2 text-sm" value={prefs.currency} onChange={(e) => prefs.set({ currency: e.target.value as 'EUR' })}>
              <option>EUR</option><option>CHF</option><option>USD</option>
            </select>
            <select aria-label="Theme" className="h-8 rounded-lg border border-line-strong bg-surface px-2 text-sm" value={prefs.theme} onChange={(e) => prefs.set({ theme: e.target.value as 'system' })}>
              <option value="system">System theme</option><option value="light">Light</option><option value="dark">Dark</option>
            </select>
          </div>
          <p className="text-xs text-ink-3">Press <kbd className="px-1 rounded bg-sunken">⌘K</kbd> for the command palette.</p>
          <p className="text-xs text-ink-3 tabular" title="Build version">Version {__BUILD__}</p>
        </div>
      </div>
      <div className="border-t border-line">
        <div className="mx-auto max-w-7xl px-4 py-6 text-xs text-ink-3 space-y-2 leading-relaxed">
          <p>
            Card data and images are provided by <a className="underline hover:text-ink" href="https://scryfall.com" rel="noopener">Scryfall</a>. Cardloft is not produced by or endorsed by Scryfall.
          </p>
          <p>
            Cardloft is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
          </p>
          <p>Prices shown are demo marketplace prices derived from fictional listings. Legal pages are drafts.</p>
        </div>
      </div>
    </footer>
  )
}
