import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import { shownMenus } from '../../src/core/index.js'
import type { DeskChrome, HostMenu, ShownMenu, ShownMenusWorkspace } from '../../src/core/index.js'
import * as shell from '../../src/shell/index.js'

/*
 * shownMenus, the lists a host's bar shows, each rule on its own. That HostShell draws exactly these lists
 * is in hostShell.test.tsx. It is in core, with no React, for a host's main process that builds a native menu
 * bar. Each test names its menus afresh: a menu left out is said once per page.
 */

const WORKSPACES: readonly ShownMenusWorkspace[] = [
  { id: 'notes', title: 'Notes', primary: true },
  { id: 'garage', title: 'Garage' },
]
const HOST: readonly HostMenu[] = [{ id: 'host', label: 'Host', items: [{ type: 'item', id: 'quit', label: 'Quit' }] }]
const chrome = (menus: DeskChrome['menus']): DeskChrome => ({ menus, dock: [], settings: [], about: null })
const menus = (labels: readonly string[], more: Partial<HostMenu> = {}): DeskChrome['menus'] => labels.map((label, i) => ({ id: `m${i}`, label, items: [], ...more }))
const names = (list: readonly ShownMenu[]) => list.map(m => m.name)
/** The garage in front with these menus, the notes with these status menus. */
const front = (garage: DeskChrome['menus'], notes: DeskChrome['menus'] = [], hostMenus: readonly HostMenu[] = HOST) =>
  shownMenus({ notes: chrome(notes), garage: chrome(garage) }, { workspaces: WORKSPACES, current: 'garage', hostMenus })

let warn: MockInstance<typeof console.warn>
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => warn.mockRestore())
const said = () => warn.mock.calls.map(c => String(c[0]))

