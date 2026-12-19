import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { rpc, useApiQuery, useMe } from '@/lib/api'
import { flag, timeAgo, useMoney } from '@/lib/format'
import { RequireAuth, useTitle } from '@/components/common'
import { Badge, Button, Card, Empty, Input, PageHeader, Skeleton, Stat, TabPanel, Tabs, toast, toastError } from '@/components/ui'

interface Overview {
  reports: { id: string; target_type: string; target_id: string; reason: string; status: string; resolution: string | null; reporter: string; created_at: string }[]
  disputes: { id: string; code: string; status: string; total_cents: number; buyer: string; seller: string; updated_at: string }[]
  flags: { user_id: string; username: string; flag: string; detail: string }[]
  users: { id: string; username: string; country: string; role: string; seller_level: string; kyc: string; banned_at: string | null; is_demo: boolean; created_at: string }[]
  audit: { id: number; actor: string | null; action: string; target_type: string; target_id: string | null; details: Record<string, unknown>; created_at: string }[]
  flags_config: { key: string; enabled: boolean; description: string }[]
  totals: { gmv_cents: number; fees_cents: number; escrow_cents: number; orders: number; users: number }
}

export default function Admin() {
  useTitle('Admin')
  const money = useMoney()
  const me = useMe()
  const qc = useQueryClient()
  const isAdmin = me.data?.role === 'admin' || me.data?.role === 'moderator'
  const q = useApiQuery<Overview>(['admin_overview'], 'admin_overview', undefined, { auth: true, enabled: isAdmin })
  const [tab, setTab] = useState('reports')
  const [userFilter, setUserFilter] = useState('')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin_overview'] })
  const run = async (fn: string, args: Record<string, unknown>, msg: string) => {
    try { await rpc(fn, args); toast(msg, undefined, 'good'); void refresh() } catch (e) { toastError(e) }
  }

  if (me.data && !isAdmin) return <RequireAuth><Empty title="Admins only" icon="⛔">Sign in with the admin demo account to see moderation tools.</Empty></RequireAuth>
  const d = q.data
  return (
    <RequireAuth>
      <PageHeader title="Admin & moderation" subtitle="Reports, disputes, users, fraud signals, feature flags and the audit log. Every action is recorded." />
      {!d ? <Skeleton className="h-60" /> : (
        <>
          <div className="grid sm:grid-cols-5 gap-3 mb-8">
            <Stat label="GMV (demo)" value={money(d.totals.gmv_cents)} />
            <Stat label="Fees earned" value={money(d.totals.fees_cents)} />
            <Stat label="Held in escrow" value={money(d.totals.escrow_cents)} />
            <Stat label="Orders" value={d.totals.orders.toLocaleString()} />
            <Stat label="Users" value={d.totals.users.toLocaleString()} />
          </div>
          <Tabs value={tab} onValueChange={setTab} tabs={[
            { value: 'reports', label: `Reports (${d.reports.filter((r) => r.status === 'open').length})` },
            { value: 'disputes', label: `Disputes (${d.disputes.length})` },
            { value: 'users', label: 'Users' },
            { value: 'fraud', label: `Fraud signals (${d.flags.length})` },
            { value: 'flags', label: 'Feature flags' },
            { value: 'audit', label: 'Audit log' },
          ]}>
            <TabPanel value="reports">
              {!d.reports.length ? <Empty title="No reports" /> : (
                <Card><ul className="divide-y divide-line text-sm">
                  {d.reports.map((r) => (
                    <li key={r.id} className="px-5 py-3 flex flex-wrap items-center gap-3">
                      <Badge tone={r.status === 'open' ? 'warn' : 'neutral'}>{r.status}</Badge>
                      <div className="min-w-0 flex-1">
                        <p><span className="font-medium">{r.target_type}</span> <span className="font-mono text-xs text-ink-3">{r.target_id.slice(0, 8)}</span> – {r.reason}</p>
                        <p className="text-xs text-ink-3">by {r.reporter} · {timeAgo(r.created_at)}{r.resolution ? ` · ${r.resolution}` : ''}</p>
                      </div>
                      {r.status === 'open' && (<>
                        <Input aria-label="Resolution note" placeholder="Note" className="w-40 h-8" value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                        <Button size="sm" onClick={() => run('admin_resolve_report', { p_report: r.id, p_status: 'actioned', p_resolution: notes[r.id] || 'actioned' }, 'Report actioned')}>Action</Button>
                        <Button size="sm" variant="ghost" onClick={() => run('admin_resolve_report', { p_report: r.id, p_status: 'dismissed', p_resolution: notes[r.id] || 'dismissed' }, 'Report dismissed')}>Dismiss</Button>
                      </>)}
                    </li>
                  ))}
                </ul></Card>
              )}
            </TabPanel>
            <TabPanel value="disputes">
              {!d.disputes.length ? <Empty title="No open disputes" icon="⚖" /> : (
                <Card><ul className="divide-y divide-line text-sm">
                  {d.disputes.map((o) => (
                    <li key={o.id} className="px-5 py-3 flex flex-wrap items-center gap-3">
                      <Link to="/orders/$id" params={{ id: o.id }} className="font-mono font-medium hover:text-accent">{o.code}</Link>
                      <Badge tone="bad">{o.status.replace('_', ' ')}</Badge>
                      <span className="flex-1 text-ink-3">{o.buyer} ← {o.seller} · {timeAgo(o.updated_at)}</span>
                      <span className="tabular">{money(o.total_cents)}</span>
                      <Button size="sm" onClick={() => run('admin_resolve_dispute', { p_order: o.id, p_outcome: 'refund', p_note: 'Refunded by moderation' }, 'Buyer refunded')}>Refund buyer</Button>
                      <Button size="sm" variant="secondary" onClick={() => run('admin_resolve_dispute', { p_order: o.id, p_outcome: 'release', p_note: 'Released by moderation' }, 'Paid out to seller')}>Release to seller</Button>
                    </li>
                  ))}
                </ul></Card>
              )}
            </TabPanel>
            <TabPanel value="users">
              <Card>
                <div className="px-5 py-3 border-b border-line"><Input aria-label="Filter users" placeholder="Filter by username" value={userFilter} onChange={(e) => setUserFilter(e.target.value)} className="max-w-xs" /></div>
                <ul className="divide-y divide-line text-sm">
                  {d.users.filter((u) => u.username.includes(userFilter.toLowerCase())).map((u) => (
                    <li key={u.id} className="px-5 py-2.5 flex flex-wrap items-center gap-3">
                      <span>{flag(u.country)}</span>
                      <Link to="/u/$username" params={{ username: u.username }} className="font-medium hover:text-accent">{u.username}</Link>
                      {u.is_demo && <Badge>demo</Badge>}
                      {u.role !== 'user' && <Badge tone="accent">{u.role}</Badge>}
                      <span className="text-xs text-ink-3 capitalize">{u.seller_level} · KYC {u.kyc}</span>
                      <span className="flex-1" />
                      {u.banned_at ? (<><Badge tone="bad">banned</Badge><Button size="sm" variant="secondary" onClick={() => run('admin_ban', { p_user: u.id, p_ban: false }, 'User unbanned')}>Unban</Button></>)
                        : u.role !== 'admin' && <Button size="sm" variant="ghost" onClick={() => run('admin_ban', { p_user: u.id, p_ban: true, p_reason: 'Moderation (demo)' }, 'User banned, listings paused')}>Ban</Button>}
                    </li>
                  ))}
                </ul>
              </Card>
            </TabPanel>
            <TabPanel value="fraud">
              {!d.flags.length ? <Empty title="No fraud signals" icon="✓">Rules: ≥3 claims in 30 days, &gt;300 listings on a week-old account, ≥2 open reports.</Empty> : (
                <Card><ul className="divide-y divide-line text-sm">
                  {d.flags.map((f, i) => <li key={i} className="px-5 py-2.5 flex gap-3"><Link to="/u/$username" params={{ username: f.username }} className="font-medium hover:text-accent">{f.username}</Link><Badge tone="warn">{f.flag.replace(/_/g, ' ')}</Badge><span className="text-ink-3">{f.detail}</span></li>)}
                </ul></Card>
              )}
            </TabPanel>
            <TabPanel value="flags">
              <Card><ul className="divide-y divide-line text-sm">
                {d.flags_config.map((f) => (
                  <li key={f.key} className="px-5 py-3 flex items-center gap-3">
                    <div className="flex-1"><p className="font-mono font-medium">{f.key}</p><p className="text-xs text-ink-3">{f.description}</p></div>
                    <Button size="sm" variant={f.enabled ? 'primary' : 'secondary'} role="switch" aria-checked={f.enabled} onClick={() => run('admin_set_flag', { p_key: f.key, p_enabled: !f.enabled }, `${f.key} ${f.enabled ? 'disabled' : 'enabled'}`)}>{f.enabled ? 'On' : 'Off'}</Button>
                  </li>
                ))}
              </ul></Card>
            </TabPanel>
            <TabPanel value="audit">
              <Card><ul className="divide-y divide-line text-sm">
                {!d.audit.length && <li className="px-5 py-4 text-ink-3">No entries yet.</li>}
                {d.audit.map((a) => (
                  <li key={a.id} className="px-5 py-2 flex flex-wrap gap-3">
                    <span className="text-xs text-ink-3 w-24">{timeAgo(a.created_at)}</span>
                    <span className="font-medium">{a.actor ?? 'system'}</span>
                    <span className="font-mono text-xs bg-sunken rounded px-1.5 py-0.5">{a.action}</span>
                    <span className="text-ink-3">{a.target_type} {a.target_id?.slice(0, 12)}</span>
                    {Object.keys(a.details ?? {}).length > 0 && <span className="text-xs text-ink-3 truncate max-w-80">{JSON.stringify(a.details)}</span>}
                  </li>
                ))}
              </ul></Card>
            </TabPanel>
          </Tabs>
        </>
      )}
    </RequireAuth>
  )
}
