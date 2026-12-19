import { env } from '../env'
import type { Backend } from './types'

let instance: Backend | null = null
let progressListener: ((m: string) => void) | null = null

export function onBackendProgress(cb: (m: string) => void) {
  progressListener = cb
}

/**
 * The single place that decides the data mode. Supabase when configured
 * (VITE_SUPABASE_URL/KEY at build time), otherwise local mode. `?mode=local`
 * forces local mode for a browser (stored in localStorage).
 */
export async function getBackend(): Promise<Backend> {
  if (instance) return instance
  if (env.mode === 'supabase') {
    const { createSupabaseBackend } = await import('./supabase')
    instance = createSupabaseBackend()
  } else {
    const { createLocalBackend } = await import('./local/client')
    instance = createLocalBackend((m) => progressListener?.(m))
  }
  return instance
}

export function backendSync(): Backend {
  if (!instance) throw new Error('backend not initialised')
  return instance
}
