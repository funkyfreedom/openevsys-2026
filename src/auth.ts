/**
 * Passwords, random tokens and two-step sign-in (TOTP).
 *
 * Everything here uses the Web Crypto API built into the Workers runtime: no third-party
 * cryptography library to trust or keep updated. Sessions and the CSRF check that use these
 * helpers live in `src/index.tsx`.
 */

const enc = new TextEncoder();
// PBKDF2 makes each password guess deliberately slow. 100,000 rounds of SHA-256 is the
// most the Workers runtime allows; each stored hash records its own round count, so this
// can be raised later without breaking existing passwords.
const PBKDF2_ITER = 100_000; // the maximum Cloudflare Workers allows

// Base64 encode and decode raw bytes, for storing salts and hashes as text.
const b64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/**
 * A random, URL-safe token (session cookies, CSRF tokens, invitation passwords). 32 bytes from the
 * cryptographic random generator, so it cannot be guessed.
 */
export function randomToken(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return b64(a).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * SHA-256 of a string, base64-encoded. Session tokens are stored only as this hash, so a copy of
 * the database cannot be used to take over a session.
 */
export async function sha256(s: string): Promise<string> {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

/**
 * Derives a 256-bit key from a password with PBKDF2-SHA256. This is the slow step that makes
 * stolen hashes hard to crack.
 */
async function pbkdf2(password: string, salt: Uint8Array, iter: number): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
    key,
    256,
  );
}

/**
 * Hashes a new password for storage.
 *
 * The stored format is `pbkdf2$<rounds>$<salt>$<hash>`. A fresh random 16-byte salt per password
 * means two people with the same password get different hashes.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITER);
  return `pbkdf2$${PBKDF2_ITER}$${b64(salt)}$${b64(hash)}`;
}

/**
 * Checks a password against a stored hash.
 *
 * The final comparison looks at every byte even after a mismatch (a "constant-time" comparison),
 * so the time it takes reveals nothing about how much of the hash matched.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, iter, salt, hash] = stored.split('$');
  if (alg !== 'pbkdf2') return false;
  const got = new Uint8Array(await pbkdf2(password, unb64(salt), Number(iter)));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

/**
 * Returns why a new password is not acceptable, or null if it is. Length is what matters most; the
 * upper limit stops someone from sending a huge string to slow the server down.
 */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 12) return 'Use at least 12 characters.';
  if (pw.length > 200) return 'That password is too long.';
  return null;
}

// ---- TOTP (RFC 6238), compatible with any authenticator app ----
// ---- Two-step sign-in (TOTP, RFC 6238) ----
// The same standard as Google Authenticator, Aegis, 1Password and other authenticator
// apps: the app and the server share a secret, and both turn the current 30-second
// time window into a 6-digit code.
//
// Secrets are written in base32, the alphabet authenticator apps expect.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/**
 * A new random 160-bit secret, base32-encoded, for a user turning on two-step sign-in.
 */
export function newTotpSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
/**
 * Turns a base32 secret back into bytes. Spaces, padding and lower case are tolerated, since
 * people sometimes type the key by hand.
 */
function b32decode(s: string): Uint8Array {
  let bits = '';
  for (const ch of s.replace(/=+$/, '').toUpperCase()) {
    const v = B32.indexOf(ch);
    if (v < 0) continue;
    bits += v.toString(2).padStart(5, '0');
  }
  const out = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  return out;
}
/**
 * The 6-digit code for one 30-second time step (`counter`), following RFC 4226: HMAC-SHA1 of the
 * counter, then "dynamic truncation" to 31 bits, then the last 6 digits.
 */
async function totpAt(secret: string, counter: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    b32decode(secret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const msg = new ArrayBuffer(8);
  new DataView(msg).setUint32(4, counter);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const off = h[h.length - 1] & 0xf;
  const code = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(code % 1_000_000).padStart(6, '0');
}
/**
 * Checks a code typed by the user. The previous and next 30-second windows are accepted too, to
 * allow for a phone clock that is slightly off.
 */
export async function verifyTotp(secret: string, code: string, now = Date.now()): Promise<boolean> {
  const clean = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const step = Math.floor(now / 30_000);
  for (const d of [-1, 0, 1]) if ((await totpAt(secret, step + d)) === clean) return true;
  return false;
}
// Exported for the tests only, so they can produce a valid code.
export { totpAt as _totpAt };
