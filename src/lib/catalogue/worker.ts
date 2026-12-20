/// <reference lib="webworker" />
// Catalogue search worker: holds ~110k printings in memory and answers queries in a few ms.
import { parseQuery, normalize, type Ctx, type Oracle, type Print } from './query'
import type { CardHit, SearchParams, SearchResult, SetInfo } from './types'

let ctx: Ctx | null = null
let prints: Print[] = []
let sets: SetInfo[] = []
let setMap = new Map<string, SetInfo>()
let setOrder = new Map<string, number>()
let names: { n: string; o: number }[] = []
let base = ''
let loading: Promise<void> | null = null
let textsLoading: Promise<void> | null = null

const RARITY_RANK: Record<string, number> = { m: 0, r: 1, s: 2, b: 2, u: 3, c: 4 }

async function load() {
  const [o, p, s, a] = await Promise.all(
    ['oracles.json', 'prints.json', 'sets.json', 'artists.json'].map((f) => fetch(base + f).then((r) => {
      if (!r.ok) throw new Error(`catalogue file ${f} missing`)
      return r.json()
    })),
  )
  const oracles: Oracle[] = (o as any[]).map((x) => ({
    name: x[0], mana: x[1], cmc: x[2], type: x[3], colors: x[4], identity: x[5], pow: x[7], tou: x[8], loy: x[9], keywords: x[10], rank: x[11], oracleId: x[12],
  }))
  prints = (p as any[]).map((x) => ({
    id: x[0], o: x[1], set: x[2], cn: x[3], rarity: x[4], lang: x[5], finishes: x[6], flags: x[7], eur: x[8], eurFoil: x[9], usd: x[10], img: x[11], artist: x[12],
  }))
  sets = (s as any[]).map((x) => ({ code: x.c, name: x.n, released: x.r, type: x.t, icon: x.i, count: x.k, parent: x.p }))
  setMap = new Map(sets.map((x) => [x.code, x]))
  setOrder = new Map(sets.map((x, i) => [x.code, i]))
  const setYear = new Map(sets.map((x) => [x.code, Number(x.released.slice(0, 4)) || 0]))
  ctx = { oracles, artists: a as string[], setYear, texts: null }
  names = oracles.map((x, i) => ({ n: normalize(x.name), o: i })).sort((x, y) => (x.n < y.n ? -1 : 1))
}

async function ensureTexts() {
  if (ctx?.texts) return
  textsLoading ??= fetch(base + 'texts.json').then((r) => r.json()).then((t) => { if (ctx) ctx.texts = t })
  await textsLoading
}

function toHit(p: Print, printCount?: number): CardHit {
  const o = ctx!.oracles[p.o]
  const s = setMap.get(p.set)
  return {
    id: p.id, name: o.name, oracleId: o.oracleId, set: p.set, setName: s?.name ?? p.set.toUpperCase(), released: s?.released ?? '',
    cn: p.cn, rarity: p.rarity, lang: p.lang, finishes: p.finishes, flags: p.flags, eur: p.eur, eurFoil: p.eurFoil, usd: p.usd,
    type: o.type, mana: o.mana, cmc: o.cmc, colors: o.colors, hasImage: p.img < 2, printCount, artist: ctx!.artists[p.artist] ?? '', rank: o.rank,
  }
}

function search(params: SearchParams): SearchResult {
  const t0 = performance.now()
  const parts = [params.q ?? '']
  if (params.set) parts.push(`s:${params.set}`)
  if (params.rarity) parts.push(`r:${params.rarity}`)
  if (params.colors) parts.push(`c>=${params.colors}`)
  if (params.type) parts.push(`t:"${params.type}"`)
  if (params.lang) parts.push(`lang:${params.lang}`)
  if (params.foil === 'foil') parts.push('is:foil')
  if (params.foil === 'nonfoil') parts.push('is:nonfoil')
  if (params.minPrice != null) parts.push(`eur>=${params.minPrice}`)
  if (params.maxPrice != null) parts.push(`eur<=${params.maxPrice}`)
  const query = parseQuery(parts.join(' '))
  if (query.error) return { total: 0, results: [], error: query.error, ms: 0 }
  const includeTokens = /is:token|t:token|t:emblem/i.test(params.q ?? '') || params.set
  const matches: Print[] = []
  for (const p of prints) {
    if (!includeTokens && p.flags & 512) continue
    if (query.pred(p, ctx!)) matches.push(p)
  }
  let list: { p: Print; count?: number }[]
  if ((params.unique ?? 'cards') === 'cards') {
    // one row per card: the most recent English printing with an image represents it
    const best = new Map<number, { p: Print; count: number }>()
    for (const p of matches) {
      const cur = best.get(p.o)
      if (!cur) { best.set(p.o, { p, count: 1 }); continue }
      cur.count++
      const better = (p.img < 2 ? 0 : 1) - (cur.p.img < 2 ? 0 : 1) || (p.lang === 'en' ? 0 : 1) - (cur.p.lang === 'en' ? 0 : 1) ||
        (setOrder.get(p.set) ?? 1e9) - (setOrder.get(cur.p.set) ?? 1e9)
      if (better < 0) cur.p = p
    }
    list = [...best.values()]
  } else {
    list = matches.map((p) => ({ p }))
  }
  const q = normalize(params.q ?? '').trim()
  const price = (p: Print) => p.eur ?? p.eurFoil ?? Number.POSITIVE_INFINITY
  const sort = params.sort ?? 'relevance'
  const o = ctx!.oracles
  list.sort((a, b) => {
    switch (sort) {
      case 'name': return o[a.p.o].name.localeCompare(o[b.p.o].name)
      case 'price_asc': return price(a.p) - price(b.p)
      case 'price_desc': return (b.p.eur ?? b.p.eurFoil ?? -1) - (a.p.eur ?? a.p.eurFoil ?? -1)
      case 'newest': return (setOrder.get(a.p.set) ?? 1e9) - (setOrder.get(b.p.set) ?? 1e9) || a.p.cn.localeCompare(b.p.cn, undefined, { numeric: true })
      case 'set': return a.p.cn.localeCompare(b.p.cn, undefined, { numeric: true })
      case 'popular': return (o[a.p.o].rank ?? 1e9) - (o[b.p.o].rank ?? 1e9)
      default: {
        if (q && !q.includes(':')) {
          const an = normalize(o[a.p.o].name), bn = normalize(o[b.p.o].name)
          const score = (n: string) => (n === q ? 0 : n.startsWith(q) ? 1 : 2)
          const d = score(an) - score(bn)
          if (d) return d
        }
        return (o[a.p.o].rank ?? 1e9) - (o[b.p.o].rank ?? 1e9) || RARITY_RANK[a.p.rarity] - RARITY_RANK[b.p.rarity]
      }
    }
  })
  const size = params.pageSize ?? 60
  const page = params.page ?? 1
  return {
    total: list.length,
    results: list.slice((page - 1) * size, page * size).map((x) => toHit(x.p, x.count)),
    ms: Math.round(performance.now() - t0),
  }
}

