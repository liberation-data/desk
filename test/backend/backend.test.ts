import { afterEach, describe, expect, it, vi } from 'vitest'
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

/** Spies on Web Crypto's HMAC, to show a refusal spent no MAC work. */
const signs = () => vi.spyOn(crypto.subtle, 'sign')
afterEach(() => vi.restoreAllMocks())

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

  it('refuses a malformed challenge before any MAC work, and never throws on one', async () => {
    const mac = CHALLENGE.split('.')[1]!
    const sign = signs()
    for (const challenge of [
      `${CHALLENGE},${CHALLENGE}`, `${CHALLENGE}, x`, `${NONCE},.${mac}`, `${NONCE}.${mac},`, ` ${CHALLENGE}`,
      `${NONCE}=.${mac}`, `${NONCE.slice(1)}.${mac}`, `${NONCE}.${mac.slice(1)}`, `${NONCE}.${mac}A`, `${NONCE}+.${mac}`,
      `.${mac}`, `${NONCE}.`, '.', '..', 'x'.repeat(100_000), [CHALLENGE, ''], [''],
      [undefined as unknown as string], [null as unknown as string], 7 as unknown as string, {} as unknown as string,
    ]) {
      expect(await answerChallenge(SECRET, challenge)).toBeUndefined()
    }
    expect(sign).not.toHaveBeenCalled()
  })

  it('never takes a token MAC or an answer as a challenge', async () => {
    // A 22-character token payload, MACed as the token is: same key, other label.
    const payload = 'eyJ3Ijoic3R1ZGlvIn0AAA'
    expect(await answerChallenge(SECRET, `${payload}.${nodeMac(SECRET, `v1.${payload}`)}`)).toBeUndefined()
    expect(await answerChallenge(SECRET, `${NONCE}.${nodeMac(SECRET, `desk-attest.v1.${NONCE}`)}`)).toBeUndefined()
  })

  it('refuses a secret that is not 32 bytes of base64url', async () => {
    await expect(answerChallenge('short', CHALLENGE)).rejects.toThrow(TypeError)
    for (const secret of [`${SECRET}=`, SECRET.slice(1), `${SECRET}A`, `+${SECRET.slice(1)}`, `/${SECRET.slice(1)}`, ` ${SECRET.slice(1)}`, `${SECRET}\n`]) {
      await expect(answerChallenge(secret, CHALLENGE)).rejects.toThrow(TypeError)
    }
  })
  it('keeps answering as secrets come and go past its key cache', async () => {
    for (let i = 0; i < 12; i++) {
      const secret = randomBytes(32).toString('base64url')
      const nonce = randomBytes(16).toString('base64url')
      expect(await answerChallenge(secret, `${nonce}.${nodeMac(secret, `desk-challenge.v1.${nonce}`)}`)).toBe(nodeMac(secret, `desk-attest.v1.${nonce}`))
    }
    expect(await answerChallenge(SECRET, CHALLENGE)).toBe(ANSWER)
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

  it('takes only the exact own authorities', () => {
    for (const host of [
      '127.0.0.1.:5190', 'localhost.:5190', '127.0.0.1', 'localhost', '127.0.0.1:80', '127.0.0.1:05190', '[::1]:5190', '[::1]',
      'user@127.0.0.1:5190', '127.0.0.1:5190@evil.example', 'evil.example@127.0.0.1:5190', '127.0.0.1:5190, evil.example',
      ' 127.0.0.1:5190', '127.0.0.1:5190/', '127.1:5190', '2130706433:5190', '', 'evil.example',
    ]) {
      expect(allowed('GET', host, undefined, true)).toBe(false)
    }
  })

  it('refuses an opaque origin on an unsafe method', () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      expect(allowed(method, '127.0.0.1:5190', 'null')).toBe(false)
      expect(allowed(method, '127.0.0.1:5190', '')).toBe(false)
      expect(allowed(method, '127.0.0.1:5190', `${ORIGIN}/`)).toBe(false)
      expect(allowed(method, '127.0.0.1:5190', `${ORIGIN}, ${ORIGIN}`)).toBe(false)
    }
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

  it('takes Node’s request as it comes: a method it leaves undefined is not a safe one', () => {
    // Node's IncomingMessage types method as string | undefined, as the README's example passes it.
    const node = (origin?: string) => requestAllowed({ method: undefined, host: '127.0.0.1:5190', origin }, ORIGIN)
    expect(node('http://evil.example')).toBe(false)
    expect(node(ORIGIN)).toBe(true)
    expect(node()).toBe(true)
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

  it('reads the backend’s origin as requestAllowed does: a trailing slash is the same origin', async () => {
    expect(await check(mint(claims()), { origin: `${ORIGIN}/` })).toBeNull()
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

  it('refuses a token with a good MAC whose payload is not the claims, and spends nothing', async () => {
    const seen = new SpentNonces()
    const signed = (payload: string) => `v1.${payload}.${nodeMac(SECRET, `v1.${payload}`)}`
    const n = randomBytes(16).toString('base64url')
    for (const payload of [
      // Not UTF-8: a lone continuation byte, then valid JSON around it.
      Buffer.from([0x22, 0x80, 0x22]).toString('base64url'),
      ...['null', '"x"', '7', 'true', '{}'].map(json => Buffer.from(json).toString('base64url')),
    ]) {
      expect(await check(signed(payload), { seen })).toBe('malformed')
    }
    for (const wrong of [{ w: 7 }, { o: null }, { n: 7 }, { e: null }]) {
      expect(await check(mint(claims({ n, ...wrong })), { seen })).toBe('malformed')
    }
    expect(seen.size).toBe(0)
  })

  it('refuses an opaque or doubled request Origin', async () => {
    expect(await check(mint(claims()), { requestOrigin: 'null' })).toBe('wrong origin')
    expect(await check(mint(claims({ o: 'null' })), { requestOrigin: 'null' })).toBe('wrong origin')
    expect(await check(mint(claims()), { requestOrigin: `${ORIGIN}, ${ORIGIN}` })).toBe('wrong origin')
  })

  it('refuses a malformed token before any MAC work, and never throws on one', async () => {
    const good = mint(claims())
    const [, payload, mac] = good.split('.') as [string, string, string]
    const sign = signs()
    for (const token of [
      '', 'v1.', 'v1..', `v2.${payload}.${mac}`, `V1.${payload}.${mac}`, `v1.${payload}`, `v1.${payload}.`, `v1..${mac}`,
      `v1.${payload}.${mac}=`, `v1.${payload}=.${mac}`, `v1.${payload}.${mac.slice(1)}`, `v1.${payload}.${mac}A`,
      `v1.${payload}.${mac},${good}`, `${good}, ${good}`, `v1.${payload}+.${mac}`, ` ${good}`,
      `v1.${'a'.repeat(MAX_TOKEN_LENGTH)}.${mac}`,
      undefined as unknown as string, null as unknown as string, 7 as unknown as string, {} as unknown as string, [good] as unknown as string,
    ]) {
      expect(await check(token)).toBe('malformed')
    }
    expect(sign).not.toHaveBeenCalled()
  })

  it('takes a token up to MAX_TOKEN_LENGTH, and refuses a longer one unread', async () => {
    // The longest token whose payload is whole base64url: 1023 characters, a 976-character payload.
    const fill = (length: number) => {
      const base = mint(claims({ p: '' })).length
      return mint(claims({ p: 'x'.repeat(((length - base) * 3) / 4) }))
    }
    const longest = fill(MAX_TOKEN_LENGTH - 1)
    expect(longest.length).toBe(MAX_TOKEN_LENGTH - 1)
    expect(await check(longest)).toBeNull()
    // At exactly the limit, the length check lets it through to the MAC.
    const payload = 'a'.repeat(MAX_TOKEN_LENGTH - 47)
    const atLimit = `v1.${payload}.${nodeMac(SECRET, `v1.${payload}`)}`
    expect(atLimit.length).toBe(MAX_TOKEN_LENGTH)
    const sign = signs()
    expect(await check(atLimit)).toBe('malformed')
    expect(sign).toHaveBeenCalledTimes(1)
    sign.mockClear()
    expect(await check(`v1.${payload}a.${nodeMac(SECRET, `v1.${payload}a`)}`)).toBe('malformed')
    expect(sign).not.toHaveBeenCalled()
  })

  it('refuses a secret that is not 32 bytes of base64url', async () => {
    await expect(check(mint(claims()), { secret: 'short' })).rejects.toThrow(TypeError)
  })

  it('never takes a challenge MAC or an answer as a token MAC', async () => {
    expect(await check(`v1.${NONCE}.${nodeMac(SECRET, `desk-challenge.v1.${NONCE}`)}`)).toBe('bad mac')
    expect(await check(`v1.${NONCE}.${ANSWER}`)).toBe('bad mac')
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

  it('remembers a nonce for exactly as long as its token is good', async () => {
    const seen = new SpentNonces()
    const token = mint(claims({ e: NOW + 10 }))
    expect(await check(token, { seen })).toBeNull()
    expect(await check(token, { seen, now: NOW + 9 })).toBe('replayed')
    expect(await check(token, { seen, now: NOW + 10 })).toBe('expired')
    expect(seen.spend('x', NOW + 10, NOW + 9)).toBe(true)
    expect(seen.spend('x', NOW + 10, NOW + 9)).toBe(false)
  })

  it('spends nothing for a token that fails any check', async () => {
    const seen = new SpentNonces()
    const n = randomBytes(16).toString('base64url')
    await check(mint(claims({ n }), randomBytes(32).toString('base64url')), { seen })
    await check(mint(claims({ n, w: 'other' })), { seen })
    await check(mint(claims({ n, o: 'null' })), { seen })
    await check(mint(claims({ n })), { seen, requestOrigin: 'null' })
    await check(mint(claims({ n, e: NOW })), { seen })
    await check(mint(claims({ n, e: NOW + TOKEN_LIFETIME_MS + 1 })), { seen })
    for (let i = 0; i < 100; i++) await check(`v1.${randomBytes(30).toString('base64url')}.${randomBytes(32).toString('base64url')}`, { seen })
    expect(seen.size).toBe(0)
    expect(await check(mint(claims({ n })), { seen })).toBeNull()
  })
})

describe('sessionCookie', () => {
  it('is host-only, whole-origin, HttpOnly, SameSite=Strict, and lasts the session', () => {
    expect(sessionCookie('studio-session', 'abc_123')).toBe('studio-session=abc_123; Path=/; HttpOnly; SameSite=Strict')
  })

  it('refuses a name or value that would break the header', () => {
    expect(() => sessionCookie('a;b', 'x')).toThrow(TypeError)
    expect(() => sessionCookie('s', 'x; Domain=evil')).toThrow(TypeError)
    for (const [name, value] of [
      ['', 'x'], ['s', ''], ['s=t', 'x'], ['s t', 'x'], ['s\n', 'x'], ['s', 'x\r\nSet-Cookie: a=b'], ['s', 'x\n'], ['s', 'x=y'],
      ['s', 'x,y'], ['s', '"x"'], ['s', 'x y'], ['s', 'x\u00e9'], ['s\u00e9', 'x'], ['s', 'x;HttpOnly'],
    ]) {
      expect(() => sessionCookie(name!, value!)).toThrow(TypeError)
    }
  })

  it('takes only a name every host accepts in the marker: 1 to 64 letters, digits, _ or -', () => {
    expect(sessionCookie('fornax_studio_session', 'x')).toBe('fornax_studio_session=x; Path=/; HttpOnly; SameSite=Strict')
    expect(sessionCookie('A-z_0', 'x')).toBe('A-z_0=x; Path=/; HttpOnly; SameSite=Strict')
    expect(sessionCookie('s'.repeat(64), 'x')).toContain('s'.repeat(64) + '=x;')
    // Cookie token characters a header would carry, but no host registers.
    for (const name of ['studio.session', 'a!b', 'a#b', 'a$b', 'a%b', 'a&b', "a'b", 'a*b', 'a+b', 'a^b', 'a`b', 'a|b', 'a~b', 's'.repeat(65)]) {
      expect(() => sessionCookie(name, 'x')).toThrow(TypeError)
    }
  })
})
