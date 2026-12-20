import { beforeAll, describe, expect, it } from 'vitest'
import { createDb, createUser, rpc, asUser, type Db } from './db'

let db: Db
let buyer: string, seller: string, other: string, admin: string

const card = (id: string, name = 'Test Card') => ({
  id, name, set_code: 'tst', set_name: 'Test Set', collector_number: '1', rarity: 'rare',
  type_line: 'Creature', image: 'https://cards.scryfall.io/normal/front/0/0/x.jpg', finishes: ['nonfoil', 'foil'], eur: 500,
})
const CARD_A = '00000000-0000-4000-8000-00000000000a'
const CARD_B = '00000000-0000-4000-8000-00000000000b'
const shipTo = { name: 'Ada Buyer', street: 'Weg 1', zip: '10115', city: 'Berlin', country: 'DE' }

async function balance(uid: string) {
  return (await rpc(db, uid, 'wallet_summary')).balance as number
}
async function systemBalances() {
  const r = await db.query<{ kind: string; b: string }>(
    `select a.kind, coalesce(sum(p.amount_cents),0)::text as b from public.accounts a left join public.postings p on p.account_id = a.id where a.owner_id is null group by a.kind`,
  )
  return Object.fromEntries(r.rows.map((x) => [x.kind, Number(x.b)]))
}
async function listing(uid: string, cardId: string, price: number, qty = 2) {
  return rpc<string>(db, uid, 'create_listing', { p_card: card(cardId), p_listing: { price_cents: price, quantity: qty, condition: 'NM' } })
}
async function buy(uid: string, listingId: string, qty = 1) {
  const res = await rpc(db, uid, 'checkout', { p_items: [{ listing_id: listingId, quantity: qty }], p_ship_to: shipTo })
  return res[0].order_id as string
}

beforeAll(async () => {
  db = await createDb()
  buyer = await createUser(db, 'buyer1')
  seller = await createUser(db, 'seller1', { country: 'DE' })
  other = await createUser(db, 'other1')
  admin = await createUser(db, 'admin1')
  await db.query(`update public.profiles set role = 'admin' where id = $1`, [admin])
})

describe('ledger', () => {
  it('creates a wallet for every new user and starts at zero', async () => {
    expect(await balance(buyer)).toBe(0)
  })

  it('top-ups and payouts are balanced journal entries', async () => {
    await rpc(db, buyer, 'wallet_topup', { p_amount_cents: 10000 })
    expect(await balance(buyer)).toBe(10000)
    await rpc(db, buyer, 'wallet_payout', { p_amount_cents: 2500 })
    expect(await balance(buyer)).toBe(7500)
    const unbalanced = await db.query(`select entry_id from public.postings group by entry_id having sum(amount_cents) <> 0`)
    expect(unbalanced.rows).toHaveLength(0)
  })

  it('rejects overdrafts', async () => {
    await expect(rpc(db, buyer, 'wallet_payout', { p_amount_cents: 999999 })).rejects.toThrow(/insufficient funds/)
  })

  it('rejects unbalanced entries at commit time', async () => {
    await expect(
      db.transaction(async (tx) => {
        const e = await tx.query<{ id: number }>(`insert into public.journal_entries (kind) values ('adjustment') returning id`)
        const acc = await tx.query<{ id: string }>(`select public.system_account('fees') as id`)
        await tx.query(`insert into public.postings (entry_id, account_id, amount_cents) values ($1, $2, 100)`, [e.rows[0].id, acc.rows[0].id])
      }),
    ).rejects.toThrow(/unbalanced/)
  })

  it('is append-only', async () => {
    await expect(db.query(`update public.postings set amount_cents = 1`)).rejects.toThrow(/immutable/)
    await expect(db.query(`delete from public.journal_entries`)).rejects.toThrow(/immutable/)
  })

  it('money is conserved across all accounts', async () => {
    const r = await db.query<{ s: string }>(`select coalesce(sum(amount_cents),0)::text as s from public.postings`)
    expect(Number(r.rows[0].s)).toBe(0)
  })
})

