export interface CardHit {
  id: string
  name: string
  oracleId: string
  set: string
  setName: string
  released: string
  cn: string
  rarity: string
  lang: string
  finishes: string
  flags: number
  /** reference price in EUR cents (from Scryfall) */
  eur: number | null
  /** reference foil price in EUR cents */
  eurFoil: number | null
  usd: number | null
  type: string
  mana: string
  cmc: number
  colors: string
  hasImage: boolean
  printCount?: number
  artist: string
  rank: number | null
}

export interface SetInfo {
  code: string
  name: string
  released: string
  type: string
  icon: string
  count: number
  parent: string | null
}

export interface SearchParams {
  q?: string
  set?: string
  rarity?: string
  colors?: string
  type?: string
  lang?: string
  foil?: 'foil' | 'nonfoil'
  minPrice?: number
  maxPrice?: number
  unique?: 'cards' | 'prints'
  sort?: 'relevance' | 'name' | 'price_asc' | 'price_desc' | 'newest' | 'popular' | 'set'
  page?: number
  pageSize?: number
}

export interface SearchResult {
  total: number
  results: CardHit[]
  error?: string
  ms: number
}

export const RARITY_LABEL: Record<string, string> = { c: 'Common', u: 'Uncommon', r: 'Rare', m: 'Mythic', s: 'Special', b: 'Bonus' }
export const RARITY_FULL: Record<string, string> = { common: 'c', uncommon: 'u', rare: 'r', mythic: 'm', special: 's', bonus: 'b' }
