// One-off demo seeding. Idempotent: refuses to run once demo data exists.
// Body: { users: DemoUser[], password: string }   (all accounts are fictional demo accounts)
import { createClient } from 'npm:@supabase/supabase-js@2'

const DATA = 'https://sleyh.github.io/cardmarketplace/data/'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 })
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const seeded = await admin.from('listings').select('id', { head: true, count: 'exact' }).eq('source', 'seed')
  if ((seeded.count ?? 0) > 0) return Response.json({ ok: true, skipped: 'already seeded' })

  const body = await req.json()
  const users = body.users as { username: string; [k: string]: unknown }[]
  const password = String(body.password)
  const orders = Math.min(Number(body.orders ?? 450), 600)
  if (!Array.isArray(users) || users.length > 60 || !users.every((u) => /^(demo-|simon-demo$|buyer-demo$|seller-demo$|admin-demo$)/.test(u.username))) {
    return new Response('bad users', { status: 400 })
  }

  // existing users (re-run after partial failure)
  const existing = new Map<string, string>()
  for (let page = 1; page < 5; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    for (const u of data?.users ?? []) if (u.email) existing.set(u.email, u.id)
    if ((data?.users.length ?? 0) < 1000) break
  }
  const withIds = []
  for (const u of users) {
    const email = `${u.username}@demo.cardloft.test`
    let id = existing.get(email)
    if (!id) {
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: u.username, is_demo: true } })
      if (error) return Response.json({ error: `create ${u.username}: ${error.message}` }, { status: 500 })
      id = data.user.id
    }
    withIds.push({ ...u, id })
  }
  const [pool, hobbit] = await Promise.all([
    fetch(`${DATA}seed-pool.json`).then((r) => r.json()),
    fetch(`${DATA}hobbit-vault.json`).then((r) => r.json()),
  ])
  const t0 = Date.now()
  const { error } = await admin.rpc('_seed_demo', { p_users: withIds, p_pool: pool, p_hobbit: hobbit, p_orders: orders })
  if (error) return Response.json({ error: error.message, users: withIds.length }, { status: 500 })
  return Response.json({ ok: true, users: withIds.length, pool: pool.length, hobbit: hobbit.length, ms: Date.now() - t0 })
})
