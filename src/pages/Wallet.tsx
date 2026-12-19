import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { WalletSchema, qk, rpc, useApiQuery } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { formatDate, useMoney } from '@/lib/format'
import { usePrefs } from '@/lib/store'
import { RequireAuth, useTitle } from '@/components/common'
import { Button, Card, Field, Input, PageHeader, Skeleton, Stat, toast, toastError, cx } from '@/components/ui'
import type { z } from 'zod'

const KIND: Record<string, string> = { topup: 'Top-up', payout: 'Payout', order_payment: 'Payment into escrow', escrow_release: 'Sale released', fee: 'Commission', refund: 'Refund', adjustment: 'Buylist / adjustment' }

export default function Wallet() {
  const t = useT()
  useTitle(t('Wallet'))
  const money = useMoney()
  const lang = usePrefs((p) => p.lang)
  const qc = useQueryClient()
  const w = useApiQuery<z.infer<typeof WalletSchema>>(qk.wallet, 'wallet_summary', undefined, { auth: true, schema: WalletSchema })
  const [amount, setAmount] = useState('50')
  const [busy, setBusy] = useState<string | null>(null)

  const run = async (fn: 'wallet_topup' | 'wallet_payout') => {
    setBusy(fn)
    try {
      await rpc(fn, { p_amount_cents: Math.round(Number(amount) * 100) })
      toast(fn === 'wallet_topup' ? 'Wallet topped up (simulated)' : 'Payout requested (simulated)', undefined, 'good')
      void qc.invalidateQueries({ queryKey: qk.wallet })
      void qc.invalidateQueries({ queryKey: qk.me })
    } catch (e) { toastError(e) } finally { setBusy(null) }
  }

  return (
    <RequireAuth>
      <PageHeader title={t('Wallet')} subtitle="A double-entry ledger with simulated money. Demo – no real payments." />
      <div className="grid md:grid-cols-[320px_1fr] gap-8 items-start">
        <div className="space-y-4">
          <Stat label={t('Balance')} value={w.data ? money(w.data.balance) : '…'} />
          <Stat label="Held in escrow for your sales" value={w.data ? money(w.data.pending_sales) : '…'} hint="Released when buyers confirm arrival." />
          <Card className="p-5 space-y-3">
            <Field label="Amount (EUR)" htmlFor="amt"><Input id="amt" type="number" min="1" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <div className="flex gap-2">
              <Button onClick={() => run('wallet_topup')} loading={busy === 'wallet_topup'}>{t('Top up')}</Button>
              <Button variant="secondary" onClick={() => run('wallet_payout')} loading={busy === 'wallet_payout'}>{t('Pay out')}</Button>
            </div>
            <p className="text-xs text-ink-3">Top-ups come from and payouts go to a simulated bank account. Making it real would mean a payment provider (e.g. Stripe Connect / Mangopay) and KYC – see the briefing.</p>
          </Card>
        </div>
        <Card>
          <p className="px-5 py-3 border-b border-line font-medium">{t('Transaction history')}</p>
          {w.isLoading ? <div className="p-5"><Skeleton className="h-40" /></div> : (
            <ul className="divide-y divide-line">
              {w.data?.history.length === 0 && <li className="px-5 py-6 text-sm text-ink-3">No transactions yet.</li>}
              {w.data?.history.map((h) => (
                <li key={`${h.id}-${h.amount_cents}`} className="flex items-center gap-4 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{KIND[h.kind] ?? h.kind}</p>
                    <p className="text-xs text-ink-3 truncate">{h.memo} · {formatDate(h.created_at, lang, true)} {h.order_id && <Link to="/orders/$id" params={{ id: h.order_id }} className="text-accent ml-1">order</Link>}</p>
                  </div>
                  <span className={cx('tabular font-medium', h.amount_cents > 0 ? 'text-good' : 'text-ink')}>{h.amount_cents > 0 ? '+' : ''}{money(h.amount_cents)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </RequireAuth>
  )
}
