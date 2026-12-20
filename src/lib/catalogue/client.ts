import { dataUrl } from '../env'
import type { CardHit, SearchParams, SearchResult, SetInfo } from './types'

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
let initPromise: Promise<unknown> | null = null

function call<T>(type: string, payload?: unknown): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (ev) => {
      const p = pending.get(ev.data.id)
      if (!p) return
      pending.delete(ev.data.id)
      if (ev.data.ok) p.resolve(ev.data.result)
      else p.reject(new Error(ev.data.error))
    }
  }
  return new Promise<T>((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    worker!.postMessage({ id, type, payload })
  })
}

/** Loads the catalogue (≈6 MB gzipped, cached offline by the service worker). */
export function initCatalogue() {
  initPromise ??= call('init', { base: dataUrl('') })
  return initPromise
}

export const catalogue = {
  async search(p: SearchParams) {
    await initCatalogue()
    return call<SearchResult>('search', p)
  },
  async suggest(q: string) {
    await initCatalogue()
    return call<{ name: string; id: string }[]>('suggest', { q })
  },
  async sets() {
    await initCatalogue()
    return call<SetInfo[]>('sets')
  },
  async printings(oracleId: string) {
    await initCatalogue()
    return call<CardHit[]>('printings', { oracleId })
  },
  async byIds(ids: string[]) {
    await initCatalogue()
    return call<CardHit[]>('byIds', { ids })
  },
  async byName(names: string[]) {
    await initCatalogue()
    return call<Record<string, CardHit>>('byName', { names })
  },
  async bySetNumber(rows: { set: string; cn: string }[]) {
    await initCatalogue()
    return call<(CardHit | null)[]>('bySetNumber', { rows })
  },
  async byCardmarketIds(ids: number[]) {
    await initCatalogue()
    return call<(CardHit | null)[]>('byCardmarketIds', { ids })
  },
  async oracleText(oracleId: string) {
    await initCatalogue()
    return call<string>('text', { oracleId })
  },
}

/** Card reference payload for create_listing / collection_add RPCs. */
export function cardRef(c: CardHit) {
  return {
    id: c.id,
    oracle_id: c.oracleId,
    name: c.name,
    set_code: c.set,
    set_name: c.setName,
    collector_number: c.cn,
    rarity: { c: 'common', u: 'uncommon', r: 'rare', m: 'mythic', s: 'special', b: 'bonus' }[c.rarity] ?? 'common',
    lang: c.lang,
    type_line: c.type,
    image: c.hasImage ? `https://cards.scryfall.io/normal/front/${c.id[0]}/${c.id[1]}/${c.id}.jpg` : null,
    finishes: [...c.finishes].map((f) => ({ n: 'nonfoil', f: 'foil', e: 'etched' })[f]).filter(Boolean),
    eur: c.eur,
    eur_foil: c.eurFoil,
  }
}
