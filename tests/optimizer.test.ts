import { describe, it, expect } from 'vitest'
import { bruteForce, exact, FEWEST, greedy, objective, plans, shippingQuote, suggestCartPlan, type Offer, type Want } from '../src/lib/optimizer'

const offer = (id: string, card: string, seller: string, price: number, extra: Partial<Offer> = {}): Offer => ({
  listing_id: id, card_id: card, oracle_id: `o-${card}`, seller_id: seller, country: 'DE', condition: 'NM', language: 'en', finish: 'nonfoil', quantity: 1, price_cents: price, ...extra,
})
const want = (card: string, quantity = 1, extra: Partial<Want> = {}): Want => ({ key: card, name: card, quantity, card_id: card, ...extra })

// deterministic PRNG
function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
}

describe('shipping', () => {
  it('matches the database rules', () => {
    expect(shippingQuote('DE', 'DE', 1, 100).price_cents).toBe(115)
    expect(shippingQuote('DE', 'AT', 1, 100).price_cents).toBe(185)
    expect(shippingQuote('CH', 'DE', 1, 100).zone).toBe('europe')
    expect(shippingQuote('DE', 'DE', 1, 3000)).toMatchObject({ tracked: true, price_cents: 395 })
    expect(shippingQuote('DE', 'DE', 20, 100).price_cents).toBe(185) // large letter
  })
})

describe('optimiser', () => {
  it('consolidates purchases with one seller when shipping outweighs small price differences', () => {
    const offers = [offer('a1', 'A', 's1', 100), offer('b1', 'B', 's1', 110), offer('a2', 'A', 's2', 90), offer('b2', 'B', 's3', 95)]
    const wants = [want('A'), want('B')]
    const s = exact(wants, offers, 'DE')
    expect(s.missing).toEqual([])
    expect(new Set(s.sellers.map((x) => x.seller_id))).toEqual(new Set(['s1']))
    expect(s.total_cents).toBe(100 + 110 + 115)
    // greedy is a heuristic: it splits here, which is exactly why the exact solver exists
    expect(greedy(wants, offers, 'DE').total_cents).toBeGreaterThanOrEqual(s.total_cents)
  })

  it('respects condition, finish, language and max price filters', () => {
    const offers = [
      offer('l1', 'A', 's1', 50, { condition: 'PL' }),
      offer('l2', 'A', 's2', 60, { finish: 'foil' }),
      offer('l3', 'A', 's3', 70, { language: 'de' }),
      offer('l4', 'A', 's4', 500),
      offer('l5', 'A', 's5', 80),
    ]
    const s = exact([want('A', 1, { min_condition: 'EX', finish: 'nonfoil', language: 'en', max_price_cents: 100 })], offers, 'DE')
    expect(s.picks.map((p) => p.listing_id)).toEqual(['l5'])
  })

  it('never buys more than a listing has and reports what cannot be covered', () => {
    const offers = [offer('a1', 'A', 's1', 100, { quantity: 2 }), offer('a2', 'A', 's2', 120)]
    const s = exact([want('A', 4)], offers, 'DE')
    expect(s.picks.reduce((n, p) => n + p.quantity, 0)).toBe(3)
    expect(s.missing).toEqual([{ want: 'A', quantity: 1 }])
  })

  it('matches by oracle id across printings', () => {
    const offers = [offer('p1', 'X1', 's1', 300, { oracle_id: 'bolt' }), offer('p2', 'X2', 's2', 200, { oracle_id: 'bolt' })]
    const s = exact([{ key: 'bolt', name: 'Bolt', quantity: 1, oracle_id: 'bolt' }], offers, 'DE')
    expect(s.picks[0].listing_id).toBe('p2')
  })

  it('applies free shipping thresholds', () => {
    const offers = [offer('a1', 'A', 'shop', 3000, { free_shipping_from: 2500 }), offer('a2', 'A', 'priv', 2900)]
    const s = exact([want('A')], offers, 'DE')
    expect(s.sellers[0].seller_id).toBe('shop')
    expect(s.shipping_cents).toBe(0)
  })

  it('exact solver equals brute force on random small instances and is never worse than greedy', () => {
    const r = rng(7)
    const countries = ['DE', 'AT', 'NL', 'FR', 'CH']
    for (let t = 0; t < 40; t++) {
      const nSellers = 3 + Math.floor(r() * 6)
      const nCards = 2 + Math.floor(r() * 5)
      const offers: Offer[] = []
      for (let s = 0; s < nSellers; s++) {
        const country = countries[Math.floor(r() * countries.length)]
        for (let c = 0; c < nCards; c++) {
          if (r() < 0.55) offers.push(offer(`t${t}s${s}c${c}`, `C${c}`, `S${s}`, 20 + Math.floor(r() * 400), { country, quantity: 1 + Math.floor(r() * 2) }))
        }
      }
      const wants = Array.from({ length: nCards }, (_, c) => want(`C${c}`, 1 + Math.floor(r() * 2)))
      const bf = bruteForce(wants, offers, 'DE')
      const ex = exact(wants, offers, 'DE')
      const gr = greedy(wants, offers, 'DE')
      const miss = (s: typeof bf) => s.missing.reduce((a, m) => a + m.quantity, 0)
      expect(miss(ex)).toBe(miss(bf))
      expect(ex.total_cents).toBe(bf.total_cents)
      expect(miss(ex) < miss(gr) || ex.total_cents <= gr.total_cents).toBe(true)
    }
  })

  it('handles a large instance within its budget', () => {
    const r = rng(42)
    const offers: Offer[] = []
    for (let s = 0; s < 120; s++) for (let c = 0; c < 60; c++) if (r() < 0.2) offers.push(offer(`s${s}c${c}`, `C${c}`, `S${s}`, 30 + Math.floor(r() * 900), { country: ['DE', 'AT', 'NL'][s % 3] }))
    const wants = Array.from({ length: 60 }, (_, c) => want(`C${c}`))
    const t0 = Date.now()
    const ex = exact(wants, offers, 'DE', { timeMs: 3000 })
    expect(Date.now() - t0).toBeLessThan(8000)
    expect(ex.total_cents).toBeLessThanOrEqual(greedy(wants, offers, 'DE').total_cents)
  })

  it('fewest-sellers mode picks one seller who covers everything even when splitting is cheaper', () => {
    const offers = [
      offer('a1', 'A', 'cheapA', 50), offer('b1', 'B', 'cheapB', 50), offer('c1', 'C', 'cheapC', 50),
      offer('a2', 'A', 'big', 400), offer('b2', 'B', 'big', 400), offer('c2', 'C', 'big', 400),
    ]
    const wants = [want('A'), want('B'), want('C')]
    const p = plans(wants, offers, 'DE')
    expect(p.fewest.sellers.map((s) => s.seller_id)).toEqual(['big'])
    expect(p.cheapest.sellers.length).toBe(3)
    expect(p.cheapest.total_cents).toBeLessThan(p.fewest.total_cents)
  })

  it('penalised exact matches penalised brute force and fewest never uses more sellers than cheapest', () => {
    const r = rng(11)
    for (let t = 0; t < 30; t++) {
      const offers: Offer[] = []
      const nSellers = 3 + Math.floor(r() * 5)
      const nCards = 2 + Math.floor(r() * 5)
      for (let s = 0; s < nSellers; s++) for (let c = 0; c < nCards; c++) if (r() < 0.5) offers.push(offer(`t${t}s${s}c${c}`, `C${c}`, `S${s}`, 20 + Math.floor(r() * 400), { country: ['DE', 'AT', 'FR'][s % 3] }))
      const wants = Array.from({ length: nCards }, (_, c) => want(`C${c}`))
      for (const pen of [250, FEWEST]) {
        const bf = bruteForce(wants, offers, 'DE', pen)
        const ex = exact(wants, offers, 'DE', { penalty: pen })
        expect(objective(ex, pen)).toBe(objective(bf, pen))
      }
      const p = plans(wants, offers, 'DE')
      expect(p.fewest.sellers.length).toBeLessThanOrEqual(p.balanced.sellers.length)
      expect(p.balanced.sellers.length).toBeLessThanOrEqual(p.cheapest.sellers.length)
      expect(p.cheapest.total_cents).toBeLessThanOrEqual(p.balanced.total_cents)
    }
  })
})