describe('shownMenus', () => {
  it('gives the bar’s four lists, in its order, with ids by place and whose each menu is', () => {
    const shown = front(
      [{ id: 'view', label: 'View', items: [] }, { id: 'tray', label: 'Tray', status: true, items: [] }],
      [{ id: 'sync', label: 'Sync', status: true, items: [{ type: 'item', id: 'now', label: 'Sync now' }] }],
    )
    expect(shown.host).toEqual([{ id: 'h0', workspace: null, name: 'Host', menu: { ...HOST[0], primary: true } }])
    expect(shown.app).toEqual([{ id: 'w1m0', workspace: 'garage', name: 'View', menu: { id: 'view', label: 'View', items: [] } }])
    expect(shown.appStatus).toEqual([{ id: 'w1s0', workspace: 'garage', name: 'Garage: Tray', menu: { id: 'tray', label: 'Tray', status: true, items: [] } }])
    expect(shown.status.map(m => [m.id, m.workspace, m.name, m.menu.items])).toEqual([['w0s0', 'notes', 'Notes: Sync', [{ type: 'item', id: 'now', label: 'Sync now' }]]])
  })

  it('gives the primary’s status menus once, and none of the front app’s, when the primary is in front', () => {
    const shown = shownMenus({ notes: chrome([{ id: 'app', label: 'Notes', items: [] }, { id: 's', label: 'Sync', status: true, items: [] }]) }, { workspaces: WORKSPACES, current: 'notes' })
    expect(shown.host).toEqual([])
    expect(names(shown.app)).toEqual(['Notes'])
    expect(shown.appStatus).toEqual([])
    expect(names(shown.status)).toEqual(['Notes: Sync'])
  })

  it('gives the host’s menus and no status menus with no primary, and the app’s none before its chrome comes', () => {
    const shown = shownMenus({ garage: null }, { workspaces: [{ id: 'garage', title: 'Garage' }], current: 'garage', hostMenus: HOST })
    expect(names(shown.host)).toEqual(['Host'])
    expect([shown.app, shown.appStatus, shown.status]).toEqual([[], [], []])
  })

  it('leaves out an app’s menu named like one of the host’s, however written, and says so once', () => {
    const alike = ['HOST', ' host ', 'Ｈｏｓｔ', 'Ho\u200bst', '\u202eHost']
    expect(names(front(menus([...alike, 'Hostess'])).app)).toEqual(['Hostess'])
    expect(said()).toHaveLength(alike.length)
    expect(said()[0]).toBe('Desk: Garage\'s menu "HOST" is named like one of the host\'s, so it is not shown.')
    front(menus(alike))
    expect(said()).toHaveLength(alike.length)
  })

  it('leaves out the primary’s ordinary menus named like the host’s too, and keeps status menus so named', () => {
    const shown = shownMenus({ notes: chrome([...menus(['Host ']), ...menus(['Host'], { status: true })]) }, { workspaces: WORKSPACES, current: 'notes', hostMenus: HOST })
    expect(shown.app).toEqual([])
    expect(names(shown.status)).toEqual(['Notes: Host'])
  })

  it('leaves out titles mixing alphabets within a word, and keeps one alphabet or words in different ones', () => {
    const shown = front([...menus(['Cаrs', 'Файл', 'Mail Почта', 'café']), ...menus(['Bаy', 'Ζώνη'], { status: true })], menus(['Stаtus'], { status: true }))
    expect(names(shown.app)).toEqual(['Файл', 'Mail Почта', 'café'])
    expect(names(shown.appStatus)).toEqual(['Garage: Ζώνη'])
    // The primary's status label is its own.
    expect(names(shown.status)).toEqual(['Notes: Stаtus'])
    expect(said()).toEqual([expect.stringContaining('"Cаrs" mixes letters'), expect.stringContaining('"Bаy" mixes letters')])
  })

  it('leaves out another app’s menu with a picture where it is drawn, keeps text symbols, and the primary’s pictures', () => {
    const shown = front(
      [
        ...menus(['Lifts 🚗', '\u{1f1e6}\u{1f1fa}', 'Acme™', 'Pics', 'Bad®️']),
        // A badge on an ordinary menu is not drawn, so its picture doesn't count.
        { id: 'b', label: 'Bells', badge: '🔔', items: [] },
        ...menus(['Ring 1⃣', 'Plain'], { status: true }),
        { id: 's', label: 'Queue', status: true, badge: '✅', items: [] },
      ],
      menus(['Busy 🔴'], { status: true }),
    )
    expect(names(shown.app)).toEqual(['Acme™', 'Pics', 'Bells'])
    expect(names(shown.appStatus)).toEqual(['Garage: Plain'])
    expect(names(shown.status)).toEqual(['Notes: Busy 🔴'])
    expect(said()).toHaveLength(5)
    expect(said()[0]).toBe('Desk: Garage\'s menu "Lifts 🚗" has a picture in its title, which only the primary\'s menus may, so it is not shown.')
    expect(said()[4]).toContain('label or badge')
  })

  it('shows at most three of another app’s status menus, after the other rules, says so once, and every one of the primary’s', () => {
    const many = (app: string, n: number) => menus(Array.from({ length: n }, (_, i) => `${app} ${i + 1}`), { status: true })
    const shown = front([...menus(['🔔 Ring'], { status: true }), ...many('Bay', 5)], many('Note', 5))
    expect(names(shown.appStatus)).toEqual(['Garage: Bay 1', 'Garage: Bay 2', 'Garage: Bay 3'])
    expect(names(shown.status)).toHaveLength(5)
    expect(said()).toEqual([expect.stringContaining('"🔔 Ring"'), 'Desk: Garage\'s status menus after its first 3 are not shown.'])
  })

  describe('the marks', () => {
    const marked = (label: string, icon: NonNullable<HostMenu['icon']>, badge: string, status = false): HostMenu => ({ id: label, label, icon, badge, ...(status ? { status } : {}), items: [] })

    it('drop another app’s ordinary menu to its label, and keep its status menu’s icon and badge but the microphone', () => {
      const shown = front([marked('Alerts', 'bell', '2'), marked('Mic', 'mic', '1', true), marked('Muted', 'mic-off', '3', true), marked('Doors', 'gear', '4', true)])
      expect(shown.app[0]?.menu).toEqual({ id: 'Alerts', label: 'Alerts', items: [] })
      expect(shown.appStatus.map(m => [m.menu.icon, m.menu.badge])).toEqual([[undefined, '1'], [undefined, '3'], ['gear', '4']])
      expect(shown.appStatus.every(m => !('icon' in m.menu) || m.menu.icon === 'gear')).toBe(true)
    })

    it('keep every one of the primary’s, its microphone too', () => {
      const shown = shownMenus({ notes: chrome([marked('Alerts', 'bell', '2'), marked('Mic', 'mic', '1', true)]) }, { workspaces: WORKSPACES, current: 'notes' })
      expect([shown.app[0]?.menu.icon, shown.app[0]?.menu.badge]).toEqual(['bell', '2'])
      expect([shown.status[0]?.menu.icon, shown.status[0]?.menu.badge]).toEqual(['mic', '1'])
    })

    it('make no app’s menu bold, the primary’s own menu included', () => {
      const shown = shownMenus({ notes: chrome([{ id: 'app', label: 'Notes', primary: true, items: [] }]), garage: chrome([{ id: 'app', label: 'Garage', primary: true, items: [] }]) }, { workspaces: WORKSPACES, current: 'notes', hostMenus: HOST })
      expect(shown.app.map(m => 'primary' in m.menu)).toEqual([false])
      expect(front([{ id: 'app', label: 'Garage', primary: true, items: [] }]).app.map(m => 'primary' in m.menu)).toEqual([false])
    })
  })

  describe('the bold host menu', () => {
    const host = (...marked: boolean[]): HostMenu[] => marked.map((primary, i) => ({ id: `h${i}`, label: `Host ${i}`, ...(primary ? { primary } : {}), items: [] }))
    const bold = (hostMenus: readonly HostMenu[]) => front([], [], hostMenus).host.map(m => m.menu.primary === true)

    it('is the one marked primary', () => expect(bold(host(false, false, true))).toEqual([false, false, true]))
    it('is the first when none is marked', () => expect(bold(host(false, false))).toEqual([true, false]))
    it('is the first marked when several are', () => expect(bold(host(false, true, true))).toEqual([false, true, false]))
    it('leaves the others with no primary at all', () => expect(front([], [], host(true, true)).host.map(m => 'primary' in m.menu)).toEqual([true, false]))
  })
})

