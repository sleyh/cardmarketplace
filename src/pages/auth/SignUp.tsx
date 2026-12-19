import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { z } from 'zod'
import { getBackend } from '@/lib/backend'
import { useSessionStore } from '@/lib/session'
import { usePrefs } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { COUNTRIES } from '@/lib/format'
import { useTitle } from '@/components/common'
import { Button, Checkbox, Field, Input, Select, toast, toastError } from '@/components/ui'

const schema = z.object({
  email: z.email('Enter a valid email address'),
  password: z.string().min(8, 'At least 8 characters'),
  username: z.string().regex(/^[a-z0-9][a-z0-9_-]{2,31}$/, '3–32 characters: lowercase letters, digits, - and _'),
  country: z.string().length(2),
  currency: z.enum(['EUR', 'CHF', 'USD']),
  language: z.enum(['en', 'de']),
})

export default function SignUp() {
  const t = useT()
  useTitle(t('Create account'))
  const prefs = usePrefs()
  const navigate = useNavigate()
  const [f, setF] = useState({ email: '', password: '', username: '', country: 'DE', currency: prefs.currency, language: prefs.lang })
  const [terms, setTerms] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const r = schema.safeParse(f)
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])))
      return
    }
    if (!terms) return setErrors({ terms: 'Please accept the (draft) terms' })
    setErrors({})
    setBusy(true)
    try {
      const b = await getBackend()
      await b.signUp(r.data)
      useSessionStore.getState().set({ user: await b.getUser() })
      prefs.set({ currency: r.data.currency, lang: r.data.language })
      toast('Account created', 'Welcome to Cardloft! Your demo wallet starts at €0 – top it up any time (simulated).', 'good')
      void navigate({ to: '/' })
    } catch (err) { toastError(err) } finally { setBusy(false) }
  }

  return (
    <div className="max-w-md mx-auto py-6">
      <h1 className="text-3xl font-semibold tracking-tight">{t('Create account')}</h1>
      <p className="mt-2 text-ink-3">Already registered? <Link to="/auth/sign-in" className="text-accent hover:underline">{t('Sign in')}</Link></p>
      <form className="mt-8 space-y-4" onSubmit={submit} noValidate>
        <Field label={t('Email')} htmlFor="su-email" error={errors.email}><Input id="su-email" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label={t('Username')} htmlFor="su-user" error={errors.username} hint="Shown publicly on your listings."><Input id="su-user" autoComplete="username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase() })} /></Field>
        <Field label={t('Password')} htmlFor="su-pw" error={errors.password}><Input id="su-pw" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label={t('Country')} htmlFor="su-country"><Select id="su-country" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>{Object.entries(COUNTRIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label={t('Currency')} htmlFor="su-cur"><Select id="su-cur" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value as 'EUR' })}><option>EUR</option><option>CHF</option><option>USD</option></Select></Field>
          <Field label={t('Language')} htmlFor="su-lang"><Select id="su-lang" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value as 'en' })}><option value="en">English</option><option value="de">Deutsch</option></Select></Field>
        </div>
        <div>
          <Checkbox id="su-terms" label="I accept the draft terms and privacy notice (demo)" checked={terms} onChange={setTerms} />
          {errors.terms && <p className="text-xs text-bad mt-1" role="alert">{errors.terms}</p>}
        </div>
        <Button type="submit" size="lg" className="w-full" loading={busy}>{t('Create account')}</Button>
        <p className="text-xs text-ink-3">This is a demo marketplace. Do not use a real password you use elsewhere.</p>
      </form>
    </div>
  )
}
