// Builds the static, client-side card catalogue from Scryfall bulk data.
// Runs in CI (GitHub runners have internet). Respects Scryfall's API guidelines:
// one bulk download per build, descriptive User-Agent, Accept header, cached per day.
//
// Output (public/data):
//   manifest.json   { version, generatedAt, counts }
//   sets.json       [{ c, n, r, t, i, k }]        code, name, released, type, icon, count
//   oracles.json    [[name, manaCost, cmc, typeLine, colors, identity, text, pow, tou, loy, keywords, edhrecRank, game]]
//   cmids.json      [[cardmarketProductId, printIdx]] (lazy, used by CSV import)
//   prints.json     [[id, oracleIdx, set, cn, rarity, lang, finishes, flags, eur, eurFoil, usd, imgVariant, artistIdx]]
//   artists.json    [name]   texts.json [oracle text by oracle index] (lazy, for o: searches)
//   seed-pool.json  popular printings with EUR prices, used to seed demo listings
import { createWriteStream, existsSync, mkdirSync, statSync, writeFileSync, createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { createGunzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'

const UA = 'CardloftDemo/0.1 (catalogue build; github.com/sleyh/cardmarketplace)'
const HEADERS = { 'User-Agent': UA, Accept: 'application/json' }
const OUT = 'public/data'
const CACHE = '.cache'
mkdirSync(OUT, { recursive: true })
mkdirSync(CACHE, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function getJson(url) {
  for (let i = 0; i < 4; i++) {
    const res = await fetch(url, { headers: HEADERS })
    if (res.ok) return res.json()
    if (res.status === 429) await sleep(1000 * (i + 1))
    else throw new Error(`${url} -> ${res.status}`)
  }
  throw new Error(`${url} rate limited`)
}

async function download(url, file) {
  const fresh = existsSync(file) && Date.now() - statSync(file).mtimeMs < 20 * 3600 * 1000
  if (fresh) return console.log('using cached', file)
  console.log('downloading', url)
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`download ${res.status}`)
  await pipeline(Readable.fromWeb(res.body), createWriteStream(file))
}

const RARITY = { common: 'c', uncommon: 'u', rare: 'r', mythic: 'm', special: 's', bonus: 'b' }
const FINISH = { nonfoil: 'n', foil: 'f', etched: 'e' }

function imageVariant(card) {
  // 0 = image at card.image_uris, 1 = image on first face (double-faced), 2 = no image
  if (card.image_uris?.normal) return 0
  if (card.card_faces?.[0]?.image_uris?.normal) return 1
  return 2
}

function flagsOf(card) {
  // bit flags for special versions
  let f = 0
  const fe = card.frame_effects ?? []
  if (card.full_art) f |= 1
  if (card.border_color === 'borderless') f |= 2
  if (fe.includes('extendedart')) f |= 4
  if (fe.includes('showcase')) f |= 8
  if (card.promo) f |= 16
  if (card.reprint) f |= 32
  if (card.oversized) f |= 64
  if ((card.promo_types ?? []).some((p) => p.includes('serialized'))) f |= 128
  if (card.textless) f |= 256
  if (['token', 'double_faced_token', 'emblem', 'art_series'].includes(card.layout)) f |= 512
  if (card.digital) f |= 1024
  if ((card.promo_types ?? []).includes('surgefoil')) f |= 2048
  return f
}

const num = (v) => (v == null ? null : Math.round(parseFloat(v) * 100))

async function main() {
  const bulk = await getJson('https://api.scryfall.com/bulk-data')
  const def = bulk.data.find((d) => d.type === 'default_cards')
  const url = def.jsonl_download_uri ?? def.download_uri
  const isJsonl = Boolean(def.jsonl_download_uri)
  const file = `${CACHE}/default-cards.${isJsonl ? 'jsonl' : 'json'}.gz`
  await download(url, file)
  await sleep(150)
  const setsRes = await getJson('https://api.scryfall.com/sets')

  const artists = []
  const artistMap = new Map()
  const artistIdx = (a) => {
    let i = artistMap.get(a)
    if (i === undefined) { i = artists.length; artists.push(a); artistMap.set(a, i) }
    return i
  }
  const oracleIndex = new Map()
  const oracles = []
  const prints = []
  const cmIds = [] // [cardmarket product id, print index]: lets sellers import a Cardmarket stock export exactly
  const setCounts = new Map()
  const pool = []

  const handle = (card) => {
    if (!card.games?.includes('paper')) return
    const oid = card.oracle_id ?? card.card_faces?.[0]?.oracle_id ?? card.id
    let oi = oracleIndex.get(oid)
    if (oi === undefined) {
      oi = oracles.length
      oracleIndex.set(oid, oi)
      const faces = card.card_faces ?? []
      const text = card.oracle_text ?? faces.map((f) => f.oracle_text ?? '').join('\n//\n')
      oracles.push([
        card.name,
        card.mana_cost ?? faces.map((f) => f.mana_cost ?? '').filter(Boolean).join(' // '),
        card.cmc ?? 0,
        card.type_line ?? faces.map((f) => f.type_line).join(' // '),
        (card.colors ?? faces[0]?.colors ?? []).join(''),
        (card.color_identity ?? []).join(''),
        text,
        card.power ?? faces[0]?.power ?? null,
        card.toughness ?? faces[0]?.toughness ?? null,
        card.loyalty ?? faces[0]?.loyalty ?? null,
        (card.keywords ?? []).join('|'),
        card.edhrec_rank ?? null,
        oid,
      ])
    }
    const p = card.prices ?? {}
    if (card.cardmarket_id) cmIds.push([card.cardmarket_id, prints.length])
    prints.push([
      card.id,
      oi,
      card.set,
      card.collector_number,
      RARITY[card.rarity] ?? 's',
      card.lang,
      (card.finishes ?? ['nonfoil']).map((x) => FINISH[x] ?? '').join(''),
      flagsOf(card),
      num(p.eur),
      num(p.eur_foil),
      num(p.usd),
      imageVariant(card),
      artistIdx(card.artist ?? ''),
    ])
    setCounts.set(card.set, (setCounts.get(card.set) ?? 0) + 1)
    if (p.eur && imageVariant(card) < 2 && !(flagsOf(card) & 512)) {
      pool.push({ card, oi })
    }
  }

  const input = createReadStream(file).pipe(createGunzip())
  if (isJsonl) {
    const rl = createInterface({ input, crlfDelay: Infinity })
    for await (const line of rl) {
      const t = line.trim()
      if (t) handle(JSON.parse(t))
    }
  } else {
    let buf = ''
    for await (const chunk of input) buf += chunk
    JSON.parse(buf).forEach(handle)
  }

  const sets = setsRes.data
    .filter((s) => setCounts.has(s.code))
    .map((s) => ({ c: s.code, n: s.name, r: s.released_at ?? '', t: s.set_type, i: s.icon_svg_uri, k: setCounts.get(s.code), p: s.parent_set_code ?? null }))
    .sort((a, b) => (a.r < b.r ? 1 : -1))
  const setName = new Map(sets.map((s) => [s.c, s.n]))

  // Seed pool: the most-played cards (by EDHREC rank) in one or two printings each,
  // plus a slice of the newest sets so the front page feels current.
  const byOracle = new Map()
  for (const e of pool) {
    const arr = byOracle.get(e.oi) ?? []
    arr.push(e)
    byOracle.set(e.oi, arr)
  }
  const ranked = [...byOracle.entries()]
    .filter(([oi]) => oracles[oi][11] != null)
    .sort((a, b) => oracles[a[0]][11] - oracles[b[0]][11])
    .slice(0, 1600)
  const recentSets = new Set(sets.filter((s) => ['expansion', 'core', 'draft_innovation', 'masters'].includes(s.t)).slice(0, 6).map((s) => s.c))
  const chosen = new Map()
  for (const [, arr] of ranked) {
    arr.sort((a, b) => (a.card.released_at < b.card.released_at ? 1 : -1))
    for (const e of arr.slice(0, 2)) chosen.set(e.card.id, e)
  }
  for (const e of pool) if (recentSets.has(e.card.set) && chosen.size < 3200) chosen.set(e.card.id, e)

  const img = (c) => (c.image_uris ?? c.card_faces?.[0]?.image_uris ?? {}).normal ?? null
  const seedPool = [...chosen.values()].map(({ card }) => ({
    id: card.id,
    oracle_id: card.oracle_id ?? card.card_faces?.[0]?.oracle_id ?? null,
    name: card.name,
    set_code: card.set,
    set_name: setName.get(card.set) ?? card.set_name,
    collector_number: card.collector_number,
    rarity: card.rarity,
    lang: card.lang,
    type_line: card.type_line ?? card.card_faces?.[0]?.type_line ?? '',
    image: img(card),
    finishes: card.finishes ?? ['nonfoil'],
    eur: num(card.prices.eur),
    eur_foil: num(card.prices.eur_foil),
  }))

  const write = (name, data) => {
    const s = JSON.stringify(data)
    writeFileSync(`${OUT}/${name}`, s)
    return createHash('sha1').update(s).digest('hex').slice(0, 10)
  }
  // oracle text is only needed for o: searches, so it ships as a separate lazy file
  const texts = oracles.map((o) => o[6])
  for (const o of oracles) o[6] = null
  write('texts.json', texts)
  const h1 = write('oracles.json', oracles)
  const h2 = write('prints.json', prints)
  write('artists.json', artists)
  write('cmids.json', cmIds)
  const h3 = write('sets.json', sets)
  write('seed-pool.json', seedPool)
  const manifest = {
    version: `${h1}${h2}${h3}`.slice(0, 12),
    generatedAt: new Date().toISOString(),
    source: 'Scryfall bulk data (default_cards)',
    scryfallUpdatedAt: def.updated_at,
    counts: { oracles: oracles.length, prints: prints.length, sets: sets.length, seedPool: seedPool.length },
  }
  writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 2))
  console.log('catalogue built', manifest.counts)
}

