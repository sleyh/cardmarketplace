// Parses deck lists in the common text formats (MTGO/Arena/Moxfield export, plain "4 Name").
export interface DeckLine {
  quantity: number
  name: string
  set?: string
  cn?: string
  foil?: boolean
  board: 'main' | 'side' | 'commander'
}

export function parseDeckList(text: string): DeckLine[] {
  const out: DeckLine[] = []
  let board: DeckLine['board'] = 'main'
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const header = line.replace(/^\/\/\s*/, '').replace(/:$/, '').toLowerCase()
    if (['sideboard', 'side', 'maybeboard'].includes(header)) { board = 'side'; continue }
    if (['deck', 'main', 'mainboard', 'companion'].includes(header)) { board = 'main'; continue }
    if (header === 'commander') { board = 'commander'; continue }
    if (line.startsWith('//')) continue
    let thisBoard = board
    if (/^SB:\s*/i.test(line)) { thisBoard = 'side'; line = line.replace(/^SB:\s*/i, '') }
    const foil = /\*F\*|\(foil\)/i.test(line)
    line = line.replace(/\*F\*|\*E\*|\(foil\)/gi, '').trim()
    const m = line.match(/^(\d+)\s*x?\s+(.+)$/i)
    let quantity = 1
    let rest = line
    if (m) { quantity = Number(m[1]); rest = m[2] }
    // "Name (SET) 123" or "Name [SET] 123"
    let set: string | undefined
    let cn: string | undefined
    const sm = rest.match(/^(.*?)\s*[([]([A-Za-z0-9]{2,6})[)\]]\s*([A-Za-z0-9★-]+)?\s*$/)
    if (sm) { rest = sm[1]; set = sm[2].toLowerCase(); cn = sm[3] }
    const name = rest.replace(/\s+/g, ' ').trim()
    if (!name || quantity < 1 || quantity > 999) continue
    const existing = out.find((x) => x.name.toLowerCase() === name.toLowerCase() && x.board === thisBoard && x.set === set && x.cn === cn && !!x.foil === foil)
    if (existing) existing.quantity += quantity
    else out.push({ quantity, name, set, cn, foil: foil || undefined, board: thisBoard })
  }
  return out
}

/** Minimal CSV parser (quotes, escaped quotes, commas/semicolons). */
export function parseCsv(text: string): Record<string, string>[] {
  const first = text.split(/\r?\n/, 1)[0] ?? ''
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()))
  if (!head) return []
  const keys = head.map((h) => h.trim().toLowerCase())
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])))
}

const COND: Record<string, string> = {
  mint: 'MT', mt: 'MT', m: 'MT', near_mint: 'NM', 'near mint': 'NM', nm: 'NM', excellent: 'EX', ex: 'EX', lightly_played: 'LP', 'lightly played': 'LP',
  good: 'GD', gd: 'GD', lp: 'LP', sp: 'LP', played: 'PL', pl: 'PL', moderately_played: 'PL', 'moderately played': 'PL', mp: 'PL', heavily_played: 'PL', hp: 'PL', poor: 'PO', po: 'PO', damaged: 'PO', dmg: 'PO',
}
const LANG: Record<string, string> = { english: 'en', german: 'de', french: 'fr', italian: 'it', spanish: 'es', japanese: 'ja', portuguese: 'pt', russian: 'ru', korean: 'ko', 'chinese simplified': 'zhs', 'chinese traditional': 'zht' }

export interface ImportRow {
  name: string
  set?: string
  cn?: string
  quantity: number
  condition: string
  language: string
  foil: boolean
  price_cents?: number
  scryfall_id?: string
  /** Cardmarket product id (from a Cardmarket stock export) */
  cm_id?: number
  signed?: boolean
  altered?: boolean
  comment?: string
}

// Cardmarket exports use numeric language ids
const CM_LANG: Record<string, string> = { '1': 'en', '2': 'fr', '3': 'de', '4': 'es', '5': 'it', '6': 'zhs', '7': 'ja', '8': 'pt', '9': 'ru', '10': 'ko', '11': 'zht' }
const truthy = (v?: string) => ['x', 'true', 'yes', '1', 'ja', 'y'].includes((v ?? '').trim().toLowerCase())

/** Maps ManaBox / Sorted / generic CSV columns to a common row shape. */
export function normaliseImportRows(rows: Record<string, string>[]): ImportRow[] {
  const pick = (r: Record<string, string>, ...keys: string[]) => {
    for (const k of keys) if (r[k] != null && r[k] !== '') return r[k]
    return undefined
  }
  return rows.flatMap((r) => {
    const cmRaw = pick(r, 'idproduct', 'id product', 'product id', 'cardmarket id', 'cardmarket_id', 'cardmarketid')
    const cm_id = cmRaw && /^\d+$/.test(cmRaw.trim()) ? Number(cmRaw) : undefined
    const name = pick(r, 'name', 'card name', 'card', 'cardname', 'english name', 'productname', 'product name', 'local name') ?? (cm_id ? `#${cm_id}` : undefined)
    if (!name) return []
    const cond = (pick(r, 'condition', 'cond', 'mincondition') ?? 'NM').toLowerCase()
    const langRaw = (pick(r, 'language', 'lang', 'idlanguage') ?? 'en').toLowerCase().trim()
    const lang = CM_LANG[langRaw] ?? langRaw
    const foilRaw = (pick(r, 'foil', 'foil?', 'isfoil', 'printing', 'finish', 'is foil') ?? '').toLowerCase()
    const price = pick(r, 'price', 'purchase price', 'sell price', 'price (eur)', 'my price')
    return [{
      name,
      set: pick(r, 'set code', 'set', 'edition code', 'setcode')?.toLowerCase(),
      cn: pick(r, 'collector number', 'collector_number', 'number', 'cn'),
      quantity: Math.max(1, parseInt(pick(r, 'quantity', 'qty', 'count', 'amount', 'count in stock') ?? '1', 10) || 1),
      condition: COND[cond] ?? (['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'].includes(cond.toUpperCase()) ? cond.toUpperCase() : 'NM'),
      language: LANG[lang] ?? (lang.length <= 3 ? lang : 'en'),
      foil: ['foil', 'true', 'yes', '1', 'etched', 'x', 'ja'].includes(foilRaw.trim()),
      ...(cm_id != null ? { cm_id } : {}),
      ...(truthy(pick(r, 'signed', 'signed?', 'issigned')) ? { signed: true } : {}),
      ...(truthy(pick(r, 'altered', 'altered?', 'isaltered')) ? { altered: true } : {}),
      ...(pick(r, 'comments', 'comment') ? { comment: pick(r, 'comments', 'comment')!.slice(0, 300) } : {}),
      price_cents: price ? Math.round(parseFloat(price.replace(',', '.').replace(/[^0-9.]/g, '')) * 100) || undefined : undefined,
      scryfall_id: pick(r, 'scryfall id', 'scryfall_id', 'scryfallid'),
    }]
  })
}
