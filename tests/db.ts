// Test harness: a real Postgres (PGlite) with the Supabase shim + all migrations applied.
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function migrationFiles() {
  const dir = path.join(root, 'supabase/migrations')
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => ({ name: f, sql: readFileSync(path.join(dir, f), 'utf8') }))
    .filter((m) => !m.sql.startsWith('-- @supabase-only'))
}

export async function createDb() {
  const db = await PGlite.create({ extensions: { pg_trgm } })
  await db.exec(readFileSync(path.join(root, 'src/lib/backend/local/shim.sql'), 'utf8'))
  for (const m of migrationFiles()) {
    try {
      await db.exec(m.sql)
    } catch (e) {
      throw new Error(`migration ${m.name} failed: ${(e as Error).message}`, { cause: e })
    }
  }
  return db
}

export type Db = Awaited<ReturnType<typeof createDb>>

export async function createUser(db: Db, username: string, meta: Record<string, unknown> = {}) {
  const r = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
    [`${username}@test.invalid`, JSON.stringify({ username, ...meta })],
  )
  return r.rows[0].id
}

function encode(v: unknown) {
  if (v === null || v === undefined) return null
  if (Array.isArray(v)) return v.length && typeof v[0] === 'object' ? JSON.stringify(v) : v
  if (typeof v === 'object') return JSON.stringify(v)
  return v
}

async function withClaims<T>(db: Db, uid: string | null, fn: (tx: any) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify(uid ? { sub: uid, role: 'authenticated' } : { role: 'anon' }),
    ])
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
    return fn(tx)
  })
}

/** Run an RPC as a given user (or anon), with RLS enforced via SET ROLE. */
export async function rpc<T = any>(db: Db, uid: string | null, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const keys = Object.keys(args)
  const params = keys.map((k, i) => `${k} => $${i + 1}`).join(', ')
  return withClaims(db, uid, async (tx) => {
    const r = await tx.query(`select to_jsonb(public.${fn}(${params})) as r`, keys.map((k) => encode(args[k])))
    return r.rows[0]?.r as T
  })
}

/** Plain query as a user (RLS applies). */
export async function asUser<T = any>(db: Db, uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  return withClaims(db, uid, async (tx) => (await tx.query(sql, params)).rows as T[])
}
