import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { qk, rpc, useApiQuery } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { timeAgo } from '@/lib/format'
import { usePrefs } from '@/lib/store'
import { RequireAuth, useTitle } from '@/components/common'
import { Button, Dialog, Empty, PageHeader, Skeleton, cx, toastError } from '@/components/ui'

interface N { id: number; kind: string; title: string; body: string; link: string | null; read_at: string | null; emailed_at: string | null; created_at: string }
const ICON: Record<string, string> = { order: '📦', sale: '💶', message: '✉', rating: '★', offer: '⇄', want: '◎', price_alert: '🔔', buylist: '🏷', welcome: '👋' }

export default function Notifications() {
  const t = useT()
  useTitle(t('Notifications'))
  const lang = usePrefs((p) => p.lang)
  const qc = useQueryClient()
  const n = useApiQuery<N[]>(['notifications'], 'list_notifications', undefined, { auth: true })
  const [digest, setDigest] = useState<{ subject: string; items: { title: string; body: string; at: string }[] } | null>(null)

  return (
    <RequireAuth>
      <PageHeader title={t('Notifications')} actions={<>
        <Button variant="secondary" size="sm" onClick={async () => { try { setDigest(await rpc('email_digest_preview')); void qc.invalidateQueries({ queryKey: ['notifications'] }) } catch (e) { toastError(e) } }}>Preview email digest</Button>
        <Button variant="ghost" size="sm" onClick={async () => { await rpc('mark_notifications_read'); void qc.invalidateQueries({ queryKey: ['notifications'] }); void qc.invalidateQueries({ queryKey: qk.unread }) }}>Mark all read</Button>
      </>} />
      {n.isLoading ? <Skeleton className="h-40" /> : !n.data?.length ? <Empty title="You’re all caught up" icon="✓" /> : (
        <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
          {n.data.map((x) => {
            const inner = (
              <div className={cx('flex gap-3 px-4 py-3', !x.read_at && 'bg-accent-soft/40')}>
                <span className="w-6 text-center" aria-hidden>{ICON[x.kind] ?? '•'}</span>
                <div className="min-w-0 flex-1">
                  <p className={cx('text-sm', !x.read_at && 'font-medium')}>{x.title}</p>
                  {x.body && <p className="text-sm text-ink-3 truncate">{x.body}</p>}
                </div>
                <span className="text-xs text-ink-3 whitespace-nowrap">{timeAgo(x.created_at, lang)}{x.emailed_at ? ' · ✉' : ''}</span>
              </div>
            )
            return <li key={x.id}>{x.link ? <Link to={x.link} className="block hover:bg-sunken/60">{inner}</Link> : inner}</li>
          })}
        </ul>
      )}
      <Dialog open={digest != null} onOpenChange={(o) => !o && setDigest(null)} title={digest?.subject ?? ''} description="Simulated email – nothing is actually sent.">
        {digest?.items.length ? (
          <ul className="space-y-2 text-sm">{digest.items.map((i, k) => <li key={k} className="rounded-lg bg-sunken p-3"><p className="font-medium">{i.title}</p><p className="text-ink-3">{i.body}</p></li>)}</ul>
        ) : <p className="text-sm text-ink-3">Nothing new to include in the digest.</p>}
      </Dialog>
    </RequireAuth>
  )
}
