// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appliedTheme, applyTheme, ASSET_WAIT_MS, assetName, connectHost, DESK_PROTOCOL, hostAsset, isAppToHost, isAssetName, isHostToApp, serveAssets } from '../../src/core/index.js'
import type { DeskTheme, HostAsset, HostClient, HostToApp } from '../../src/core/index.js'
import { ASSET_RATE, checkTheme, createBroadcastRouter, createMemoryHost } from '../../src/host/index.js'
import type { HostAssets } from '../../src/host/index.js'

const bytes = (...values: number[]) => new Uint8Array(values).buffer
const STORE: Record<string, HostAsset> = {
  'wallpapers/dunes.jpg': { type: 'image/jpeg', bytes: bytes(1, 2, 3) },
  'fonts/inter.woff2': { type: 'font/woff2', bytes: bytes(4, 5) },
  'notes/readme.txt': { type: 'text/plain', bytes: bytes(6) },
}
const store = (overrides: Partial<HostAssets> = {}): HostAssets => ({ list: () => Object.keys(STORE), read: name => STORE[name] ?? null, ...overrides })

const ORIGIN = 'http://127.0.0.1:4000'
const settle = () => new Promise(resolve => setTimeout(resolve, 0))
const clients: HostClient[] = []
const connect = (host: ReturnType<typeof createMemoryHost>, id: string, primary = false) => {
  const client = connectHost(host.connect({ id, origin: `${ORIGIN}${id.length}`, ...(primary ? { primary: true, publishes: ['theme'] } : {}) }))
  clients.push(client)
  return client
}

