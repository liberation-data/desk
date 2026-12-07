/*
 * WHICH MENUS A HOST'S MENU BAR SHOWS, AS DATA.
 *
 * HostShell's bar draws these lists, and a host that offers the apps' menus another way (a native menu
 * bar, or a hidden menu that only holds their keys) offers these same lists, so a menu the bar leaves out
 * is left out there too and its keys don't fire. Here in core, with no React, for a host's main process
 * that builds a native menu bar. Pure but for the console: each menu left out is said once, from here,
 * whoever asks.
 */
import type { DeskChrome, HostMenu } from './hosted.js'
import { warnOnce } from './location.js'

/** A workspace as the menus need it: a shell's `ShellWorkspace` will do. */
export interface ShownMenusWorkspace {
  readonly id: string
  /** Its name, before a status menu's label: "<title>: <label>". */
  readonly title: string
  /** The app whose status menus always show and whose menus keep their marks. */
  readonly primary?: boolean
}

export interface ShownMenusOptions {
  /** In the switcher's order; the one marked `primary` is the primary. */
  readonly workspaces: readonly ShownMenusWorkspace[]
  /** The workspace in front, whose menus the bar shows. */
  readonly current: string
  /** The host's own menus, first on the bar. */
  readonly hostMenus?: readonly HostMenu[]
}

/** One menu the bar shows. */
export interface ShownMenu {
  /** The id the bar draws it under, by place ('h0', 'w1m0', 'w0s2'), so no app's id meets another's. */
  readonly id: string
  /** The workspace whose menu it is, to send its items to (`onCommand`); null for the host's own (`onHostMenu`). */
  readonly workspace: string | null
  /** Its title as drawn and named: the label, or for a status menu "<workspace title>: <label>". */
  readonly name: string
  /**
   * The menu as drawn: `icon` and `badge` only where the bar draws them, and `primary` only on the one
   * bold menu, the host's.
   */
  readonly menu: HostMenu
}

/** The bar's menus, in its order. */
export interface ShownMenus {
  /** The host's, first, one of them bold. */
  readonly host: readonly ShownMenu[]
  /** The front app's ordinary menus. */
  readonly app: readonly ShownMenu[]
  /** The front app's status menus, at most three; none when the front app is the primary. */
  readonly appStatus: readonly ShownMenu[]
  /** The primary's status menus, every one. */
  readonly status: readonly ShownMenu[]
}

/** A menu title as a person reads it: case, width, spacing and invisible marks set aside. */
const titleKey = (title: string) =>
  title
    .replace(/[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/**
 * A word mixing Latin letters with Cyrillic or Greek ones, as a browser's rule for domain names finds it: a
 * look-alike of a title in one alphabet. A title wholly in one, or words in different ones, are not.
 */
const mixesAlphabets = (title: string) =>
  titleKey(title)
    .split(' ')
    .some(word => /\p{Script=Latin}/u.test(word) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word))

/** Why a menu whose title mixes alphabets within a word is not shown. */
const MIXED = 'mixes letters from different alphabets within a word'

/** Why an app's menu is not shown, or null when it is. */
const leftOut = (title: string, taken: ReadonlySet<string>) =>
  taken.has(titleKey(title)) ? 'is named like one of the host\'s' : mixesAlphabets(title) ? MIXED : null

/**
 * A picture in a menu's label or badge: an emoji, a symbol drawn as one, a flag (a pair of Regional
 * Indicators) or a keycap (U+20E3, "1️⃣"). ©, ®, ™, ‼ and ⁉ are ordinarily text ("Acme™ Sync"), so they
 * count only when U+FE0F asks for them as a picture.
 */
const hasPicture = (text: string) => /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(text.replace(/[\u00a9\u00ae\u2122\u203c\u2049](?!\ufe0f)/gu, ''))

/** How many status menus an app other than the primary shows: the status area stays readable. */
const MAX_APP_STATUS = 3

/** A menu without its bold, which the bar gives only to the host's. */
const plain = ({ primary: _bold, ...rest }: HostMenu): HostMenu => rest

/**
 * The menus a host's bar shows, from what each app last sent (`chrome`, by workspace id): the host's, the
 * front app's, its status menus and the primary's, after every rule the bar keeps, with the marks it draws.
 * The host menu marked `primary` is the bold one (the first so marked), or the first when none is.
 */
export function shownMenus(chrome: Readonly<Record<string, DeskChrome | null | undefined>>, options: ShownMenusOptions): ShownMenus {
  const { workspaces, current, hostMenus = [] } = options
  const primary = workspaces.find(w => w.primary)?.id
  const marked = hostMenus.findIndex(m => m.primary)
  const bold = marked === -1 ? 0 : marked
  const host = hostMenus.map((m, i): ShownMenu => ({ id: `h${i}`, workspace: null, name: m.label, menu: i === bold ? { ...m, primary: true } : plain(m) }))
  // A person always knows which menus are the host's: an app's menu named like one, or with a look-alike name, is not shown.
  const taken = new Set(hostMenus.map(m => titleKey(m.label)))
  const from = (id: string, status: boolean): ShownMenu[] => {
    const at = workspaces.findIndex(w => w.id === id)
    const title = workspaces[at]?.title ?? ''
    /*
     * Icons, badges and pictures are the primary's, so they always mean the same thing. Another app's
     * ordinary menu, beside the host's, is its label alone; its status menu keeps its badge and any icon
     * but a microphone. Either is left out with a picture in what is drawn: its label, and a status menu's badge.
     * Another app's status label that mixes alphabets within a word is left out too, as its ordinary titles are.
     */
    const own = id === primary
    const shown = (chrome[id]?.menus ?? []).filter(m => {
      if (Boolean(m.status) !== status) return false
      const drawn = own ? [] : status ? [m.label, m.badge ?? ''] : [m.label]
      const why = (status ? !own && mixesAlphabets(m.label) && MIXED : leftOut(m.label, taken)) || (drawn.some(hasPicture) ? `has a picture in its ${status ? 'label or badge' : 'title'}, which only the primary's menus may` : null)
      if (why) warnOnce(`Desk: ${title}'s menu "${m.label}" ${why}, so it is not shown.`)
      return !why
    })
    // The primary's status menus always show; another app's give way, at most MAX_APP_STATUS of them.
    const yields = status && !own
    if (yields && shown.length > MAX_APP_STATUS) warnOnce(`Desk: ${title}'s status menus after its first ${MAX_APP_STATUS} are not shown.`)
    return (yields ? shown.slice(0, MAX_APP_STATUS) : shown).map((m, i) => {
      // Only the host's menu is bold, so an app's is never taken for it.
      const { icon, badge, ...drawn } = plain(m)
      const marks = own || status ? { ...(icon && (own || !icon.startsWith('mic')) ? { icon } : {}), ...(badge === undefined ? {} : { badge }) } : {}
      return { id: `w${at}${status ? 's' : 'm'}${i}`, workspace: id, name: status ? `${title}: ${m.label}` : m.label, menu: { ...drawn, ...marks } }
    })
  }
  return {
    host,
    app: from(current, false),
    // The front app's give way; the primary's never do.
    appStatus: current === primary ? [] : from(current, true),
    status: primary === undefined ? [] : from(primary, true),
  }
}

