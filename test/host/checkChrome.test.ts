import { describe, expect, it } from 'vitest'
import { checkChrome, checkTheme, createMemoryHost } from '../../src/host/index.js'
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

describe('checkChrome', () => {
  it('passes realistic chrome untouched, as a copy', () => {
    const checked = checkChrome(realistic, ORIGIN)
    expect(checked).toEqual({ ok: true, chrome: realistic })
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
    expect(checked).toEqual({ ok: true, chrome: { menus: [{ id: 'm', label: 'M', items: [{ type: 'item', id: 'i', label: 'I' }] }], dock: [], settings: [], about: null } })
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
  ])('refuses the link %s, in About or in a fact', url => {
    refused(withAbout({ links: [{ label: 'Go', url }] }))
    refused(withAbout({ facts: [{ facts: [{ name: 'n', value: 'v', link: { label: 'Go', url } }] }] }))
  })

  it("takes a link on the app's own origin when that is not http(s), and no other of that scheme", () => {
    const own = checkChrome({ ...withAbout({ links: [{ label: 'Help', url: 'app://garage/help' }] }), dock: [item({ image: 'app://garage/rides.png' })] }, 'app://garage')
    expect(own.ok && own.chrome.about?.links[0]?.url).toBe('app://garage/help')
    refused(withAbout({ links: [{ label: 'Go', url: 'app://other/x' }] }), 'app://garage')
    refused(withAbout({ links: [{ label: 'Go', url: 'javascript:alert(1)' }] }), 'app://garage')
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
  ])('refuses the image %s, on an item or a stack', image => {
    refused(withDock(item({ image })))
    refused(withDock({ type: 'stack', id: 's', label: 'S', image, items: [] }))
  })

  it('refuses text that is not a string, too long, or carries control or direction characters', () => {
    refused(withDock(item({ label: 42 })))
    refused(withDock(item({ label: { toString: 'x' } })))
    refused(withDock(item({ label: 'x'.repeat(1001) })))
    refused(withDock(item({ label: 'evil‮gnp.exe' })))
    refused(withDock(item({ label: 'two\u0000parts' })))
    refused({ ...realistic, settings: [{ id: 's', title: ['Sync'] }] })
    refused(withAbout({ name: undefined }))
  })

  it('refuses flags that are not true or false', () => {
    refused(withDock(item({ running: 'yes' })))
    refused(withDock(item({ disabled: 1 })))
    refused({ ...realistic, menus: [{ id: 'm', label: 'M', items: [{ type: 'item', enabled: 'false' }] }] })
    refused(withAbout({ facts: [{ facts: [{ name: 'n', value: 'v', copy: true }] }] }))
  })

  it('refuses huge lists', () => {
    refused({ ...realistic, menus: Array.from({ length: 51 }, (_, i) => ({ id: `m${i}`, label: 'M', items: [] })) })
    refused({ ...realistic, menus: [{ id: 'm', label: 'M', items: Array.from({ length: 501 }, () => ({ type: 'separator' })) }] })
    refused(withDock(...Array.from({ length: 501 }, (_, i) => ({ type: 'separator', id: `s${i}` }))))
    refused(withAbout({ links: Array.from({ length: 51 }, () => ({ label: 'L', url: 'https://example.com' })) }))
  })

  it('refuses nesting the type does not have: a stack in a stack, a menu in a menu', () => {
    refused(withDock({ type: 'stack', id: 's', label: 'S', items: [{ type: 'stack', id: 't', label: 'T', items: [] }] }))
    refused({ ...realistic, menus: [{ id: 'm', label: 'M', items: [{ id: 'n', label: 'N', items: [] }] }] })
  })

  it('refuses chrome over its overall size, though every part is within its own', () => {
    const big = `data:image/png;base64,${'A'.repeat(200 * 1024)}`
    refused(withDock(...Array.from({ length: 11 }, (_, i) => item({ id: `i${i}`, image: big }))))
  })

  it('refuses what is not chrome at all', () => {
    refused(null)
    refused({ menus: [], dock: [], settings: [] })
    refused({ menus: {}, dock: [], settings: [], about: null })
    refused(withDock('item'))
  })
})

describe('chrome through a host', () => {
  it('draws only checked chrome, and keeps what the app last sent when the next is refused', () => {
    const host = createMemoryHost()
    const app = host.connect({ id: 'garage', origin: ORIGIN })
    app.send({ desk: DESK_PROTOCOL, kind: 'chrome', chrome: realistic })
    expect(host.log.at(-1)?.refusal).toBeNull()
    expect(host.chrome('garage')).toEqual(realistic)
    app.send({ desk: DESK_PROTOCOL, kind: 'chrome', chrome: withAbout({ links: [{ label: 'Go', url: 'javascript:alert(1)' }] }) as DeskChrome })
    expect(host.log.at(-1)?.refusal).toBe('refused by check')
    expect(host.chrome('garage')).toEqual(realistic)
  })

  it('checks images against the origin the host registered, not one the app claims', () => {
    const host = createMemoryHost()
    const client = connectHost(host.connect({ id: 'garage', origin: ORIGIN }))
    client.setChrome({ dock: [item({ image: 'https://elsewhere.example/x.png' }) as never] })
    return Promise.resolve().then(() => expect(host.log.at(-1)?.refusal).toBe('refused by check'))
  })
})

describe('onOrigin, shared with the theme', () => {
  it("takes a theme font from an app served on its own scheme, and not another's", () => {
    expect(checkTheme({ mode: 'dark', look: 'mac', tokens: {}, fonts: [{ family: 'X', src: 'app://garage/x.woff2' }] }, 'app://garage').ok).toBe(true)
    expect(checkTheme({ mode: 'dark', look: 'mac', tokens: {}, fonts: [{ family: 'X', src: 'app://other/x.woff2' }] }, 'app://garage').ok).toBe(false)
  })
})
