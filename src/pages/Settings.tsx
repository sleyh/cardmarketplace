import { useEffect, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { qk, rpc, useMe } from '@/lib/api'
import { getBackend } from '@/lib/backend'
import type { MfaFactor } from '@/lib/backend/types'
import { usePrefs } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { COUNTRIES, useMoney } from '@/lib/format'
import { env } from '@/lib/env'
import { RequireAuth, useTitle } from '@/components/common'
import { Badge, Button, Card, Checkbox, Field, Input, PageHeader, Select, TabPanel, Tabs, Textarea, toast, toastError } from '@/components/ui'

export default function Settings() {
  const t = useT()
  useTitle(t('Settings'))
  const s = useSearch({ from: '/settings' }) as { tab?: string }
  const navigate = useNavigate({ from: '/settings' })
  const tab = s.tab ?? 'profile'
  return (
    <RequireAuth>
      <PageHeader title={t('Settings')} />
      <Tabs value={tab} onValueChange={(v) => void navigate({ search: { tab: v } })} tabs={[
        { value: 'profile', label: t('Profile') }, { value: 'security', label: 'Security' }, { value: 'selling', label: 'Selling' }, { value: 'privacy', label: t('Privacy') },
      ]}>
        <TabPanel value="profile"><ProfileTab /></TabPanel>
        <TabPanel value="security"><SecurityTab /></TabPanel>
        <TabPanel value="selling"><SellingTab /></TabPanel>
        <TabPanel value="privacy"><PrivacyTab /></TabPanel>
      </Tabs>
    </RequireAuth>
  )
}

function ProfileTab() {
  const t = useT()
  const me = useMe()
  const qc = useQueryClient()
  const prefs = usePrefs()
  const [f, setF] = useState({ display_name: '', bio: '', country: 'DE', currency: 'EUR', language: 'en', avatar_url: '' as string | null })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (me.data) setF({ display_name: me.data.display_name, bio: me.data.bio, country: me.data.country, currency: me.data.currency, language: me.data.language, avatar_url: me.data.avatar_url })
  }, [me.data])
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await rpc('update_profile', { p: f })
      prefs.set({ currency: f.currency as 'EUR', lang: f.language as 'en' })
      void qc.invalidateQueries({ queryKey: qk.me })
      toast('Profile saved', undefined, 'good')
    } catch (err) { toastError(err) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={save} className="max-w-xl space-y-4">
      <div className="flex items-center gap-4">
        <div className="size-16 rounded-full bg-accent-soft overflow-hidden flex items-center justify-center text-accent-strong font-semibold uppercase">
          {f.avatar_url ? <img src={f.avatar_url} alt="" className="size-full object-cover" /> : me.data?.username.slice(0, 2)}
        </div>
        <label className="text-sm text-accent cursor-pointer">
          Upload avatar
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            try { const url = await (await getBackend()).uploadImage('avatars', file); setF((x) => ({ ...x, avatar_url: url })) } catch (err) { toastError(err) }
          }} />
        </label>
      </div>
      <Field label="Display name" htmlFor="dn"><Input id="dn" value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></Field>
      <Field label="About you" htmlFor="bio"><Textarea id="bio" value={f.bio} maxLength={1000} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label={t('Country')} htmlFor="ct"><Select id="ct" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>{Object.entries(COUNTRIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label={t('Currency')} htmlFor="cu"><Select id="cu" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}><option>EUR</option><option>CHF</option><option>USD</option></Select></Field>
        <Field label={t('Language')} htmlFor="lg"><Select id="lg" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })}><option value="en">English</option><option value="de">Deutsch</option></Select></Field>
      </div>
      <Checkbox label={t('Dark mode')} checked={prefs.theme === 'dark'} onChange={(v) => prefs.set({ theme: v ? 'dark' : 'light' })} />
      <div><Button type="submit" loading={busy}>{t('Save')}</Button></div>
    </form>
  )
}

