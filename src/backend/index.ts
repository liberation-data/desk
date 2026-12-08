/**
 * A hosted app's backend: the reference implementation of attestation v1 and the one-time login token,
 * as the README's "A hosted app's backend" sets them out. A backend calls these from its HTTP server, in
 * the README's order: `requestAllowed`, then `answerChallenge` before anything writes the response, and
 * `checkToken` where its page trades the host's token for a session cookie.
 *
 * Web Crypto only, so it runs in Node (19 and later), Deno, Bun and edge runtimes alike, with no
 * dependency. HMACs are asynchronous there, so the checks are too.
 */

/** The header the host sends on every request to the backend's origin. */
export const CHALLENGE_HEADER = 'X-Desk-Challenge'
/** The header the backend answers with, on every response to a request whose challenge it verified. */
export const ATTESTATION_HEADER = 'X-Desk-Attestation'

const CHALLENGE_LABEL = 'desk-challenge.v1.'
const ANSWER_LABEL = 'desk-attest.v1.'
const TOKEN_PREFIX = 'v1.'
const NONCE = /^[A-Za-z0-9_-]{22}$/
const MAC = /^[A-Za-z0-9_-]{43}$/
const BASE64URL = /^[A-Za-z0-9_-]+$/
const SECRET = /^[A-Za-z0-9_-]{43}$/

/** How long a login token is good for. */
export const TOKEN_LIFETIME_MS = 60_000
/** A longer string is not a token, and is refused before any work is spent on it. */
export const MAX_TOKEN_LENGTH = 1024

