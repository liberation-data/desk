// The native menus' specs, from the copies the Electron apps built on Desk carried before this module (#489).
import { describe, expect, it, vi } from 'vitest'
import type { HostMenu, HostMenuItem } from '../../src/core/hosted.js'
import {
  createNativeMenus,
  menuBarKey,
  NATIVE_ROLES,
  nativeMenuItems,
  nativeWindowTitle,
  nextZoomLevel,
  rebuildsMenuBar,
  shortcutAccelerator,
  showsSublabels,
  whileMenuClosed,
  type NativeKeyInput,
  type NativeMenuItem,
  type NativeMenusOptions,
  type NativeRole,
} from '../../src/host/index.js'
import { seeded } from '../seeded.js'

/** Mail's options: Message acts on the selection but for Send, Attach files… opens a chooser, ⌘R is Reply. */
const MAIL: Omit<NativeMenusOptions, 'platform'> = {
  name: 'Liberation Mail',
  actsOnSelection: ['Message'],
  actsOnTheWindow: ['Send'],
  choosers: [{ menu: 'file', label: 'Attach files…' }],
  reload: false,
}
const mail = (platform = 'darwin') => createNativeMenus({ platform, ...MAIL })
const noop = () => {}

describe('showsSublabels', () => {
  it('is true on a Mac from macOS 14.4, where Electron draws a sublabel', () => {
    expect(['14.4', '14.4.1', '15.0', '26.1'].map((v) => showsSublabels('darwin', v))).toEqual([true, true, true, true])
    expect(['13.6', '14.3.1', '14'].map((v) => showsSublabels('darwin', v))).toEqual([false, false, false])
    expect(showsSublabels('linux', '15.0')).toBe(false)
  })
})

describe('nativeMenuItems', () => {
  it('puts a detail under the label as a sublabel where the Mac shows one, else after it', () => {
    const item: HostMenuItem = { type: 'item', id: 'm:0:Inbox', label: 'Inbox', enabled: false, checked: true, detail: '3 unread' }
    expect(nativeMenuItems([item], noop)[0]).toMatchObject({ label: 'Inbox', sublabel: '3 unread', enabled: false, type: 'checkbox', checked: true })
    expect(nativeMenuItems([item], noop, { sublabels: false })[0]?.label).toBe('Inbox (3 unread)')
  })

  it('tells choose the id of the item clicked, keeps a separator, and doubles an &', () => {
    const choose = vi.fn()
    const [item, separator, amp] = nativeMenuItems(
      [
        { type: 'item', id: 'message:0:Reply', label: 'Reply', enabled: true, shortcut: 'mod+r' },
        { type: 'separator' },
        { type: 'item', id: 'mailbox:R&D', label: 'R&D', enabled: true },
      ],
      choose,
    )
    expect(item).toMatchObject({ label: 'Reply', enabled: true, accelerator: 'CmdOrCtrl+R' })
    expect(separator).toEqual({ type: 'separator' })
    expect(amp?.label).toBe('R&&D')
    item?.click?.()
    expect(choose).toHaveBeenCalledWith('message:0:Reply')
  })

  it('gives a shortcut the page answers itself (showOnly) no key, only its place beside the item', () => {
    const [item] = nativeMenuItems([{ type: 'item', id: 'a:0:Next', label: 'Next', enabled: true, shortcut: 'mod+alt+]', showOnly: true }], noop)
    expect(item).toMatchObject({ accelerator: 'CmdOrCtrl+Alt+]', registerAccelerator: false })
  })

  it('keeps an item checked as the page says when clicked, as Electron flips a checkbox before its click', () => {
    const [item] = nativeMenuItems([{ type: 'item', id: 'v:Threads', label: 'Threads', enabled: true, checked: true }], noop)
    const drawn = { checked: false }
    item?.click?.(drawn)
    expect(drawn.checked).toBe(true)
  })

  it('draws a header as a label nothing chooses', () => {
    const choose = vi.fn()
    const [header] = nativeMenuItems([{ type: 'header', label: 'R&D' }], choose)
    expect(header).toEqual({ label: 'R&&D', enabled: false })
  })
})

describe('opensChooser', () => {
  it('takes only the items named in choosers, by their menu’s id and label, at any place', () => {
    const menus = mail()
    expect(menus.opensChooser('file:4:Attach files…')).toBe(true)
    expect(menus.opensChooser('file:12:Attach files…')).toBe(true)
    for (const id of ['file:0:New message', 'message:2:Archive', 'window:5:Attach files…', 'file:4:', 'file:x:Attach files…', 'files:4:Attach files…', 'undefined']) {
      expect(menus.opensChooser(id), id).toBe(false)
    }
  })

  it('takes none by default', () => {
    expect(createNativeMenus({ platform: 'darwin', name: 'App' }).opensChooser('file:4:Attach files…')).toBe(false)
  })
})

const item = (id: string, label: string): HostMenuItem => ({ type: 'item', id, label, enabled: true })
const labels = (menu: NativeMenuItem | undefined) => (menu?.submenu ?? []).map((i) => i.label ?? i.role ?? i.type)
const menuOf = (bar: NativeMenuItem[] | null, label: string): NativeMenuItem[] => bar?.find((m) => m.label === label)?.submenu ?? []
const names = (items: NativeMenuItem[]) => items.map((i) => i.role ?? i.label ?? '|')
const asLabels = (l: readonly HostMenuItem[]): NativeMenuItem[] => l.map((i) => ({ label: String(i.label), click: noop }))

describe('template', () => {
  const menus: HostMenu[] = [
    { id: 'app', label: 'Mail', primary: true, items: [item('app:0', 'About Mail'), item('app:1', 'Settings…')] },
    { id: 'file', label: 'File', items: [item('file:0', 'New message')] },
    { id: 'message', label: 'Message', items: [item('message:0', 'Reply')] },
    { id: 'window', label: 'Window', items: [item('window:0', 'Minimize')] },
    { id: 'status', label: 'Connected', status: true, items: [item('status:0', 'Disconnect')] },
  ]
  const template = (list: HostMenu[], options: Partial<NativeMenusOptions> = {}) =>
    createNativeMenus({ platform: 'darwin', ...MAIL, name: 'Mail', ...options }).template({ menus: list, items: asLabels, showLog: noop })

  it('puts Desk’s About and Settings… first in the app menu, and the page’s menus among the app’s own, status menus left out', () => {
    const bar = template(menus) ?? []
    expect(bar.map((menu) => menu.label)).toEqual(['Mail', 'File', 'Edit', 'View', 'Message', 'Window'])
    expect(labels(bar[0])).toEqual(['About Mail', 'Settings…', 'separator', 'Open log file', 'separator', 'services', 'separator', 'hide', 'hideOthers', 'unhide', 'separator', 'quit'])
    // The page's Minimize gives way to the system's.
    expect(labels(bar[5])).toEqual(['minimize', 'zoom', 'separator', 'front', 'separator', 'window'])
  })

  it('puts the page’s Help last, after Window, as the system’s Help menu (desk#504)', () => {
    const help: HostMenu = { id: 'help', label: 'Help', items: [item('help:0', 'Fornax4j on the web')] }
    const bar = template([...menus.slice(0, 3), help, ...menus.slice(3)]) ?? []
    expect(bar.map((menu) => menu.label)).toEqual(['Mail', 'File', 'Edit', 'View', 'Message', 'Window', 'Help'])
    expect(bar.at(-1)?.role).toBe('help')
    expect(labels(bar.at(-1))).toEqual(['Fornax4j on the web'])
  })

  it('has the app’s own menus, with the system’s About, before the page has sent any', () => {
    const bar = template([]) ?? []
    expect(bar.map((menu) => menu.label)).toEqual(['Mail', 'Edit', 'View', 'Window'])
    expect(labels(bar[0])[0]).toBe('about')
  })

  it('has no Open log file without showLog', () => {
    const bar = createNativeMenus({ platform: 'darwin', name: 'App' }).template({ menus: [], items: asLabels })
    expect(labels(bar?.[0])).toEqual(['about', 'separator', 'services', 'separator', 'hide', 'hideOthers', 'unhide', 'separator', 'quit'])
  })

  it('opens the log file from the app menu', () => {
    const showLog = vi.fn()
    const bar = createNativeMenus({ platform: 'darwin', name: 'App' }).template({ menus: [], items: asLabels, showLog })
    bar?.[0]?.submenu?.find((i) => i.label === 'Open log file')?.click?.()
    expect(showLog).toHaveBeenCalledTimes(1)
  })

  it('gives View no Reload with reload: false, whose ⌘R and ⇧⌘R are Mail’s Reply and Reply all', () => {
    const roles = names(menuOf(template([]), 'View'))
    expect(roles).toEqual(['toggleDevTools', '|', 'togglefullscreen'])
  })

  it('gives a plain app Reload and Force Reload, and no zoom: its ⌘=, ⌘- and ⌘0 are Desk’s text size', () => {
    const bar = createNativeMenus({ platform: 'darwin', name: 'App' }).template({ menus: [], items: asLabels })
    expect(names(menuOf(bar, 'View'))).toEqual(['reload', 'forceReload', 'toggleDevTools', '|', 'togglefullscreen'])
  })

  it('gives View Electron’s zoom with zoomRoles, as Drivine Studio’s has it', () => {
    const bar = createNativeMenus({ platform: 'darwin', name: 'App', zoomRoles: true }).template({ menus: [], items: asLabels })
    expect(names(menuOf(bar, 'View'))).toEqual(['reload', 'forceReload', 'toggleDevTools', '|', 'resetZoom', 'zoomIn', 'zoomOut', '|', 'togglefullscreen'])
  })

  it('keeps a role’s key from a page item of its name that has none: Zoom out keeps ⌘-, Copy keeps ⌘C in a field', () => {
    const page: HostMenu[] = [
      { id: 'edit', label: 'Edit', items: [{ type: 'item', id: 'edit:0:Copy', label: 'Copy', enabled: true }] },
      { id: 'view', label: 'View', items: [{ type: 'item', id: 'view:0:Zoom out', label: 'Zoom out', enabled: true }] },
    ]
    for (const inTextField of [false, true]) {
      const bar = createNativeMenus({ platform: 'darwin', name: 'App', zoomRoles: true }).template({ menus: page, items: (l) => nativeMenuItems(l, noop), inTextField })
      expect(names(menuOf(bar, 'Edit'))).toEqual(['undo', 'redo', '|', 'cut', 'copy', 'paste', 'pasteAndMatchStyle', 'delete', 'selectAll'])
      expect(names(menuOf(bar, 'View'))).toEqual(['reload', 'forceReload', 'toggleDevTools', '|', 'resetZoom', 'zoomIn', 'zoomOut', '|', 'togglefullscreen'])
    }
  })

  it('takes a page item’s ⌘R away while the bar has Reload, which keeps it', () => {
    const reply: HostMenu = { id: 'message', label: 'Message', items: [{ type: 'item', id: 'message:0:Reply', label: 'Reply', enabled: true, shortcut: 'mod+r' }] }
    const build = (reload: boolean) => createNativeMenus({ platform: 'darwin', name: 'App', reload }).template({ menus: [reply], items: (l) => nativeMenuItems(l, noop) })
    expect(menuOf(build(true), 'Message')[0]?.accelerator).toBeUndefined()
    expect(menuOf(build(false), 'Message')[0]?.accelerator).toBe('CmdOrCtrl+R')
  })

  for (const platform of ['linux', 'win32']) {
    it(`has no native bar on ${platform}: the page draws Desk’s, the only Edit and View`, () => {
      expect(createNativeMenus({ platform, name: 'App' }).template({ menus, items: asLabels })).toBeNull()
    })
  }
})

