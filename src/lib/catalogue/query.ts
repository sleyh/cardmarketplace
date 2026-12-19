// Scryfall-style query language, compiled to a predicate over catalogue printings.
// Supported: words / "phrases" (name), t: o: s:/e:/set: r: c: id:/ci: cmc/mv pow tou
// lang: is:(foil|nonfoil|etched|fullart|borderless|showcase|extended|promo|token|reprint|serialized|textless)
// eur usd a:/artist: cn: year: game:, negation with "-", OR groups with "or".
export interface Oracle {
  name: string
  mana: string
  cmc: number
  type: string
  colors: string
  identity: string
  pow: string | null
  tou: string | null
  loy: string | null
  keywords: string
  rank: number | null
  oracleId: string
  text?: string
}
export interface Print {
  id: string
  o: number
  set: string
  cn: string
  rarity: string // c u r m s b
  lang: string
  finishes: string // n f e
  flags: number
  eur: number | null
  eurFoil: number | null
  usd: number | null
  img: number
  artist: number
}

export const FLAGS = {
  fullart: 1, borderless: 2, extended: 4, showcase: 8, promo: 16, reprint: 32, oversized: 64,
  serialized: 128, textless: 256, token: 512, digital: 1024, surgefoil: 2048,
} as const

export interface Ctx {
  oracles: Oracle[]
  artists: string[]
  setYear: Map<string, number>
  texts?: string[] | null
}

type Pred = (p: Print, c: Ctx) => boolean
type Op = ':' | '=' | '<' | '>' | '<=' | '>=' | '!='

const RARITY_ORDER: Record<string, number> = { c: 0, u: 1, r: 2, m: 3, s: 4, b: 4 }
const RARITY_ALIASES: Record<string, string> = { common: 'c', uncommon: 'u', rare: 'r', mythic: 'm', special: 's', bonus: 'b', c: 'c', u: 'u', r: 'r', m: 'm', s: 's' }
const COLOR_NAMES: Record<string, string> = {
  white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: 'C',
  azorius: 'WU', dimir: 'UB', rakdos: 'BR', gruul: 'RG', selesnya: 'GW', orzhov: 'WB', izzet: 'UR', golgari: 'BG', boros: 'RW', simic: 'GU',
  esper: 'WUB', grixis: 'UBR', jund: 'BRG', naya: 'RGW', bant: 'GWU', abzan: 'WBG', jeskai: 'URW', sultai: 'BGU', mardu: 'RWB', temur: 'GUR',
}

export const normalize = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, "'")

function cmpNum(a: number, op: Op, b: number) {
  switch (op) {
    case ':': case '=': return a === b
    case '!=': return a !== b
    case '<': return a < b
    case '>': return a > b
    case '<=': return a <= b
    case '>=': return a >= b
  }
}

function colorSet(v: string) {
  const s = new Set<string>()
  const named = COLOR_NAMES[v.toLowerCase()]
  for (const ch of (named ?? v).toUpperCase()) if ('WUBRGC'.includes(ch)) s.add(ch)
  return s
}

function cmpColors(have: string, op: Op, want: Set<string>) {
  if (want.has('C')) return op === '!=' ? have.length > 0 : have.length === 0
  const h = new Set(have.split(''))
  const sub = [...h].every((x) => want.has(x))
  const sup = [...want].every((x) => h.has(x))
  switch (op) {
    case ':': case '>=': return sup
    case '=': return sub && sup
    case '!=': return !(sub && sup)
    case '<=': return sub
    case '<': return sub && h.size < want.size
    case '>': return sup && h.size > want.size
  }
}

export interface ParsedQuery {
  pred: Pred
  needsText: boolean
  error?: string
}

interface Token { neg: boolean; key?: string; op?: Op; value: string; or?: boolean }

function tokenize(q: string): Token[] {
  const out: Token[] = []
  const re = /(-)?(?:([a-z]+)(:|!=|<=|>=|=|<|>))?("([^"]*)"|\S+)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(q))) {
    const value = m[5] ?? m[4]
    if (!m[2] && !m[1] && value.toLowerCase() === 'or') {
      out.push({ neg: false, value: '', or: true })
      continue
    }
    out.push({ neg: Boolean(m[1]), key: m[2]?.toLowerCase(), op: m[3] as Op | undefined, value })
  }
  return out
}

