import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env } from '../env'
import { BackendError, type Backend, type ChangeTopic, type SessionUser } from './types'

export function createSupabaseBackend(): Backend {
  const sb: SupabaseClient = createClient(env.supabaseUrl, env.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'cardloft.auth' },
  })
  const toUser = (u: { id: string; email?: string | null } | null | undefined): SessionUser | null =>
    u ? { id: u.id, email: u.email ?? null } : null

  const check = (r: { data: any; error: { message: string; code?: string } | null }): any => {
    if (r.error) throw new BackendError(r.error.message, r.error.code)
    return r.data
  }

  return {
    mode: 'supabase',
    async ready() {},
    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      return check(await sb.rpc(fn, args)) as T
    },
    async getUser() {
      const { data } = await sb.auth.getSession()
      return toUser(data.session?.user)
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_e, s) => cb(toUser(s?.user)))
      return () => data.subscription.unsubscribe()
    },
    async signUp(input) {
      // Accounts are created by the `signup` edge function (admin API, email pre-confirmed),
      // so the demo works without SMTP. See DECISIONS.md D-007.
      const { data, error } = await sb.functions.invoke('signup', { body: input })
      if (error) {
        let msg = error.message
        try {
          const body = await (error as { context?: Response }).context?.json()
          if (body?.error) msg = body.error
        } catch {
          /* ignore */
        }
        throw new BackendError(msg)
      }
      if (data?.error) throw new BackendError(data.error)
      check(await sb.auth.signInWithPassword({ email: input.email, password: input.password }))
      return { needsConfirmation: false }
    },
    async signIn(email, password) {
      check(await sb.auth.signInWithPassword({ email, password }))
    },
    async sendMagicLink(email) {
      check(await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: window.location.origin + env.base } }))
      return {}
    },
    async signOut() {
      await sb.auth.signOut()
    },
    async updatePassword(password) {
      check(await sb.auth.updateUser({ password }))
    },
    mfa: {
      async list() {
        const d = check(await sb.auth.mfa.listFactors())
        return (d.totp ?? []).map((f: any) => ({ id: f.id, status: f.status as 'verified' | 'unverified', friendly_name: f.friendly_name }))
      },
      async enroll() {
        const d = check(await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Cardloft ${new Date().toISOString().slice(0, 10)}` }))
        return { factorId: d.id, secret: d.totp.secret, uri: d.totp.uri, qr: d.totp.qr_code }
      },
      async verify(factorId, code) {
        const c = check(await sb.auth.mfa.challenge({ factorId }))
        check(await sb.auth.mfa.verify({ factorId, challengeId: c.id, code }))
      },
      async unenroll(factorId) {
        check(await sb.auth.mfa.unenroll({ factorId }))
      },
      async needsChallenge() {
        const d = check(await sb.auth.mfa.getAuthenticatorAssuranceLevel())
        return d.nextLevel === 'aal2' && d.currentLevel !== 'aal2'
      },
      async challenge(code) {
        const f = check(await sb.auth.mfa.listFactors())
        const factor = f.totp.find((x: any) => x.status === 'verified')
        if (!factor) return
        const c = check(await sb.auth.mfa.challenge({ factorId: factor.id }))
        check(await sb.auth.mfa.verify({ factorId: factor.id, challengeId: c.id, code }))
      },
    },
    subscribe(topic: ChangeTopic, cb) {
      const tables = topic === 'any' ? ['messages', 'notifications', 'orders'] : [topic]
      const ch = sb.channel(`changes-${topic}-${Math.random().toString(36).slice(2)}`)
      for (const table of tables) {
        ch.on('postgres_changes' as never, { event: '*', schema: 'public', table } as never, () => cb())
      }
      ch.subscribe()
      return () => {
        void sb.removeChannel(ch)
      }
    },
    channel(name, onEvent) {
      const ch = sb.channel(`room-${name}`, { config: { broadcast: { self: false } } })
      ch.on('broadcast', { event: 'ephemeral' }, ({ payload }) => onEvent(payload as never))
      ch.subscribe()
      let uid = ''
      void sb.auth.getSession().then(({ data }) => (uid = data.session?.user.id ?? ''))
      return {
        send(type) {
          void ch.send({ type: 'broadcast', event: 'ephemeral', payload: { type, userId: uid, at: Date.now() } })
        },
        close() {
          void sb.removeChannel(ch)
        },
      }
    },
    async uploadImage(bucket, file) {
      const { data } = await sb.auth.getSession()
      const uid = data.session?.user.id
      if (!uid) throw new BackendError('not authenticated')
      if (file.size > 2 * 1024 * 1024) throw new BackendError('image too large (max 2 MB)')
      const path = `${uid}/${crypto.randomUUID()}.${file.type.split('/')[1] ?? 'jpg'}`
      check(await sb.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false }))
      return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl
    },
  }
}