describe('shortcutAccelerator', () => {
  it('reads Desk’s shortcuts as Electron’s accelerators', () => {
    expect(shortcutAccelerator('mod+shift+v')).toBe('CmdOrCtrl+Shift+V')
    expect(shortcutAccelerator('mod+alt+shift+v')).toBe('CmdOrCtrl+Alt+Shift+V')
    expect(shortcutAccelerator('mod+comma')).toBe('CmdOrCtrl+,')
    expect(shortcutAccelerator('mod+ctrl+a')).toBe('CmdOrCtrl+Ctrl+A')
    expect(shortcutAccelerator('mod+alt+arrowright')).toBe('CmdOrCtrl+Alt+Right')
    expect(shortcutAccelerator('mod+backspace')).toBe('CmdOrCtrl+Backspace')
    expect(shortcutAccelerator("mod+alt+'")).toBe("CmdOrCtrl+Alt+'")
    expect(shortcutAccelerator('mod++')).toBe('CmdOrCtrl+Plus')
    expect(shortcutAccelerator('super+mod+arrowleft')).toBe('CmdOrCtrl+Left')
    expect(shortcutAccelerator('f11')).toBe('F11')
    expect(shortcutAccelerator('mod+scrollwheel')).toBeUndefined()
  })

  it('reads a key by the names Desk’s own shortcuts give it (parseShortcut), and + alone as the + key', () => {
    expect(shortcutAccelerator('mod+esc')).toBe('CmdOrCtrl+Escape')
    expect(shortcutAccelerator('mod+escape')).toBe('CmdOrCtrl+Escape')
    expect(shortcutAccelerator('mod+return')).toBe('CmdOrCtrl+Return')
    expect(shortcutAccelerator('mod+enter')).toBe('CmdOrCtrl+Return')
    expect(shortcutAccelerator('mod+shift+space')).toBe('CmdOrCtrl+Shift+Space')
    expect(shortcutAccelerator('ctrl+backquote')).toBe('Ctrl+`')
    expect(shortcutAccelerator('Mod+Shift+V')).toBe('CmdOrCtrl+Shift+V')
    expect(shortcutAccelerator('mod+shift++')).toBe('CmdOrCtrl+Shift+Plus')
    expect(shortcutAccelerator('+')).toBe('Plus')
    expect(shortcutAccelerator('mod+')).toBeUndefined()
  })

  it('gives none for a key outside ASCII, which Electron refuses', () => {
    expect(shortcutAccelerator('mod+é')).toBeUndefined()
    expect(shortcutAccelerator('mod+ß')).toBeUndefined()
  })
})

/*
 * Mail's page menus as Desk's HostedMenuBar publishes them on a Mac (About and Settings… placed by Desk): with a
 * message's body in focus (editing), Mail's Undo is off and the editor's pastes are on; elsewhere the other way.
 */
function mailMenus(editing: boolean): HostMenu[] {
  let n = 0
  const it = (menu: string, label: string, shortcut?: string, extra: Partial<HostMenuItem> = {}): HostMenuItem => ({
    type: 'item',
    id: `${menu}:${n++}:${label}`,
    label,
    enabled: true,
    ...(shortcut ? { shortcut } : {}),
    ...extra,
  })
  const sep: HostMenuItem = { type: 'separator' }
  return [
    { id: 'app', label: 'Liberation Mail', primary: true, items: [it('app', 'About Liberation Mail'), sep, it('app', 'Settings…', 'mod+comma')] },
    { id: 'file', label: 'File', items: [it('file', 'New message', 'mod+n'), sep, it('file', 'Close window', 'mod+w')] },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        it('edit', editing ? 'Undo' : 'Undo Archive', 'mod+z', { enabled: !editing }),
        sep,
        it('edit', 'Paste and match style', 'mod+alt+shift+v', { enabled: editing }),
        it('edit', 'Paste as quotation', 'mod+shift+v', { enabled: editing }),
        sep,
        it('edit', 'Find in mail…', 'mod+alt+f'),
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        it('view', 'Show unread only', 'mod+shift+u', { checked: false }),
        it('view', 'Media', 'mod+alt+t'),
        sep,
        it('view', 'Show Bcc field', 'mod+alt+b', { checked: false, enabled: editing }),
        sep,
        it('view', 'Expand all messages', 'mod+alt+arrowright'),
        it('view', 'Collapse all messages', 'mod+alt+arrowleft'),
        sep,
        it('view', 'Make text bigger', 'mod+=', { showOnly: true }),
        it('view', 'Default text size', 'mod+0', { showOnly: true }),
        sep,
        it('view', 'Zoom out'),
      ],
    },
    { id: 'format', label: 'Format', items: [it('format', 'Bold', 'mod+b'), it('format', 'Italic', 'mod+i'), sep, it('format', 'Increase quote level', "mod+'")] },
    {
      id: 'message',
      label: 'Message',
      items: [
        it('message', 'Send', 'mod+shift+d', { enabled: editing }),
        sep,
        it('message', 'Reply', 'mod+r'),
        it('message', 'Reply all', 'mod+shift+r'),
        it('message', 'Archive', 'mod+ctrl+a'),
        it('message', 'Move to Trash', 'mod+backspace'),
      ],
    },
    { id: 'window', label: 'Window', items: [it('window', 'Minimize', 'mod+m'), it('window', 'Zoom'), it('window', 'Arrange', 'mod+alt+a'), sep, it('window', 'Liberation Mail', 'mod+alt+0')] },
  ]
}

const mailBar = (menus: HostMenu[], inTextField = false, choose: (id: string) => void = noop, platform = 'darwin') =>
  mail(platform).template({ menus, items: (list) => nativeMenuItems(list, choose), showLog: noop, inTextField })

