// Shopping wizard optimiser: pick listings that cover a wants list at the lowest
// total cost (item prices + one shipping fee per seller).
//
// Two solvers:
//  - greedy: cheapest marginal cost per unit, then a "close a seller" improvement pass;
//  - exact: branch-and-bound over which sellers to buy from (the set-cover part of the
//    integer program), with the item assignment solved optimally for each seller set.
//    It runs on the most relevant candidate sellers and stops at a node/time budget,
//    always returning the best solution found (never worse than greedy).
// Pure functions: runs in a Web Worker in the app and directly in unit tests.

export const CONDITION_ORDER = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'] as const
export type Condition = (typeof CONDITION_ORDER)[number]

export interface Want {
  key: string
  name: string
  quantity: number
  card_id?: string | null
  oracle_id?: string | null
  min_condition?: Condition
  finish?: string | null
  language?: string | null
  max_price_cents?: number | null
}

export interface Offer {
  listing_id: string
  card_id: string
  oracle_id: string | null
  seller_id: string
  country: string
  condition: Condition
  language: string
  finish: string
  quantity: number
  price_cents: number
  free_shipping_from?: number | null
}

export interface Pick {
  want: string
  listing_id: string
  seller_id: string
  quantity: number
  price_cents: number
}

export interface Solution {
  picks: Pick[]
  items_cents: number
  shipping_cents: number
  total_cents: number
  sellers: { seller_id: string; items: number; value_cents: number; shipping_cents: number }[]
  missing: { want: string; quantity: number }[]
  solver: 'greedy' | 'exact' | 'exact (budget reached)'
  nodes?: number
}

const EU = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'])
const EUROPE = new Set(['CH', 'GB', 'NO', 'LI', 'IS'])

/** Mirrors public.shipping_quote in the database. */
export function shippingQuote(from: string, to: string, items: number, valueCents: number, tracked = false) {
  const zone = from === to ? 'domestic' : EU.has(from) && EU.has(to) ? 'eu' : EUROPE.has(to) || EUROPE.has(from) ? 'europe' : 'world'
  const grams = 20 + 2 * Math.max(items, 1)
  const z = { domestic: 0, eu: 1, europe: 2, world: 3 }[zone]
  if (valueCents >= 2500) tracked = true
  let price: number
  if (tracked) price = [395, 895, 1190, 1590][z] + (grams > 1000 ? 250 : 0)
  else if (grams <= 30) price = [115, 185, 210, 290][z]
  else if (grams <= 500) price = [185, 380, 420, 650][z]
  else {
    price = [495, 995, 1290, 1790][z]
    tracked = true
  }
  return { zone, grams, price_cents: price, tracked }
}

export function sellerShipping(country: string, to: string, items: number, value: number, freeFrom?: number | null) {
  if (freeFrom != null && value >= freeFrom) return 0
  return shippingQuote(country, to, items, value).price_cents
}

export function accepts(w: Want, o: Offer) {
  if (w.card_id ? o.card_id !== w.card_id : w.oracle_id ? o.oracle_id !== w.oracle_id : true) return false
  if (w.min_condition && CONDITION_ORDER.indexOf(o.condition) > CONDITION_ORDER.indexOf(w.min_condition)) return false
  if (w.finish && o.finish !== w.finish) return false
  if (w.language && o.language !== w.language) return false
  if (w.max_price_cents != null && o.price_cents > w.max_price_cents) return false
  return true
}

interface Ctx {
  wants: Want[]
  to: string
  /** acceptable offers per want, cheapest first */
  options: Offer[][]
  sellerInfo: Map<string, { country: string; free: number | null }>
}

function prepare(wants: Want[], offers: Offer[], to: string): Ctx {
  const clean = wants.filter((w) => w.quantity > 0)
  const options = clean.map((w) => offers.filter((o) => o.quantity > 0 && accepts(w, o)).sort((a, b) => a.price_cents - b.price_cents))
  const sellerInfo = new Map<string, { country: string; free: number | null }>()
  for (const o of offers) sellerInfo.set(o.seller_id, { country: o.country, free: o.free_shipping_from ?? null })
  return { wants: clean, to, options, sellerInfo }
}

