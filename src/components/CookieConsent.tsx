import { Link } from '@tanstack/react-router'
import { usePrefs } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Button } from './ui'

/** Cardloft sets no tracking cookies; this records the user's choice (GDPR/ePrivacy pattern). */
export function CookieConsent() {
  const t = useT()
  const { cookieConsent, set } = usePrefs()
  if (cookieConsent) return null
  return (
    <div role="dialog" aria-label="Cookie consent" className="fixed bottom-20 md:bottom-4 left-4 right-4 sm:right-auto z-50 max-w-sm rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-lift)] text-sm">
      <p className="font-medium">Cookies & local storage</p>
      <p className="mt-1 text-ink-3">We only store what the app needs (sign-in, cart, preferences). No ads, no trackers. <Link to="/legal/$doc" params={{ doc: 'privacy' }} className="underline">Privacy draft</Link></p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={() => set({ cookieConsent: 'all' })}>{t('Accept all')}</Button>
        <Button size="sm" variant="secondary" onClick={() => set({ cookieConsent: 'essential' })}>{t('Essential only')}</Button>
      </div>
    </div>
  )
}