describe('the menu bar on each platform: one Edit, one View', () => {
  const build = (platform: string, editing: boolean) => {
    const chosen: string[] = []
    return { bar: mailBar(mailMenus(editing), false, (id) => chosen.push(id), platform), chosen }
  }
  // Each page item's id, by choosing every item the bar holds that isn't a role.
  const pageIds = ({ bar, chosen }: ReturnType<typeof build>) => {
    chosen.length = 0
    for (const i of (bar ?? []).flatMap((menu) => menu.submenu ?? [])) if (!i.role && i.click && i.label !== 'Open log file') i.click()
    return [...chosen]
  }
  // On a Mac: Cmd, Option, Control, Shift and the key, in any order and spelling.
  const keyOf = (i: NativeMenuItem) => {
    const acc = i.accelerator ?? (i.role ? NATIVE_ROLES[i.role]?.accelerator : undefined)
    if (!acc) return null
    const parts = acc.split('+')
    const key = (parts.pop() ?? '').toUpperCase()
    return [...new Set(parts.map((p) => (/^(cmdorctrl|command|cmd)$/i.test(p) ? 'cmd' : /^(control|ctrl)$/i.test(p) ? 'ctrl' : p.toLowerCase())))].sort().concat(key).join('+')
  }

  for (const editing of [false, true]) {
    describe(`darwin, ${editing ? 'in a message’s body' : 'in the message list'}`, () => {
      const built = build('darwin', editing)
      const bar = built.bar ?? []

      it('has one of each menu: the app’s, File, Edit, View, Format, Message, Window', () => {
        expect(bar.map((m) => m.label)).toEqual(['Liberation Mail', 'File', 'Edit', 'View', 'Format', 'Message', 'Window'])
      })

      it('puts each of the page’s items in the bar once', () => {
        const ids = pageIds(built)
        expect(new Set(ids).size).toBe(ids.length)
        // All but the page's items that a role stands for while the page can't do them, and Window's Minimize and
        // Zoom, which always give way to the system's.
        const standIn = [editing ? 'Undo' : 'Paste and match style', 'Minimize', 'Zoom']
        const all = mailMenus(editing)
          .flatMap((m) => m.items)
          .filter((i) => i.type === 'item' && !standIn.includes(String(i.label)))
          .map((i) => String(i.id))
        expect(ids.sort()).toEqual(all.sort())
      })

      it('has the system’s editing roles in Edit, with the page’s items where Apple Mail has them', () => {
        expect(names(menuOf(bar, 'Edit'))).toEqual(
          editing
            ? ['undo', 'redo', '|', 'cut', 'copy', 'paste', 'Paste and match style', 'Paste as quotation', 'delete', 'selectAll', '|', 'Find in mail…']
            : ['Undo Archive', 'redo', '|', 'cut', 'copy', 'paste', 'pasteAndMatchStyle', 'Paste as quotation', 'delete', 'selectAll', '|', 'Find in mail…'],
        )
        expect(menuOf(bar, 'Edit').find((i) => i.label === 'Paste as quotation')).toMatchObject({ accelerator: 'CmdOrCtrl+Shift+V', enabled: editing })
      })

      it('has the page’s View items first, then the app’s developer tools and full screen', () => {
        expect(names(menuOf(bar, 'View'))).toEqual([
          'Show unread only', 'Media', '|', 'Show Bcc field', '|', 'Expand all messages', 'Collapse all messages', '|',
          'Make text bigger', 'Default text size', '|', 'Zoom out', '|',
          'toggleDevTools', '|', 'togglefullscreen',
        ])
      })

      it('gives each key to one item in the whole bar', () => {
        const keys = bar.flatMap((m) => m.submenu ?? []).map(keyOf).filter(Boolean)
        expect(keys.length).toBeGreaterThan(20)
        expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([])
      })

      it('has one Minimize (⌘M) and one Zoom in Window, the system’s, then the page’s items, Bring All to Front and the window list', () => {
        const window = menuOf(bar, 'Window')
        expect(names(window)).toEqual(['minimize', 'zoom', 'Arrange', '|', 'Liberation Mail', '|', 'front', '|', 'window'])
        expect(window.filter((i) => /^minimize$/i.test(i.role ?? i.label ?? ''))).toEqual([{ role: 'minimize' }])
        expect(window.filter((i) => /^(zoom|maximize)$/i.test(i.role ?? i.label ?? ''))).toEqual([{ role: 'zoom' }])
        // ⌘M is the role's, the system's Minimize, and no page item's anywhere in the bar.
        expect(bar.flatMap((m) => m.submenu ?? []).filter((i) => keyOf(i) === 'cmd+M')).toEqual([{ role: 'minimize' }])
        expect(window.find((i) => i.label === 'Arrange')).toMatchObject({ accelerator: 'CmdOrCtrl+Alt+A' })
      })
    })
  }

  for (const platform of ['linux', 'win32']) {
    it(`has no native bar on ${platform}: the page draws Desk’s, the only Edit and View`, () => {
      expect(build(platform, false).bar).toBeNull()
    })
  }
})

it('with only the page’s app menu and Window, keeps the system’s Edit and View, and ⌘W in Window', () => {
  const closeWindow: HostMenuItem = { type: 'item', id: 'Close window', label: 'Close window', enabled: true, shortcut: 'mod+w' }
  const menus = mailMenus(false)
    .filter((m) => ['app', 'window'].includes(m.id))
    .map((m) => (m.id === 'window' ? { ...m, items: [closeWindow, ...m.items] } : m))
  for (const inTextField of [false, true]) {
    const bar = mailBar(menus, inTextField) ?? []
    expect(bar.map((m) => m.label)).toEqual(['Liberation Mail', 'Edit', 'View', 'Window'])
    expect(names(menuOf(bar, 'Edit'))).toEqual(['undo', 'redo', '|', 'cut', 'copy', 'paste', 'pasteAndMatchStyle', 'delete', 'selectAll'])
    expect(names(menuOf(bar, 'View'))).toEqual(['toggleDevTools', '|', 'togglefullscreen'])
    expect(names(menuOf(bar, 'Window'))).toEqual(['minimize', 'zoom', 'Close window', 'Arrange', '|', 'Liberation Mail', '|', 'front', '|', 'window'])
    expect(menuOf(bar, 'Window').find((i) => i.label === 'Close window')).toMatchObject({ accelerator: 'CmdOrCtrl+W' })
  }
})

it('gives the page’s Help items the bar’s key rules, and keeps a Help with no items last (desk#504)', () => {
  const key = (id: string, label: string, shortcut: string): HostMenuItem => ({ ...item(id, label), shortcut })
  const help: HostMenu = { id: 'help', label: 'Help', items: [key('help:0:Quit help', 'Quit help', 'mod+q'), key('help:1:Back', 'Back', 'mod+arrowleft'), key('help:2:Tips', 'Tips', 'mod+shift+/')] }
  const keys = (inTextField: boolean) => menuOf(mailBar([help], inTextField), 'Help').map((i) => i.accelerator ?? null)
  // ⌘Q is Quit's, the role's first; in a field ⌘← is the field's.
  expect(keys(false)).toEqual([null, 'CmdOrCtrl+Left', 'CmdOrCtrl+Shift+/'])
  expect(keys(true)).toEqual([null, null, 'CmdOrCtrl+Shift+/'])
  const empty = mailBar([{ id: 'help', label: 'Help', items: [] }]) ?? []
  expect(empty.at(-1)).toEqual({ label: 'Help', role: 'help', submenu: [] })
})

it('keeps a page header named like a role, which stands in for none', () => {
  const menus: HostMenu[] = [{ id: 'window', label: 'Window', items: [{ type: 'header', label: 'Zoom' }, item('window:0:Arrange', 'Arrange')] }]
  expect(names(menuOf(mailBar(menus), 'Window'))).toEqual(['minimize', 'zoom', '|', 'Zoom', 'Arrange', '|', 'front', '|', 'window'])
})

it('puts the page’s other Window items after the system’s Minimize and Zoom, whichever of them the page lists', () => {
  const minimize: HostMenuItem = { type: 'item', id: 'window:0:Minimize', label: 'Minimize', enabled: true, shortcut: 'mod+m' }
  const zoom = item('window:1:Zoom', 'Zoom')
  const arrange = item('window:2:Arrange', 'Arrange')
  for (const items of [[minimize, arrange], [zoom, arrange, minimize]]) {
    const menus: HostMenu[] = [{ id: 'window', label: 'Window', items }]
    expect(names(menuOf(mailBar(menus), 'Window'))).toEqual(['minimize', 'zoom', 'Arrange', '|', 'front', '|', 'window'])
  }
})