describe('order state machine', () => {
  it('runs the happy path paid → shipped → arrived → completed with escrow', async () => {
    const lid = await listing(seller, CARD_A, 1000)
    const before = await systemBalances()
    const oid = await buy(buyer, lid)
    let o = await rpc(db, buyer, 'order_detail', { p_order: oid })
    expect(o.status).toBe('paid')
    expect(o.items_cents).toBe(1000)
    const total = o.total_cents as number
    expect((await systemBalances()).escrow - before.escrow).toBe(total)

    await expect(rpc(db, buyer, 'order_action', { p_order: oid, p_event: 'ship' })).rejects.toThrow(/may not perform/)
    await rpc(db, seller, 'order_action', { p_order: oid, p_event: 'ship', p_payload: { tracking_code: 'TRACK1' } })
    await expect(rpc(db, seller, 'order_action', { p_order: oid, p_event: 'confirm_arrival' })).rejects.toThrow(/may not perform/)
    const sellerBefore = await balance(seller)
    await rpc(db, buyer, 'order_action', { p_order: oid, p_event: 'confirm_arrival' })
    o = await rpc(db, buyer, 'order_detail', { p_order: oid })
    expect(o.status).toBe('arrived')
    expect(await balance(seller)).toBe(sellerBefore + total - o.fee_cents)
    expect(o.fee_cents).toBe(50) // 5 % private seller commission on items
    const after = await systemBalances()
    expect(after.escrow).toBe(before.escrow)
    expect(after.fees - before.fees).toBe(50)

    await rpc(db, buyer, 'rate_order', { p_order: oid, p_rating: { description: 5, packaging: 4, communication: 5, speed: 5, comment: 'great' } })
    o = await rpc(db, buyer, 'order_detail', { p_order: oid })
    expect(o.status).toBe('completed')
    expect(o.events.map((e: any) => e.event)).toEqual(['placed', 'ship', 'confirm_arrival', 'complete'])
    const replay = await db.query<{ s: string }>(`select public.order_replay($1) as s`, [oid])
    expect(replay.rows[0].s).toBe('completed')
  })

  it('rejects invalid transitions', async () => {
    const lid = await listing(seller, CARD_A, 800)
    const oid = await buy(buyer, lid)
    await expect(rpc(db, buyer, 'order_action', { p_order: oid, p_event: 'confirm_arrival' })).rejects.toThrow(/invalid transition/)
    await expect(rpc(db, buyer, 'order_action', { p_order: oid, p_event: 'timeout_unshipped' })).rejects.toThrow(/system event/)
    await expect(rpc(db, other, 'order_action', { p_order: oid, p_event: 'request_cancel' })).rejects.toThrow(/not a party/)
  })

  it('cancellation requests must be answered by the other party and refund + restock', async () => {
    const lid = await listing(seller, CARD_B, 700, 1)
    const startBal = await balance(buyer)
    const oid = await buy(buyer, lid)
    const [{ quantity: q1, status: s1 }] = await asUser(db, seller, `select quantity, status from public.listings where id = $1`, [lid])
    expect(q1).toBe(0)
    expect(s1).toBe('sold_out')
    await rpc(db, buyer, 'order_action', { p_order: oid, p_event: 'request_cancel', p_payload: { reason: 'changed my mind' } })
    await expect(rpc(db, buyer, 'order_action', { p_order: oid, p_event: 'accept_cancel' })).rejects.toThrow(/other party/)
    await rpc(db, seller, 'order_action', { p_order: oid, p_event: 'accept_cancel' })
    const o = await rpc(db, buyer, 'order_detail', { p_order: oid })
    expect(o.status).toBe('cancelled')
    expect(await balance(buyer)).toBe(startBal)
    const [{ quantity, status }] = await asUser(db, seller, `select quantity, status from public.listings where id = $1`, [lid])
    expect(quantity).toBe(1)
    expect(status).toBe('active')
  })

  it('not-arrived claim → dispute → admin refund', async () => {
    const lid = await listing(seller, CARD_A, 900)
    const startBal = await balance(buyer)
    const oid = await buy(buyer, lid)
    await rpc(db, seller, 'order_action', { p_order: oid, p_event: 'ship', p_payload: { tracking_code: 'X' } })
    await rpc(db, buyer, 'order_action', { p_order: oid, p_event: 'claim_not_arrived' })
    await rpc(db, buyer, 'order_action', { p_order: oid, p_event: 'open_dispute' })
    await expect(rpc(db, other, 'admin_resolve_dispute', { p_order: oid, p_outcome: 'refund' })).rejects.toThrow(/admins only/)
    await rpc(db, admin, 'admin_resolve_dispute', { p_order: oid, p_outcome: 'refund', p_note: 'no tracking' })
    const o = await rpc(db, buyer, 'order_detail', { p_order: oid })
    expect(o.status).toBe('refunded')
    expect(await balance(buyer)).toBe(startBal)
  })

  it('automatic timeouts cancel unshipped orders and release shipped ones', async () => {
    const lid = await listing(seller, CARD_A, 600, 3)
    const o1 = await buy(buyer, lid)
    const o2 = await buy(buyer, lid)
    await rpc(db, seller, 'order_action', { p_order: o2, p_event: 'ship', p_payload: { tracking_code: '' } })
    const n = await db.query<{ n: number }>(`select public.run_order_timeouts(now() + interval '40 days') as n`)
    expect(n.rows[0].n).toBeGreaterThanOrEqual(2)
    expect((await rpc(db, buyer, 'order_detail', { p_order: o1 })).status).toBe('cancelled')
    expect((await rpc(db, buyer, 'order_detail', { p_order: o2 })).status).toBe('arrived')
  })

  it('checkout is all-or-nothing when funds are insufficient', async () => {
    const poor = await createUser(db, 'poor1')
    const lid = await listing(seller, CARD_B, 5000, 1)
    await expect(buy(poor, lid)).rejects.toThrow(/insufficient funds/)
    const [{ quantity }] = await asUser(db, seller, `select quantity from public.listings where id = $1`, [lid])
    expect(quantity).toBe(1)
    const orders = await db.query(`select 1 from public.orders where buyer_id = $1`, [poor])
    expect(orders.rows).toHaveLength(0)
  })

  it('cannot buy own listings or more than available', async () => {
    const lid = await listing(seller, CARD_A, 400, 1)
    await rpc(db, seller, 'wallet_topup', { p_amount_cents: 5000 })
    await expect(buy(seller, lid)).rejects.toThrow(/own listings/)
    await expect(buy(buyer, lid, 5)).rejects.toThrow(/no longer available/)
  })
})

