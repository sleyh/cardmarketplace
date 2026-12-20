/// <reference lib="webworker" />
// Local mode "server": the exact same SQL migrations as Supabase, running in PGlite
// (Postgres compiled to WASM) inside this worker, persisted to IndexedDB.
// RLS is enforced by executing every RPC as the `authenticated`/`anon` role with
// request.jwt.claims set, just like PostgREST does.
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import shimSql from './shim.sql?raw'
import { DEMO_PASSWORD, DEMO_USERS, demoEmail } from '../../demo-users'
import { totpVerify, randomBase32 } from './totp'

const migrations = import.meta.glob('../../../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const ordered = Object.entries(migrations)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, sql]) => sql)
  .filter((sql) => !sql.startsWith('-- @supabase-only'))

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}
const VERSION = hash(shimSql + ordered.join('\n'))

let db: PGlite
let readyPromise: Promise<void> | null = null
const post = (m: unknown) => (self as unknown as Worker).postMessage(m)

async function init(dataBase: string, persist: boolean) {
  db = await PGlite.create(persist ? `idb://cardloft-${VERSION}` : undefined, { extensions: { pg_trgm }, relaxedDurability: false })
  await db.exec(`set search_path = public, extensions`)
  const fresh = (await db.query(`select to_regclass('public.profiles') is null as fresh`)).rows[0] as { fresh: boolean }
  if (fresh.fresh) {
    post({ type: 'progress', message: 'Creating local database…' })
    await db.exec(shimSql)
    for (const sql of ordered) await db.exec(sql)
    await db.exec(`create table if not exists public.local_meta (key text primary key, value text)`)
  }
  const seeded = (await db.query(`select exists (select 1 from public.listings where source = 'seed') as s`)).rows[0] as { s: boolean }
  if (!seeded.s) {
    post({ type: 'progress', message: 'Loading demo marketplace…' })
    const [pool, hobbit] = await Promise.all([
      fetch(`${dataBase}seed-pool.json`).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      fetch(`${dataBase}hobbit-vault.json`).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    ])
    const users = []
    for (const u of DEMO_USERS) {
      const id = await createAuthUser(demoEmail(u.username), DEMO_PASSWORD, { username: u.username, is_demo: true })
      users.push({ ...u, id })
    }
    post({ type: 'progress', message: 'Simulating past orders…' })
    await db.query(`select public._seed_demo($1, $2, $3, 220)`, [JSON.stringify(users), JSON.stringify(pool.slice(0, 1800)), JSON.stringify(hobbit)])
  }
  try {
    const sealed = await fetch(`${dataBase}sealed.json`).then((r) => (r.ok ? r.json() : [])).catch(() => [])
    if (sealed.length) await db.query(`select public._seed_sealed($1)`, [JSON.stringify(sealed)])
  } catch (e) {
    console.warn('sealed seed', e)
  }
  try {
    await db.query(`select public.run_maintenance()`)
  } catch (e) {
    console.warn('maintenance', e)
  }
  setInterval(() => void db.query(`select public.run_maintenance()`).then(() => post({ type: 'changed' })).catch(() => {}), 5 * 60 * 1000)
}

async function createAuthUser(email: string, password: string, meta: Record<string, unknown>) {
  const r = await db.query<{ id: string }>(
    `with s as (select md5(random()::text) as salt)
     insert into auth.users (email, salt, encrypted_password, raw_user_meta_data)
     select lower($1), s.salt, encode(sha256(convert_to(s.salt || $2, 'UTF8')), 'hex'), $3 from s
     on conflict (email) do update set email = excluded.email returning id`,
    [email, password, JSON.stringify(meta)],
  )
  return r.rows[0].id
}

async function rpc(uid: string | null, fn: string, args: Record<string, unknown>) {
  if (!/^[a-z][a-z0-9_]*$/.test(fn)) throw new Error('invalid function')
  const keys = Object.keys(args).filter((k) => args[k] !== undefined)
  const params = keys.map((k, i) => `${k} => $${i + 1}`).join(', ')
  const values = keys.map((k) => {
    const v = args[k]
    if (v === null) return null
    if (Array.isArray(v)) return v.length && typeof v[0] === 'object' ? JSON.stringify(v) : v
    if (typeof v === 'object') return JSON.stringify(v)
    return v
  })
  let wrote = false
  const result = await db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(uid ? { sub: uid, role: 'authenticated' } : { role: 'anon' })])
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
    const r = await tx.query<{ r: unknown }>(`select to_jsonb(public.${fn}(${params})) as r`, values as never[])
    const w = await tx.query<{ w: boolean }>(`select pg_current_xact_id_if_assigned() is not null as w`)
    wrote = w.rows[0].w
    return r.rows[0]?.r ?? null
  })
  if (wrote) post({ type: 'changed' })
  return result
}