const encodeBase64url = (bytes: Uint8Array): string => {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const decodeBase64url = (text: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

const keys = new Map<string, Promise<CryptoKey>>()

/** The secret as an HMAC key, imported once per secret. */
function keyFor(secret: string): Promise<CryptoKey> {
  if (!SECRET.test(secret)) throw new TypeError('a Desk secret is 32 bytes as unpadded base64url (43 characters)')
  let key = keys.get(secret)
  if (!key) {
    // One secret per launch, so this holds one or two; a backend that somehow cycles secrets keeps the latest.
    if (keys.size > 8) keys.clear()
    key = crypto.subtle.importKey('raw', decodeBase64url(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    keys.set(secret, key)
  }
  return key
}

async function mac(secret: string, text: string): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', await keyFor(secret), new TextEncoder().encode(text))
  return encodeBase64url(new Uint8Array(signature))
}

/** Equal text, compared in time that depends only on the length. MACs are compared as text, never decoded. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * The attestation to send for [challenge], the value of the request's `X-Desk-Challenge` header, or
 * undefined when there is none to send: no header, two of them (a list, or Node's `a, b` join), or one
 * the host did not make with [secret]. Call it only once the request has passed `requestAllowed`, and set
 * the answer before anything writes the response. Rejects with a TypeError when [secret] is not 32 bytes of
 * unpadded base64url and the challenge is well formed.
 */
export async function answerChallenge(
  secret: string,
  challenge: string | readonly string[] | null | undefined,
): Promise<string | undefined> {
  const values = typeof challenge === 'string' ? [challenge] : (challenge ?? [])
  if (values.length !== 1 || typeof values[0] !== 'string') return undefined
  const [nonce, given, ...rest] = values[0].split('.')
  if (rest.length || nonce === undefined || given === undefined || !NONCE.test(nonce) || !MAC.test(given)) return undefined
  if (!same(await mac(secret, CHALLENGE_LABEL + nonce), given)) return undefined
  return mac(secret, ANSWER_LABEL + nonce)
}

/** What `requestAllowed` reads from a request. Values as the server gives them; absent is undefined, and no method is not a safe one. */
export interface RequestHeaders {
  readonly method: string | undefined
  readonly host: string | undefined
  readonly origin: string | undefined
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Whether a request may be served, by the README's first two checks: its Host is one of the backend's own
 * authorities, and its Origin, when it has one, is the backend's own unless the method is safe. [origin]
 * is the backend's registered origin (`http://127.0.0.1:<port>`); `localhost` adds `localhost:<port>`, for
 * a backend that serves that name too. A refused request gets no attestation.
 */
export function requestAllowed(request: RequestHeaders, origin: string, { localhost = false } = {}): boolean {
  const own = new URL(origin)
  const origins = [own.origin, ...(localhost ? [`${own.protocol}//localhost:${own.port}`] : [])]
  const authorities = origins.map(o => new URL(o).host)
  if (request.host === undefined || !authorities.includes(request.host.toLowerCase())) return false
  return request.origin === undefined || origins.includes(request.origin) || SAFE_METHODS.has(request.method?.toUpperCase() ?? '')
}

/** Why a token was refused, or null when it is good. For the backend's log, never for the page. */
export type TokenRefusal = 'malformed' | 'bad mac' | 'wrong workspace' | 'wrong origin' | 'expired' | 'too far ahead' | 'replayed' | null

/** Remembers spent nonces until their tokens expire. Only tokens with a good MAC reach it, so nobody can fill it. */
export class SpentNonces {
  private readonly until = new Map<string, number>()

  /** True when [nonce] was new, and is now spent until [expiry]. */
  spend(nonce: string, expiry: number, now: number): boolean {
    for (const [spent, end] of this.until) if (end <= now) this.until.delete(spent)
    if (this.until.has(nonce)) return false
    this.until.set(nonce, expiry)
    return true
  }

  get size(): number {
    return this.until.size
  }
}

/** What `checkToken` checks a token against: the backend's launch and the request that carried the token. */
export interface TokenCheck {
  readonly secret: string
  /** The workspace id and origin the host started this backend for. */
  readonly workspace: string
  readonly origin: string
  /** The request's Origin header, which must be the registered origin too. */
  readonly requestOrigin: string | undefined
  /** Nonces already spent: one `SpentNonces` for the backend's life. */
  readonly seen: SpentNonces
  readonly now?: number
}

interface TokenClaims {
  readonly w: unknown
  readonly o: unknown
  readonly e: unknown
  readonly n: unknown
}

/**
 * Checks a login token as the README sets out: the MAC over the exact payload before any JSON is read,
 * then the workspace, the origin, the expiry, and the nonce, spent only when everything else holds. On
 * null, the backend sets its session cookie (`sessionCookie`). Rejects with a TypeError when the secret is
 * not 32 bytes of unpadded base64url and the token is well formed.
 */
export async function checkToken(token: string, check: TokenCheck): Promise<TokenRefusal> {
  const now = check.now ?? Date.now()
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH || !token.startsWith(TOKEN_PREFIX)) return 'malformed'
  const parts = token.slice(TOKEN_PREFIX.length).split('.')
  if (parts.length !== 2) return 'malformed'
  const [payload, given] = parts as [string, string]
  if (!BASE64URL.test(payload) || !MAC.test(given)) return 'malformed'
  if (!same(await mac(check.secret, TOKEN_PREFIX + payload), given)) return 'bad mac'
  let claims: TokenClaims
  try {
    claims = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decodeBase64url(payload)))
  } catch {
    return 'malformed'
  }
  if (typeof claims !== 'object' || claims === null) return 'malformed'
  const { w, o, e, n } = claims
  if (typeof w !== 'string' || typeof o !== 'string' || typeof e !== 'number' || typeof n !== 'string') return 'malformed'
  if (w !== check.workspace) return 'wrong workspace'
  // Read as requestAllowed reads it, so `http://127.0.0.1:5190/` is the same origin as without the slash.
  const origin = new URL(check.origin).origin
  if (o !== origin || check.requestOrigin !== origin) return 'wrong origin'
  if (e <= now) return 'expired'
  if (e - now > TOKEN_LIFETIME_MS) return 'too far ahead'
  return check.seen.spend(n, e, now) ? null : 'replayed'
}

/**
 * The `Set-Cookie` value for a session the backend made after a good token: host-only, the whole origin,
 * out of the page's reach, never sent from another site, and gone when the host's view closes. [value] is
 * the backend's own session id (random, never the token). Throws a TypeError unless [name] is a name every
 * host accepts in the marker's `sessionCookie` (1 to 64 letters, digits, `_` or `-`; README "Launching a hosted
 * app") and [value] is base64url or hex.
 */
export function sessionCookie(name: string, value: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(name) || !/^[A-Za-z0-9_.~-]+$/.test(value)) {
    throw new TypeError('a session cookie needs a name of 1 to 64 letters, digits, _ or -, and a base64url or hex value')
  }
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Strict`
}