describe('shipping', () => {
  it('quotes by zone, size and value', async () => {
    const q = async (from: string, to: string, n: number, v: number, t = false) =>
      (await db.query<{ q: any }>(`select public.shipping_quote($1,$2,$3,$4,$5) as q`, [from, to, n, v, t])).rows[0].q
    expect((await q('DE', 'DE', 1, 100)).method).toBe('Standard letter')
    expect((await q('DE', 'DE', 1, 100)).price_cents).toBe(115)
    expect((await q('DE', 'FR', 1, 100)).zone).toBe('eu')
    expect((await q('DE', 'CH', 1, 100)).zone).toBe('europe')
    expect((await q('DE', 'DE', 20, 100)).method).toBe('Large letter')
    expect((await q('DE', 'DE', 1, 3000)).tracked).toBe(true)
    expect((await q('DE', 'US', 1, 100, true)).price_cents).toBe(1590)
  })
})

describe('row level security', () => {
  it('users cannot read other users orders, wallets or messages', async () => {
    const orders = await asUser(db, other, `select id from public.orders`)
    expect(orders).toHaveLength(0)
    const postings = await asUser(db, other, `select id from public.postings`)
    expect(postings).toHaveLength(0)
    const msgs = await asUser(db, other, `select id from public.messages`)
    expect(msgs).toHaveLength(0)
    const mine = await asUser(db, buyer, `select id from public.orders`)
    expect(mine.length).toBeGreaterThan(0)
  })

  it('users cannot escalate privileges or write ledger rows directly', async () => {
    await asUser(db, other, `update public.profiles set role = 'admin' where id = $1`, [other])
    const [{ role }] = await db.query<{ role: string }>(`select role from public.profiles where id = $1`, [other]).then((r) => r.rows)
    expect(role).toBe('user')
    await expect(asUser(db, other, `insert into public.journal_entries (kind) values ('topup')`)).rejects.toThrow()
    await expect(asUser(db, other, `select public._transfer('topup', public.system_account('external'), public.wallet_account($1), 100)`, [other])).rejects.toThrow(/permission denied/)
    await expect(asUser(db, other, `select public.run_maintenance()`)).rejects.toThrow(/permission denied/)
  })

  it('anonymous visitors can browse listings but not write', async () => {
    const rows = await asUser(db, null, `select id from public.listings where status = 'active'`)
    expect(rows.length).toBeGreaterThan(0)
    await expect(asUser(db, null, `insert into public.wants_lists (user_id, name) values ($1, 'x')`, [other])).rejects.toThrow()
  })

  it('sellers can only edit their own listings', async () => {
    const lid = await listing(seller, CARD_A, 300)
    await asUser(db, other, `update public.listings set price_cents = 2 where id = $1`, [lid])
    const [{ price_cents }] = (await db.query<{ price_cents: number }>(`select price_cents from public.listings where id = $1`, [lid])).rows
    expect(price_cents).toBe(300)
  })

  it('admin views are protected', async () => {
    await expect(rpc(db, other, 'admin_overview')).rejects.toThrow(/admins only/)
    const ov = await rpc(db, admin, 'admin_overview')
    expect(ov.totals.orders).toBeGreaterThan(0)
  })
})

