import { DESK_ICONS, jsonSize, MAX_ABOUT_WORDMARK_WIDTH, NOT_PLAIN } from '../core/hosted.js'
import type { DeskChrome, HostAbout, HostAboutFact, HostDockEntry, HostDockItem, HostMenu, HostMenuItem, HostSettingsSection, WordmarkImage } from '../core/hosted.js'
import { fromOriginOrData, IMAGE_DATA, onOrigin } from './checkTheme.js'

/*
 * CHECKING CHROME BEFORE THE HOST DRAWS IT.
 *
 * An app's menus, dock, Settings sections and About are drawn in the host's own frame, so they are
 * input the host must not trust. A link there could run script in that frame (`javascript:`), an image
 * could make it fetch from anywhere, and a label could be a megabyte or a list a million long. So the
 * host checks the chrome first and draws only a copy built from what passed, as it does a theme.
 *
 * One bad part costs only itself: a menu item, dock item, section, link or fact that fails is dropped,
 * and a bad optional field is dropped from its part, which is kept: an image (an item's, or About's wordmark), a
 * dock item's name, description or badge, a menu item's detail or shortcut, a settings section's group or badge,
 * About's version or note, a section of facts' title, or a fact's link. A menu item's id and label are not: without
 * them it can't act or say anything, so it is dropped. The rest is drawn,
 * and what was dropped is reported for the host to log. Only chrome of the wrong shape is refused
 * whole: not an object, top-level fields that are not lists, too large, not plain data, or nested deeper than the
 * type goes (a stack in a stack, a menu in a menu).
 */

/** Chrome fit to draw, as a fresh copy, with why each dropped part was; or why it is refused whole. */
export type ChromeCheck =
  | { readonly ok: true; readonly chrome: DeskChrome; readonly dropped: readonly string[] }
  | { readonly ok: false; readonly reason: string }

/** The most the whole chrome may take as JSON: room for a dock of a few dozen `data:` icons. */
const MAX_CHROME = 2 * 1024 * 1024
const MAX_TEXT = 1000
const MAX_URL = 2048
/** One `data:` icon. */
const MAX_IMAGE = 256 * 1024
const MAX_MENUS = 50
const MAX_ROWS = 500
const MAX_SECTIONS = 200
const MAX_LINKS = 50
/** A menu's badge: a short count, "99+". */
const MAX_BADGE = 4

/** Thrown for a part that fails: the part is dropped, for this reason. */
class Refused extends Error {}
/** Thrown for chrome of the wrong shape: the whole message is refused. */
class Malformed extends Error {}
const refuse = (reason: string): never => {
  throw new Refused(reason)
}

type Fields = Record<string, unknown>
/** One check's origin, and the reasons for what it dropped. */
interface Check {
  readonly origin: string
  readonly dropped: string[]
}

const record = (value: unknown, what: string): Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : refuse(`${what} is not an object`)

/** `make()`, or `otherwise` with the reason noted when the part fails. */
const orDrop = <T,>(c: Check, make: () => T, otherwise: T): T => {
  try {
    return make()
  } catch (error) {
    if (!(error instanceof Refused)) throw error
    c.dropped.push(error.message)
    return otherwise
  }
}

/** The items of a list that pass `check`; the rest, and any past the first `max`, are dropped. */
const list = <T,>(c: Check, value: unknown, max: number, what: string, check: (value: unknown) => T): T[] => {
  if (!Array.isArray(value)) return refuse(`${what} is not a list`)
  if (value.length > max) c.dropped.push(`${what}: ${value.length - max} past the first ${max}`)
  return value.slice(0, max).flatMap(item => orDrop(c, () => [check(item)], []))
}

/** Text a host draws: a string, not too long, with no control or direction-overriding characters. */
const text = (value: unknown, what: string): string =>
  typeof value === 'string' && value.length <= MAX_TEXT && !NOT_PLAIN.test(value)
    ? value
    : refuse(`${what} is not plain text`)

/** The field when present, checked by `check`; nothing when absent. */
const optional = <T,>(fields: Fields, key: string, check: (value: unknown, what: string) => T): { [k: string]: T } =>
  fields[key] === undefined ? {} : { [key]: check(fields[key], key) }

const flag = (value: unknown, what: string): boolean => (typeof value === 'boolean' ? value : refuse(`${what} is not true or false`))

/**
 * A link a host may open, in the system browser or a mail app: http(s) or `mailto:` anywhere, or the
 * app's own origin. Resolved, so a relative one points at the app and not at the host.
 */
