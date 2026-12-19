import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { getBackend } from '@/lib/backend'
import { useSession, useSessionStore } from '@/lib/session'
import { DEMO_LOGINS, DEMO_PASSWORD, demoEmail } from '@/lib/demo-users'
import { useT } from '@/lib/i18n'
import { useTitle } from '@/components/common'
import { Button, Card, Field, Input, toast, toastError } from '@/components/ui'

export default function SignIn() {
  const t = useT()
  useTitle(t('Sign in'))
  const navigate = useNavigate()
  const { mfaPending } = useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [mode, setMode] = useState<'password' | 'magic'>('password')
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState<string | null>(null)
  const next = (new URLSearchParams(location.search).get('next') ?? '').replace(/^https?:\/\/[^/]+/, '')

  const done = async () => {
    const b = await getBackend()
    if (await b.mfa.needsChallenge()) {
      useSessionStore.getState().set({ mfaPending: true })
      return
    }
    useSessionStore.getState().set({ user: await b.getUser(), mfaPending: false })
    toast('Welcome back', undefined, 'good')
    if (next && next.includes('/')) window.history.replaceState(null, '', next)
    void navigate({ to: next ? (next.replace(import.meta.env.BASE_URL.replace(/\/$/, ''), '') || '/') : '/' })
  }

  const signIn = async (e?: React.FormEvent, em = email, pw = password) => {
    e?.preventDefault()
    setBusy(true)
    try {
      await (await getBackend()).signIn(em, pw)
      await done()
    } catch (err) { toastError(err) } finally { setBusy(false) }
  }

  if (mfaPending) {
    return (
      <div className="max-w-sm mx-auto py-10">
        <h1 className="text-2xl font-semibold mb-2">Two-factor authentication</h1>
        <p className="text-ink-3 text-sm mb-6">Enter the 6-digit code from your authenticator app.</p>
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true)
          try { await (await getBackend()).mfa.challenge(code); await done() } catch (err) { toastError(err) } finally { setBusy(false) }
        }}>
          <Field label="Code" htmlFor="mfa"><Input id="mfa" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoFocus /></Field>
          <Button type="submit" className="w-full" loading={busy}>Verify</Button>
          <Button type="button" variant="ghost" className="w-full" onClick={async () => { await (await getBackend()).signOut(); useSessionStore.getState().set({ mfaPending: false }) }}>Use another account</Button>
        </form>
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto py-6 grid md:grid-cols-2 gap-10 items-start">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t('Sign in')}</h1>
        <p className="mt-2 text-ink-3">New here? <Link to="/auth/sign-up" className="text-accent hover:underline">{t('Create account')}</Link></p>
        <div className="mt-6 inline-flex rounded-full bg-sunken p-1 text-sm" role="tablist">
          {(['password', 'magic'] as const).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={`px-4 h-8 rounded-full ${mode === m ? 'bg-surface shadow-sm font-medium' : 'text-ink-3'}`}>{m === 'password' ? t('Password') : 'Magic link'}</button>
          ))}
        </div>
        {mode === 'password' ? (
          <form className="mt-6 space-y-4" onSubmit={signIn}>
            <Field label={t('Email')} htmlFor="email"><Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label={t('Password')} htmlFor="password"><Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <Button type="submit" className="w-full" size="lg" loading={busy}>{t('Sign in')}</Button>
          </form>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true)
            try {
              const r = await (await getBackend()).sendMagicLink(email)
              if (r.simulatedLink) setLink(r.simulatedLink)
              else toast('Check your inbox', 'We sent you a sign-in link.', 'good')
            } catch (err) { toastError(err) } finally { setBusy(false) }
          }}>
            <Field label={t('Email')} htmlFor="email2" hint="We email you a one-time sign-in link."><Input id="email2" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Button type="submit" className="w-full" size="lg" loading={busy}>Send magic link</Button>
            {link && (
              <p className="text-sm rounded-xl bg-accent-soft p-3">Local mode doesn’t send email. Your simulated link: <a href={link} className="text-accent underline break-all">sign in</a></p>
            )}
          </form>
        )}
      </div>

      <Card className="p-6">
        <p className="font-medium">Try a demo account</p>
        <p className="text-sm text-ink-3 mt-1">Fictional accounts with listings, orders and messages. Password for all: <code className="font-mono text-ink">{DEMO_PASSWORD}</code></p>
        <div className="mt-4 grid gap-2">
          {DEMO_LOGINS.map((d) => (
            <Button key={d.username} variant="secondary" className="justify-between" disabled={busy}
              onClick={() => { setEmail(demoEmail(d.username)); setPassword(DEMO_PASSWORD); void signIn(undefined, demoEmail(d.username), DEMO_PASSWORD) }}>
              <span>{d.label}</span><span className="text-ink-3 font-mono text-xs">{d.username}</span>
            </Button>
          ))}
        </div>
      </Card>
    </div>
  )
}
