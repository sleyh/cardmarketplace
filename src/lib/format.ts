import { usePrefs, type Currency } from './store'

// Demo exchange rates (fixed). Settlement currency is always EUR.
export const RATES: Record<Currency, number> = { EUR: 1, CHF: 0.94, USD: 1.08 }

export function formatMoney(cents: number | null | undefined, currency: Currency = 'EUR', locale = 'en') {
  if (cents == null) return '–'
  const v = (cents / 100) * RATES[currency]
  return new Intl.NumberFormat(locale === 'de' ? 'de-DE' : 'en-IE', { style: 'currency', currency, minimumFractionDigits: 2 }).format(v)
}

export function useMoney() {
  const { currency, lang } = usePrefs()
  return (cents: number | null | undefined) => formatMoney(cents, currency, lang)
}

export function toCentsFromDisplay(value: number, currency: Currency) {
  return Math.round((value / RATES[currency]) * 100)
}

export function formatDate(iso: string | null | undefined, lang = 'en', withTime = false) {
  if (!iso) return '–'
  const d = new Date(iso)
  return new Intl.DateTimeFormat(lang === 'de' ? 'de-DE' : 'en-GB', withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(d)
}

export function timeAgo(iso: string, lang = 'en') {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  if (s < 60) return rtf.format(-Math.round(s), 'second')
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute')
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour')
  if (s < 86400 * 30) return rtf.format(-Math.round(s / 86400), 'day')
  return formatDate(iso, lang)
}

export const COUNTRIES: Record<string, string> = {
  DE: 'Germany', AT: 'Austria', CH: 'Switzerland', NL: 'Netherlands', FR: 'France', BE: 'Belgium', IT: 'Italy', ES: 'Spain',
  LU: 'Luxembourg', PL: 'Poland', DK: 'Denmark', SE: 'Sweden', GB: 'United Kingdom', US: 'United States', PT: 'Portugal', IE: 'Ireland', CZ: 'Czechia', FI: 'Finland', NO: 'Norway',
}

export function flag(country: string) {
  if (!/^[A-Z]{2}$/.test(country)) return ''
  return String.fromCodePoint(...[...country].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
}

export const CONDITIONS = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'] as const
export const CONDITION_LABEL: Record<string, string> = {
  MT: 'Mint', NM: 'Near Mint', EX: 'Excellent', GD: 'Good', LP: 'Light Played', PL: 'Played', PO: 'Poor',
}
export const LANGUAGES: Record<string, string> = {
  en: 'English', de: 'German', fr: 'French', it: 'Italian', es: 'Spanish', pt: 'Portuguese', ja: 'Japanese', ko: 'Korean', ru: 'Russian', zhs: 'Chinese (S)', zht: 'Chinese (T)',
}
