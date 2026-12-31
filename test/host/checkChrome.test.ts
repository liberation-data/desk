import { describe, expect, it } from 'vitest'
import { checkChrome, checkTheme, createBroadcastRouter, createMemoryHost } from '../../src/host/index.js'
import { connectHost, DESK_PROTOCOL } from '../../src/core/index.js'
import type { DeskChrome } from '../../src/core/index.js'

const ORIGIN = 'http://127.0.0.1:5173'
/** About 30 KiB, as a 128-pixel PNG icon is once encoded. */
const ICON = `data:image/png;base64,${'iVBORw0KGgo'.repeat(2800)}`

/** Chrome as a real app sends it: an app menu, a few dozen inline icons, a stack, Settings and About. */
const realistic: DeskChrome = {
  menus: [
    {
      id: 'app',
      label: 'Garage',
      primary: true,
      items: [
        { type: 'item', id: 'app:0:About Garage', label: 'About Garage', enabled: true },
        { type: 'separator' },
        { type: 'header', label: 'Export' },
        { type: 'item', id: 'app:3:Export', label: 'Export…', detail: 'As CSV', shortcut: 'mod+e', showOnly: true, enabled: true, checked: false },
      ],
    },
    { id: 'clock', label: '9:41', status: true, items: [] },
    { id: 'alerts', label: 'Alerts, 120 waiting', status: true, icon: 'bell', badge: '99+', items: [] },
  ],
  dock: [
    ...Array.from({ length: 40 }, (_, i) => ({ type: 'item' as const, id: `tool-${i}`, label: `Tool ${i}`, image: ICON, running: i === 0, focused: false, minimized: false })),
    { type: 'separator', id: 'sep' },
    { type: 'item', id: 'rides', label: 'Rides', description: 'Every ride', image: `${ORIGIN}/rides.png`, badge: '3', disabled: true, running: true, focused: true, minimized: true },
    { type: 'stack', id: 'more', label: 'More', image: 'data:image/webp;base64,UklGRg==', items: [{ type: 'item', id: 'notes', label: 'Notes', badge: '', running: false, focused: false, minimized: false }] },
  ],
  settings: [
    { id: 'general', title: 'General' },
    { id: 'sync', title: 'Sync', group: 'Account', badge: '!' },
  ],
  about: {
    name: 'Garage',
    wordmarkImage: { light: `${ORIGIN}/wordmark-light.png`, dark: 'data:image/webp;base64,UklGRg==', width: 200 },
    version: '1.2.3',
    links: [
      { label: 'Source', url: 'https://example.com/garage' },
      { label: 'Help', url: `${ORIGIN}/help` },
    ],
    note: 'Facts are read from this machine.',
    facts: [
      { title: 'Engine', facts: [{ name: 'Engine', value: 'v8', link: { label: 'Why', url: 'https://example.com/engines' } }, { name: 'Path', value: '/home/me/garage', copy: false }] },
      { facts: [] },
    ],
  },
}

const withAbout = (about: Record<string, unknown>) => ({ ...realistic, about: { ...realistic.about, ...about } })
const withDock = (...dock: unknown[]) => ({ ...realistic, dock })
const item = (fields: Record<string, unknown>) => ({ type: 'item', id: 'x', label: 'X', running: false, focused: false, minimized: false, ...fields })
const refused = (value: unknown, origin = ORIGIN) => expect(checkChrome(value, origin).ok).toBe(false)
/** The chrome that passed, and what was dropped from it. */
const kept = (value: unknown, origin = ORIGIN) => {
  const checked = checkChrome(value, origin)
  if (!checked.ok) throw new Error(`refused: ${checked.reason}`)
  return checked
}
/** The dock as checked, and how many parts were dropped. */
const dockOf = (...dock: unknown[]) => {
  const { chrome, dropped } = kept(withDock(...dock))
  return { dock: chrome.dock as readonly Record<string, unknown>[], dropped: dropped.length }
}

