import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { rpc, useApiQuery } from '@/lib/api'
import { env } from '@/lib/env'
import { timeAgo } from '@/lib/format'
import { log } from '@/lib/log'
import { useSession } from '@/lib/session'
import { useTitle } from '@/components/common'
import { Badge, Button, Card, Checkbox, Field, Input, PageHeader, toast, toastError } from '@/components/ui'

interface Dev {
  keys: { id: string; name: string; prefix: string; scopes: string[]; last_used_at: string | null; revoked_at: string | null; created_at: string }[]
  webhooks: { id: string; url: string; events: string[]; secret: string; active: boolean; created_at: string }[]
  deliveries: { id: number; event: string; payload: unknown; status: string; created_at: string }[]
}

const API = 'https://yrvgbaviiyracddlvgxz.supabase.co/functions/v1/public-api'

export default function Developers() {
  useTitle('Developers')
  const { user } = useSession()
  const qc = useQueryClient()
  const d = useApiQuery<Dev>(['developer_overview'], 'developer_overview', undefined, { auth: true, enabled: !!user })
  const [name, setName] = useState('My integration')
  const [write, setWrite] = useState(false)
  const [newKey, setNewKey] = useState<string | null>(null)
  const [hook, setHook] = useState('https://example.com/cardloft-webhook')
  const refresh = () => qc.invalidateQueries({ queryKey: ['developer_overview'] })
  const [logs, setLogs] = useState(() => log.entries().slice(-30))

  return (
    <>
      <PageHeader title="Developers" subtitle="A small REST API for prices, offers and your own listings and orders. Demo data only." />
      <div className="grid lg:grid-cols-[1fr_380px] gap-8 items-start">
        <div className="space-y-6">
          <Card className="p-5 space-y-3 text-sm">
            <p className="font-medium text-base">Quick start</p>
            <p className="text-ink-2">Base URL <code className="font-mono text-xs bg-sunken rounded px-1.5 py-0.5 break-all">{API}</code>. Send your key as a bearer token. 60 requests per minute per key; over the limit you get HTTP 429 with <code className="font-mono text-xs">Retry-After</code>.</p>
            <pre className="bg-sunken rounded-xl p-4 overflow-x-auto text-xs font-mono">{`curl -H "Authorization: Bearer cl_live_…" \\
  ${API}/v1/me/listings?limit=10

curl -H "Authorization: Bearer cl_live_…" \\
  ${API}/v1/prices/<scryfall-card-id>

curl -X PATCH -H "Authorization: Bearer cl_live_…" \\
  -H "Content-Type: application/json" -d '{"price_cents": 450}' \\
  ${API}/v1/me/listings/<listing-id>`}</pre>
            <p><a className="text-accent" href={`${env.base}openapi.json`} target="_blank" rel="noreferrer">OpenAPI 3.1 specification →</a></p>
            {env.mode === 'local' && <p className="text-warn">You are in local mode: keys created here live only in this browser’s database, so the hosted API won’t accept them.</p>}
          </Card>

          {user && (
            <Card>
              <p className="px-5 py-3 border-b border-line font-medium">API keys</p>
              <div className="p-5 flex flex-wrap items-end gap-3 border-b border-line">
                <Field label="Name" htmlFor="k-name"><Input id="k-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
                <Checkbox label="Allow writes (update listings)" checked={write} onChange={setWrite} />
                <Button onClick={async () => { try { const r = await rpc<{ key: string }>('create_api_key', { p_name: name, p_scopes: write ? ['read', 'write'] : ['read'] }); setNewKey(r.key); void refresh() } catch (e) { toastError(e) } }}>Create key</Button>
              </div>
              {newKey && (
                <div className="mx-5 mt-4 rounded-xl bg-accent-soft p-4 text-sm">
                  <p className="font-medium">Copy your key now – it won’t be shown again.</p>
                  <code className="block mt-2 font-mono text-xs break-all">{newKey}</code>
                  <Button size="sm" className="mt-2" variant="secondary" onClick={() => { void navigator.clipboard.writeText(newKey); toast('Copied', undefined, 'good') }}>Copy</Button>
                </div>
              )}
              <ul className="divide-y divide-line text-sm mt-2">
                {d.data?.keys.length === 0 && <li className="px-5 py-4 text-ink-3">No keys yet.</li>}
                {d.data?.keys.map((k) => (
                  <li key={k.id} className="px-5 py-3 flex flex-wrap items-center gap-3">
                    <span className="font-medium">{k.name}</span>
                    <code className="font-mono text-xs text-ink-3">{k.prefix}…</code>
                    {k.scopes.map((s) => <Badge key={s}>{s}</Badge>)}
                    <span className="flex-1 text-xs text-ink-3">{k.last_used_at ? `used ${timeAgo(k.last_used_at)}` : 'never used'}</span>
                    {k.revoked_at ? <Badge tone="bad">revoked</Badge> : <Button size="sm" variant="ghost" onClick={async () => { await rpc('revoke_api_key', { p_id: k.id }); void refresh() }}>Revoke</Button>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {user && (
            <Card>
              <p className="px-5 py-3 border-b border-line font-medium">Webhooks</p>
              <div className="p-5 flex flex-wrap items-end gap-3 border-b border-line">
                <Field label="HTTPS endpoint" htmlFor="wh"><Input id="wh" value={hook} onChange={(e) => setHook(e.target.value)} className="min-w-72" /></Field>
                <Button onClick={async () => { try { await rpc('create_webhook', { p_url: hook, p_events: ['order.created', 'order.updated'] }); toast('Webhook added', undefined, 'good'); void refresh() } catch (e) { toastError(e) } }}>Add webhook</Button>
              </div>
              <ul className="divide-y divide-line text-sm">
                {d.data?.webhooks.map((w) => (
                  <li key={w.id} className="px-5 py-3"><p className="font-mono text-xs break-all">{w.url}</p><p className="text-xs text-ink-3 mt-1">{w.events.join(', ')} · signing secret <code className="font-mono">{w.secret.slice(0, 12)}…</code></p></li>
                ))}
              </ul>
              <p className="px-5 py-3 text-xs text-ink-3 border-t border-line">Deliveries are recorded but not sent in the demo (no outbound HTTP). Payloads are listed below.</p>
              <ul className="divide-y divide-line text-xs font-mono max-h-64 overflow-auto">
                {d.data?.deliveries.map((x) => <li key={x.id} className="px-5 py-2"><span className="text-accent">{x.event}</span> {JSON.stringify(x.payload)} <span className="text-ink-3">· {timeAgo(x.created_at)}</span></li>)}
              </ul>
            </Card>
          )}
          {!user && <Card className="p-5 text-sm text-ink-2">Sign in to create API keys and webhooks.</Card>}
        </div>

        <Card className="p-5">
          <div className="flex items-center"><p className="font-medium flex-1">Client log</p><Button size="sm" variant="ghost" onClick={() => setLogs(log.entries().slice(-30))}>Refresh</Button></div>
          <p className="text-xs text-ink-3 mt-1">Structured logs from this browser session (errors, slow calls). Nothing is sent anywhere.</p>
          <ul className="mt-3 space-y-1 font-mono text-[11px] max-h-[480px] overflow-auto">
            {logs.length === 0 && <li className="text-ink-3">Nothing logged yet.</li>}
            {logs.map((l, i) => <li key={i} className={l.level === 'error' ? 'text-bad' : l.level === 'warn' ? 'text-warn' : 'text-ink-3'}>{l.ts.slice(11, 19)} {l.level} {l.msg} {l.ctx ? JSON.stringify(l.ctx) : ''}</li>)}
          </ul>
        </Card>
      </div>
    </>
  )
}
