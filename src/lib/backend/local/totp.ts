// RFC 6238 TOTP (SHA-1, 30 s, 6 digits) with WebCrypto. Used by local mode's 2FA.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function randomBase32(bytes = 20) {
  const b = crypto.getRandomValues(new Uint8Array(bytes))
  let bits = ''
  for (const x of b) bits += x.toString(2).padStart(8, '0')
  let out = ''
  for (let i = 0; i + 5 <= bits.length; i += 5) out += ALPHABET[parseInt(bits.slice(i, i + 5), 2)]
  return out
}

export function base32Decode(s: string) {
  const clean = s.replace(/=+$/, '').toUpperCase().replace(/\s/g, '')
  let bits = ''
  for (const c of clean) {
    const v = ALPHABET.indexOf(c)
    if (v < 0) throw new Error('invalid base32')
    bits += v.toString(2).padStart(5, '0')
  }
  const out = new Uint8Array(Math.floor(bits.length / 8))
  for (let i = 0; i < out.length; i++) out[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2)
  return out
}

export async function hotp(secret: string, counter: number) {
  const key = await crypto.subtle.importKey('raw', base32Decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const buf = new ArrayBuffer(8)
  const view = new DataView(buf)
  view.setUint32(0, Math.floor(counter / 2 ** 32))
  view.setUint32(4, counter >>> 0)
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, buf))
  const off = mac[mac.length - 1] & 0xf
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3]
  return String(bin % 1_000_000).padStart(6, '0')
}

export async function totp(secret: string, at = Date.now()) {
  return hotp(secret, Math.floor(at / 30000))
}

export async function totpVerify(secret: string, code: string, at = Date.now()) {
  const c = code.replace(/\s/g, '')
  for (const drift of [-1, 0, 1]) {
    if ((await hotp(secret, Math.floor(at / 30000) + drift)) === c) return true
  }
  return false
}