/*
 * ITEM AND ROLE (matchRole): one row a case, each built out of a text field and in one. 'role': only the role stands
 * there; 'item': only the page's item, in the role's place; 'apart': both, as the item is not the role.
 */
describe('a page item and a role: which stands in the role’s place', () => {
  type Row = {
    readonly case: string
    readonly menu: 'Edit' | 'View' | 'Window'
    readonly role: string
    readonly item: Partial<HostMenuItem>
    readonly sublabels?: boolean
    readonly out: 'role' | 'item' | 'apart'
    readonly inField: 'role' | 'item' | 'apart'
  }
  const ROWS: Row[] = [
    { case: 'on its key, enabled: the page’s (Undo Archive); in a field the field’s', menu: 'Edit', role: 'undo', item: { label: 'Undo Archive', shortcut: 'mod+z' }, out: 'item', inField: 'role' },
    { case: 'on its key, disabled: the role', menu: 'Edit', role: 'undo', item: { label: 'Undo', shortcut: 'mod+z', enabled: false }, out: 'role', inField: 'role' },
    { case: 'on its key, which no field uses: the page’s in a field too', menu: 'Edit', role: 'pasteAndMatchStyle', item: { label: 'Paste and match style', shortcut: 'mod+alt+shift+v' }, out: 'item', inField: 'item' },
    { case: 'its name on another key is another item', menu: 'Edit', role: 'copy', item: { label: 'Copy', shortcut: 'mod+shift+c' }, out: 'apart', inField: 'apart' },
    { case: 'another name on another key is another item', menu: 'Edit', role: 'copy', item: { label: 'Copy link', shortcut: 'mod+alt+c' }, out: 'apart', inField: 'apart' },
    { case: 'hole 3: its name with no key gives a keyed role its place (Copy keeps ⌘C)', menu: 'Edit', role: 'copy', item: { label: 'Copy' }, out: 'role', inField: 'role' },
    { case: 'hole 3: Zoom out with no key keeps ⌘-', menu: 'View', role: 'zoomOut', item: { label: 'Zoom out' }, out: 'role', inField: 'role' },
    { case: 'its name in any case, with no key, where the role has none: the page’s', menu: 'Edit', role: 'delete', item: { label: 'delete' }, out: 'item', inField: 'item' },
    { case: 'hole 4: its name with the detail after it is still its name', menu: 'Edit', role: 'delete', item: { label: 'Delete', detail: '3 messages' }, sublabels: false, out: 'item', inField: 'item' },
    { case: 'its name, disabled: the role', menu: 'Edit', role: 'delete', item: { label: 'Delete', enabled: false }, out: 'role', inField: 'role' },
    { case: 'its name on a key, where the role has none: the page’s; in a field the field’s', menu: 'Edit', role: 'delete', item: { label: 'Delete', shortcut: 'mod+backspace' }, out: 'item', inField: 'role' },
    { case: 'Window: the role always (Minimize ⌘M)', menu: 'Window', role: 'minimize', item: { label: 'Minimize', shortcut: 'mod+m' }, out: 'role', inField: 'role' },
    { case: 'Window: Zoom with no key', menu: 'Window', role: 'zoom', item: { label: 'Zoom' }, out: 'role', inField: 'role' },
    { case: 'Window: Zoom on a key of its own is still Zoom', menu: 'Window', role: 'zoom', item: { label: 'Zoom', shortcut: 'mod+ctrl+z' }, out: 'role', inField: 'role' },
    { case: 'hole 4: Window’s Zoom with its detail after it', menu: 'Window', role: 'zoom', item: { label: 'Zoom', detail: '2 windows' }, sublabels: false, out: 'role', inField: 'role' },
    { case: 'hole 4: Maximize, Zoom’s alias, with its detail after it', menu: 'Window', role: 'zoom', item: { label: 'Maximize', detail: 'this window' }, sublabels: false, out: 'role', inField: 'role' },
    { case: 'with its detail as a sublabel', menu: 'Window', role: 'zoom', item: { label: 'Zoom', detail: '2 windows' }, out: 'role', inField: 'role' },
    { case: 'hole 2: a header named like a role is no role', menu: 'Window', role: 'zoom', item: { type: 'header', label: 'Zoom' }, out: 'apart', inField: 'apart' },
    { case: 'hole 2: nor in Edit', menu: 'Edit', role: 'copy', item: { type: 'header', label: 'Copy' }, out: 'apart', inField: 'apart' },
  ]
  const app = createNativeMenus({ platform: 'darwin', name: 'App', zoomRoles: true })

  for (const row of ROWS) {
    for (const inTextField of [false, true]) {
      it(`${row.case}${inTextField ? ', in a field' : ''}`, () => {
        const page = { type: 'item', id: `${row.menu}:0`, enabled: true, ...row.item } as HostMenuItem
        const menus: HostMenu[] = [{ id: row.menu.toLowerCase(), label: row.menu, items: [page] }]
        const bar = app.template({ menus, items: (l) => nativeMenuItems(l, noop, { sublabels: row.sublabels ?? true }), inTextField })
        const menu = menuOf(bar, row.menu)
        const hasRole = menu.some((i) => i.role === row.role)
        const ours = menu.filter((i) => !i.role && i.type !== 'separator')
        const outcome = hasRole && ours.length ? 'apart' : hasRole ? 'role' : 'item'
        expect(outcome).toBe(inTextField ? row.inField : row.out)
        expect(ours.length).toBeLessThanOrEqual(1)
        // The item in the role's place is where the role was, with its own key.
        if (outcome === 'item') {
          expect(menu.indexOf(ours[0] as NativeMenuItem)).toBe(names(menuOf(app.template({ menus: [], items: asLabels }), row.menu)).indexOf(row.role))
          expect(ours[0]?.accelerator).toBe(row.item.shortcut ? shortcutAccelerator(row.item.shortcut) : undefined)
        }
      })
    }
  }

  it('hole 1: an item of actsOnTheWindow keeps its key in a field, its detail after or under its label', () => {
    for (const sublabels of [false, true]) {
      const menus: HostMenu[] = [{ id: 'message', label: 'Message', items: [{ type: 'item', id: 'message:0:Send', label: 'Send', detail: 'to 3', enabled: true, shortcut: 'mod+shift+d' }] }]
      const built = mail().template({ menus, items: (l) => nativeMenuItems(l, noop, { sublabels }), inTextField: true })
      expect(menuOf(built, 'Message')[0]).toMatchObject({ label: sublabels ? 'Send' : 'Send (to 3)', accelerator: 'CmdOrCtrl+Shift+D' })
    }
  })

  it('lets a page item on the role’s key stand in for it whatever comes before it: a keyless item of its name follows', () => {
    const copy: HostMenuItem = { type: 'item', id: 'edit:0:Copy', label: 'Copy', enabled: true }
    const markdown: HostMenuItem = { type: 'item', id: 'edit:1:Copy as Markdown', label: 'Copy as Markdown', enabled: true, shortcut: 'mod+c' }
    for (const order of [[copy, markdown], [markdown, copy]]) {
      const bar = app.template({ menus: [{ id: 'edit', label: 'Edit', items: order }], items: (l) => nativeMenuItems(l, noop) })
      const edit = menuOf(bar, 'Edit')
      expect(names(edit).slice(3, 6)).toEqual(['cut', 'Copy as Markdown', 'Copy'])
      expect(edit.find((i) => i.label === 'Copy as Markdown')?.accelerator).toBe('CmdOrCtrl+C')
    }
  })

  it('gives a page item named for one role and on another’s key the keyed role’s place, whatever comes before it: Delete ⌘A is Select All', () => {
    // Seeds 1184, 3295, 3352 and 4039 of the random run: Delete ⌘A stood in Delete's place and lost ⌘A to Select All,
    // unless a Delete with no key came first and took that place.
    const keyless: HostMenuItem = { type: 'item', id: 'edit:0:Delete', label: 'Delete', enabled: true }
    const onA: HostMenuItem = { type: 'item', id: 'edit:1:Delete', label: 'Delete', enabled: true, shortcut: 'mod+a' }
    for (const order of [[keyless, onA], [onA, keyless], [onA]]) {
      const edit = menuOf(app.template({ menus: [{ id: 'edit', label: 'Edit', items: order }], items: (l) => nativeMenuItems(l, noop) }), 'Edit')
      expect(edit.filter((i) => i.role === 'selectAll')).toEqual([])
      expect(edit.at(-1)).toMatchObject({ label: 'Delete', accelerator: 'CmdOrCtrl+A' })
      expect(names(edit).filter((n) => n === 'delete' || n === 'Delete')).toHaveLength(2)
    }
  })

  it('gives each page item the role it is, whatever another item on its key does: Delete ⌘A is Select All after a Select All ⌘A too', () => {
    // Two page items on one key are the page's to sort out, but neither is Delete: the system's Delete stays.
    const selectAll: HostMenuItem = { type: 'item', id: 'edit:0:Select All', label: 'Select All', enabled: true, shortcut: 'mod+a' }
    const onA: HostMenuItem = { type: 'item', id: 'edit:1:Delete', label: 'Delete', enabled: true, shortcut: 'mod+a' }
    for (const order of [[selectAll, onA], [onA, selectAll]]) {
      const edit = menuOf(app.template({ menus: [{ id: 'edit', label: 'Edit', items: order }], items: (l) => nativeMenuItems(l, noop) }), 'Edit')
      expect(edit.filter((i) => i.role === 'delete')).toEqual([{ role: 'delete' }])
      expect(edit.filter((i) => i.role === 'selectAll')).toEqual([])
      expect(edit.slice(-2).map((i) => i.label)).toEqual(order.map((i) => i.label))
    }
  })
})