afterEach(() => {
  for (const client of clients.splice(0)) client.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('asset names', () => {
  it('takes words, dots and hyphens in up to four parts, never a way out', () => {
    for (const name of ['dunes.jpg', 'wallpapers/dunes.jpg', 'a/b/c/d.e-f']) expect(isAssetName(name)).toBe(true)
    for (const name of ['', '../x', 'a/../b', '/abs', 'a//b', 'a/b/c/d/e', 'x y', 'a\\b', 'x'.repeat(121), 7]) expect(isAssetName(name)).toBe(false)
    expect(assetName('asset:wallpapers/dunes.jpg')).toBe('wallpapers/dunes.jpg')
    expect(assetName('asset:../x')).toBeNull()
    expect(assetName('/dunes.jpg')).toBeNull()
  })
})

describe('asking the host for an asset', () => {
  it('hands over a listed font or image, as bytes', async () => {
    const host = createMemoryHost({ assets: store() })
    const app = connect(host, 'app')
    const asset = await app.asset('wallpapers/dunes.jpg')
    expect(asset?.type).toBe('image/jpeg')
    expect([...new Uint8Array(asset!.bytes)]).toEqual([1, 2, 3])
  })

  it('hands over none for a name not listed, a type that is neither font nor image, or one too large', async () => {
    const read = vi.fn((name: string) => STORE[name] ?? { type: name.endsWith('.svg') ? 'image/svg+xml' : 'image/png', bytes: bytes(9) })
    const host = createMemoryHost({ assets: store({ list: () => [...Object.keys(STORE), 'icons/logo.svg'], read }), maxAsset: 2 })
    const app = connect(host, 'app')
    expect(await app.asset('secret.png')).toBeNull()
    // Not listed, so never read: the host is asked only for what it says it has.
    expect(read).not.toHaveBeenCalledWith('secret.png')
    expect(await app.asset('notes/readme.txt')).toBeNull()
    // Nor SVG, though an image: it is no picture a wallpaper may be.
    expect(await app.asset('icons/logo.svg')).toBeNull()
    expect(await app.asset('wallpapers/dunes.jpg')).toBeNull()
    expect(await app.asset('fonts/inter.woff2')).not.toBeNull()
    expect(host.log.filter(entry => (entry.message as { kind: string }).kind === 'asset').map(entry => entry.refusal)).toEqual(['not granted', null, null, null, null])
  })

  it('takes a request or an answer only in its own shape', () => {
    expect(isAppToHost({ desk: DESK_PROTOCOL, kind: 'asset', id: 1, name: 'fonts/inter.woff2' })).toBe(true)
    for (const id of ['1', 1.5, Number.NaN, null]) expect(isAppToHost({ desk: DESK_PROTOCOL, kind: 'asset', id, name: 'fonts/inter.woff2' })).toBe(false)
    expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'asset', id: 1, asset: null })).toBe(true)
    expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'asset', id: 1, asset: STORE['fonts/inter.woff2'] })).toBe(true)
    // Bytes as a view, a string or a list, or a type that isn't one: not an asset.
    for (const asset of [{ type: 'font/woff2', bytes: new Uint8Array(2) }, { type: 'font/woff2', bytes: 'AAEC' }, { type: 'font/woff2', bytes: [1] }, { type: 'font woff2', bytes: bytes(1) }, { bytes: bytes(1) }])
      expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'asset', id: 1, asset })).toBe(false)
  })

  it('hands over none when the store gives bytes that are no ArrayBuffer of their own, such as a Node Buffer', async () => {
    const host = createMemoryHost({ assets: store({ read: () => ({ type: 'font/woff2', bytes: new Uint8Array([4, 5]) }) as unknown as HostAsset }) })
    expect(await connect(host, 'app').asset('fonts/inter.woff2')).toBeNull()
  })

  it('hands over none with no store, and when reading fails', async () => {
    const host = createMemoryHost()
    expect(await connect(host, 'app').asset('wallpapers/dunes.jpg')).toBeNull()
    const failing = createMemoryHost({ assets: store({ read: () => Promise.reject(new Error('gone')) }) })
    expect(await connect(failing, 'app').asset('wallpapers/dunes.jpg')).toBeNull()
  })

  it('refuses a request with a name that is no name, as malformed', () => {
    const host = createMemoryHost({ assets: store() })
    host.connect({ id: 'app', origin: ORIGIN }).send({ desk: DESK_PROTOCOL, kind: 'asset', id: 1, name: '../etc/passwd' } as never)
    expect(host.log.at(-1)?.refusal).toBe('malformed')
  })

  it('answers each request under its own id, so two at once reach the right askers', async () => {
    const host = createMemoryHost({ assets: store() })
    const app = connect(host, 'app')
    const [picture, font] = await Promise.all([app.asset('wallpapers/dunes.jpg'), app.asset('fonts/inter.woff2')])
    expect(picture?.type).toBe('image/jpeg')
    expect(font?.type).toBe('font/woff2')
  })

  it('answers each connection on one page only what it asked, and asks through the newest while it is open', async () => {
    const host = createMemoryHost({ assets: store() })
    const bridge = host.connect({ id: 'app', origin: ORIGIN })
    const first = connectHost(bridge)
    const second = connectHost(bridge)
    clients.push(first, second)
    const [picture, font] = await Promise.all([first.asset('wallpapers/dunes.jpg'), second.asset('fonts/inter.woff2')])
    expect(picture?.type).toBe('image/jpeg')
    expect(font?.type).toBe('font/woff2')
    first.close()
    expect((await hostAsset('fonts/inter.woff2'))?.type).toBe('font/woff2')
    second.close()
    expect(await hostAsset('fonts/inter.woff2')).toBeNull()
  })

  it('shares a request still on its way for the same name, so a republished theme spends no more of the rate', async () => {
    const asked: number[] = []
    let hear: (message: HostToApp) => void = () => {}
    const bridge = {
      version: DESK_PROTOCOL,
      send: (message: { kind: string; id?: number }) => {
        if (message.kind === 'asset') asked.push(message.id ?? -1)
      },
      onMessage: (listener: (message: HostToApp) => void) => ((hear = listener), () => {}),
    }
    const app = connectHost(bridge)
    clients.push(app)
    const first = app.asset('fonts/inter.woff2')
    const again = app.asset('fonts/inter.woff2')
    expect(asked).toHaveLength(1)
    hear({ desk: DESK_PROTOCOL, kind: 'asset', id: asked[0]!, asset: STORE['fonts/inter.woff2']! })
    expect((await again)?.type).toBe('font/woff2')
    void app.asset('fonts/inter.woff2')
    expect(asked).toHaveLength(2)
  })

  it('hands each caller of a shared request bytes of its own, so one that transfers or writes them spoils no other', async () => {
    const asked: number[] = []
    let hear: (message: HostToApp) => void = () => {}
    const bridge = {
      version: DESK_PROTOCOL,
      send: (message: { kind: string; id?: number }) => {
        if (message.kind === 'asset') asked.push(message.id ?? -1)
      },
      onMessage: (listener: (message: HostToApp) => void) => ((hear = listener), () => {}),
    }
    const app = connectHost(bridge)
    clients.push(app)
    const first = app.asset('fonts/inter.woff2').then(found => {
      // Transferred away: this caller's buffer is detached.
      structuredClone(found!.bytes, { transfer: [found!.bytes] })
      return found
    })
    const again = app.asset('fonts/inter.woff2')
    expect(asked).toHaveLength(1)
    hear({ desk: DESK_PROTOCOL, kind: 'asset', id: asked[0]!, asset: { type: 'font/woff2', bytes: bytes(4, 5) } })
    await first
    expect([...new Uint8Array((await again)!.bytes)]).toEqual([4, 5])
  })

  it('asks afresh after an answer that came within the send', async () => {
    let hear: (message: HostToApp) => void = () => {}
    let sends = 0
    const bridge = {
      version: DESK_PROTOCOL,
      send: (message: { kind: string; id?: number }) => {
        if (message.kind !== 'asset') return
        sends++
        hear({ desk: DESK_PROTOCOL, kind: 'asset', id: message.id!, asset: null })
      },
      onMessage: (listener: (message: HostToApp) => void) => ((hear = listener), () => {}),
    }
    const app = connectHost(bridge)
    clients.push(app)
    expect(await app.asset('fonts/inter.woff2')).toBeNull()
    expect(await app.asset('fonts/inter.woff2')).toBeNull()
    expect(sends).toBe(2)
  })

  it('limits how fast an app may ask', () => {
    let now = 0
    const host = createMemoryHost({ assets: store(), clock: { now: () => now, later: () => () => {} } })
    const bridge = host.connect({ id: 'app', origin: ORIGIN })
    for (let i = 0; i <= ASSET_RATE.burst; i++) bridge.send({ desk: DESK_PROTOCOL, kind: 'asset', id: i, name: 'fonts/inter.woff2' })
    expect(host.log.at(-1)?.refusal).toBe('rate limited')
    expect(host.router.limited('app')).toBe(1)
    now += 1000 / ASSET_RATE.perSecond
    bridge.send({ desk: DESK_PROTOCOL, kind: 'asset', id: 99, name: 'fonts/inter.woff2' })
    expect(host.log.at(-1)?.refusal).toBeNull()
  })

  it('answers at once every asset the fullest theme the check passes can name', async () => {
    const fonts = Array.from({ length: 16 }, (_, i) => ({ family: `F${i}`, src: `asset:fonts/f${i}.woff2` }))
    const theme: DeskTheme = { mode: 'dark', look: 'mac', tokens: {}, wallpaper: 'asset:wallpapers/dunes.jpg', fonts }
    const names = ['wallpapers/dunes.jpg', ...fonts.map(font => font.src.slice('asset:'.length))]
    expect(checkTheme(theme, ORIGIN, names).ok).toBe(true)
    const host = createMemoryHost({ assets: { list: () => names, read: name => (name.startsWith('fonts/') ? STORE['fonts/inter.woff2']! : STORE[name]!) }, clock: { now: () => 0, later: () => () => {} } })
    const bridge = host.connect({ id: 'app', origin: ORIGIN })
    names.forEach((name, id) => bridge.send({ desk: DESK_PROTOCOL, kind: 'asset', id, name }))
    expect(host.log.map(entry => entry.refusal)).toEqual(names.map(() => null))
  })

  it('drops an answer read after the app has gone', async () => {
    let finish: (asset: HostAsset) => void = () => {}
    const delivered: HostToApp[] = []
    const router = createBroadcastRouter({
      deliver: (_, message) => void delivered.push(message),
      assets: store({ read: () => new Promise(resolve => (finish = resolve)) }),
    })
    router.register({ id: 'app', origin: ORIGIN })
    router.receive('app', { desk: DESK_PROTOCOL, kind: 'asset', id: 1, name: 'fonts/inter.woff2' })
    router.unregister('app')
    // Read a turn later: until then there is nothing to finish.
    await settle()
    finish(STORE['fonts/inter.woff2']!)
    await settle()
    expect(delivered).toEqual([])
  })

  it('drops an answer read before the app was registered again on another origin', async () => {
    let finish: (asset: HostAsset) => void = () => {}
    const delivered: HostToApp[] = []
    const router = createBroadcastRouter({
      deliver: (_, message) => void delivered.push(message),
      assets: store({ read: () => new Promise(resolve => (finish = resolve)) }),
    })
    router.register({ id: 'app', origin: ORIGIN })
    router.receive('app', { desk: DESK_PROTOCOL, kind: 'asset', id: 1, name: 'fonts/inter.woff2' })
    router.register({ id: 'app', origin: 'https://elsewhere.example' })
    await settle()
    finish(STORE['fonts/inter.woff2']!)
    await settle()
    expect(delivered.filter(message => message.kind === 'asset')).toEqual([])
  })

  it('drops an answer read before the page connected afresh, whose ids start again', async () => {
    let finish: (asset: HostAsset) => void = () => {}
    const delivered: HostToApp[] = []
    const router = createBroadcastRouter({
      deliver: (_, message) => void delivered.push(message),
      assets: store({ read: () => new Promise(resolve => (finish = resolve)) }),
    })
    router.register({ id: 'app', origin: ORIGIN })
    router.receive('app', { desk: DESK_PROTOCOL, kind: 'hello' })
    router.receive('app', { desk: DESK_PROTOCOL, kind: 'asset', id: 1, name: 'fonts/inter.woff2' })
    // Reloaded: the new page asks under the same id for something else.
    router.receive('app', { desk: DESK_PROTOCOL, kind: 'hello' })
    await settle()
    finish(STORE['fonts/inter.woff2']!)
    await settle()
    expect(delivered.filter(message => message.kind === 'asset')).toEqual([])
  })

  it('gives up as none when the host never answers, or the client closes first', async () => {
    vi.useFakeTimers()
    const silent = { version: DESK_PROTOCOL, send() {}, onMessage: () => () => {} }
    const waiting = connectHost(silent).asset('fonts/inter.woff2')
    vi.advanceTimersByTime(ASSET_WAIT_MS)
    expect(await waiting).toBeNull()
    const closing = connectHost(silent)
    const asked = closing.asset('fonts/inter.woff2')
    closing.close()
    expect(await asked).toBeNull()
    expect(await closing.asset('fonts/inter.woff2')).toBeNull()
  })
})