function SecurityTab() {
  const [factors, setFactors] = useState<MfaFactor[]>([])
  const [enroll, setEnroll] = useState<{ factorId: string; secret: string; uri: string; qr?: string } | null>(null)
  const [code, setCode] = useState('')
  const [pw, setPw] = useState('')
  const load = async () => setFactors(await (await getBackend()).mfa.list().catch(() => []))
  useEffect(() => void load(), [])
  const verified = factors.find((f) => f.status === 'verified')
  return (
    <div className="max-w-xl space-y-8">
      <Card className="p-5 space-y-3">
        <p className="font-medium">Two-factor authentication (TOTP)</p>
        {verified ? (
          <div className="flex items-center gap-3">
            <Badge tone="good">Enabled</Badge>
            <Button variant="secondary" size="sm" onClick={async () => { try { await (await getBackend()).mfa.unenroll(verified.id); toast('2FA disabled'); void load() } catch (e) { toastError(e) } }}>Disable</Button>
          </div>
        ) : enroll ? (
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault()
            try { await (await getBackend()).mfa.verify(enroll.factorId, code); toast('2FA enabled', 'You will be asked for a code when signing in.', 'good'); setEnroll(null); void load() } catch (err) { toastError(err) }
          }}>
            {enroll.qr && <img src={enroll.qr} alt="QR code for your authenticator app" className="size-40 bg-white p-2 rounded-lg" />}
            <p className="text-sm">Add this key to your authenticator app:</p>
            <code className="block break-all rounded-lg bg-sunken p-3 text-sm font-mono">{enroll.secret}</code>
            <Field label="6-digit code" htmlFor="totp"><Input id="totp" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
            <Button type="submit">Verify & enable</Button>
          </form>
        ) : (
          <>
            <p className="text-sm text-ink-3">Protect your account with an authenticator app (Google Authenticator, 1Password, …).</p>
            <Button size="sm" onClick={async () => { try { setEnroll(await (await getBackend()).mfa.enroll()) } catch (e) { toastError(e) } }}>Set up 2FA</Button>
          </>
        )}
      </Card>
      <Card className="p-5">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); try { await (await getBackend()).updatePassword(pw); setPw(''); toast('Password changed', undefined, 'good') } catch (err) { toastError(err) } }}>
          <p className="font-medium">Change password</p>
          <Field label="New password" htmlFor="npw"><Input id="npw" type="password" minLength={8} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={pw.length < 8}>Update password</Button>
        </form>
      </Card>
      <p className="text-xs text-ink-3">Data mode: <b>{env.mode}</b>{env.mode === 'local' ? ' – everything is stored in this browser (IndexedDB).' : ' – Supabase (Postgres, Auth, Realtime, Storage).'}</p>
    </div>
  )
}