/*
 * Focus in a text field (search, a compose field, a message's body). Electron gives the page a key first and the menu
 * only what the page leaves unhandled: a key the field doesn't take reaches the bar.
 */
describe('the menu bar while typing in a text field', () => {
  const bar = (menus: HostMenu[], inTextField = true) => mailBar(menus, inTextField) ?? []
  const all = (b: NativeMenuItem[]) => b.flatMap((m) => (m.submenu ?? []).map((i) => ({ menu: m.label, item: i })))
  const TEXT_KEYS = ['Cmd+A', 'Cmd+Z', 'Shift+Cmd+Z', 'Cmd+X', 'Cmd+C', 'Cmd+V', 'Cmd+Backspace', 'Alt+Backspace', 'Cmd+Left', 'Cmd+Right', 'Alt+Left', 'Alt+Right', 'Return', 'Delete', 'Backspace']
  const norm = (acc: string) =>
    acc
      .split('+')
      .map((p) => p.toLowerCase().replace(/^(cmdorctrl|command)$/, 'cmd'))
      .sort()
      .join('+')

  for (const editing of [false, true]) {
    it(`leaves no item acting on the selection a key, and no page item a key the field uses (${editing ? 'body' : 'search'})`, () => {
      const items = all(bar(mailMenus(editing)))
      for (const { item: i } of items.filter(({ menu, item: i }) => menu === 'Message' && i.label && i.label !== 'Send')) {
        expect(i.accelerator, i.label).toBeUndefined()
        expect(i.enabled, i.label).toBe(true)
      }
      const pageKeys = items.filter(({ item: i }) => !i.role && i.accelerator).map(({ item: i }) => norm(String(i.accelerator)))
      for (const key of TEXT_KEYS) expect(pageKeys, key).not.toContain(norm(key))
      // The field keeps the system's own: the roles still have theirs.
      expect(items.find(({ item: i }) => i.role === 'undo')).toBeDefined()
      expect(items.find(({ item: i }) => i.role === 'selectAll')).toBeDefined()
    })
  }

  it('keeps an item of actsOnTheWindow its key in a field (Send, ⇧⌘D): it acts on the message being written, not the selection', () => {
    for (const inField of [true, false]) {
      const message = menuOf(bar(mailMenus(true), inField), 'Message')
      expect(message[0]).toMatchObject({ label: 'Send', accelerator: 'CmdOrCtrl+Shift+D', enabled: true })
      expect(message[1]).toEqual({ type: 'separator' })
      // Reply's goes in a field still: it would answer the message selected behind the one being written.
      expect(message.find((i) => i.label === 'Reply')?.accelerator).toBe(inField ? undefined : 'CmdOrCtrl+R')
    }
  })

  it('leaves a menu not in actsOnSelection its keys in a field, as a plain app has none there', () => {
    const plainApp = createNativeMenus({ platform: 'darwin', name: 'Liberation Mail', reload: false })
    const message = menuOf(plainApp.template({ menus: mailMenus(true), items: (l) => nativeMenuItems(l, noop), inTextField: true }), 'Message')
    expect(message.find((i) => i.label === 'Reply')?.accelerator).toBe('CmdOrCtrl+R')
    // A key a field uses goes all the same.
    expect(message.find((i) => i.label === 'Move to Trash')?.accelerator).toBeUndefined()
  })

  it('matches actsOnSelection and actsOnTheWindow by the label as given, an & included', () => {
    const menus: HostMenu[] = [{ id: 'q', label: 'Q&A', items: [{ type: 'item', id: 'q:0:Ask', label: 'Ask', enabled: true, shortcut: 'mod+shift+k' }, { type: 'item', id: 'q:1:R&D', label: 'R&D', enabled: true, shortcut: 'mod+shift+j' }] }]
    const qa = createNativeMenus({ platform: 'darwin', name: 'App', actsOnSelection: ['Q&A'], actsOnTheWindow: ['R&D'] })
    const menu = menuOf(qa.template({ menus, items: (l) => nativeMenuItems(l, noop), inTextField: true }), 'Q&&A')
    expect(menu.map((i) => i.accelerator)).toEqual([undefined, 'CmdOrCtrl+Shift+J'])
  })

  it('keeps View › Show Bcc field’s key (⌥⌘B) in a field: it acts on the message being written', () => {
    for (const inField of [true, false]) {
      expect(menuOf(bar(mailMenus(true), inField), 'View').find((i) => i.label === 'Show Bcc field')).toMatchObject({ accelerator: 'CmdOrCtrl+Alt+B', type: 'checkbox', checked: false })
    }
  })

  it('keeps the keys of items that act on the field or the app (Bold, Paste as quotation, Settings…)', () => {
    const items = all(bar(mailMenus(true))).map(({ item: i }) => i)
    expect(items.find((i) => i.label === 'Bold')?.accelerator).toBe('CmdOrCtrl+B')
    expect(items.find((i) => i.label === 'Paste as quotation')?.accelerator).toBe('CmdOrCtrl+Shift+V')
    expect(items.find((i) => i.label === 'Settings…')?.accelerator).toBe('CmdOrCtrl+,')
  })

  it('never lets a page item take an editing role’s key from the field, even one left enabled', () => {
    // Undo Archive enabled, as if the page forgot the field.
    expect(names(menuOf(bar(mailMenus(false)), 'Edit'))[0]).toBe('undo')
  })

  it('lets the editor’s Paste and match style stand in for the role in a message’s body: no field uses its key', () => {
    expect(names(menuOf(bar(mailMenus(true)), 'Edit'))).toEqual(['undo', 'redo', '|', 'cut', 'copy', 'paste', 'Paste and match style', 'Paste as quotation', 'delete', 'selectAll', '|', 'Find in mail…'])
  })

  it('draws the Window menu the same in a field as outside it: one Minimize (⌘M) and one Zoom, the system’s', () => {
    for (const editing of [false, true]) {
      // Each item as drawn (its click, a new function each build, left out).
      const drawn = (b: NativeMenuItem[]) => JSON.stringify(menuOf(b, 'Window'))
      expect(drawn(bar(mailMenus(editing)))).toBe(drawn(bar(mailMenus(editing), false)))
      expect(names(menuOf(bar(mailMenus(editing)), 'Window'))).toEqual(['minimize', 'zoom', 'Arrange', '|', 'Liberation Mail', '|', 'front', '|', 'window'])
    }
  })

  it('lets a page’s Maximize, Desk’s name for Zoom in another look, give way to the system’s Zoom too', () => {
    const menus: HostMenu[] = [
      {
        id: 'window',
        label: 'Window',
        items: [
          { type: 'item', id: 'window:0', label: 'Minimize', enabled: true, shortcut: 'mod+m' },
          { type: 'item', id: 'window:1', label: 'Maximize', enabled: true },
          { type: 'item', id: 'window:2', label: 'Arrange', enabled: true, shortcut: 'mod+alt+a' },
        ],
      },
    ]
    expect(names(menuOf(bar(menus, false), 'Window'))).toEqual(['minimize', 'zoom', 'Arrange', '|', 'front', '|', 'window'])
  })

  it('gives the items their keys back outside a field', () => {
    const items = all(bar(mailMenus(false), false)).map(({ item: i }) => i)
    expect(items.find((i) => i.label === 'Move to Trash')?.accelerator).toBe('CmdOrCtrl+Backspace')
    expect(items.find((i) => i.label === 'Archive')?.accelerator).toBe('CmdOrCtrl+Ctrl+A')
  })
})

