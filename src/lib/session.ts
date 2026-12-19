import { create } from 'zustand'
import type { SessionUser } from './backend/types'
import { getBackend } from './backend'

interface SessionState {
  user: SessionUser | null
  ready: boolean
  mfaPending: boolean
  set: (s: Partial<SessionState>) => void
}

export const useSessionStore = create<SessionState>((set) => ({ user: null, ready: false, mfaPending: false, set: (s) => set(s) }))
export const useSession = () => useSessionStore()

let started = false
export async function startSession() {
  if (started) return
  started = true
  const b = await getBackend()
  const refresh = async (u: SessionUser | null) => {
    const mfaPending = u ? false : await b.mfa.needsChallenge().catch(() => false)
    const user = u
    // Supabase reports the user even when the second factor is still missing
    if (u && b.mode === 'supabase' && (await b.mfa.needsChallenge().catch(() => false))) {
      useSessionStore.getState().set({ user: null, mfaPending: true, ready: true })
      return
    }
    useSessionStore.getState().set({ user, mfaPending, ready: true })
  }
  b.onAuthChange((u) => void refresh(u))
  await b.ready()
  await refresh(await b.getUser())
}
