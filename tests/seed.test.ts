import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { createDb, createUser, rpc } from './db'
import { DEMO_USERS } from '../src/lib/demo-users'

function pool() {
  if (existsSync('public/data/seed-pool.json')) {
    return JSON.parse(readFileSync('public/data/seed-pool.json', 'utf8')).slice(0, 400)
  }
  return Array.from({ length: 200 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, oracle_id: null, name: `Card ${i}`, set_code: 'tst', set_name: 'Test',
    collector_number: String(i), rarity: 'rare', lang: 'en', type_line: 'Creature', image: null, finishes: ['nonfoil', 'foil'], eur: 50 + i * 10, eur_foil: 100 + i * 10,
  }))
}
function hobbit() {
  return existsSync('public/data/hobbit-vault.json') ? JSON.parse(readFileSync('public/data/hobbit-vault.json', 'utf8')).slice(0, 50) : []
}

describe('demo seed', () => {
  it('generates a consistent, lived-in marketplace', async () => {
    const db = await createDb()
    const users = []
    for (const u of DEMO_USERS) {
      const id = await createUser(db, u.username, { is_demo: true })
      users.push({ ...u, id })
    }
    const r = await db.query<{ r: any }>(`select public._seed_demo($1, $2, $3, 120) as r`, [JSON.stringify(users), JSON.stringify(pool()), JSON.stringify(hobbit())])
    const res = r.rows[0].r
    expect(res.listings).toBeGreaterThan(1000)
    expect(res.orders).toBeGreaterThan(50)
    expect(res.ratings).toBeGreaterThan(10)
    // every order status must be reproducible from its event log
    const bad = await db.query(`select id from public.orders where public.order_replay(id) <> status`)
    expect(bad.rows).toHaveLength(0)
    // money is conserved and escrow equals open orders
    const sum = await db.query<{ s: string }>(`select coalesce(sum(amount_cents),0)::text s from public.postings`)
    expect(Number(sum.rows[0].s)).toBe(0)
    const escrow = await db.query<{ e: string; o: string }>(`select public.account_balance(public.system_account('escrow'))::text e,
      (select coalesce(sum(total_cents),0) from public.orders where status in ('paid','shipped','cancellation_requested','not_arrived','disputed'))::text o`)
    expect(escrow.rows[0].e).toBe(escrow.rows[0].o)
    const buyer = users.find((u) => u.kind === 'buyer')!
    const ov = await rpc(db, buyer.id, 'market_overview')
    expect(ov.recent.length).toBeGreaterThan(0)
    const again = await db.query<{ r: any }>(`select public._seed_demo($1, $2, $3, 10) as r`, [JSON.stringify(users), '[]', '[]'])
    expect(again.rows[0].r.skipped).toBe(true)
  })
})