describe('a theme naming the host’s assets', () => {
  const named: DeskTheme = { mode: 'dark', look: 'mac', tokens: {}, wallpaper: 'asset:wallpapers/dunes.jpg', fonts: [{ family: 'Inter', src: 'asset:fonts/inter.woff2' }] }

  it('passes the check when the host lists them, and is refused when it doesn’t', () => {
    const listed = Object.keys(STORE)
    expect(checkTheme(named, ORIGIN, listed)).toEqual({ ok: true, theme: named })
    expect(checkTheme(named, ORIGIN).ok).toBe(false)
    expect(checkTheme({ ...named, fonts: [] }, ORIGIN, ['fonts/inter.woff2'])).toEqual({ ok: false, reason: 'wallpaper is not from the publisher' })
    expect(checkTheme({ ...named, wallpaper: undefined }, ORIGIN, ['wallpapers/dunes.jpg']).ok).toBe(false)
  })

  it('is refused by the router when it names an asset the host doesn’t list', () => {
    const host = createMemoryHost({ assets: store({ list: () => ['fonts/inter.woff2'] }) })
    connect(host, 'main', true).publish('theme', named)
    expect(host.log.at(-1)?.refusal).toBe('refused by check')
  })

  it('is kept through the primary registered again while the host lists its assets, and goes once it doesn’t', () => {
    let names = Object.keys(STORE)
    const host = createMemoryHost({ assets: store({ list: () => names }) })
    const main = { id: 'main', origin: ORIGIN, primary: true, publishes: ['theme'] } as const
    const client = connectHost(host.connect(main))
    clients.push(client)
    client.publish('theme', named)
    host.router.register(main)
    expect(host.router.kept('main', 'theme')).toEqual(named)
    names = ['fonts/inter.woff2']
    host.router.register(main)
    expect(host.router.kept('main', 'theme')).toBeUndefined()
  })

  describe('worn', () => {
    const added: { family: string; source: unknown }[] = []
    beforeEach(() => {
      added.length = 0
      vi.stubGlobal(
        'FontFace',
        class {
          constructor(
            readonly family: string,
            readonly source: unknown,
          ) {}
        },
      )
      Object.defineProperty(document, 'fonts', { configurable: true, value: { add: (face: { family: string; source: unknown }) => void added.push(face), delete: () => true } })
      URL.createObjectURL = vi.fn(() => 'blob:picture')
      URL.revokeObjectURL = vi.fn()
    })
    afterEach(() => {
      applyTheme({ mode: 'light', look: 'mac', tokens: {} })
      document.documentElement.removeAttribute('style')
    })

    it("wears them in the host's own page from the store it serves, with no connection, until stopped", async () => {
      const read = vi.fn((name: string) => STORE[name] ?? null)
      const stop = serveAssets({ read })
      applyTheme(named)
      await settle()
      expect(document.documentElement.style.getPropertyValue('--desk-wallpaper')).toBe('url("blob:picture")')
      expect(added.map(face => face.family)).toEqual(['Inter'])
      stop()
      expect(await hostAsset('fonts/inter.woff2')).toBeNull()
    })

    it('serves none for a name that is no name, bytes that are no asset, or a store that fails', async () => {
      const read = vi.fn((name: string): HostAsset | null => (name === 'odd' ? ({ type: 'font/woff2', bytes: 'not bytes' } as unknown as HostAsset) : STORE[name] ?? null))
      const stop = serveAssets({ read })
      expect(await hostAsset('../secret')).toBeNull()
      expect(read).not.toHaveBeenCalled()
      expect(await hostAsset('odd')).toBeNull()
      stop()
      const failing = serveAssets({ read: () => Promise.reject(new Error('gone')) })
      expect(await hostAsset('fonts/inter.woff2')).toBeNull()
      failing()
      // One that throws as it is called fails the same way, not into applyTheme's caller.
      const throwing = serveAssets({
        read: () => {
          throw new Error('gone')
        },
      })
      expect(await hostAsset('fonts/inter.woff2')).toBeNull()
      throwing()
      // A stop that is no longer the source leaves the current one be.
      const current = serveAssets({ read: name => STORE[name] ?? null })
      stop()
      expect((await hostAsset('fonts/inter.woff2'))?.type).toBe('font/woff2')
      current()
    })

    it('reads a store kept as a class, as the router does', async () => {
      class Folder implements HostAssets {
        readonly #found = STORE
        list = () => Object.keys(this.#found)
        read(name: string) {
          return this.#found[name] ?? null
        }
      }
      const stop = serveAssets(new Folder())
      expect((await hostAsset('fonts/inter.woff2'))?.type).toBe('font/woff2')
      stop()
    })

    it('asks the connected host for them and wears what comes, and passes them on by name', async () => {
      const host = createMemoryHost({ assets: store() })
      connect(host, 'app')
      applyTheme(named)
      // Not until it comes: never the name itself as CSS.
      expect(document.documentElement.style.getPropertyValue('--desk-wallpaper')).toBe('')
      await settle()
      expect(document.documentElement.style.getPropertyValue('--desk-wallpaper')).toBe('url("blob:picture")')
      expect(added.map(face => face.family)).toEqual(['Inter'])
      expect(Object.prototype.toString.call(added[0]!.source)).toBe('[object ArrayBuffer]')
      const passed = appliedTheme()
      expect(passed.wallpaper).toBe('asset:wallpapers/dunes.jpg')
      expect(passed.fonts).toEqual([{ family: 'Inter', src: 'asset:fonts/inter.woff2' }])
    })

    it('keeps the assets it wears when the next theme names them too, rather than asking again', async () => {
      const host = createMemoryHost({ assets: store() })
      connect(host, 'app')
      const deleted = vi.spyOn(document.fonts, 'delete')
      applyTheme(named)
      await settle()
      const asked = host.log.length
      applyTheme({ ...named, tokens: { '--desk-accent': '#ff0000' } })
      expect(document.documentElement.style.getPropertyValue('--desk-wallpaper')).toBe('url("blob:picture")')
      await settle()
      expect(host.log.length).toBe(asked)
      expect(added.map(face => face.family)).toEqual(['Inter'])
      expect(deleted).not.toHaveBeenCalled()
      expect(URL.revokeObjectURL).not.toHaveBeenCalled()
      applyTheme({ ...named, fonts: [] })
      expect(deleted).toHaveBeenCalledWith(added[0])
    })

    it('keeps wearing the picture it has when the next theme also carries a wallpaper token, as the field wins', async () => {
      const stop = serveAssets({ read: name => STORE[name] ?? null })
      applyTheme(named)
      await settle()
      applyTheme({ ...named, tokens: { '--desk-wallpaper': 'red' } })
      expect(document.documentElement.style.getPropertyValue('--desk-wallpaper')).toBe('url("blob:picture")')
      stop()
    })

    it('keeps wearing the picture it has when the theme before carried a wallpaper token and the next does not', async () => {
      // A host's theme sent before its picture came carries its stylesheet's wallpaper as a token; the next, after, does not.
      const stop = serveAssets({ read: name => STORE[name] ?? null })
      applyTheme({ ...named, tokens: { '--desk-wallpaper': 'red' } })
      await settle()
      applyTheme(named)
      expect(document.documentElement.style.getPropertyValue('--desk-wallpaper')).toBe('url("blob:picture")')
      stop()
    })

    it('ends every change of wallpaper wearing the one the new theme names, and never a picture it revoked', async () => {
      // Each kind of wallpaper a theme can carry, from each to each, with and without a `--desk-wallpaper` token beside it.
      let made = 0
      const revoked = new Set<string>()
      URL.createObjectURL = vi.fn(() => `blob:picture-${++made}`)
      URL.revokeObjectURL = vi.fn((url: string) => void revoked.add(url))
      const stop = serveAssets({ read: name => (name === 'wallpapers/slow.jpg' ? new Promise<HostAsset>(() => {}) : STORE[name] ?? null) })
      const base = { mode: 'dark', look: 'mac', tokens: {} } as const
      const from: Record<string, DeskTheme> = {
        none: base,
        token: { ...base, tokens: { '--desk-wallpaper': 'red' } },
        colour: { ...base, wallpaper: '#123456' },
        pending: { ...base, wallpaper: 'asset:wallpapers/slow.jpg' },
        loaded: { ...base, wallpaper: 'asset:wallpapers/dunes.jpg' },
      }
      const worn = () => document.documentElement.style.getPropertyValue('--desk-wallpaper')
      for (const [was, before] of Object.entries(from))
        for (const [to, after] of Object.entries(from))
          for (const token of [false, true]) {
            applyTheme(base)
            await settle()
            applyTheme(before)
            await settle()
            const picture = worn()
            applyTheme(token ? { ...after, tokens: { '--desk-wallpaper': 'blue' } } : after)
            await settle()
            // A picture already worn stays; a new one is the last made; a field colour wins over the token; a token stands alone.
            const expected =
              to === 'loaded' ? (was === 'loaded' ? picture : `url("blob:picture-${made}")`) : to === 'colour' ? '#123456' : to === 'pending' ? '' : token ? 'blue' : to === 'token' ? 'red' : ''
            const row = `${was} -> ${to}${token ? ' with a token' : ''}`
            expect(worn(), row).toBe(expected)
            if (to === 'loaded') expect(worn(), row).toMatch(/^url\("blob:/)
            expect([...revoked].map(url => `url("${url}")`), row).not.toContain(worn())
          }
      stop()
    })

    it('drops a late answer once another theme is worn, and revokes the picture it made when it goes', async () => {
      const host = createMemoryHost({ assets: store() })
      connect(host, 'app')
      applyTheme(named)
      applyTheme({ mode: 'dark', look: 'mac', tokens: {}, wallpaper: '#123456' })
      await settle()
      expect(document.documentElement.style.getPropertyValue('--desk-wallpaper')).toBe('#123456')
      expect(added).toEqual([])
      applyTheme(named)
      await settle()
      applyTheme({ mode: 'dark', look: 'mac', tokens: {} })
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture')
    })

    it('leaves them off with no host, and wears no asset of the wrong kind', async () => {
      expect(await hostAsset('wallpapers/dunes.jpg')).toBeNull()
      applyTheme(named)
      await settle()
      expect(document.documentElement.style.getPropertyValue('--desk-wallpaper')).toBe('')
      const host = createMemoryHost({ assets: store({ read: () => ({ type: 'font/woff2', bytes: bytes(1) }) }) })
      connect(host, 'app')
      applyTheme(named)
      await settle()
      // A font handed over for the wallpaper is not a picture.
      expect(document.documentElement.style.getPropertyValue('--desk-wallpaper')).toBe('')
    })
  })
})