// Hobbit vault (read-only) → public/data/hobbit-vault.json, used to seed simon-demo's inventory.
async function hobbit() {
  const base = 'https://raw.githubusercontent.com/sleyh/hobbit-vault/main/src/data'
  try {
    const [copies, cards, scry] = await Promise.all(
      ['copies', 'cards', 'scryfall'].map((f) => fetch(`${base}/${f}.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(f))))),
    )
    const byId = new Map(cards.map((c) => [c.id, c]))
    const uuidRe = /\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\./
    const items = []
    for (const cp of copies) {
      const c = byId.get(cp.card)
      const s = scry[cp.card]
      if (!c || !s?.en?.normal) continue
      const m = s.en.normal.match(uuidRe)
      if (!m) continue
      const foil = cp.printing !== 'Normal'
      const eur = num(foil ? s.prices?.eur_foil ?? s.prices?.eur : s.prices?.eur)
      items.push({
        id: m[1],
        name: c.name,
        set_code: c.set.toLowerCase(),
        collector_number: String(c.num),
        rarity: c.rarity,
        type_line: c.types,
        image: s.en.normal,
        finish: foil ? 'foil' : 'nonfoil',
        surge: cp.printing === 'Surge Foil',
        qty: cp.qty,
        eur,
      })
    }
    writeFileSync(`${OUT}/hobbit-vault.json`, JSON.stringify(items))
    console.log('hobbit vault items', items.length)
  } catch (e) {
    console.warn('hobbit vault unavailable', e.message)
    if (!existsSync(`${OUT}/hobbit-vault.json`)) writeFileSync(`${OUT}/hobbit-vault.json`, '[]')
  }
}

await main()
await hobbit()

