import { describe, expect, it } from 'vitest'
import { createHmac, randomBytes } from 'node:crypto'
import {
  answerChallenge,
  checkToken,
  MAX_TOKEN_LENGTH,
  requestAllowed,
  sessionCookie,
  SpentNonces,
  TOKEN_LIFETIME_MS,
} from '../../src/backend/index.js'

// The README's test vector.
const SECRET = 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc'
const NONCE = 'AAECAwQFBgcICQoLDA0ODw'
const CHALLENGE = 'AAECAwQFBgcICQoLDA0ODw.zQw3csr8rrxwtjPoKo_8-sc6u8YnQhMmfNBtE2saLyQ'
const ANSWER = 'i9qQf_yXB0RtVttuXfjE1AiDBdYA39vQ2ZnLazHi2pM'
const ORIGIN = 'http://127.0.0.1:5190'

/** A HMAC from Node's own crypto, to check Web Crypto's against a second implementation. */
const nodeMac = (secret: string, text: string) =>
  createHmac('sha256', Buffer.from(secret, 'base64url')).update(text).digest('base64url')

describe('the test vector', () => {
  it('is what a second HMAC implementation makes', () => {
    expect(Buffer.from(SECRET, 'base64url')).toEqual(Buffer.alloc(32, 7))
    expect(Buffer.from(NONCE, 'base64url')).toEqual(Buffer.from([...Array(16).keys()]))
    expect(`${NONCE}.${nodeMac(SECRET, `desk-challenge.v1.${NONCE}`)}`).toBe(CHALLENGE)
    expect(nodeMac(SECRET, `desk-attest.v1.${NONCE}`)).toBe(ANSWER)
  })
})

describe('answerChallenge: the five cases', () => {
  it('answers the vector challenge with exactly the vector answer', async () => {
    expect(await answerChallenge(SECRET, CHALLENGE)).toBe(ANSWER)
  })

  it('gives no answer when the challenge mac is wrong', async () => {
    const wrong = CHALLENGE.slice(0, -1) + (CHALLENGE.endsWith('Q') ? 'R' : 'Q')
    expect(await answerChallenge(SECRET, wrong)).toBeUndefined()
    // Right for another secret is wrong for this one.
    const other = randomBytes(32).toString('base64url')
    expect(await answerChallenge(SECRET, `${NONCE}.${nodeMac(other, `desk-challenge.v1.${NONCE}`)}`)).toBeUndefined()
  })

  it('gives no answer when the answer is offered as a challenge', async () => {
    expect(await answerChallenge(SECRET, `${NONCE}.${ANSWER}`)).toBeUndefined()
  })

  it('gives no answer when two challenge headers are sent', async () => {
    expect(await answerChallenge(SECRET, [CHALLENGE, CHALLENGE])).toBeUndefined()
    // Node's http joins repeated headers with ", ".
    expect(await answerChallenge(SECRET, `${CHALLENGE}, ${CHALLENGE}`)).toBeUndefined()
  })

  it('gives no answer when the Host or Origin check fails', () => {
    expect(requestAllowed({ method: 'GET', host: 'evil.example:5190', origin: undefined }, ORIGIN)).toBe(false)
    expect(requestAllowed({ method: 'POST', host: '127.0.0.1:5190', origin: 'http://evil.example' }, ORIGIN)).toBe(false)
  })
})

describe('answerChallenge, otherwise', () => {
  it('answers a fresh challenge with the matching MAC', async () => {
    const nonce = randomBytes(16).toString('base64url')
    const challenge = `${nonce}.${nodeMac(SECRET, `desk-challenge.v1.${nonce}`)}`
    expect(await answerChallenge(SECRET, challenge)).toBe(nodeMac(SECRET, `desk-attest.v1.${nonce}`))
    expect(await answerChallenge(SECRET, [challenge])).toBe(nodeMac(SECRET, `desk-attest.v1.${nonce}`))
  })

  it('gives no answer to no header, or a malformed one', async () => {
    for (const challenge of [undefined, null, [], '', NONCE, `${CHALLENGE}.x`, `${NONCE}x.${CHALLENGE.split('.')[1]}`, `${NONCE}.${ANSWER}=`]) {
      expect(await answerChallenge(SECRET, challenge)).toBeUndefined()
    }
  })

  it('refuses a secret that is not 32 bytes of base64url', async () => {
    await expect(answerChallenge('short', CHALLENGE)).rejects.toThrow(TypeError)
  })
})

