import { exact, greedy, type Offer, type Want } from './optimizer'

self.onmessage = (ev: MessageEvent<{ id: number; wants: Want[]; offers: Offer[]; to: string; mode: 'greedy' | 'exact' }>) => {
  const { id, wants, offers, to, mode } = ev.data
  try {
    const t0 = performance.now()
    const result = mode === 'greedy' ? greedy(wants, offers, to) : exact(wants, offers, to, { timeMs: 5000 })
    ;(self as unknown as Worker).postMessage({ id, ok: true, result, ms: Math.round(performance.now() - t0) })
  } catch (e) {
    ;(self as unknown as Worker).postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) })
  }
}