describe('messaging, offers, price guide', () => {
  it('direct messages with unread counts', async () => {
    const conv = await rpc<string>(db, buyer, 'start_conversation', { p_user: other })
    await rpc(db, buyer, 'send_message', { p_conversation: conv, p_body: 'hello' })
    const u = await rpc(db, other, 'unread_counts')
    expect(u.messages).toBe(1)
    await rpc(db, other, 'mark_read', { p_conversation: conv })
    expect((await rpc(db, other, 'unread_counts')).messages).toBe(0)
    await expect(rpc(db, seller, 'send_message', { p_conversation: conv, p_body: 'intrude' })).rejects.toThrow(/not a member/)
  })

  it('offer → counter → accept → checkout at the agreed price', async () => {
    const lid = await listing(seller, CARD_B, 2000, 1)
    const offer = await rpc<string>(db, buyer, 'make_offer', { p_listing: lid, p_quantity: 1, p_price_cents: 1500 })
    await rpc(db, seller, 'respond_offer', { p_offer: offer, p_action: 'counter', p_counter_cents: 1800 })
    await rpc(db, buyer, 'respond_offer', { p_offer: offer, p_action: 'accept' })
    await rpc(db, buyer, 'wallet_topup', { p_amount_cents: 5000 })
    const res = await rpc(db, buyer, 'checkout', { p_items: [{ listing_id: lid, quantity: 1, offer_id: offer }], p_ship_to: shipTo })
    const o = await rpc(db, buyer, 'order_detail', { p_order: res[0].order_id })
    expect(o.items_cents).toBe(1800)
  })

  it('price guide aggregates listings and sales', async () => {
    await db.query(`select public.refresh_price_guide()`)
    const m = await rpc(db, null, 'product_market', { p_card: CARD_A })
    expect(m.guide.low_cents).toBeGreaterThan(0)
    expect(m.offers.length).toBeGreaterThan(0)
    expect(m.chart.length).toBeGreaterThan(0)
  })

  it('maintenance runs end to end', async () => {
    const r = await db.query<{ r: any }>(`select public.run_maintenance() as r`)
    expect(r.rows[0].r).toHaveProperty('timeouts')
  })
})

describe('seller tools', () => {
  it('lets sellers edit only their own listings and manage buylists', async () => {
    const db = await createDb()
    const s = await createUser(db, 'tool-seller')
    const other = await createUser(db, 'tool-other')
    const card = { id: '11111111-1111-4111-8111-111111111111', oracle_id: '21111111-1111-4111-8111-111111111111', name: 'Test Card', set_code: 'tst', set_name: 'Test', collector_number: '1', rarity: 'rare', lang: 'en', type_line: 'Instant', image: null }
    const lid = await rpc<string>(db, s, 'create_listing', { p_card: card, p_listing: { condition: 'NM', price_cents: 500, quantity: 2 } })
    const up = await rpc<{ price_cents: number }>(db, s, 'update_listing', { p_id: lid, p_patch: { price_cents: 450 } })
    expect(up.price_cents).toBe(450)
    await expect(rpc(db, other, 'update_listing', { p_id: lid, p_patch: { price_cents: 1 } })).rejects.toThrow(/not found/)
    await rpc(db, s, 'update_listing', { p_id: lid, p_patch: { quantity: 0 } })
    const mine = await rpc<{ status: string }[]>(db, s, 'my_listings', {})
    expect(mine[0].status).toBe('sold_out')
    await expect(rpc(db, s, 'save_buylist_entry', { p_card: card, p_finish: 'nonfoil', p_min_condition: 'EX', p_price_cents: 100, p_max_quantity: 4 })).rejects.toThrow(/professional/)
    await db.query(`update public.profiles set seller_level = 'professional' where id = $1`, [s])
    const eid = await rpc<string>(db, s, 'save_buylist_entry', { p_card: card, p_finish: 'nonfoil', p_min_condition: 'EX', p_price_cents: 100, p_max_quantity: 4 })
    expect((await rpc<unknown[]>(db, s, 'my_buylist_entries', {})).length).toBe(1)
    await rpc(db, s, 'delete_buylist_entry', { p_id: eid })
    expect((await rpc<unknown[]>(db, s, 'my_buylist_entries', {})).length).toBe(0)
  })
})

