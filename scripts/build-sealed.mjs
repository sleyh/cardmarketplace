// Generates a sealed-product catalogue (boosters, displays, bundles, Commander decks) from the
// Scryfall set list in public/data/sets.json. Product types follow each set's era; prices are
// clearly labelled indicative demo references (deterministic, not market data).
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const dir = new URL('../public/data/', import.meta.url)
const setsFile = new URL('sets.json', dir)
if (!existsSync(setsFile)) { console.log('build-sealed: no sets.json, skipped'); process.exit(0) }
const sets = JSON.parse(readFileSync(setsFile, 'utf8'))
const today = new Date().toISOString().slice(0, 10)

const uuid = (s) => {
  const h = createHash('sha1').update('cardloft-sealed:' + s).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const jitter = (s, cents) => {
  const n = parseInt(createHash('sha1').update(s).digest('hex').slice(0, 6), 16) / 0xffffff
  return Math.round((cents * (0.8 + n * 0.5)) / 10) * 10
}

const PLAY = [['Play Booster', 550], ['Play Booster Display (36)', 15900], ['Collector Booster', 2490], ['Collector Booster Display (12)', 27900], ['Bundle', 4990]]
const DRAFT = [['Draft Booster', 450], ['Set Booster', 550], ['Draft Booster Display (36)', 13900], ['Collector Booster', 2290], ['Bundle', 4490]]
const MASTERS = [['Booster', 1290], ['Booster Display', 26900], ['Collector Booster', 5490]]

const main = sets.filter((s) => ['expansion', 'core', 'draft_innovation'].includes(s.t) && s.r <= today && s.k >= 100).slice(0, 18)
const masters = sets.filter((s) => s.t === 'masters' && s.r <= today && s.k >= 100).slice(0, 4)
const commander = sets.filter((s) => s.t === 'commander' && s.r <= today && s.k >= 50).slice(0, 8)

const out = []
const add = (s, type, base) => out.push({
  id: uuid(`${s.c}:${type}`), kind: 'sealed', name: `${s.n} – ${type}`, set_code: s.c, set_name: s.n, type_line: type,
  rarity: 'special', finishes: ['nonfoil'], eur: jitter(`${s.c}:${type}`, base), icon: s.i, released: s.r,
})
for (const s of main) for (const [t, p] of s.r >= '2024-02-09' ? PLAY : DRAFT) add(s, t, p)
for (const s of masters) for (const [t, p] of MASTERS) add(s, t, p)
for (const s of commander) add(s, 'Commander Deck', 4990)
writeFileSync(new URL('sealed.json', dir), JSON.stringify(out))
console.log(`build-sealed: ${out.length} products`)
