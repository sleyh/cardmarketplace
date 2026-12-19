import { exact, greedy, plans, type Offer, type Want } from './optimizer'

type Msg = { id: number; wants: Want[]; offers: Offer[]; to: string; mode: 'greedy' | 'exact' | 'plans' | 'plans-fast' }

self.onmessage = (ev: MessageEvent<Msg>) => {
  const { id, wants, offers, to, mode } = ev.data
  try {
    const t0 = performance.now()
    const result =
      mode === 'greedy' ? greedy(wants, offers, to) : mode === 'plans' || mode === 'plans-fast' ? plans(wants, offers, to, { timeMs: 1800, fast: mode === 'plans-fast' }) : exact(wants, offers, to, { timeMs: 5000 })
    ;(self as unknown as Worker).postMessage({ id, ok: true, result, ms: Math.round(performance.now() - t0) })
  } catch (e) {
    ;(self as unknown as Worker).postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) })
  }
}