/** Optimal item assignment for a fixed set of allowed sellers (null = all), then the real shipping. */
function evaluate(ctx: Ctx, allowed: Set<string> | null, solver: Solution['solver']): Solution {
  const used = new Map<string, number>()
  const picks: Pick[] = []
  const missing: Solution['missing'] = []
  ctx.wants.forEach((w, i) => {
    let need = w.quantity
    for (const o of ctx.options[i]) {
      if (need === 0) break
      if (allowed && !allowed.has(o.seller_id)) continue
      const left = o.quantity - (used.get(o.listing_id) ?? 0)
      if (left <= 0) continue
      const q = Math.min(left, need)
      used.set(o.listing_id, (used.get(o.listing_id) ?? 0) + q)
      picks.push({ want: w.key, listing_id: o.listing_id, seller_id: o.seller_id, quantity: q, price_cents: o.price_cents })
      need -= q
    }
    if (need > 0) missing.push({ want: w.key, quantity: need })
  })
  return finish(ctx, picks, missing, solver)
}

function finish(ctx: Ctx, picks: Pick[], missing: Solution['missing'], solver: Solution['solver']): Solution {
  const per = new Map<string, { items: number; value: number }>()
  for (const p of picks) {
    const s = per.get(p.seller_id) ?? { items: 0, value: 0 }
    s.items += p.quantity
    s.value += p.quantity * p.price_cents
    per.set(p.seller_id, s)
  }
  const sellers = [...per].map(([seller_id, s]) => {
    const info = ctx.sellerInfo.get(seller_id)!
    return { seller_id, items: s.items, value_cents: s.value, shipping_cents: sellerShipping(info.country, ctx.to, s.items, s.value, info.free) }
  })
  const items = sellers.reduce((a, s) => a + s.value_cents, 0)
  const ship = sellers.reduce((a, s) => a + s.shipping_cents, 0)
  return { picks, items_cents: items, shipping_cents: ship, total_cents: items + ship, sellers, missing, solver }
}

const missingUnits = (s: Solution) => s.missing.reduce((a, m) => a + m.quantity, 0)
/** Objective: total cost plus a virtual penalty per seller (package). penalty 0 = cheapest. */
export const objective = (s: Solution, penalty = 0) => s.total_cents + penalty * s.sellers.length
/** Fewer missing cards always wins; then the lower objective. */
export const better = (a: Solution, b: Solution, penalty = 0) =>
  missingUnits(a) < missingUnits(b) || (missingUnits(a) === missingUnits(b) && objective(a, penalty) < objective(b, penalty))

/** Penalty large enough to make "number of sellers" dominate any realistic basket price. */
export const FEWEST = 1e9

/** Set-cover greedy: repeatedly open the seller who can supply the most still-needed units. */
function coverGreedy(ctx: Ctx): Set<string> {
  const need = ctx.wants.map((w) => w.quantity)
  const open = new Set<string>()
  for (;;) {
    const gain = new Map<string, number>()
    ctx.options.forEach((opts, i) => {
      if (need[i] <= 0) return
      const per = new Map<string, number>()
      for (const o of opts) if (!open.has(o.seller_id)) per.set(o.seller_id, (per.get(o.seller_id) ?? 0) + o.quantity)
      for (const [sid, q] of per) gain.set(sid, (gain.get(sid) ?? 0) + Math.min(q, need[i]))
    })
    let best: string | null = null
    let bestGain = 0
    for (const [sid, g] of gain) if (g > bestGain) [best, bestGain] = [sid, g]
    if (!best) return open
    open.add(best)
    // consume what the new seller can supply
    ctx.options.forEach((opts, i) => {
      for (const o of opts) if (o.seller_id === best && need[i] > 0) need[i] -= Math.min(o.quantity, need[i])
    })
  }
}

