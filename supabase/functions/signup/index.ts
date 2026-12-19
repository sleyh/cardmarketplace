// Creates an account with the email pre-confirmed (no SMTP in the demo; see DECISIONS.md D-007).
// Runs with the service role inside Supabase; the key never reaches the browser.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const COUNTRIES = new Set(['DE', 'AT', 'CH', 'NL', 'FR', 'BE', 'LU', 'IT', 'ES', 'PT', 'DK', 'SE', 'FI', 'NO', 'PL', 'CZ', 'IE', 'GB', 'US', 'CA'])

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  let b: Record<string, unknown>
  try {
    b = await req.json()
  } catch {
    return json({ error: 'invalid JSON' }, 400)
  }
  const email = String(b.email ?? '').trim().toLowerCase()
  const password = String(b.password ?? '')
  const username = String(b.username ?? '').trim().toLowerCase()
  const country = String(b.country ?? 'DE').toUpperCase()
  const currency = ['EUR', 'CHF', 'USD'].includes(String(b.currency)) ? String(b.currency) : 'EUR'
  const language = b.language === 'de' ? 'de' : 'en'

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: 'Please enter a valid email address.' }, 400)
  if (email.endsWith('@demo.cardloft.test')) return json({ error: 'This email domain is reserved for demo accounts.' }, 400)
  if (password.length < 8 || password.length > 72) return json({ error: 'Password must be 8–72 characters.' }, 400)
  if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(username) || username.startsWith('demo-')) return json({ error: 'Username: 3–32 letters, digits, - or _ (not starting with "demo-").' }, 400)
  if (!COUNTRIES.has(country)) return json({ error: 'Unsupported country.' }, 400)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  // global throttle + username check, enforced in the database
  const guard = await admin.rpc('_signup_guard', { p_username: username })
  if (guard.error) return json({ error: guard.error.message }, 429)

  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { username, country, currency, language, is_demo: false },
  })
  if (error) {
    const msg = /already/i.test(error.message) ? 'An account with this email already exists.' : error.message
    return json({ error: msg }, 400)
  }
  return json({ ok: true })
})
