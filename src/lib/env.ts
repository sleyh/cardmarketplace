import type { DataMode } from './backend/types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

function pickMode(): DataMode {
  if (typeof window !== 'undefined') {
    const q = new URLSearchParams(window.location.search).get('mode')
    if (q === 'local' || q === 'supabase') localStorage.setItem('cardloft.mode', q)
    const stored = localStorage.getItem('cardloft.mode')
    if (stored === 'local') return 'local'
  }
  return url && key ? 'supabase' : 'local'
}

export const env = {
  supabaseUrl: url ?? '',
  supabaseKey: key ?? '',
  mode: pickMode(),
  base: import.meta.env.BASE_URL as string,
  hasSupabase: Boolean(url && key),
}

export const dataUrl = (file: string) => `${env.base}data/${file}`