const handlers: Record<string, (p: any) => Promise<unknown>> = {
  async init(p) {
    readyPromise ??= init(p.dataBase, p.persist)
    await readyPromise
    return { version: VERSION }
  },
  async rpc(p) {
    await readyPromise
    return rpc(p.uid ?? null, p.fn, p.args ?? {})
  },
  async signUp(p) {
    await readyPromise
    const exists = await db.query(`select 1 from auth.users where email = lower($1)`, [p.email])
    if (exists.rows.length) throw new Error('An account with this email already exists')
    if (String(p.password).length < 8) throw new Error('Password must be at least 8 characters')
    const id = await createAuthUser(p.email, p.password, { username: p.username, country: p.country, currency: p.currency, language: p.language })
    post({ type: 'changed' })
    return { id, email: p.email.toLowerCase(), mfa: false }
  },
  async signIn(p) {
    await readyPromise
    const r = await db.query<{ id: string; email: string; mfa: boolean }>(
      `select id, email, totp_secret is not null and raw_user_meta_data->>'totp_verified' = 'true' as mfa from auth.users
       where email = lower($1) and encrypted_password = encode(sha256(convert_to(salt || $2, 'UTF8')), 'hex')`,
      [p.email, p.password],
    )
    if (!r.rows.length) throw new Error('Invalid login credentials')
    return r.rows[0]
  },
  async lookupEmail(p) {
    await readyPromise
    const r = await db.query<{ id: string; email: string }>(`select id, email from auth.users where email = lower($1)`, [p.email])
    if (!r.rows.length) throw new Error('No account with this email')
    return r.rows[0]
  },
  async setPassword(p) {
    await readyPromise
    await db.query(`update auth.users set salt = md5(random()::text) where id = $1`, [p.uid])
    await db.query(`update auth.users set encrypted_password = encode(sha256(convert_to(salt || $2, 'UTF8')), 'hex') where id = $1`, [p.uid, p.password])
    return true
  },
  async totpEnroll(p) {
    await readyPromise
    const secret = randomBase32()
    await db.query(`update auth.users set totp_secret = $2, raw_user_meta_data = raw_user_meta_data || '{"totp_verified": false}' where id = $1`, [p.uid, secret])
    return { secret }
  },
  async totpVerify(p) {
    await readyPromise
    const r = await db.query<{ s: string }>(`select totp_secret as s from auth.users where id = $1`, [p.uid])
    const secret = r.rows[0]?.s
    if (!secret || !(await totpVerify(secret, p.code))) throw new Error('Invalid code')
    if (p.activate) await db.query(`update auth.users set raw_user_meta_data = raw_user_meta_data || '{"totp_verified": true}' where id = $1`, [p.uid])
    return true
  },
  async totpStatus(p) {
    await readyPromise
    const r = await db.query<{ s: string | null; v: string | null }>(`select totp_secret as s, raw_user_meta_data->>'totp_verified' as v from auth.users where id = $1`, [p.uid])
    return { enrolled: Boolean(r.rows[0]?.s), verified: r.rows[0]?.v === 'true' }
  },
  async totpRemove(p) {
    await readyPromise
    await db.query(`update auth.users set totp_secret = null, raw_user_meta_data = raw_user_meta_data - 'totp_verified' where id = $1`, [p.uid])
    return true
  },
}

self.onmessage = async (ev: MessageEvent) => {
  const { id, type, payload } = ev.data ?? {}
  const h = handlers[type]
  if (!h) return post({ id, ok: false, error: `unknown message ${type}` })
  try {
    post({ id, ok: true, result: await h(payload ?? {}) })
  } catch (e) {
    post({ id, ok: false, error: e instanceof Error ? e.message : String(e) })
  }
}