function suggest(q: string, limit = 8) {
  const n = normalize(q)
  if (n.length < 2) return []
  let lo = 0, hi = names.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (names[mid].n < n) lo = mid + 1; else hi = mid }
  const out: { name: string; id: string }[] = []
  const seen = new Set<number>()
  const add = (oi: number) => {
    if (seen.has(oi) || out.length >= limit) return
    seen.add(oi)
    const p = prints.find((x) => x.o === oi && x.img < 2 && !(x.flags & 512))
    if (p) out.push({ name: ctx!.oracles[oi].name, id: p.id })
  }
  for (let i = lo; i < names.length && names[i].n.startsWith(n) && out.length < limit; i++) add(names[i].o)
  if (out.length < limit) for (const x of names) { if (out.length >= limit) break; if (x.n.includes(n)) add(x.o) }
  return out
}

function printings(oracleId: string) {
  const oi = ctx!.oracles.findIndex((o) => o.oracleId === oracleId)
  if (oi < 0) return []
  return prints.filter((p) => p.o === oi).sort((a, b) => (setOrder.get(a.set) ?? 0) - (setOrder.get(b.set) ?? 0)).map((p) => toHit(p))
}

function byIds(ids: string[]) {
  const want = new Set(ids)
  return prints.filter((p) => want.has(p.id)).map((p) => toHit(p))
}

function byName(nameList: string[]) {
  // exact (normalised) name → representative printing with a price; used by deck & CSV import
  const want = new Map(nameList.map((n) => [normalize(n.split(' // ')[0]), n]))
  const res: Record<string, CardHit> = {}
  const best = new Map<number, Print>()
  ctx!.oracles.forEach((o, i) => {
    const k = normalize(o.name.split(' // ')[0])
    if (want.has(k)) best.set(i, undefined as never)
  })
  for (const p of prints) {
    if (!best.has(p.o) || p.flags & 512) continue
    const cur = best.get(p.o)
    if (!cur || (p.img < 2 && (cur.img >= 2 || (p.eur != null && (cur.eur == null || p.eur < cur.eur))))) best.set(p.o, p)
  }
  for (const [oi, p] of best) if (p) res[want.get(normalize(ctx!.oracles[oi].name.split(' // ')[0]))!] = toHit(p)
  return res
}

let cmLoading: Promise<Map<number, number>> | null = null
async function byCardmarketIds(ids: number[]) {
  cmLoading ??= fetch(base + 'cmids.json').then((r) => (r.ok ? r.json() : [])).then((rows: [number, number][]) => new Map(rows))
  const m = await cmLoading
  return ids.map((id) => { const i = m.get(Number(id)); return i != null && prints[i] ? toHit(prints[i]) : null })
}

function bySetNumber(rows: { set: string; cn: string }[]) {
  const idx = new Map(prints.map((p) => [`${p.set}|${p.cn}`, p]))
  return rows.map((r) => { const p = idx.get(`${r.set.toLowerCase()}|${r.cn}`); return p ? toHit(p) : null })
}

self.onmessage = async (ev: MessageEvent) => {
  const { id, type, payload } = ev.data
  try {
    if (type === 'init') {
      base = payload.base
      loading ??= load()
      await loading
      ;(self as unknown as Worker).postMessage({ id, ok: true, result: { prints: prints.length, sets: sets.length } })
      return
    }
    await loading
    let result: unknown
    if (type === 'search') {
      if (parseQuery(payload.q ?? '').needsText) await ensureTexts()
      result = search(payload)
    } else if (type === 'suggest') result = suggest(payload.q)
    else if (type === 'sets') result = sets
    else if (type === 'printings') result = printings(payload.oracleId)
    else if (type === 'byIds') result = byIds(payload.ids)
    else if (type === 'byName') result = byName(payload.names)
    else if (type === 'bySetNumber') result = bySetNumber(payload.rows)
    else if (type === 'byCardmarketIds') result = await byCardmarketIds(payload.ids)
    else if (type === 'text') { await ensureTexts(); const oi = ctx!.oracles.findIndex((o) => o.oracleId === payload.oracleId); result = ctx!.texts?.[oi] ?? '' }
    else throw new Error(`unknown ${type}`)
    ;(self as unknown as Worker).postMessage({ id, ok: true, result })
  } catch (e) {
    ;(self as unknown as Worker).postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) })
  }
}