describe('rebuildsMenuBar', () => {
  it('builds the bar again only when the window or its menus change', () => {
    const win = {}
    const drawn = { win, bar: '[bar]' }
    expect(rebuildsMenuBar(drawn, { win: {}, bar: '[bar]' })).toBe(true)
    expect(rebuildsMenuBar(drawn, { win, bar: '[other]' })).toBe(true)
    expect(rebuildsMenuBar(drawn, { win, bar: '[bar]' })).toBe(false)
  })

  it('builds it again when focus moves into or out of a text field, and only then', () => {
    const win = {}
    const drawn = { win, bar: '[bar]', inTextField: false }
    expect(rebuildsMenuBar(drawn, { win, bar: '[bar]', inTextField: true })).toBe(true)
    expect(rebuildsMenuBar({ ...drawn, inTextField: true }, { win, bar: '[bar]', inTextField: false })).toBe(true)
    expect(rebuildsMenuBar(drawn, { win, bar: '[bar]', inTextField: false })).toBe(false)
  })

  it('builds nothing when only a status menu changed: menuBarKey leaves them out', () => {
    const status = (label: string): HostMenu => ({ id: 'status', label, status: true, items: [] })
    const file: HostMenu = { id: 'file', label: 'File', items: [item('file:0:New', 'New')] }
    const win = {}
    expect(menuBarKey([file, status('Connected')])).toBe(menuBarKey([file, status('Disconnected')]))
    expect(rebuildsMenuBar({ win, bar: menuBarKey([file, status('Connected')]) }, { win, bar: menuBarKey([file, status('Disconnected')]) })).toBe(false)
    expect(menuBarKey([file])).not.toBe(menuBarKey([]))
  })
})

describe('whileMenuClosed', () => {
  const setup = () => {
    const applied: string[] = []
    const queued: (() => void)[] = []
    const held = whileMenuClosed<string>((v) => applied.push(v), (fn) => queued.push(fn))
    const flush = () => queued.splice(0).forEach((fn) => fn())
    return { applied, held, flush }
  }

  it('applies a value at once while the menu is closed', () => {
    const { applied, held } = setup()
    held.set('a')
    held.set('b')
    expect(applied).toEqual(['a', 'b'])
  })

  it('holds what comes while it is open, and applies the latest once it has closed and the click is handled', () => {
    const { applied, held, flush } = setup()
    held.opened()
    held.set('a')
    held.set('b')
    expect(applied).toEqual([])
    held.closed()
    expect(applied).toEqual([])
    flush()
    expect(applied).toEqual(['b'])
    flush()
    expect(applied).toEqual(['b'])
  })

  it('applies nothing on closing when nothing came while it was open', () => {
    const { applied, held, flush } = setup()
    held.opened()
    held.closed()
    flush()
    expect(applied).toEqual([])
  })

  it('drops a held value once a newer one is applied, and holds still if it opened again before the turn', () => {
    const { applied, held, flush } = setup()
    held.opened()
    held.set('old')
    held.closed()
    held.set('new')
    flush()
    expect(applied).toEqual(['new'])

    held.opened()
    held.set('x')
    held.closed()
    held.opened()
    flush()
    expect(applied).toEqual(['new'])
    held.closed()
    flush()
    expect(applied).toEqual(['new', 'x'])
  })

  it('applies a held value on the next turn by default', async () => {
    const applied: number[] = []
    const held = whileMenuClosed<number>((v) => applied.push(v))
    held.opened()
    held.set(1)
    held.closed()
    expect(applied).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(applied).toEqual([1])
  })
})

describe('offMacKey', () => {
  const key = (k: string, mods: Partial<NativeKeyInput> = {}): NativeKeyInput => ({ type: 'keyDown', key: k, control: false, shift: false, alt: false, meta: false, ...mods })
  const offMac = mail('linux')

  it('answers the keys the native bar answered, with no menu bar off a Mac', () => {
    expect(offMac.offMacKey(key('q', { control: true }))).toBe('quit')
    expect(offMac.offMacKey(key('I', { control: true, shift: true }))).toBe('toggleDevTools')
    expect(offMac.offMacKey(key('F11'))).toBe('togglefullscreen')
  })

  it('answers them by the key pressed on a layout that types no Latin letter there', () => {
    expect(offMac.offMacKey(key('й', { control: true, code: 'KeyQ' }))).toBe('quit')
    expect(offMac.offMacKey(key('Ш', { control: true, shift: true, code: 'KeyI' }))).toBe('toggleDevTools')
    expect(offMac.offMacKey(key('a', { control: true, code: 'KeyQ' }))).toBeNull()
  })

  it('leaves Desk the text size’s keys (Ctrl+=, Ctrl+-, Ctrl+0), and with reload: false the page its Ctrl+R and Ctrl+Shift+R', () => {
    for (const k of [
      key('r', { control: true }), key('R', { control: true, shift: true }), key('к', { control: true, code: 'KeyR' }),
      key(',', { control: true }), key('0', { control: true, alt: true }), key('m', { control: true }), key('q'),
      key('0', { control: true }), key('=', { control: true }), key('+', { control: true, shift: true }), key('-', { control: true }),
      key('r', { meta: true }), key('F11', { control: true }), { ...key('q', { control: true }), type: 'keyUp' },
    ]) {
      expect(offMac.offMacKey(k)).toBeNull()
    }
    expect(offMac.offMacKey(undefined)).toBeNull()
  })

  it('answers Ctrl+R and Ctrl+Shift+R as Reload and Force Reload for a plain app, on any layout', () => {
    const plainApp = createNativeMenus({ platform: 'linux', name: 'App' })
    expect(plainApp.offMacKey(key('r', { control: true }))).toBe('reload')
    expect(plainApp.offMacKey(key('R', { control: true, shift: true }))).toBe('forceReload')
    expect(plainApp.offMacKey(key('к', { control: true, code: 'KeyR' }))).toBe('reload')
    expect(plainApp.offMacKey(key('0', { control: true }))).toBeNull()
  })

  it('answers the zoom keys with zoomRoles, by the key printed there where the layout types no digit', () => {
    const zooms = createNativeMenus({ platform: 'linux', name: 'App', zoomRoles: true })
    expect(zooms.offMacKey(key('0', { control: true }))).toBe('resetZoom')
    expect(zooms.offMacKey(key('à', { control: true, code: 'Digit0' }))).toBe('resetZoom')
    expect(zooms.offMacKey(key('=', { control: true }))).toBe('zoomIn')
    expect(zooms.offMacKey(key('+', { control: true, shift: true }))).toBe('zoomIn')
    expect(zooms.offMacKey(key('-', { control: true }))).toBe('zoomOut')
    expect(zooms.offMacKey(key('-', { control: true, shift: true }))).toBeNull()
    // AZERTY types ) where US has -: not Ctrl+-.
    expect(zooms.offMacKey(key(')', { control: true, code: 'Minus' }))).toBeNull()
  })
})

describe('runKey', () => {
  const window = () => {
    let full = false
    let level = 0
    return {
      webContents: {
        toggleDevTools: vi.fn(),
        reload: vi.fn(),
        reloadIgnoringCache: vi.fn(),
        getZoomLevel: () => level,
        setZoomLevel: vi.fn((l: number) => {
          level = l
        }),
      },
      isFullScreen: () => full,
      setFullScreen: vi.fn((f: boolean) => {
        full = f
      }),
    }
  }

  it('does what the native bar’s role did for each key offMacKey names', () => {
    const win = window()
    const quit = vi.fn()
    const menus = createNativeMenus({ platform: 'linux', name: 'App', zoomRoles: true })
    for (const action of ['toggleDevTools', 'togglefullscreen', 'reload', 'forceReload'] as const) menus.runKey(win, action, quit)
    expect(win.webContents.toggleDevTools).toHaveBeenCalledTimes(1)
    expect(win.setFullScreen).toHaveBeenCalledWith(true)
    expect(win.webContents.reload).toHaveBeenCalledTimes(1)
    expect(win.webContents.reloadIgnoringCache).toHaveBeenCalledTimes(1)
    expect(quit).not.toHaveBeenCalled()
    menus.runKey(win, 'quit', quit)
    expect(quit).toHaveBeenCalledTimes(1)
  })

  it('zooms half a level a step, as Electron’s zoom roles', () => {
    const win = window()
    const menus = createNativeMenus({ platform: 'linux', name: 'App', zoomRoles: true })
    menus.runKey(win, 'zoomIn', noop)
    menus.runKey(win, 'zoomIn', noop)
    expect(win.webContents.getZoomLevel()).toBe(1)
    menus.runKey(win, 'zoomOut', noop)
    expect(win.webContents.getZoomLevel()).toBe(0.5)
    menus.runKey(win, 'resetZoom', noop)
    expect(win.webContents.getZoomLevel()).toBe(0)
  })
})