describe('cart suggestion', () => {
  const sol = (sellers: number, total: number, missing = 0) => ({
    picks: [], items_cents: total, shipping_cents: 0, total_cents: total, solver: 'exact' as const,
    sellers: Array.from({ length: sellers }, (_, i) => ({ seller_id: `s${i}`, items: 1, value_cents: 0, shipping_cents: 0 })),
    missing: missing ? [{ want: 'x', quantity: missing }] : [],
  })
  it('suggests fewer packages even when slightly dearer, and states it', () => {
    const r = suggestCartPlan({ fewest: sol(2, 1080), balanced: sol(3, 1000), cheapest: sol(3, 1000) }, 1000, 3)
    expect(r?.label).toBe('1 fewer package')
    expect(r?.sol.total_cents).toBe(1080)
  })
  it('suggests cheaper sellers only for a real saving, and never a plan with missing cards', () => {
    expect(suggestCartPlan({ fewest: sol(3, 990), balanced: sol(3, 990), cheapest: sol(3, 990) }, 1000, 3)).toBeNull()
    expect(suggestCartPlan({ fewest: sol(3, 900), balanced: sol(3, 900), cheapest: sol(3, 900) }, 1000, 3)?.label).toBe('same cards, cheaper sellers')
    expect(suggestCartPlan({ fewest: sol(1, 500, 1), balanced: sol(3, 1000), cheapest: sol(3, 1000) }, 1000, 3)).toBeNull()
  })
})
