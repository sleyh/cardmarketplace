import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Currency = 'EUR' | 'CHF' | 'USD'
export type Lang = 'en' | 'de'
export type Theme = 'light' | 'dark' | 'system'

interface Prefs {
  currency: Currency
  lang: Lang
  theme: Theme
  cookieConsent: 'all' | 'essential' | null
  set: (p: Partial<Omit<Prefs, 'set'>>) => void
}

const browserLang: Lang = typeof navigator !== 'undefined' && navigator.language?.startsWith('de') ? 'de' : 'en'

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({ currency: 'EUR', lang: browserLang, theme: 'system', cookieConsent: null, set: (p) => set(p) }),
    { name: 'cardloft.prefs' },
  ),
)

// ---------------------------------------------------------------------------
// Cart: lines reference listings; checkout re-validates everything server-side.
// ---------------------------------------------------------------------------
export interface CartLine {
  listingId: string
  cardId: string
  name: string
  setCode: string
  image: string | null
  condition: string
  language: string
  finish: string
  priceCents: number
  quantity: number
  maxQuantity: number
  sellerId: string
  sellerName: string
  sellerCountry: string
  offerId?: string
}

interface Cart {
  lines: CartLine[]
  tracked: string[] // seller ids where the buyer chose tracked shipping
  add: (l: CartLine) => void
  setQty: (listingId: string, q: number) => void
  remove: (listingId: string) => void
  clear: () => void
  clearSellers: (sellerIds: string[]) => void
  toggleTracked: (sellerId: string) => void
}

export const useCart = create<Cart>()(
  persist(
    (set) => ({
      lines: [],
      tracked: [],
      add: (l) =>
        set((s) => {
          const existing = s.lines.find((x) => x.listingId === l.listingId)
          if (existing) {
            return { lines: s.lines.map((x) => (x.listingId === l.listingId ? { ...x, quantity: Math.min(x.maxQuantity, x.quantity + l.quantity) } : x)) }
          }
          return { lines: [...s.lines, l] }
        }),
      setQty: (id, q) => set((s) => ({ lines: s.lines.map((x) => (x.listingId === id ? { ...x, quantity: Math.max(1, Math.min(x.maxQuantity, q)) } : x)) })),
      remove: (id) => set((s) => ({ lines: s.lines.filter((x) => x.listingId !== id) })),
      clear: () => set({ lines: [], tracked: [] }),
      clearSellers: (ids) => set((s) => ({ lines: s.lines.filter((x) => !ids.includes(x.sellerId)) })),
      toggleTracked: (id) => set((s) => ({ tracked: s.tracked.includes(id) ? s.tracked.filter((x) => x !== id) : [...s.tracked, id] })),
    }),
    { name: 'cardloft.cart' },
  ),
)

export function groupBySeller(lines: CartLine[]) {
  const m = new Map<string, { sellerId: string; sellerName: string; sellerCountry: string; lines: CartLine[]; itemsCents: number; count: number }>()
  for (const l of lines) {
    const g = m.get(l.sellerId) ?? { sellerId: l.sellerId, sellerName: l.sellerName, sellerCountry: l.sellerCountry, lines: [], itemsCents: 0, count: 0 }
    g.lines.push(l)
    g.itemsCents += l.priceCents * l.quantity
    g.count += l.quantity
    m.set(l.sellerId, g)
  }
  return [...m.values()]
}