describe('nextZoomLevel', () => {
  // Mail's limits: its window's controls sit over the page's top row on a Mac, and its View must stay in the window.
  const MAIL_LIMITS = (platform: string) => ({ most: 4, ...(platform === 'darwin' ? { least: -3 } : {}) })
  const eightOut = (platform: string) => Array.from({ length: 8 }).reduce<number[]>((levels) => [...levels, nextZoomLevel(levels.at(-1) ?? 0, 'out', MAIL_LIMITS(platform))], [0]).slice(1)

  it('goes half a level a step, and back to none', () => {
    expect([nextZoomLevel(0, 'in'), nextZoomLevel(1, 'out'), nextZoomLevel(2.5, 'actual'), nextZoomLevel(1, 'else')]).toEqual([0.5, 0.5, 0, 1])
    expect(eightOut('linux').at(-1)).toBe(-4)
  })

  it('has no limits by default', () => {
    expect([nextZoomLevel(9, 'in'), nextZoomLevel(-9, 'out')]).toEqual([9.5, -9.5])
  })

  it('stops zooming in at most', () => {
    expect([nextZoomLevel(3.5, 'in', MAIL_LIMITS('linux')), nextZoomLevel(4, 'in', MAIL_LIMITS('linux'))]).toEqual([4, 4])
  })

  it('stops zooming out at least', () => {
    expect(eightOut('darwin')).toEqual([-0.5, -1, -1.5, -2, -2.5, -3, -3, -3])
  })
})

describe('nativeWindowTitle', () => {
  it('is the thing shown, without the app’s name the browser tab adds', () => {
    expect(nativeWindowTitle('“invoices” — Mail', 'Mail')).toBe('“invoices”')
    expect(nativeWindowTitle('Mail — Mail', 'Mail')).toBe('Mail')
    expect(nativeWindowTitle('Tess Morgan — Mail', 'Mail')).toBe('Tess Morgan')
    expect(nativeWindowTitle('Mail', 'Mail')).toBe('Mail')
    expect(nativeWindowTitle('', 'Mail')).toBe('Mail')
    expect(nativeWindowTitle(undefined, 'Mail')).toBe('Mail')
    expect(nativeWindowTitle('A — Mailbox', 'Mail')).toBe('A — Mailbox')
    expect(nativeWindowTitle('“invoices” — Liberation Mail', 'Liberation Mail')).toBe('“invoices”')
    expect(nativeWindowTitle('Liberation Mail', 'Liberation Mail')).toBe('Liberation Mail')
    expect(nativeWindowTitle('“invoices” | Mail', 'Mail', ' | ')).toBe('“invoices”')
  })
})

/*
 * Edit, View and Window built at random: page items named like roles or not, keyed or not, some disabled, headers and
 * separators, out of a field and in one. A failure names its seed and the page's menus, and replays the same.
 */