export function greedy(wants: Want[], offers: Offer[], to: string, penalty = 0): Solution {
  const ctx = prepare(wants, offers, to)
  // 1) unit by unit, take the offer with the lowest marginal cost (price + shipping if the seller is new)
  const used = new Map<string, number>()
  const open = new Set<string>()
  const picks: Pick[] = []
  const missing: Solution['missing'] = []
  // scarce wants first: fewest options
  const order = ctx.wants.map((_, i) => i).sort((a, b) => ctx.options[a].length - ctx.options[b].length)
  for (const i of order) {
    const w = ctx.wants[i]
    for (let u = 0; u < w.quantity; u++) {
      let best: Offer | null = null
      let bestCost = Infinity
      for (const o of ctx.options[i]) {
        if (o.quantity - (used.get(o.listing_id) ?? 0) <= 0) continue
        const info = ctx.sellerInfo.get(o.seller_id)!
        const cost = o.price_cents + (open.has(o.seller_id) ? 0 : penalty + shippingQuote(info.country, to, 1, o.price_cents).price_cents)
        if (cost < bestCost) {
          bestCost = cost
          best = o
        }
      }
      if (!best) {
        missing.push({ want: w.key, quantity: w.quantity - u })
        break
      }
      used.set(best.listing_id, (used.get(best.listing_id) ?? 0) + 1)
      open.add(best.seller_id)
      const prev = picks.find((p) => p.listing_id === best!.listing_id && p.want === w.key)
      if (prev) prev.quantity++
      else picks.push({ want: w.key, listing_id: best.listing_id, seller_id: best.seller_id, quantity: 1, price_cents: best.price_cents })
    }
  }
  let sol = finish(ctx, picks, missing, 'greedy')
  // 2) re-assign optimally within the chosen sellers, then try closing sellers one at a time
  let current = new Set(sol.sellers.map((s) => s.seller_id))
  const within = evaluate(ctx, current, 'greedy')
  if (better(within, sol, penalty)) sol = within
  if (penalty > 0) {
    const cover = evaluate(ctx, coverGreedy(ctx), 'greedy')
    if (better(cover, sol, penalty)) {
      sol = cover
      current = new Set(cover.sellers.map((x) => x.seller_id))
    }
  }
  let improved = true
  while (improved) {
    improved = false
    for (const s of [...current]) {
      const trial = new Set(current)
      trial.delete(s)
      const cand = evaluate(ctx, trial, 'greedy')
      if (better(cand, sol, penalty)) {
        sol = cand
        current = new Set(cand.sellers.map((x) => x.seller_id))
        improved = true
        break
      }
    }
  }
  return sol
}

export interface ExactOptions {
  maxSellers?: number
  maxNodes?: number
  timeMs?: number
  /** virtual cost per seller in cents: 0 = cheapest total, FEWEST = fewest packages */
  penalty?: number
}

export function exact(wants: Want[], offers: Offer[], to: string, opts: ExactOptions = {}): Solution {
  const { maxSellers = 28, maxNodes = 250_000, timeMs = 4000, penalty = 0 } = opts
  const ctx = prepare(wants, offers, to)
  const start = greedy(wants, offers, to, penalty)
  const coverAll = evaluate(ctx, null, 'exact')
  const targetMissing = missingUnits(coverAll)

  // candidate sellers: those in the greedy solution + those holding the cheapest offers per want
  const score = new Map<string, number>()
  ctx.options.forEach((opts) => opts.slice(0, 6).forEach((o, rank) => score.set(o.seller_id, (score.get(o.seller_id) ?? 0) + (6 - rank))))
  for (const s of start.sellers) score.set(s.seller_id, (score.get(s.seller_id) ?? 0) + 100)
  // broad sellers matter when packages are penalised: score by how many wants they can serve
  const coverage = new Map<string, Set<number>>()
  ctx.options.forEach((opts, i) => opts.forEach((o) => {
    let c = coverage.get(o.seller_id)
    if (!c) coverage.set(o.seller_id, (c = new Set()))
    c.add(i)
  }))
  if (penalty > 0) for (const [sid, c] of coverage) score.set(sid, (score.get(sid) ?? 0) + c.size * (penalty >= 1000 ? 20 : 4))
  const cands = [...score.keys()].sort((a, b) => score.get(b)! - score.get(a)!).slice(0, maxSellers)
  const candSet = new Set(cands)
  const minShip = new Map(cands.map((s) => {
    const info = ctx.sellerInfo.get(s)!
    return [s, info.free != null ? 0 : shippingQuote(info.country, to, 1, 0).price_cents]
  }))

  let best = start.solver === 'greedy' ? { ...start, solver: 'exact' as Solution['solver'] } : start
  let nodes = 0
  const t0 = Date.now()
  let budgetHit = false

  // lower bound for a node: items at their cheapest among sellers not excluded, + min shipping of included ones
  const bound = (included: Set<string>, excluded: Set<string>) => {
    const avail = new Set(cands.filter((s) => !excluded.has(s)))
    const e = evaluate(ctx, avail, 'exact')
    let ship = 0
    for (const s of included) ship += (minShip.get(s) ?? 0) + penalty
    if (penalty > 0) {
      // every want the available sellers can serve needs at least one open seller offering it
      const uncovered = new Set<number>()
      ctx.options.forEach((_, i) => {
        let any = false
        for (const s of avail) if (coverage.get(s)?.has(i)) {
          if (included.has(s)) return
          any = true
        }
        if (any) uncovered.add(i)
      })
      if (uncovered.size) {
        let maxCov = 0
        for (const s of avail) {
          if (included.has(s)) continue
          let c = 0
          for (const i of coverage.get(s) ?? []) if (uncovered.has(i)) c++
          maxCov = Math.max(maxCov, c)
        }
        if (maxCov) ship += Math.ceil(uncovered.size / maxCov) * penalty
      }
    }
    return { lb: e.items_cents + ship, missing: missingUnits(e), e }
  }

  const visit = (idx: number, included: Set<string>, excluded: Set<string>) => {
    if (budgetHit) return
    if (++nodes > maxNodes || (nodes % 256 === 0 && Date.now() - t0 > timeMs)) {
      budgetHit = true
      return
    }
    const b = bound(included, excluded)
    if (b.missing > Math.max(targetMissing, missingUnits(best))) return
    if (b.missing === missingUnits(best) && b.lb >= objective(best, penalty)) return
    // evaluate the leaf where only "included" + sellers actually used are open
    const used = new Set(b.e.sellers.map((s) => s.seller_id))
    const leaf = evaluate(ctx, used, 'exact')
    if (better(leaf, best, penalty)) best = leaf
    if (idx >= cands.length) return
    const s = cands[idx]
    const inc = () => visit(idx + 1, new Set([...included, s]), excluded)
    const exc = () => visit(idx + 1, included, new Set([...excluded, s]))
    // explore the branch the relaxed solution suggests first, so good solutions are found early
    if (used.has(s)) {
      inc()
      exc()
    } else {
      exc()
      inc()
    }
  }
  visit(0, new Set(), new Set([...ctx.sellerInfo.keys()].filter((s) => !candSet.has(s))))

  if (better(start, best, penalty)) best = start
  return { ...best, solver: budgetHit ? 'exact (budget reached)' : best.solver === 'greedy' ? 'greedy' : 'exact', nodes }
}

