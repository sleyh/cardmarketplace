// Cardloft public REST API (demo). Auth: `Authorization: Bearer cl_live_...` API key.
// Spec: https://sleyh.github.io/cardmarketplace/openapi.json
// The function verifies the key and rate limit in the database (api_authenticate), then reads with the
// service role, always filtered to the key owner's rows.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info, apikey',
  'Access-Control-Allow-Methods': 'GET, PATCH, OPTIONS',
}
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { ...cors, 'Content-Type': 'application/json', ...extra } })
const UUID = '([0-9a-f-]{36})'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const url = new URL(req.url)
  const path = url.pathname.replace(/^.*\/public-api/, '') || '/'
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  if (path === '/' || path === '/v1') return json({ name: 'Cardloft API (demo)', version: '1.0.0', docs: 'https://sleyh.github.io/cardmarketplace/developers', spec: 'https://sleyh.github.io/cardmarketplace/openapi.json' })

  const key = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!key.startsWith('cl_live_')) return json({ error: 'missing API key (Authorization: Bearer cl_live_...)' }, 401)
  const auth = await db.rpc('api_authenticate', { p_key: key })
  if (auth.error) return json({ error: 'auth failed' }, 500)
  const a = auth.data as { ok: boolean; status?: number; error?: string; user_id?: string; scopes?: string[] }
  if (!a.ok) return json({ error: a.error }, a.status ?? 401, a.status === 429 ? { 'Retry-After': '60' } : {})
  const uid = a.user_id!
  const canWrite = a.scopes?.includes('write')
  let m: RegExpMatchArray | null

  try {
    if (req.method === 'GET' && (m = path.match(new RegExp(`^/v1/cards/${UUID}/offers$`)))) {
      const { data, error } = await db.from('listings')
        .select('id, condition, language, finish, quantity, price_cents, signed, altered, first_edition, profiles!listings_seller_id_fkey(username, country, vacation, banned_at)')
        .eq('card_id', m[1]).eq('status', 'active').gt('quantity', 0).order('price_cents').limit(100)
      if (error) throw error
      return json({ data: (data ?? []).filter((l: any) => !l.profiles?.vacation && !l.profiles?.banned_at).map((l: any) => ({ id: l.id, condition: l.condition, language: l.language, finish: l.finish, quantity: l.quantity, price_cents: l.price_cents, signed: l.signed, altered: l.altered, first_edition: l.first_edition, seller: { username: l.profiles?.username, country: l.profiles?.country } })) })
    }
    if (req.method === 'GET' && (m = path.match(new RegExp(`^/v1/prices/${UUID}$`)))) {
      const { data, error } = await db.from('price_guide').select('*').eq('card_id', m[1]).maybeSingle()
      if (error) throw error
      return data ? json({ data }) : json({ error: 'no price data for this card' }, 404)
    }
    if (req.method === 'GET' && path === '/v1/me/listings') {
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 100), 500)
      const offset = Math.max(Number(url.searchParams.get('offset') ?? 0), 0)
      const { data, error } = await db.from('listings').select('id, card_id, condition, language, finish, quantity, price_cents, status, created_at, updated_at, cards(name, set_code, collector_number)')
        .eq('seller_id', uid).neq('status', 'removed').order('created_at', { ascending: false }).range(offset, offset + limit - 1)
      if (error) throw error
      return json({ data, limit, offset })
    }
    if (req.method === 'GET' && path === '/v1/me/orders') {
      const { data, error } = await db.from('orders').select('id, code, status, items_cents, shipping_cents, total_cents, item_count, tracked, created_at, updated_at, buyer_id, seller_id')
        .or(`buyer_id.eq.${uid},seller_id.eq.${uid}`).order('created_at', { ascending: false }).limit(200)
      if (error) throw error
      return json({ data: (data ?? []).map((o: any) => ({ ...o, role: o.seller_id === uid ? 'seller' : 'buyer', buyer_id: undefined, seller_id: undefined })) })
    }
    if (req.method === 'PATCH' && (m = path.match(new RegExp(`^/v1/me/listings/${UUID}$`)))) {
      if (!canWrite) return json({ error: 'this key has no write scope' }, 403)
      const body = await req.json().catch(() => ({}))
      const patch: Record<string, unknown> = {}
      if (Number.isInteger(body.price_cents) && body.price_cents >= 2 && body.price_cents <= 100_000_000) patch.price_cents = body.price_cents
      if (Number.isInteger(body.quantity) && body.quantity >= 0 && body.quantity <= 10_000) patch.quantity = body.quantity
      if (!Object.keys(patch).length) return json({ error: 'provide price_cents and/or quantity' }, 400)
      if (patch.quantity === 0) patch.status = 'sold_out'
      const { data, error } = await db.from('listings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', m[1]).eq('seller_id', uid).neq('status', 'removed').select('id, price_cents, quantity, status').maybeSingle()
      if (error) throw error
      return data ? json({ data }) : json({ error: 'listing not found' }, 404)
    }
    return json({ error: 'not found' }, 404)
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', path, message: (e as Error).message }))
    return json({ error: 'internal error' }, 500)
  }
})