describe('Edit, View and Window, built at random', () => {
  const NAMES = ['Copy', 'Paste', 'Zoom', 'Zoom out', 'Delete', 'Undo', 'Select All', 'Maximize', 'Minimize', 'Reload', 'Archive', 'Copy as Markdown']
  // No key of the app menu's roles (⌘H, ⌘Q), which the page's Edit, View and Window never stand in for. Each at most once
  // a page: two page items on one key are the page's to sort out, and the first in the bar has it.
  const KEYS = ['mod+c', 'mod+v', 'mod+x', 'mod+z', 'mod+shift+z', 'mod+a', 'mod+-', 'mod+=', 'mod+0', 'mod+m', 'mod+r', 'mod+shift+r', 'mod+alt+i', 'mod+ctrl+f', 'mod+ctrl+z', 'mod+shift+c', 'mod+backspace', 'mod+alt+shift+v', 'mod+shift+k', 'mod+alt+k']
  const norm = (acc: string | undefined) => {
    if (!acc) return null
    const parts = acc.split('+')
    const key = (parts.pop() ?? '').toUpperCase()
    const mods = parts.map((p) => (/^(cmdorctrl|command|cmd)$/i.test(p) ? 'cmd' : /^(control|ctrl)$/i.test(p) ? 'ctrl' : p.toLowerCase()))
    return [...new Set(mods)].sort().concat(key === '=' ? 'PLUS' : key).join('+')
  }
  /** Whether a field uses the key: none without ⌘, ⌘ with an editing key, ⌘A/X/C/V, ⌘Z and ⇧⌘Z. */
  const fieldKey = (acc: string) => {
    const parts = (norm(acc) ?? '').split('+')
    const key = parts.pop() ?? ''
    if (!parts.includes('cmd')) return true
    const shift = parts.includes('shift')
    if (parts.some((m) => m !== 'cmd' && m !== 'shift')) return false
    return ['BACKSPACE', 'DELETE', 'LEFT', 'RIGHT', 'UP', 'DOWN'].includes(key) || key === 'Z' || (!shift && ['A', 'X', 'C', 'V'].includes(key))
  }

  type Groups = HostMenuItem[][]
  function generate(random: () => number) {
    const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T
    const keys = [...KEYS]
    let n = 0
    const menu = (label: string): Groups =>
      Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
        Array.from({ length: 1 + Math.floor(random() * 4) }, (): HostMenuItem => {
          const name = pick(NAMES)
          if (random() < 0.1) return { type: 'header', label: name }
          const shortcut = keys.length && random() < 0.5 ? keys.splice(Math.floor(random() * keys.length), 1)[0] : undefined
          return { type: 'item', id: `${label}:${n++}:${name}`, label: name, enabled: random() >= 0.2, ...(shortcut ? { shortcut } : {}) }
        }),
      )
    return { zoomRoles: random() < 0.5, reload: random() < 0.5, menus: { Edit: menu('Edit'), View: menu('View'), Window: menu('Window') } }
  }
  const shuffled = <T,>(list: readonly T[], random: () => number) => {
    const out = [...list]
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[out[i], out[j]] = [out[j] as T, out[i] as T]
    }
    return out
  }
  const asMenus = (menus: Record<string, Groups>): HostMenu[] =>
    Object.entries(menus).map(([label, list]) => ({ id: label.toLowerCase(), label, items: list.flatMap((g, i): HostMenuItem[] => (i ? [{ type: 'separator' }, ...g] : g)) }))

  // Each page item and header by a name of its own, which the bar's items are traced back to: an item's id, a header's
  // number. A header has no id, and is the same object in any order the page lists it.
  const tokens = new WeakMap<HostMenuItem, string>()
  let headers = 0
  const tokenOf = (page: HostMenuItem): string => {
    const known = tokens.get(page)
    if (known) return known
    const token = page.type === 'item' ? String(page.id) : `header:${headers++}`
    tokens.set(page, token)
    return token
  }
  /**
   * The role a page item is among a menu's roles (README "The bar"), from the item alone: the role on its key, else, where
   * either has no key, the role of its name. A header is none.
   */
  const roleOfPage = (page: HostMenuItem, own: readonly NativeRole[]): NativeRole | null => {
    if (page.type !== 'item') return null
    const key = norm(page.shortcut ? shortcutAccelerator(page.shortcut) : undefined)
    const onKey = key ? own.find((r) => norm(NATIVE_ROLES[r]?.accelerator) === key) : undefined
    return (
      onKey ??
      own.find((r) => {
        const known = NATIVE_ROLES[r]
        return !(key && known?.accelerator) && [known?.label, ...(known?.aliases ?? [])].some((n) => String(n).toLowerCase() === String(page.label).toLowerCase())
      }) ??
      null
    )
  }

  /** Each key in the bar, by who holds it: a role's name or a page item's id; and the ids of the page items in the bar. */
  function build(options: { zoomRoles: boolean; reload: boolean }, menus: HostMenu[], inTextField: boolean) {
    let chosen = ''
    const app = createNativeMenus({ platform: 'darwin', name: 'App', ...options })
    const traced = new Map<NativeMenuItem, string>()
    const items = (l: readonly HostMenuItem[]) => {
      const out = nativeMenuItems(l, (id) => (chosen = id))
      l.forEach((page, i) => page.type !== 'separator' && out[i] && traced.set(out[i], tokenOf(page)))
      return out
    }
    const bar = app.template({ menus, items, inTextField }) ?? []
    const holders = new Map<string, string[]>()
    const shown = new Set<string>()
    const idOf = (i: NativeMenuItem) => {
      if (i.role) return `role:${i.role}`
      chosen = ''
      i.click?.()
      return chosen
    }
    for (const menu of bar) {
      for (const i of menu.submenu ?? []) {
        const id = i.role || i.click ? idOf(i) : ''
        if (id && !i.role) shown.add(id)
        const key = norm(i.accelerator ?? (i.role ? NATIVE_ROLES[i.role]?.accelerator : undefined))
        if (key && id) holders.set(key, [...(holders.get(key) ?? []), id])
      }
    }
    // Who has each role's place in Edit, View and Window: the role, or the page item standing in for it. A keyed role's
    // stand-in holds its key; a keyless one's (Delete) is the first item of its name in the menu not on a role's key there.
    const places = new Map<string, string>()
    // Each menu as who is where in it: a role, a page item or header (tokenOf), a separator (|); and its roles, in order.
    const sequences = new Map<string, string[]>()
    const ownRoles = new Map<string, NativeRole[]>()
    const pageById = new Map(menus.flatMap((m) => m.items).map((i) => [String(i.id), i] as const))
    for (const label of ['Edit', 'View', 'Window']) {
      const menu = menuOf(bar, label)
      const own = menuOf(app.template({ menus: [], items: asLabels }) ?? [], label).flatMap((i) => (i.role && NATIVE_ROLES[i.role] ? [i.role] : []))
      ownRoles.set(label, own)
      sequences.set(label, menu.map((i) => (i.type === 'separator' ? '|' : i.role ? `role:${i.role}` : (traced.get(i) ?? idOf(i)))))
      const roleKeys = new Set(own.map((r) => norm(NATIVE_ROLES[r]?.accelerator)).filter(Boolean))
      for (const role of own) {
        const known = NATIVE_ROLES[role]
        const key = norm(known?.accelerator)
        let holder = menu.some((i) => i.role === role) ? `role:${role}` : key ? holders.get(key)?.[0] : undefined
        if (!holder) {
          const named = [known?.label, ...(known?.aliases ?? [])].map((n) => String(n).toLowerCase())
          holder = menu
            .filter((i) => !i.role && i.click)
            .map(idOf)
            .find((id) => {
              const page = pageById.get(id)
              return named.includes(String(page?.label).toLowerCase()) && !roleKeys.has(norm(page?.shortcut ? shortcutAccelerator(page.shortcut) : undefined))
            })
        }
        places.set(role, holder ?? '(none)')
      }
    }
    return { bar, holders, shown, places, sequences, ownRoles }
  }

  /**
   * Where the page's items go (README "The bar"): the roles' places in the system's order; each group's items that are
   * no role together, in the page's order; a group with roles right after the last of its roles' places (in Window, after
   * Minimize and Zoom), nothing but page items between; one with none after the roles (in View before them), the
   * groups in the page's order.
   */
  function placement(menus: Record<string, Groups>, built: ReturnType<typeof build>, where: string) {
    for (const label of ['Edit', 'View', 'Window']) {
      const seq = built.sequences.get(label) ?? []
      const own = built.ownRoles.get(label) ?? []
      const context = `${where}\n${label}: ${seq.join(', ')}`
      const at = (role: NativeRole) => seq.indexOf(built.places.get(role) ?? '(none)')
      const placeAt = own.map(at)
      expect(placeAt.every((p, i) => p >= 0 && (i === 0 || p > (placeAt[i - 1] as number))), `${context}\nroles out of order`).toBe(true)
      // Window's Bring All to Front and window list are the system's, after the page's items: not merged.
      const merged = label === 'Window' ? own.filter((r) => r === 'minimize' || r === 'zoom') : own
      const placeTokens = new Set(own.map((r) => built.places.get(r)))
      let lastFree = -1
      for (const group of menus[label] ?? []) {
        const roles = group.map((p) => roleOfPage(p, merged)).filter((r): r is NativeRole => r !== null)
        const others = group.filter((p) => !roleOfPage(p, merged)).map(tokenOf)
        if (!others.length) continue
        const pos = others.map((t) => seq.indexOf(t))
        const what = `${context}\ngroup ${others.join(', ')}`
        expect(pos.every((p, i) => p >= 0 && (i === 0 || p === (pos[i - 1] as number) + 1)), `${what}: not together in the page's order`).toBe(true)
        const first = pos[0] as number
        if (roles.length) {
          const last = label === 'Window' ? (merged.at(-1) as NativeRole) : (merged[Math.max(...roles.map((r) => merged.indexOf(r)))] as NativeRole)
          const from = at(last)
          const between = seq.slice(from + 1, first)
          expect(first > from && between.every((t) => t !== '|' && !t.startsWith('role:') && !placeTokens.has(t)), `${what}: not right after ${last}`).toBe(true)
        } else {
          if (label === 'View') expect(pos.at(-1) as number, `${what}: not before the roles`).toBeLessThan(at(merged[0] as NativeRole))
          else expect(first, `${what}: not after the roles`).toBeGreaterThan(at(merged.at(-1) as NativeRole))
          expect(first, `${what}: not in the page's group order`).toBeGreaterThan(lastFree)
          lastFree = pos.at(-1) as number
        }
      }
    }
  }

  // Seeded, so a failure comes back the same. 400 seeds keep it well under a second; for a deeper search raise the
  // count for a run (Delete ⌘A, the row above, first failed at seed 1184; 20,000 found nothing more, nor did they once
  // role places were checked too, nor once placement was, which fails at seed 1 with a group's items after the first of
  // its roles' places).
  function check(seed: number) {
    const random = seeded(seed)
    const { menus, ...options } = generate(random)
    for (const inTextField of [false, true]) {
      const where = `seed ${seed}${inTextField ? ', in a field' : ''}: ${JSON.stringify({ options, menus })}`
      const built = build(options, asMenus(menus), inTextField)
      const { bar, holders, shown, places } = built
      placement(menus, built, where)
      // Each key at most once in the bar.
      for (const [key, ids] of holders) expect(ids, `${where}\n${key}`).toHaveLength(1)
      // No page item's key is lost unless a role holds it (the item gave way, or a role elsewhere has it first), the
      // field uses it, or the item gave its place to a role with no key (a disabled Delete, Window's Zoom).
      for (const [label, list] of Object.entries(menus)) {
        for (const page of list.flat()) {
          if (page.type !== 'item' || !page.shortcut) continue
          const key = norm(shortcutAccelerator(page.shortcut)) as string
          const id = String(page.id)
          const holder = holders.get(key)?.[0]
          if (holder === id || (inTextField && fieldKey(key))) continue
          const gaveWay = !shown.has(id) && (label === 'Window' || page.enabled === false)
          expect(holder?.startsWith('role:') || gaveWay, `${where}\n${id} lost ${key} to ${holder}`).toBe(true)
        }
      }
      // Window keeps one Zoom, the system's.
      const window = menuOf(bar, 'Window')
      expect(window.filter((i) => i.role === 'zoom'), where).toHaveLength(1)
      expect(window.filter((i) => !i.role && i.click && /^(zoom|maximize)$/i.test(String(i.label))), where).toHaveLength(0)
      // Each role's place has the role or a page item.
      for (const [role, holder] of places) expect(holder, `${where}\n${role}`).not.toBe('(none)')
      // Reordering the items within each group, the groups, or the menus as published gives every key to the same item.
      for (let again = 0; again < 3; again++) {
        const reordered = Object.fromEntries(shuffled(Object.entries(menus), random).map(([label, list]) => [label, shuffled(list.map((g) => shuffled(g, random)), random)]))
        const other = build(options, asMenus(reordered), inTextField)
        const context = `${where}\nreordered: ${JSON.stringify(reordered)}`
        placement(reordered, other, context)
        expect(Object.fromEntries(other.holders), context).toEqual(Object.fromEntries(holders))
        expect([...other.shown].sort(), context).toEqual([...shown].sort())
        // The same role or page item in each role's place. Where two items stand in for one role, the first the page
        // lists does (README "The bar"), so a reorder may change which: then each is first in its own order.
        const order = (list: Record<string, Groups>) => Object.values(list).flatMap((g) => g.flat().map((i) => String(i.id)))
        for (const [role, holder] of places) {
          const now = other.places.get(role) as string
          if (now === holder) continue
          const before = (list: Record<string, Groups>, a: string, b: string) => order(list).indexOf(a) < order(list).indexOf(b)
          const isItem = (h: string) => !h.startsWith('role:') && h !== '(none)'
          expect(isItem(holder) && isItem(now) && before(menus, holder, now) && before(reordered, now, holder), `${context}\n${role}: ${holder}, then ${now}`).toBe(true)
        }
      }
    }
  }

  it('keeps each key once, no page item’s key lost but to a role, one Zoom in Window, the same holders and role places in any order, and each group where the README puts it', () => {
    for (let seed = 1; seed <= 400; seed++) check(seed)
  })
})