describe('checkChrome', () => {
  it('passes realistic chrome untouched, as a copy', () => {
    const checked = checkChrome(realistic, ORIGIN)
    expect(checked).toEqual({ ok: true, chrome: realistic, dropped: [] })
    expect(checked.ok && checked.chrome.dock).not.toBe(realistic.dock)
  })

  it('passes an app with nothing to say', () => {
    expect(checkChrome({ menus: [], dock: [], settings: [], about: null }, ORIGIN).ok).toBe(true)
    expect(checkChrome(withAbout({ facts: null }), ORIGIN).ok).toBe(true)
  })

  it('keeps only the fields chrome has, and no prototype keys', () => {
    const sent = JSON.parse(
      '{"menus":[{"id":"m","label":"M","items":[{"type":"item","id":"i","label":"I","onclick":"x","__proto__":{"enabled":false}}],"__proto__":{"polluted":true}}],"dock":[],"settings":[],"about":null,"extra":1,"__proto__":{"polluted":true}}',
    )
    const checked = checkChrome(sent, ORIGIN)
    expect(checked).toEqual({ ok: true, chrome: { menus: [{ id: 'm', label: 'M', items: [{ type: 'item', id: 'i', label: 'I' }] }], dock: [], settings: [], about: null }, dropped: [] })
    expect(checked.ok && Object.getPrototypeOf(checked.chrome)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('resolves a relative link or image against the app, since the host is elsewhere', () => {
    const checked = checkChrome({ ...withDock(item({ image: '/rides.png' })), about: { ...realistic.about, links: [{ label: 'Help', url: '/help' }] } }, ORIGIN)
    expect(checked.ok && (checked.chrome.dock[0] as { image: string }).image).toBe(`${ORIGIN}/rides.png`)
    expect(checked.ok && checked.chrome.about?.links[0]?.url).toBe(`${ORIGIN}/help`)
  })

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'blob:http://127.0.0.1:5173/x',
    'tel:+15550100',
  ])('drops the link %s from About, and keeps the rest', url => {
    const { chrome, dropped } = kept(withAbout({ links: [{ label: 'Go', url }, ...realistic.about!.links] }))
    expect(chrome.about?.links).toEqual(realistic.about!.links)
    expect(dropped).toEqual(['a link is not an http(s) or mailto: link'])
  })

  it("drops a bad link from a fact, and keeps the fact", () => {
    const { chrome, dropped } = kept(withAbout({ facts: [{ facts: [{ name: 'n', value: 'v', link: { label: 'Go', url: 'javascript:alert(1)' } }] }] }))
    expect(chrome.about?.facts).toEqual([{ facts: [{ name: 'n', value: 'v' }] }])
    expect(dropped).toHaveLength(1)
  })

  it('takes a mailto: link, as an app gives its contact address, in About and in a fact', () => {
    const mail = { label: 'Write to us', url: 'mailto:help@example.com' }
    const { chrome, dropped } = kept(withAbout({ links: [mail], facts: [{ facts: [{ name: 'Support', value: 'help@example.com', link: mail }] }] }))
    expect(chrome.about?.links).toEqual([mail])
    expect(chrome.about?.facts?.[0]?.facts[0]?.link).toEqual(mail)
    expect(dropped).toEqual([])
  })

  it("takes a link on the app's own origin when that is not http(s), and no other of that scheme", () => {
    const wordmarkImage = { light: 'app://garage/mark.png', dark: 'app://garage/mark-dark.png' }
    const own = kept({ ...withAbout({ links: [{ label: 'Help', url: 'app://garage/help' }], wordmarkImage }), dock: [item({ image: 'app://garage/rides.png' })] }, 'app://garage')
    expect(own.chrome.about?.links[0]?.url).toBe('app://garage/help')
    expect(own.chrome.about?.wordmarkImage).toEqual(wordmarkImage)
    expect(own.dropped).toEqual([])
    expect(kept(withAbout({ links: [{ label: 'Go', url: 'app://other/x' }] }), 'app://garage').chrome.about?.links).toEqual([])
    expect(kept(withAbout({ links: [{ label: 'Go', url: 'javascript:alert(1)' }] }), 'app://garage').chrome.about?.links).toEqual([])
  })

  it.each([
    'https://elsewhere.example/track.png',
    'http://127.0.0.1:9999/rides.png',
    '//elsewhere.example/x.png',
    'data:image/svg+xml,<svg onload="alert(1)"/>',
    'data:image/svg+xml;base64,PHN2Zy8+',
    'data:text/html,<script>alert(1)</script>',
    'javascript:alert(1)',
    `data:image/png;base64,${'A'.repeat(300 * 1024)}`,
  ])('drops the image %s from an item or a stack, and keeps the item', image => {
    const { dock, dropped } = dockOf(item({ image }), { type: 'stack', id: 's', label: 'S', image, items: [] })
    expect(dock).toEqual([item({}), { type: 'stack', id: 's', label: 'S', items: [] }])
    expect(dropped).toBe(2)
  })

  it('takes About’s wordmark picture as a dock item’s image: resolved on the app’s origin, its width optional', () => {
    const { chrome, dropped } = kept(withAbout({ wordmarkImage: { light: '/mark.png', dark: 'data:image/png;base64,iVBORw0KGgo=' } }))
    expect(chrome.about?.wordmarkImage).toEqual({ light: `${ORIGIN}/mark.png`, dark: 'data:image/png;base64,iVBORw0KGgo=' })
    expect(dropped).toEqual([])
    // A fresh copy of the three fields: nothing else the app put there reaches the host's <img>.
    const extra = { light: '/mark.png', dark: '/mark-dark.png', width: 200, srcset: 'https://elsewhere.example/x.png 2x', onerror: 'alert(1)', alt: 'x' }
    expect(kept(withAbout({ wordmarkImage: extra })).chrome.about?.wordmarkImage).toStrictEqual({ light: `${ORIGIN}/mark.png`, dark: `${ORIGIN}/mark-dark.png`, width: 200 })
    for (const width of [1, 188, 480, 187.5]) expect(kept(withAbout({ wordmarkImage: { ...realistic.about!.wordmarkImage, width } })).chrome.about?.wordmarkImage?.width).toBe(width)
  })

  it.each([
    'https://elsewhere.example/track.png',
    '//elsewhere.example/x.png',
    'data:image/svg+xml,<svg onload="alert(1)"/>',
    'data:text/html,<script>alert(1)</script>',
    'javascript:alert(1)',
    `data:image/png;base64,${'A'.repeat(300 * 1024)}`,
    42,
    undefined,
  ])('drops About’s wordmark picture when either scheme’s is %s, and keeps About', bad => {
    for (const side of ['light', 'dark']) {
      const { chrome, dropped } = kept(withAbout({ wordmarkImage: { ...realistic.about!.wordmarkImage, [side]: bad } }))
      expect(chrome.about).toEqual({ ...realistic.about, wordmarkImage: undefined })
      expect(chrome.about).not.toHaveProperty('wordmarkImage')
      expect(dropped).toEqual([`the wordmark's ${side} image is not from the app`])
    }
  })

  it('drops About’s wordmark picture that is not an object, or asks for a width About cannot draw', () => {
    for (const wordmarkImage of ['/mark.png', ['/a.png', '/b.png'], null, 7]) {
      const { chrome, dropped } = kept(withAbout({ wordmarkImage }))
      expect(chrome.about).not.toHaveProperty('wordmarkImage')
      expect(chrome.about?.name).toBe('Garage')
      expect(dropped).toEqual(['the wordmark image is not an object'])
    }
    for (const width of ['188', 0, -10, 481, Number.NaN, Number.POSITIVE_INFINITY, null]) {
      const { chrome, dropped } = kept(withAbout({ wordmarkImage: { ...realistic.about!.wordmarkImage, width } }))
      expect(chrome.about).not.toHaveProperty('wordmarkImage')
      expect(dropped).toEqual(["the wordmark image's width is not a number from 1 to 480"])
    }
  })

  it('drops a dock item whose text is not a string, too long, or carries control or direction characters', () => {
    for (const label of [42, { toString: 'x' }, 'x'.repeat(1001), 'evil‮gnp.exe', 'two\u0000parts']) {
      const { dock, dropped } = dockOf(item({ label }), item({ id: 'ok' }))
      expect(dock.map(d => d.id)).toEqual(['ok'])
      expect(dropped).toBe(1)
    }
  })

  it("takes a dock item's name as plain text, as its label (#485)", () => {
    const stack = (fields: Record<string, unknown>) => ({ type: 'stack', id: 's', label: 'S', items: [item(fields)] })
    expect(dockOf(item({ name: 'X, 3 waiting' }), stack({ name: 'X, asleep' }))).toEqual({ dock: [item({ name: 'X, 3 waiting' }), stack({ name: 'X, asleep' })], dropped: 0 })
  })

  // A bad optional field costs only itself (#565), as a bad image does: the item is kept without it, and the bad value
  // never reaches the dock. Its required label still names it.
  it.each(['name', 'description', 'badge'])("drops a dock item's bad %s, keeps the item, and never passes the value on", field => {
    const stack = (fields: Record<string, unknown>) => ({ type: 'stack', id: 's', label: 'S', items: [item(fields)] })
    for (const bad of [42, { toString: 'x' }, 'x'.repeat(1001), 'evil\u202egnp.exe', 'two\u0000parts']) {
      const checked = checkChrome(withDock(item({ [field]: bad }), stack({ [field]: bad })), ORIGIN)
      if (!checked.ok) throw new Error('refused')
      expect(checked.chrome.dock).toStrictEqual([item({}), stack({})])
      if (typeof bad === 'string') expect(JSON.stringify(checked.chrome)).not.toContain(bad.slice(0, 20))
      expect(checked.dropped).toEqual([`a dock item's ${field} is not plain text`, `a dock item's ${field} is not plain text`])
    }
  })

  it("drops each of a dock item's bad fields alone, with a reason each, and keeps its good ones (#565)", () => {
    const checked = checkChrome(withDock(item({ name: 42, description: 'Fine', badge: 'two\u0000parts', image: 'https://evil.example/x.png' })), ORIGIN)
    if (!checked.ok) throw new Error('refused')
    expect(checked.chrome.dock).toStrictEqual([item({ description: 'Fine' })])
    expect(checked.dropped).toEqual(["a dock item's name is not plain text", "a dock item's image is not from the app", "a dock item's badge is not plain text"])
  })

  // The same for every part's optional text (#584): the part is kept without the bad field, and the value never passes.
  const BAD = [42, { toString: 'x' }, 'x'.repeat(1001), 'evil\u202egnp.exe', 'two\u0000parts']
  /** The checked chrome for each bad value, with `expectKept` run on it and the drop and its reason checked. */
  const eachBad = (send: (bad: unknown) => unknown, reason: string, expectKept: (chrome: DeskChrome) => void) => {
    for (const bad of BAD) {
      const checked = checkChrome(send(bad), ORIGIN)
      if (!checked.ok) throw new Error('refused')
      expectKept(checked.chrome)
      if (typeof bad === 'string') expect(JSON.stringify(checked.chrome)).not.toContain(bad.slice(0, 20))
      expect(checked.dropped).toEqual([reason])
    }
  }

  it.each(['version', 'note'] as const)("drops About's bad %s, keeps About, and never passes the value on", field => {
    const { [field]: _, ...rest } = realistic.about!
    eachBad(bad => withAbout({ [field]: bad }), `About's ${field} is not plain text`, chrome => expect(chrome.about).toStrictEqual(rest))
  })

  it.each(['group', 'badge'])("drops a settings section's bad %s, keeps the section, and never passes the value on", field => {
    eachBad(
      bad => ({ ...realistic, settings: [{ id: 's', title: 'S', [field]: bad }] }),
      `a settings section's ${field} is not plain text`,
      chrome => expect(chrome.settings).toStrictEqual([{ id: 's', title: 'S' }]),
    )
  })

  it("drops a section of facts' bad title, keeps the section, and never passes the value on", () => {
    eachBad(
      bad => withAbout({ facts: [{ title: bad, facts: [{ name: 'n', value: 'v' }] }] }),
      "a section of facts' title is not plain text",
      chrome => expect(chrome.about?.facts).toStrictEqual([{ facts: [{ name: 'n', value: 'v' }] }]),
    )
  })

  it.each(['detail', 'shortcut'])("drops a menu item's bad %s, keeps the item, and never passes the value on", field => {
    eachBad(
      bad => ({ ...realistic, menus: [{ id: 'm', label: 'M', items: [{ type: 'item', id: 'i', label: 'I', [field]: bad }] }] }),
      `a menu item's ${field} is not plain text`,
      chrome => expect(chrome.menus).toStrictEqual([{ id: 'm', label: 'M', items: [{ type: 'item', id: 'i', label: 'I' }] }]),
    )
  })

  // Without its id a menu item can't act, and without its label it says nothing: it is dropped whole.
  it.each(['id', 'label'])('still drops a menu item whose %s fails, whole', field => {
    eachBad(
      bad => ({ ...realistic, menus: [{ id: 'm', label: 'M', items: [{ type: 'item', id: 'i', label: 'I', [field]: bad }, { type: 'separator' }] }] }),
      `${field} is not plain text`,
      chrome => expect(chrome.menus).toStrictEqual([{ id: 'm', label: 'M', items: [{ type: 'separator' }] }]),
    )
  })

  it('drops a settings section that fails, and keeps the others', () => {
    const { chrome, dropped } = kept({ ...realistic, settings: [{ id: 's', title: ['Sync'] }, ...realistic.settings] })
    expect(chrome.settings).toEqual(realistic.settings)
    expect(dropped).toEqual(['a section title is not plain text'])
  })

  it('drops a menu item that fails, and keeps the menu', () => {
    const { chrome, dropped } = kept({ ...realistic, menus: [{ id: 'm', label: 'M', items: [{ type: 'item', enabled: 'false' }, { type: 'separator' }] }] })
    expect(chrome.menus).toEqual([{ id: 'm', label: 'M', items: [{ type: 'separator' }] }])
    expect(dropped).toEqual(['enabled is not true or false'])
  })

  it('takes a menu’s icon from Desk’s own and a badge of at most 4 characters, and drops either from the menu when it fails', () => {
    const menu = (more: object) => ({ id: 'mic', label: 'Microphone', status: true, items: [], ...more })
    for (const icon of ['bell', 'mic', 'mic-off', 'gear', 'info']) expect(kept({ ...realistic, menus: [menu({ icon })] }).chrome.menus[0]?.icon).toBe(icon)
    for (const badge of ['', '1', '99+', '1234']) expect(kept({ ...realistic, menus: [menu({ badge })] }).chrome.menus[0]?.badge).toBe(badge)
    const refused = [
      [{ icon: 'skull' }, 'a menu icon is not one of Desk’s'],
      [{ icon: 'toString' }, 'a menu icon is not one of Desk’s'],
      [{ icon: 3 }, 'a menu icon is not one of Desk’s'],
      [{ badge: '12345' }, 'a menu badge is not text of at most 4 characters'],
      [{ badge: 5 }, 'a menu badge is not text of at most 4 characters'],
      [{ badge: ['9'] }, 'a menu badge is not text of at most 4 characters'],
      [{ badge: '9\u202e' }, 'a menu badge is not plain text'],
    ] as const
    for (const [more, reason] of refused) {
      const { chrome, dropped } = kept({ ...realistic, menus: [menu(more)] })
      expect(chrome.menus, JSON.stringify(more)).toEqual([menu({})])
      expect(dropped).toEqual([reason])
    }
    // Each is dropped alone: a good badge stays beside a bad icon.
    expect(kept({ ...realistic, menus: [menu({ icon: 'skull', badge: '3' })] }).chrome.menus).toEqual([menu({ badge: '3' })])
  })

  it('drops a fact that fails, and keeps its section', () => {
    const { chrome, dropped } = kept(withAbout({ facts: [{ facts: [{ name: 'n', value: 'v', copy: true }, { name: 'm', value: 'w' }] }] }))
    expect(chrome.about?.facts).toEqual([{ facts: [{ name: 'm', value: 'w' }] }])
    expect(dropped).toEqual(['a fact has a bad copy'])
  })

  it('drops a dock item with a flag that is not true or false', () => {
    expect(dockOf(item({ running: 'yes' })).dock).toEqual([])
    expect(dockOf(item({ disabled: 1 })).dock).toEqual([])
  })

  it('drops About when its name is not text, and draws the rest', () => {
    const { chrome, dropped } = kept(withAbout({ name: undefined }))
    expect(chrome.about).toBeNull()
    expect(chrome.dock).toEqual(realistic.dock)
    expect(dropped).toEqual(['the name is not plain text'])
  })

  it('drops About when its name is not text, even with its bad version and note dropped alone, and says so once', () => {
    const { chrome, dropped } = kept(withAbout({ name: 42, version: 42, note: 42 }))
    expect(chrome.about).toBeNull()
    expect(dropped).toEqual(['the name is not plain text'])
  })

  it('keeps the first of a huge list, and says how many were dropped', () => {
    const { chrome, dropped } = kept({ ...realistic, menus: [{ id: 'm', label: 'M', items: Array.from({ length: 501 }, () => ({ type: 'separator' })) }] })
    expect(chrome.menus[0]?.items).toHaveLength(500)
    expect(dropped).toEqual(['a menu: 1 past the first 500'])
    expect(kept({ ...realistic, menus: Array.from({ length: 51 }, (_, i) => ({ id: `m${i}`, label: 'M', items: [] })) }).chrome.menus).toHaveLength(50)
    expect(dockOf(...Array.from({ length: 501 }, (_, i) => ({ type: 'separator', id: `s${i}` }))).dock).toHaveLength(500)
    expect(kept(withAbout({ links: Array.from({ length: 51 }, () => ({ label: 'L', url: 'https://example.com' })) })).chrome.about?.links).toHaveLength(50)
  })

  it('refuses nesting the type does not have, whole: a stack in a stack, a menu in a menu', () => {
    refused(withDock({ type: 'stack', id: 's', label: 'S', items: [{ type: 'stack', id: 't', label: 'T', items: [] }] }))
    refused({ ...realistic, menus: [{ id: 'm', label: 'M', items: [{ id: 'n', label: 'N', items: [] }] }] })
  })

  it('refuses chrome over its overall size, though every part is within its own', () => {
    const big = `data:image/png;base64,${'A'.repeat(200 * 1024)}`
    refused(withDock(...Array.from({ length: 11 }, (_, i) => item({ id: `i${i}`, image: big }))))
  })

  it('refuses what is not chrome at all, whole', () => {
    refused(null)
    refused([])
    refused({ menus: [], dock: [], settings: [] })
    refused({ menus: {}, dock: [], settings: [], about: null })
    refused({ menus: [], dock: 'item', settings: [], about: null })
    refused({ ...realistic, about: 'Garage' })
    expect(checkChrome({ menus: {}, dock: [], settings: [], about: null }, ORIGIN)).toEqual({ ok: false, reason: 'menus is not a list' })
  })

  it('refuses chrome that is not data, whole: a cycle, or bytes JSON would not count', () => {
    const cycle: Record<string, unknown> = { menus: [], dock: [], settings: [], about: null }
    cycle.self = cycle
    for (const value of [cycle, { ...realistic, extra: new ArrayBuffer(8) }, { ...realistic, dock: [new Map()] }]) {
      expect(checkChrome(value, ORIGIN)).toEqual({ ok: false, reason: 'not data' })
    }
  })

  it('refuses chrome cheap to send but huge as JSON as too large, without building its JSON', () => {
    const started = performance.now()
    for (const dock of [new Array(1e8), new Array(1e9)]) expect(checkChrome({ ...realistic, dock }, ORIGIN)).toEqual({ ok: false, reason: 'too large' })
    expect(performance.now() - started).toBeLessThan(500)
  })

  it('drops a dock entry that is not an object', () => {
    expect(dockOf('item', item({})).dock).toEqual([item({})])
  })
})

describe('chrome through a host', () => {
  it('draws only checked chrome, and keeps what the app last sent when the next is refused whole', () => {
    const host = createMemoryHost()
    const app = host.connect({ id: 'garage', origin: ORIGIN })
    app.send({ desk: DESK_PROTOCOL, kind: 'chrome', chrome: realistic })
    expect(host.log.at(-1)?.refusal).toBeNull()
    expect(host.chrome('garage')).toEqual(realistic)
    app.send({ desk: DESK_PROTOCOL, kind: 'chrome', chrome: withDock({ type: 'stack', id: 's', label: 'S', items: [{ type: 'stack', id: 't', label: 'T', items: [] }] }) as DeskChrome })
    expect(host.log.at(-1)?.refusal).toBe('refused by check')
    expect(host.chrome('garage')).toEqual(realistic)
  })

  it('checks images against the origin the host registered, not one the app claims', () => {
    const host = createMemoryHost()
    const client = connectHost(host.connect({ id: 'garage', origin: ORIGIN }))
    client.setChrome({ dock: [item({ image: 'https://elsewhere.example/x.png' }) as never] })
    return Promise.resolve().then(() => {
      expect(host.log.at(-1)?.refusal).toBeNull()
      expect(host.chrome('garage')?.dock).toEqual([item({})])
    })
  })

  it('tells the host what it dropped, so it can log it', () => {
    const drawn: { chrome: DeskChrome | null; dropped: readonly string[] }[] = []
    const router = createBroadcastRouter({ deliver: () => {}, chrome: (_, chrome, dropped) => drawn.push({ chrome, dropped }) })
    router.register({ id: 'garage', origin: ORIGIN })
    expect(router.receive('garage', { desk: DESK_PROTOCOL, kind: 'chrome', chrome: withDock(item({ image: 'javascript:alert(1)' })) })).toBeNull()
    expect(drawn.at(-1)).toEqual({ chrome: { ...realistic, dock: [item({})] }, dropped: ["a dock item's image is not from the app"] })
    router.unregister('garage')
    expect(drawn.at(-1)).toEqual({ chrome: null, dropped: [] })
  })
})

describe('onOrigin, shared with the theme', () => {
  it("takes a theme font from an app served on its own scheme, and not another's", () => {
    expect(checkTheme({ mode: 'dark', look: 'mac', tokens: {}, fonts: [{ family: 'X', src: 'app://garage/x.woff2' }] }, 'app://garage').ok).toBe(true)
    expect(checkTheme({ mode: 'dark', look: 'mac', tokens: {}, fonts: [{ family: 'X', src: 'app://other/x.woff2' }] }, 'app://garage').ok).toBe(false)
  })
})