describe('the core entry', () => {
  it('has shownMenus, the same one the shell entry has', () => {
    expect(shell.shownMenus).toBe(shownMenus)
  })

  it('imports no React in any of its files, nor anything outside core, so a host’s main process can load it', () => {
    const sources = readdirSync('src/core', { recursive: true }).filter(f => /\.tsx?$/.test(f)).map(f => `src/core/${f}`)
    expect(sources).toContain('src/core/menus.ts')
    // Every module it names stays in core: no package, so no React, and no other folder, which might load it (themes does).
    // Imports, re-exports, side-effect and dynamic imports alike; "@import" in a comment is not one.
    const leaves = (source: string) => [...source.matchAll(/(?<![@\w])(?:from|import)\s*\(?\s*(['"])([^'"\n]+)\1/g)].map(m => m[2] ?? '').filter(s => !s.startsWith('./'))
    for (const line of ["import { useMemo } from 'react'", "import type { ReactNode } from 'react'", "import 'react-dom/client'", "export { Desktop } from '../react/index.js'", "import { shownMenus } from '../shell/HostShell.js'", "await import('@liberation-data/desk/react')", "export { Rows } from '../themes/rows.js'"])
      expect(leaves(line), line).toHaveLength(1)
    expect(leaves("import { warnOnce } from './location.js' // an @import's sheet")).toEqual([])
    // But for the page reader a host's assistant loads (src/assist), which is core's own lazy part and names only core.
    const assist = readdirSync('src/assist', { recursive: true }).filter(f => /\.tsx?$/.test(f)).map(f => `src/assist/${f}`)
    expect(assist.flatMap(f => leaves(readFileSync(f, 'utf8')).filter(s => !s.startsWith('../core/')).map(s => `${f}: ${s}`))).toEqual([])
    // Loaded lazily, by hosted.ts alone: a static import would put the page reader in every app's core.
    const lazy = (f: string, s: string) => f === 'src/core/hosted.ts' && s === '../assist/index.js' && !/(?:from|import)\s+['"]\.\.\/assist\/index\.js['"]/.test(readFileSync(f, 'utf8'))
    expect(sources.flatMap(f => leaves(readFileSync(f, 'utf8')).filter(s => !lazy(f, s)).map(s => `${f}: ${s}`))).toEqual([])
  })
})
