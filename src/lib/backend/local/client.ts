import { env } from '../../env'
import { BackendError, type Backend, type ChangeTopic, type SessionUser } from '../types'

type Session = { id: string; email: string; aal: 1 | 2; mfa: boolean }
const SESSION_KEY = 'cardloft.local.session'

export function createLocalBackend(onProgress?: (m: string) => void): Backend {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  let seq = 0
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
  const changeSubs = new Set<() => void>()
  const authSubs = new Set<(u: SessionUser | null) => void>()
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('cardloft-local') : null

  const fireChanged = () => changeSubs.forEach((cb) => cb())
  bc?.addEventListener('message', (e) => {
    if (e.data?.type === 'changed') fireChanged()
    if (e.data?.type === 'auth') authSubs.forEach((cb) => cb(currentUser()))
  })

  worker.onmessage = (ev) => {
    const m = ev.data
    if (m.type === 'progress') return onProgress?.(m.message)
    if (m.type === 'changed') {
      fireChanged()
      bc?.postMessage({ type: 'changed' })
      return
    }
    const p = pending.get(m.id)
    if (!p) return
    pending.delete(m.id)
    if (m.ok) p.resolve(m.result)
    else p.reject(new BackendError(m.error))
  }

  const call = <T>(type: string, payload?: unknown) =>
    new Promise<T>((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve, reject })
      worker.postMessage({ id, type, payload })
    })

  const session = (): Session | null => {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null')
    } catch {
      return null
    }
  }
  const currentUser = (): SessionUser | null => {
    const s = session()
    return s && (!s.mfa || s.aal === 2) ? { id: s.id, email: s.email } : null
  }
  const setSession = (s: Session | null) => {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s))
    else localStorage.removeItem(SESSION_KEY)
    authSubs.forEach((cb) => cb(currentUser()))
    bc?.postMessage({ type: 'auth' })
  }

  const ready = call('init', { dataBase: `${env.base}data/`, persist: !navigator.webdriver || localStorage.getItem('cardloft.persist') === '1' })

  return {
    mode: 'local',
    ready: () => ready.then(() => undefined),
    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      await ready
      const s = session()
      const uid = s && (!s.mfa || s.aal === 2) ? s.id : null
      return call<T>('rpc', { fn, args, uid })
    },
    async getUser() {
      await ready
      return currentUser()
    },
    onAuthChange(cb) {
      authSubs.add(cb)
      return () => authSubs.delete(cb)
    },
    async signUp(input) {
      await ready
      const u = await call<{ id: string; email: string }>('signUp', input)
      setSession({ id: u.id, email: u.email, aal: 1, mfa: false })
      return { needsConfirmation: false }
    },
    async signIn(email, password) {
      await ready
      const u = await call<{ id: string; email: string; mfa: boolean }>('signIn', { email, password })
      setSession({ id: u.id, email: u.email, aal: 1, mfa: u.mfa })
    },
    async sendMagicLink(email) {
      await ready
      // No email in local mode: the "link" is shown in the UI and signs in directly.
      const u = await call<{ id: string; email: string }>('lookupEmail', { email })
      const token = btoa(JSON.stringify({ id: u.id, email: u.email, exp: Date.now() + 15 * 60000 }))
      return { simulatedLink: `${window.location.origin}${env.base}auth/magic?token=${encodeURIComponent(token)}` }
    },
    async signOut() {
      setSession(null)
    },
    async updatePassword(password) {
      const s = session()
      if (!s) throw new BackendError('not authenticated')
      await call('setPassword', { uid: s.id, password })
    },
    mfa: {
      async list() {
        const s = session()
        if (!s) return []
        const st = await call<{ enrolled: boolean; verified: boolean }>('totpStatus', { uid: s.id })
        return st.enrolled ? [{ id: 'local-totp', status: st.verified ? 'verified' : 'unverified', friendly_name: 'Authenticator app' }] : []
      },
      async enroll() {
        const s = session()
        if (!s) throw new BackendError('not authenticated')
        const { secret } = await call<{ secret: string }>('totpEnroll', { uid: s.id })
        const uri = `otpauth://totp/Cardloft:${encodeURIComponent(s.email)}?secret=${secret}&issuer=Cardloft`
        return { factorId: 'local-totp', secret, uri }
      },
      async verify(_factorId, code) {
        const s = session()
        if (!s) throw new BackendError('not authenticated')
        await call('totpVerify', { uid: s.id, code, activate: true })
        setSession({ ...s, mfa: true, aal: 2 })
      },
      async unenroll() {
        const s = session()
        if (!s) return
        await call('totpRemove', { uid: s.id })
        setSession({ ...s, mfa: false, aal: 1 })
      },
      async needsChallenge() {
        const s = session()
        return Boolean(s && s.mfa && s.aal !== 2)
      },
      async challenge(code) {
        const s = session()
        if (!s) throw new BackendError('not authenticated')
        await call('totpVerify', { uid: s.id, code })
        setSession({ ...s, aal: 2 })
      },
    },
    subscribe(_topic: ChangeTopic, cb) {
      changeSubs.add(cb)
      return () => changeSubs.delete(cb)
    },
    channel(name, onEvent) {
      const ch = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`cardloft-room-${name}`) : null
      ch?.addEventListener('message', (e) => onEvent(e.data))
      return {
        send(type) {
          ch?.postMessage({ type, userId: session()?.id ?? '', at: Date.now() })
        },
        close() {
          ch?.close()
        },
      }
    },
    async uploadImage(_bucket, file) {
      // Local mode keeps images inline as data URLs (resized to keep IndexedDB small).
      if (file.size > 2 * 1024 * 1024) throw new BackendError('image too large (max 2 MB)')
      const bmp = await createImageBitmap(file)
      const scale = Math.min(1, 800 / Math.max(bmp.width, bmp.height))
      const canvas = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale))
      canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })
      return await new Promise<string>((resolve) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result))
        r.readAsDataURL(blob)
      })
    },
  }
}

/** Completes a simulated magic link (local mode). */
export function consumeLocalMagicToken(token: string) {
  const t = JSON.parse(atob(token)) as { id: string; email: string; exp: number }
  if (t.exp < Date.now()) throw new Error('This link has expired')
  localStorage.setItem(SESSION_KEY, JSON.stringify({ id: t.id, email: t.email, aal: 1, mfa: false }))
}