function term(t: Token): { pred: Pred; text: boolean } | string {
  const v = t.value
  const op = t.op ?? ':'
  const lv = normalize(v)
  const num = Number(v)
  switch (t.key) {
    case undefined: {
      return { pred: (p, c) => normalize(c.oracles[p.o].name).includes(lv), text: false }
    }
    case 't': case 'type':
      return { pred: (p, c) => normalize(c.oracles[p.o].type).includes(lv), text: false }
    case 'o': case 'oracle': case 'text':
      return { pred: (p, c) => normalize(c.texts?.[p.o] ?? '').includes(lv), text: true }
    case 'kw': case 'keyword':
      return { pred: (p, c) => normalize(c.oracles[p.o].keywords).split('|').includes(lv), text: false }
    case 's': case 'e': case 'set': case 'edition':
      return { pred: (p) => p.set === lv, text: false }
    case 'cn': case 'number':
      return { pred: (p) => p.cn === v, text: false }
    case 'r': case 'rarity': {
      const r = RARITY_ALIASES[lv]
      if (!r) return `unknown rarity "${v}"`
      return { pred: (p) => cmpNum(RARITY_ORDER[p.rarity] ?? 0, op, RARITY_ORDER[r]), text: false }
    }
    case 'c': case 'color': case 'colour': {
      const want = colorSet(v)
      if (!want.size) return `unknown colour "${v}"`
      return { pred: (p, c) => cmpColors(c.oracles[p.o].colors, op === ':' ? '>=' : op, want), text: false }
    }
    case 'id': case 'ci': case 'identity': {
      const want = colorSet(v)
      if (!want.size) return `unknown colour "${v}"`
      return { pred: (p, c) => cmpColors(c.oracles[p.o].identity, op === ':' ? '<=' : op, want), text: false }
    }
    case 'cmc': case 'mv': case 'manavalue':
      if (Number.isNaN(num)) return `"${v}" is not a number`
      return { pred: (p, c) => cmpNum(c.oracles[p.o].cmc, op, num), text: false }
    case 'pow': case 'power': case 'tou': case 'toughness': case 'loy': case 'loyalty': {
      if (Number.isNaN(num)) return `"${v}" is not a number`
      const f = t.key.startsWith('p') ? 'pow' : t.key.startsWith('t') ? 'tou' : 'loy'
      return { pred: (p, c) => { const x = c.oracles[p.o][f]; return x != null && !Number.isNaN(Number(x)) && cmpNum(Number(x), op, num) }, text: false }
    }
    case 'lang': case 'language':
      return { pred: (p) => p.lang === lv, text: false }
    case 'a': case 'artist':
      return { pred: (p, c) => normalize(c.artists[p.artist] ?? '').includes(lv), text: false }
    case 'year':
      if (Number.isNaN(num)) return `"${v}" is not a year`
      return { pred: (p, c) => cmpNum(c.setYear.get(p.set) ?? 0, op, num), text: false }
    case 'eur': case 'usd': {
      if (Number.isNaN(num)) return `"${v}" is not a price`
      const cents = Math.round(num * 100)
      return { pred: (p) => { const x = t.key === 'eur' ? p.eur ?? p.eurFoil : p.usd; return x != null && cmpNum(x, op, cents) }, text: false }
    }
    case 'is': case 'has': {
      if (lv === 'foil') return { pred: (p) => p.finishes.includes('f'), text: false }
      if (lv === 'nonfoil') return { pred: (p) => p.finishes.includes('n'), text: false }
      if (lv === 'etched') return { pred: (p) => p.finishes.includes('e'), text: false }
      if (lv === 'new') return { pred: (p) => !(p.flags & FLAGS.reprint), text: false }
      if (lv === 'commander') return { pred: (p, c) => /legendary.*creature/i.test(c.oracles[p.o].type), text: false }
      const flag = FLAGS[lv as keyof typeof FLAGS]
      if (!flag) return `unknown "is:${v}"`
      return { pred: (p) => (p.flags & flag) !== 0, text: false }
    }
    case 'game':
      return { pred: () => lv === 'paper' || lv === 'mtg', text: false }
    default:
      return `unknown keyword "${t.key}:"`
  }
}

export function parseQuery(q: string): ParsedQuery {
  const tokens = tokenize(q.trim())
  const groups: Pred[][] = [[]]
  let needsText = false
  for (const t of tokens) {
    if (t.or) {
      groups.push([])
      continue
    }
    const r = term(t)
    if (typeof r === 'string') return { pred: () => false, needsText: false, error: r }
    needsText ||= r.text
    groups[groups.length - 1].push(t.neg ? (p, c) => !r.pred(p, c) : r.pred)
  }
  const ands = groups.filter((g) => g.length)
  if (!ands.length) return { pred: () => true, needsText }
  return { pred: (p, c) => ands.some((g) => g.every((f) => f(p, c))), needsText }
}

export function cardImage(id: string, size: 'small' | 'normal' | 'large' | 'art_crop' = 'normal', back = false) {
  return `https://cards.scryfall.io/${size}/${back ? 'back' : 'front'}/${id[0]}/${id[1]}/${id}.jpg`
}