describe('quick wants', () => {
  it('adds cards to a default list, merges repeats and lets only the owner edit', async () => {
    const db = await createDb()
    const u = await createUser(db, 'want-user')
    const o = await createUser(db, 'want-other')
    const C = '31111111-1111-4111-8111-111111111111'
    const O = '41111111-1111-4111-8111-111111111111'
    const a = await rpc<{ list_id: string; item_id: string }>(db, u, 'add_want', { p_card_id: C, p_oracle_id: O, p_name: 'Bolt' })
    const b = await rpc<{ list_id: string; item_id: string }>(db, u, 'add_want', { p_card_id: C, p_oracle_id: O, p_name: 'Bolt', p_quantity: 2 })
    expect(b).toEqual(a)
    let keys = await rpc<{ units: number; items: number; oracles: string[]; cards: string[] }>(db, u, 'my_want_keys', {})
    expect(keys).toMatchObject({ units: 3, items: 1, oracles: [O], cards: [] })
    await rpc(db, u, 'update_want_item', { p_id: a.item_id, p_patch: { quantity: 4, min_condition: 'NM', exact: true } })
    keys = await rpc(db, u, 'my_want_keys', {})
    expect(keys).toMatchObject({ units: 4, cards: [C] })
    await expect(rpc(db, o, 'update_want_item', { p_id: a.item_id, p_patch: { quantity: 1 } })).rejects.toThrow(/not found/)
    await rpc(db, o, 'remove_want_item', { p_id: a.item_id })
    expect((await rpc<{ units: number }>(db, u, 'my_want_keys', {})).units).toBe(4)
    await rpc(db, u, 'remove_want_item', { p_id: a.item_id })
    expect((await rpc<{ units: number }>(db, u, 'my_want_keys', {})).units).toBe(0)
  })
})

describe('seller tools', () => {
  it('previews and applies competitor-aware repricing with a floor, only for own listings', async () => {
    const db = await createDb()
    const me = await createUser(db, 'rp-me')
    const rival = await createUser(db, 'rp-rival')
    const C = '51111111-1111-4111-8111-111111111111'
    const mk = (u: string, price: number, condition = 'NM') =>
      rpc<string>(db, u, 'create_listing', { p_card: card(C), p_listing: { price_cents: price, quantity: 1, condition } })
    const mine = await mk(me, 300)
    await mk(rival, 250)
    await mk(rival, 100, 'PL') // worse condition: not comparable
    const prev = await rpc<{ changed: number; rows: { new_cents: number; low_cents: number }[] }>(db, me, 'reprice_listings', { p_mode: 'undercut', p_undercut_cents: 5 })
    expect(prev.changed).toBe(1)
    expect(prev.rows[0]).toMatchObject({ new_cents: 245, low_cents: 250 })
    const price = async () => (await db.query<{ price_cents: number }>('select price_cents from public.listings where id = $1', [mine])).rows[0].price_cents
    expect(await price()).toBe(300) // preview changes nothing
    await rpc(db, me, 'reprice_listings', { p_mode: 'undercut', p_undercut_cents: 5, p_floor_cents: 260, p_apply: true })
    expect(await price()).toBe(260)
    const info = await rpc<{ id: string; free_shipping_from: number | null }[]>(db, me, 'seller_shipping_info', { p_ids: [rival] })
    expect(info).toEqual([{ id: rival, free_shipping_from: null }])
  })
})

describe('sealed products', () => {
  it('seeds demo shop stock once and summarises the sealed market', async () => {
    const db = await createDb()
    const shops = await Promise.all(['sealed-a', 'sealed-b', 'sealed-c', 'sealed-d', 'sealed-e'].map((u) => createUser(db, u)))
    await db.query(`update public.profiles set is_demo = true, seller_level = 'professional' where id = any($1)`, [shops])
    const products = Array.from({ length: 6 }, (_, i) => ({
      id: `61111111-1111-4111-8111-11111111111${i}`, name: `Test Set – Play Booster ${i}`, set_code: 'tst', set_name: 'Test Set', type_line: 'Play Booster', eur: 550,
    }))
    const n = (await db.query<{ n: number }>('select public._seed_sealed($1) as n', [JSON.stringify(products)])).rows[0].n
    expect(n).toBeGreaterThan(0)
    expect((await db.query<{ n: number }>('select public._seed_sealed($1) as n', [JSON.stringify(products)])).rows[0].n).toBe(0)
    const kinds = await db.query<{ kind: string }>(`select distinct kind::text from public.cards where id = any($1)`, [products.map((p) => p.id)])
    expect(kinds.rows.map((r) => r.kind)).toEqual(['sealed'])
    const m = await rpc<{ id: string; low_cents: number; offers: number }[]>(db, shops[0], 'sealed_market', {})
    expect(m.reduce((s, x) => s + x.offers, 0)).toBe(n)
    expect(m.every((x) => x.low_cents >= 490 && x.low_cents <= 700)).toBe(true)
  })
})