/** Brute force over all seller subsets — only for tests on tiny instances. */
export function bruteForce(wants: Want[], offers: Offer[], to: string, penalty = 0): Solution {
  const ctx = prepare(wants, offers, to)
  const sellers = [...ctx.sellerInfo.keys()]
  let best: Solution | null = null
  for (let mask = 1; mask < 1 << sellers.length; mask++) {
    const set = new Set(sellers.filter((_, i) => mask & (1 << i)))
    const s = evaluate(ctx, set, 'exact')
    if (!best || better(s, best, penalty)) best = s
  }
  return best ?? evaluate(ctx, new Set(), 'exact')
}

export type PlanKey = 'fewest' | 'balanced' | 'cheapest'
export const PLAN_PENALTY: Record<PlanKey, number> = { fewest: FEWEST, balanced: 250, cheapest: 0 }

/** Three baskets for the same wants: fewest packages, a balance, and the absolute cheapest. */
export function plans(wants: Want[], offers: Offer[], to: string, opts: Omit<ExactOptions, 'penalty'> & { fast?: boolean } = {}): Record<PlanKey, Solution> {
  const out = {} as Record<PlanKey, Solution>
  const { fast, ...rest } = opts
  for (const k of ['cheapest', 'balanced', 'fewest'] as PlanKey[])
    out[k] = fast ? greedy(wants, offers, to, PLAN_PENALTY[k]) : exact(wants, offers, to, { ...rest, penalty: PLAN_PENALTY[k] })
  // the more consolidated plans should never be beaten on seller count by a cheaper one with the same coverage
  if (missingUnits(out.cheapest) === missingUnits(out.fewest) && out.cheapest.sellers.length < out.fewest.sellers.length) out.fewest = out.cheapest
  if (missingUnits(out.balanced) === missingUnits(out.fewest) && out.balanced.sellers.length < out.fewest.sellers.length) out.fewest = out.balanced
  return out
}

/** Picks the plan to suggest for a cart: fewer packages first (the price difference is shown honestly), else a saving of at least €0.50. */
export function suggestCartPlan(plans: Record<PlanKey, Solution>, currentTotal: number, currentPackages: number): { sol: Solution; label: string } | null {
  const ok = (s: Solution) => s.missing.length === 0
  const pk = (n: number) => `${n} fewer package${n === 1 ? '' : 's'}`
  if (ok(plans.fewest) && plans.fewest.sellers.length < currentPackages) return { sol: plans.fewest, label: pk(currentPackages - plans.fewest.sellers.length) }
  if (ok(plans.cheapest) && plans.cheapest.total_cents <= currentTotal - 50)
    return { sol: plans.cheapest, label: plans.cheapest.sellers.length < currentPackages ? pk(currentPackages - plans.cheapest.sellers.length) : 'same cards, cheaper sellers' }
  return null
}