const link = (value: unknown, what: string, origin: string): string => {
  if (typeof value !== 'string' || value.length > MAX_URL) return refuse(`${what} is not a link`)
  try {
    const url = new URL(value, origin)
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:' || onOrigin(url, origin)) return url.href
  } catch {
    // Refused below.
  }
  return refuse(`${what} is not an http(s) or mailto: link`)
}

/** An image the host may load: from the app's origin, or a `data:` raster image. Never SVG, which can carry script. */
const imageUrl = (c: Check, value: unknown, what: string): string =>
  (typeof value === 'string' && value.length <= MAX_IMAGE && fromOriginOrData(value, c.origin, IMAGE_DATA)) || refuse(`${what} is not from the app`)

/** An item's image, dropped from its item when it fails. */
const image = (c: Check, fields: Fields, what: string): { image?: string } =>
  orDrop(c, () => optional(fields, 'image', value => imageUrl(c, value, `${what}'s image`)), {})

/** About's name as a picture: both schemes' images as an item's image is checked, and a width About can draw. */
const wordmarkImage = (c: Check, value: unknown): WordmarkImage => {
  const w = record(value, 'the wordmark image')
  const width = w.width
  if (width !== undefined && !(typeof width === 'number' && width >= 1 && width <= MAX_ABOUT_WORDMARK_WIDTH)) {
    return refuse(`the wordmark image's width is not a number from 1 to ${MAX_ABOUT_WORDMARK_WIDTH}`)
  }
  return {
    light: imageUrl(c, w.light, "the wordmark's light image"),
    dark: imageUrl(c, w.dark, "the wordmark's dark image"),
    ...(width === undefined ? {} : { width }),
  }
}

/** A part's optional text, dropped from its part when it fails: what the part needs still names it (#565, #584). */
const words = (c: Check, fields: Fields, key: string, whose: string) => orDrop(c, () => optional(fields, key, value => text(value, `${whose} ${key}`)), {})

const menuItem = (c: Check, value: unknown): HostMenuItem => {
  const item = record(value, 'a menu item')
  if (item.items !== undefined) throw new Malformed('a menu in a menu')
  if (item.type !== 'item' && item.type !== 'separator' && item.type !== 'header') return refuse('a menu item has no type')
  return {
    type: item.type,
    // A bad id or label drops the item: without its id it can't act, without its label it says nothing.
    ...optional(item, 'id', text),
    ...optional(item, 'label', text),
    ...words(c, item, 'detail', "a menu item's"),
    ...words(c, item, 'shortcut', "a menu item's"),
    ...optional(item, 'showOnly', flag),
    ...optional(item, 'enabled', flag),
    ...optional(item, 'checked', flag),
  }
}

const menu = (c: Check, value: unknown): HostMenu => {
  const m = record(value, 'a menu')
  return {
    id: text(m.id, 'a menu id'),
    label: text(m.label, 'a menu label'),
    ...optional(m, 'primary', flag),
    ...optional(m, 'status', flag),
    // Dropped from the menu when they fail, as an image from its dock item: the label still names it.
    ...orDrop(c, () => optional(m, 'icon', value => ((DESK_ICONS as readonly unknown[]).includes(value) ? (value as HostMenu['icon']) : refuse('a menu icon is not one of Desk’s'))), {}),
    ...orDrop(c, () => optional(m, 'badge', value => (typeof value === 'string' && value.length <= MAX_BADGE ? text(value, 'a menu badge') : refuse('a menu badge is not text of at most 4 characters'))), {}),
    items: list(c, m.items, MAX_ROWS, 'a menu', i => menuItem(c, i)),
  }
}

const dockItem = (c: Check, value: unknown): HostDockItem => {
  const item = record(value, 'a dock item')
  if (item.type === 'stack') throw new Malformed('a stack in a stack')
  if (item.type !== 'item') return refuse('a dock item has no type')
  return {
    type: 'item',
    id: text(item.id, 'a dock id'),
    label: text(item.label, 'a dock label'),
    ...words(c, item, 'description', "a dock item's"),
    ...words(c, item, 'name', "a dock item's"),
    ...image(c, item, 'a dock item'),
    ...words(c, item, 'badge', "a dock item's"),
    ...optional(item, 'disabled', flag),
    running: flag(item.running, 'running'),
    focused: flag(item.focused, 'focused'),
    minimized: flag(item.minimized, 'minimized'),
  }
}