describe('requestAllowed', () => {
  const allowed = (method: string, host: string | undefined, origin?: string, localhost = false) =>
    requestAllowed({ method, host, origin }, ORIGIN, { localhost })

  it('takes only the backend’s own Host', () => {
    expect(allowed('GET', '127.0.0.1:5190')).toBe(true)
    expect(allowed('GET', undefined)).toBe(false)
    expect(allowed('GET', '127.0.0.1:5191')).toBe(false)
    expect(allowed('GET', 'localhost:5190')).toBe(false)
    expect(allowed('GET', 'localhost:5190', undefined, true)).toBe(true)
    expect(allowed('GET', 'LOCALHOST:5190', undefined, true)).toBe(true)
  })

  it('refuses another Origin except on a safe method', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) expect(allowed(method, '127.0.0.1:5190', 'http://evil.example')).toBe(true)
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      expect(allowed(method, '127.0.0.1:5190', 'http://evil.example')).toBe(false)
      expect(allowed(method, '127.0.0.1:5190', ORIGIN)).toBe(true)
      expect(allowed(method, '127.0.0.1:5190')).toBe(true)
    }
    expect(allowed('POST', 'localhost:5190', 'http://localhost:5190', true)).toBe(true)
    expect(allowed('POST', '127.0.0.1:5190', 'http://localhost:5190')).toBe(false)
  })
})

describe('checkToken', () => {
  const NOW = 1_800_000_000_000
  const mint = (claims: object, secret = SECRET) => {
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
    return `v1.${payload}.${nodeMac(secret, `v1.${payload}`)}`
  }
  const claims = (more: object = {}) => ({ w: 'studio', o: ORIGIN, e: NOW + TOKEN_LIFETIME_MS, n: randomBytes(16).toString('base64url'), ...more })
  const check = (token: string, more: object = {}) =>
    checkToken(token, { secret: SECRET, workspace: 'studio', origin: ORIGIN, requestOrigin: ORIGIN, seen: new SpentNonces(), now: NOW, ...more })

  it('accepts a good token once', async () => {
    const seen = new SpentNonces()
    const token = mint(claims())
    expect(await check(token, { seen })).toBeNull()
    expect(await check(token, { seen })).toBe('replayed')
  })

  it('says why it refuses one', async () => {
    expect(await check(mint(claims(), randomBytes(32).toString('base64url')))).toBe('bad mac')
    expect(await check(mint(claims({ w: 'other' })))).toBe('wrong workspace')
    expect(await check(mint(claims({ o: 'http://127.0.0.1:1' })))).toBe('wrong origin')
    expect(await check(mint(claims()), { requestOrigin: undefined })).toBe('wrong origin')
    expect(await check(mint(claims({ e: NOW })))).toBe('expired')
    expect(await check(mint(claims({ e: NOW + TOKEN_LIFETIME_MS + 1 })))).toBe('too far ahead')
    expect(await check(mint(claims({ e: String(NOW + 1000) })))).toBe('malformed')
    expect(await check(mint([1, 2]))).toBe('malformed')
  })

  it('refuses a malformed token before any JSON is read', async () => {
    const good = mint(claims())
    expect(await check(good.slice(3))).toBe('malformed')
    expect(await check(`${good}.x`)).toBe('malformed')
    expect(await check(`v1.${'a'.repeat(MAX_TOKEN_LENGTH)}.b`)).toBe('malformed')
    expect(await check('v1.e30=.abc')).toBe('malformed')
    // Not JSON, with a good MAC: still malformed, and nothing spent.
    const payload = Buffer.from('not json').toString('base64url')
    expect(await check(`v1.${payload}.${nodeMac(SECRET, `v1.${payload}`)}`)).toBe('malformed')
  })

  it('takes a MAC as text: another spelling of the same bytes is refused', async () => {
    const token = mint(claims())
    const mac = token.split('.')[2]!
    // The last character of a 43-character base64url carries two spare bits: flipping them decodes alike.
    const last = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const respelt = mac.slice(0, -1) + last[last.indexOf(mac.at(-1)!) ^ 1]
    expect(await check(token.replace(mac, respelt))).toBe('bad mac')
  })

  it('forgets nonces once their tokens have expired', () => {
    const seen = new SpentNonces()
    expect(seen.spend('a', NOW + 10, NOW)).toBe(true)
    expect(seen.spend('a', NOW + 10, NOW + 5)).toBe(false)
    expect(seen.spend('b', NOW + 30, NOW + 20)).toBe(true)
    expect(seen.size).toBe(1)
  })
})

describe('sessionCookie', () => {
  it('is host-only, whole-origin, HttpOnly, SameSite=Strict, and lasts the session', () => {
    expect(sessionCookie('studio-session', 'abc_123')).toBe('studio-session=abc_123; Path=/; HttpOnly; SameSite=Strict')
  })

  it('refuses a name or value that would break the header', () => {
    expect(() => sessionCookie('a;b', 'x')).toThrow(TypeError)
    expect(() => sessionCookie('s', 'x; Domain=evil')).toThrow(TypeError)
  })
})