function SellingTab() {
  const me = useMe()
  const qc = useQueryClient()
  const money = useMoney()
  const [f, setF] = useState({ shop_name: '', vacation: false, vacation_note: '', free_shipping_from: '' })
  const [kyc, setKyc] = useState({ name: '', birth: '', doc: '' })
  useEffect(() => {
    if (me.data) setF({ shop_name: me.data.shop_name ?? '', vacation: me.data.vacation, vacation_note: (me.data.vacation_note as string) ?? '', free_shipping_from: me.data.free_shipping_from ? String(me.data.free_shipping_from / 100) : '' })
  }, [me.data])
  const refresh = () => qc.invalidateQueries({ queryKey: qk.me })
  if (!me.data) return null
  const rules = me.data.level_rules
  return (
    <div className="max-w-2xl space-y-6">
      <Card className="p-5 space-y-3">
        <p className="font-medium">Seller level: <span className="capitalize">{me.data.seller_level}</span></p>
        <p className="text-sm text-ink-3">Commission {rules.fee_bps / 100}% · up to {rules.max_listings.toLocaleString()} active listings · max {money(rules.max_price_cents)} per item.</p>
        <div className="grid sm:grid-cols-3 gap-2 text-sm">
          {(['private', 'professional', 'power'] as const).map((l) => (
            <button key={l} disabled={me.data!.seller_level === l} onClick={async () => { try { await rpc('request_seller_level', { p_level: l }); void refresh(); toast(`You are now a ${l} seller`, undefined, 'good') } catch (e) { toastError(e) } }}
              className="rounded-xl border border-line p-3 text-left hover:border-line-strong disabled:border-accent disabled:bg-accent-soft">
              <p className="font-medium capitalize">{l}</p>
              <p className="text-xs text-ink-3">{l === 'private' ? '5% fee · 500 listings' : l === 'professional' ? '4% fee · 20k listings · KYC' : '3% fee · 200k listings · KYC'}</p>
            </button>
          ))}
        </div>
      </Card>
      <Card className="p-5 space-y-3">
        <p className="font-medium">Identity verification <Badge tone={me.data.kyc === 'verified' ? 'good' : me.data.kyc === 'rejected' ? 'bad' : 'neutral'}>{me.data.kyc}</Badge></p>
        <p className="text-sm text-ink-3">Simulated KYC: nothing is uploaded or checked against real records. Any full name, an adult birth date and a document number ≥ 5 characters passes.</p>
        {me.data.kyc !== 'verified' && (
          <form className="grid sm:grid-cols-3 gap-2" onSubmit={async (e) => { e.preventDefault(); try { await rpc('submit_kyc', { p_full_name: kyc.name, p_birthdate: kyc.birth, p_document: kyc.doc }); void refresh() } catch (err) { toastError(err) } }}>
            <Input aria-label="Full name" placeholder="Full name" value={kyc.name} onChange={(e) => setKyc({ ...kyc, name: e.target.value })} />
            <Input aria-label="Birth date" type="date" value={kyc.birth} onChange={(e) => setKyc({ ...kyc, birth: e.target.value })} />
            <Input aria-label="Document number" placeholder="ID number (fake)" value={kyc.doc} onChange={(e) => setKyc({ ...kyc, doc: e.target.value })} />
            <Button type="submit" size="sm" className="sm:col-span-3 justify-self-start">Submit verification</Button>
          </form>
        )}
      </Card>
      <Card className="p-5">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault()
          try {
            await rpc('update_profile', { p: { shop_name: f.shop_name || null, vacation: f.vacation, vacation_note: f.vacation_note, free_shipping_from: f.free_shipping_from ? String(Math.round(Number(f.free_shipping_from) * 100)) : '' } })
            void refresh(); toast('Saved', undefined, 'good')
          } catch (err) { toastError(err) }
        }}>
          <Field label="Shop name (optional)" htmlFor="shop"><Input id="shop" value={f.shop_name} onChange={(e) => setF({ ...f, shop_name: e.target.value })} /></Field>
          <Field label="Free standard shipping from (EUR, optional)" htmlFor="fs"><Input id="fs" type="number" min="0" value={f.free_shipping_from} onChange={(e) => setF({ ...f, free_shipping_from: e.target.value })} /></Field>
          <Checkbox label="Vacation mode – hide my listings from buyers" checked={f.vacation} onChange={(v) => setF({ ...f, vacation: v })} />
          {f.vacation && <Input aria-label="Vacation note" placeholder="Back on …" value={f.vacation_note} onChange={(e) => setF({ ...f, vacation_note: e.target.value })} />}
          <Button type="submit" size="sm">Save</Button>
        </form>
      </Card>
    </div>
  )
}

function PrivacyTab() {
  const navigate = useNavigate()
  const prefs = usePrefs()
  const [confirm, setConfirm] = useState('')
  return (
    <div className="max-w-xl space-y-6">
      <Card className="p-5 space-y-2">
        <p className="font-medium">Export your data</p>
        <p className="text-sm text-ink-3">Download everything we store about you as JSON (GDPR Art. 15 & 20).</p>
        <Button size="sm" variant="secondary" onClick={async () => {
          try {
            const data = await rpc('gdpr_export')
            const a = document.createElement('a')
            a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
            a.download = 'cardloft-export.json'
            a.click()
          } catch (e) { toastError(e) }
        }}>Download JSON</Button>
      </Card>
      <Card className="p-5 space-y-2">
        <p className="font-medium">Cookies</p>
        <p className="text-sm text-ink-3">Current choice: {prefs.cookieConsent ?? 'not set'}. We only use essential storage.</p>
        <Button size="sm" variant="secondary" onClick={() => prefs.set({ cookieConsent: null })}>Change choice</Button>
      </Card>
      <Card className="p-5 space-y-3 border-bad/40">
        <p className="font-medium text-bad">Delete account</p>
        <p className="text-sm text-ink-3">Removes your listings, collection and lists and anonymises your profile. Completed orders and ledger entries are kept (pseudonymised) for accounting. Open orders must be finished first.</p>
        <Input aria-label="Type DELETE to confirm" placeholder="Type DELETE" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <Button variant="danger" size="sm" disabled={confirm !== 'DELETE'} onClick={async () => {
          try { await rpc('gdpr_delete_account'); await (await getBackend()).signOut(); toast('Account deleted'); void navigate({ to: '/' }) } catch (e) { toastError(e) }
        }}>Delete my account</Button>
      </Card>
    </div>
  )
}
