import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useApiQuery } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { formatDate, useMoney } from '@/lib/format'
import { usePrefs } from '@/lib/store'
import { RequireAuth, StatusBadge, useTitle } from '@/components/common'
import { CardImage, Empty, PageHeader, Skeleton, Tabs } from '@/components/ui'

interface Row { id: string; code: string; status: string; total_cents: number; item_count: number; created_at: string; counterparty: string; image: string | null }

function List({ side }: { side: 'buyer' | 'seller' }) {
  const money = useMoney()
  const lang = usePrefs((p) => p.lang)
  const q = useApiQuery<Row[]>(['orders', side], 'list_orders', { p_side: side }, { auth: true })
  if (q.isLoading) return <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-16" />)}</div>
  if (!q.data?.length) return <Empty title={side === 'buyer' ? 'No purchases yet' : 'No sales yet'}>{side === 'buyer' ? <Link to="/search" className="underline">Find some cards</Link> : <Link to="/sell" className="underline">List your first card</Link>}</Empty>
  const open = side === 'seller' ? q.data.filter((o) => o.status === 'paid').length : 0
  return (
    <div>
      {open > 0 && <p className="mb-4 rounded-xl bg-accent-soft text-accent-strong px-4 py-3 text-sm">{open} order{open > 1 ? 's' : ''} waiting to be shipped.</p>}
      <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
        {q.data.map((o) => (
          <li key={o.id}>
            <Link to="/orders/$id" params={{ id: o.id }} className="flex items-center gap-4 px-4 py-3 hover:bg-sunken/60">
              <div className="w-9 shrink-0">{o.image ? <CardImage src={o.image} alt="" size="small" /> : null}</div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium"><span className="font-mono">#{o.code}</span> · {side === 'buyer' ? 'from' : 'to'} {o.counterparty}</p>
                <p className="text-xs text-ink-3">{formatDate(o.created_at, lang)} · {o.item_count} card{o.item_count > 1 ? 's' : ''}</p>
              </div>
              <StatusBadge status={o.status} />
              <span className="w-20 text-right tabular font-medium text-sm">{money(o.total_cents)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function Orders() {
  const t = useT()
  useTitle(t('Orders'))
  const s = useSearch({ from: '/orders' }) as { side?: 'buyer' | 'seller' }
  const navigate = useNavigate({ from: '/orders' })
  const side = s.side ?? 'buyer'
  return (
    <RequireAuth>
      <PageHeader title={t('Orders')} />
      <Tabs value={side} onValueChange={(v) => void navigate({ search: { side: v as 'buyer' } })} tabs={[{ value: 'buyer', label: t('Purchases') }, { value: 'seller', label: t('Sales') }]}>
        <List side={side} />
      </Tabs>
    </RequireAuth>
  )
}