const dockEntry = (c: Check, value: unknown): HostDockEntry => {
  const entry = record(value, 'a dock entry')
  if (entry.type === 'separator') return { type: 'separator', id: text(entry.id, 'a dock id') }
  if (entry.type !== 'stack') return dockItem(c, entry)
  return {
    type: 'stack',
    id: text(entry.id, 'a dock id'),
    label: text(entry.label, 'a dock label'),
    ...image(c, entry, 'a stack'),
    items: list(c, entry.items, MAX_ROWS, 'a stack', item => dockItem(c, item)),
  }
}

const settingsSection = (c: Check, value: unknown): HostSettingsSection => {
  const section = record(value, 'a settings section')
  return {
    id: text(section.id, 'a section id'),
    title: text(section.title, 'a section title'),
    ...words(c, section, 'group', "a settings section's"),
    ...words(c, section, 'badge', "a settings section's"),
  }
}

const labelledLink = (c: Check, value: unknown) => {
  const l = record(value, 'a link')
  return { label: text(l.label, 'a link label'), url: link(l.url, 'a link', c.origin) }
}

const fact = (c: Check, value: unknown): HostAboutFact => {
  const f = record(value, 'a fact')
  if (f.copy !== undefined && f.copy !== false) return refuse('a fact has a bad copy')
  return {
    name: text(f.name, 'a fact name'),
    value: text(f.value, 'a fact value'),
    ...(f.link === undefined ? {} : orDrop<{ link: NonNullable<HostAboutFact['link']> } | Record<string, never>>(c, () => ({ link: labelledLink(c, f.link) }), {})),
    ...(f.copy === false ? { copy: false as const } : {}),
  }
}

const about = (c: Check, value: unknown): HostAbout | null => {
  if (value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new Malformed('about is not an object')
  const a = value as Fields
  return orDrop(
    c,
    () => ({
      name: text(a.name, 'the name'),
      // Dropped from About when it fails, as an image from its dock item: the name still says it.
      ...orDrop(c, () => optional(a, 'wordmarkImage', value => wordmarkImage(c, value)), {}),
      ...words(c, a, 'version', "About's"),
      links: list(c, a.links, MAX_LINKS, 'links', l => labelledLink(c, l)),
      ...words(c, a, 'note', "About's"),
      facts:
        a.facts === null
          ? null
          : list(c, a.facts, MAX_SECTIONS, 'facts', s => {
              const section = record(s, 'a section of facts')
              return { ...words(c, section, 'title', "a section of facts'"), facts: list(c, section.facts, MAX_ROWS, 'a section of facts', f => fact(c, f)) }
            }),
    }),
    null,
  )
}

/** A top-level list: refused whole when it is not one. */
const topList = <T,>(c: Check, value: unknown, max: number, what: string, check: (value: unknown) => T): T[] => {
  if (!Array.isArray(value)) throw new Malformed(`${what} is not a list`)
  return list(c, value, max, what, check)
}

/**
 * Checks the chrome an app at `origin` sent before the host draws it, and returns a copy with only the
 * fields a `DeskChrome` has. Text must be strings of bounded length, lists bounded too, links http(s),
 * `mailto:` or the app's own, and images from `origin` or `data:` PNG, JPEG, WebP, AVIF or GIF.
 * Relative links and images come back resolved against `origin`, since the host's frame is elsewhere.
 * A part that fails is dropped and the rest kept, with a short reason in `dropped` for each; chrome
 * of the wrong shape (see above) is refused whole.
 */
export function checkChrome(value: unknown, origin: string): ChromeCheck {
  const size = jsonSize(value, MAX_CHROME)
  if (size === Infinity) return { ok: false, reason: 'not data' }
  if (size > MAX_CHROME) return { ok: false, reason: 'too large' }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, reason: 'chrome is not an object' }
  const chrome = value as Fields
  const c: Check = { origin, dropped: [] }
  try {
    return {
      ok: true,
      chrome: {
        menus: topList(c, chrome.menus, MAX_MENUS, 'menus', m => menu(c, m)),
        dock: topList(c, chrome.dock, MAX_ROWS, 'the dock', entry => dockEntry(c, entry)),
        settings: topList(c, chrome.settings, MAX_SECTIONS, 'settings', s => settingsSection(c, s)),
        about: about(c, chrome.about),
      },
      dropped: c.dropped,
    }
  } catch (error) {
    if (error instanceof Malformed) return { ok: false, reason: error.message }
    throw error
  }
}
