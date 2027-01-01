import { isAssistValue, MAX_ASSIST_NAME, MAX_ASSIST_PARAMS, MAX_ASSIST_RESULT, MAX_ASSIST_VALUE } from './assist.js'
import type { AssistList, AssistQueryInfo, AssistRefusal, AssistValue } from './assist.js'
import { dropAssistDriving, showAssistDriving } from './assistSign.js'
import { tellEach, topicMatches } from './events.js'
import type { DeskHostLogs } from './hostLogs.js'

/*
 * HOSTED MODE: SEVERAL DESK APPS UNDER ONE MENU BAR AND DOCK.
 *
 * A host — a native shell such as Electron, or a web page framing several apps — can run more than
 * one Desk app side by side and draw one menu bar and one dock above all of them, so moving between
 * apps changes only what fills the desktop. Each app then draws no chrome of its own: it sends its
 * menus and dock to the host as plain data, and the host sends back what the person chose.
 *
 * Apps never talk to each other directly. Everything goes through the host, which knows which app
 * each message came from and stamps it on what it passes on: an app cannot speak as another. An app
 * publishes on a topic, and apps that asked for that publisher's topic hear it. The first topic is
 * the theme: one app, the primary, sets the look every app wears.
 *
 * The transport is the host's: an Electron preload, or `postMessage` between frames. Either way it
 * is a `DeskHostBridge`, found on `globalThis.deskHost`, and every message carries the protocol
 * number, so a mismatch is ignored rather than misread.
 */

/** The protocol version. Every message carries it as `desk`, framed apps' messages included. */
export const DESK_PROTOCOL = 1

/** The topic of the look every app wears: a `DeskTheme`. Only the primary may publish it. */
export const THEME_TOPIC = 'theme'

/** One row of a menu a host draws. Plain data, so it can cross a process boundary. */
export interface HostMenuItem {
  readonly type: 'item' | 'separator' | 'header'
  /**
   * Present on 'item'; unique within one publish. Opaque to a host, which only sends it back: it
   * names the item's menu, place and label, so a choice from a menu that has since changed runs
   * nothing rather than whatever took that place.
   */
  readonly id?: string
  /** Present on 'item' and 'header'. */
  readonly label?: string
  readonly detail?: string
  /**
   * In desk's format: 'mod+k', 'mod+alt+a', 'alt+]', 'super+mod+arrowleft' (`super`: the Super key, ⌘ on a Mac,
   * which a host maps to its own as it maps `mod`).
   */
  readonly shortcut?: string
  /**
   * The page handles this item's shortcut itself, so a host draws it beside the item and gives it
   * no key (Electron: `registerAccelerator: false`). Set on an action's shortcut, which the page's
   * `MenuBar` binds: the host binding it as well would fire the action twice.
   */
  readonly showOnly?: boolean
  /** Defaults to true. */
  readonly enabled?: boolean
  /** Absent means the item is not checkable. */
  readonly checked?: boolean
}

/** The names of Desk's own icons, which a menu can name to be drawn with, since a picture of its own can't cross. */
export const DESK_ICONS = ['bell', 'gear', 'info', 'mic', 'mic-off'] as const
/** One of Desk's own icons, by name. */
export type DeskIcon = (typeof DESK_ICONS)[number]

/** A whole menu as a host sees it. */
export interface HostMenu {
  readonly id: string
  /** The menu's `label`: a host draws text, so a status menu's richer `title` stays behind. */
  readonly label: string
  /** The app's own menu, which a `Menu` calls `emphasis`; among a host's `hostMenus`, the one drawn bold. */
  readonly primary?: boolean
  /** One of the bar's status menus, which a host puts after the others. */
  readonly status?: boolean
  /** A status menu's title drawn as one of Desk's icons, the label its accessible name. */
  readonly icon?: DeskIcon
  /** A short count on its title, at most 4 characters ("99+"). The label says it in words too. */
  readonly badge?: string
  readonly items: readonly HostMenuItem[]
}

/** One dock item as a host draws it: what the app's dock would show, as data. */
export interface HostDockItem {
  readonly type: 'item'
  /** Sent back in a `command` when the item is chosen. */
  readonly id: string
  readonly label: string
  readonly description?: string
  /** Its accessible name and tooltip where they say more than its label, as a `DockItem`'s `name`. */
  readonly name?: string
  /** An image URL or `data:` URI from the item's `image`; a host without one draws the label. */
  readonly image?: string
  /** The badge as text; `''` for a badge that is not text, which a host draws as a dot. */
  readonly badge?: string
  readonly disabled?: boolean
  readonly running: boolean
  readonly focused: boolean
  readonly minimized: boolean
}

/** A dock stack as a host draws it: a folder of items that opens on the host's dock. */
export interface HostDockStack {
  readonly type: 'stack'
  readonly id: string
  readonly label: string
  readonly image?: string
  readonly items: readonly HostDockItem[]
}

/** One place on the dock a host draws. */
export type HostDockEntry = HostDockItem | HostDockStack | { readonly type: 'separator'; readonly id: string }

/**
 * A section of the app's Settings, for the host's one Settings, which lists each app's sections. Its
 * controls are the app's and stay in the app: choosing one sends a `settings` command with its id, and
 * the app opens its own Settings there.
 */
export interface HostSettingsSection {
  readonly id: string
  readonly title: string
  /** The heading it is listed under, as in a sidebar of sections. */
  readonly group?: string
  /** As text; `''` for a badge that is not text. */
  readonly badge?: string
}

/** One fact of the app's About: what something is, and its value. */
export interface HostAboutFact {
  readonly name: string
  readonly value: string
  /** Where to read more, shown with the fact as a link. Never copied. */
  readonly link?: { readonly label: string; readonly url: string }
  /** `false` keeps it out of what the host copies for a bug report. It is still shown. */
  readonly copy?: false
}

/** A titled group of the app's About facts, as its About panel draws one, for the host's one About. */
export interface HostAboutSection {
  readonly title?: string
  readonly facts: readonly HostAboutFact[]
}

/**
 * An app's name drawn as one wide picture, such as its mark and name together, for the top of About in place of
 * the name as text (which stays as the accessible name). `light` is drawn in a light scheme and `dark` in a dark
 * one, as the scheme in use says. Each is a URL on the app's origin or a `data:` PNG, JPEG, WebP, AVIF or GIF, as
 * a dock item's `image` is: never SVG. Drawn `width` CSS pixels wide (default `ABOUT_WORDMARK_WIDTH`, at most
 * `MAX_ABOUT_WORDMARK_WIDTH`, and never past the panel), its height from the picture's own proportions.
 */
export interface WordmarkImage {
  readonly light: string
  readonly dark: string
  readonly width?: number
}

/** How wide About draws a `WordmarkImage` given no `width`, in CSS pixels. */
export const ABOUT_WORDMARK_WIDTH = 188
/** The widest `width` a `WordmarkImage` may ask for: about as wide as About's panel. */
export const MAX_ABOUT_WORDMARK_WIDTH = 480

/**
 * What the app says about itself, for its section of the host's one About. Its links, and its facts',
 * are http(s), `mailto:` or on the app's origin (`checkChrome`); a host opens them in the system
 * browser or mail app, or in a new window with `rel="noopener noreferrer"`, never in its own frame.
 */
export interface HostAbout {
  readonly name: string
  /** The name as a wide picture, for a host to draw at the top in place of `name` as text. */
  readonly wordmarkImage?: WordmarkImage
  readonly version?: string
  readonly links: readonly { readonly label: string; readonly url: string }[]
  /** A short line under the links, never copied: what this build can and cannot say. Text only. */
  readonly note?: string
  /** Null while the app is still reading them; `[]` when there is nothing to report, and nothing to copy. */
  readonly facts: readonly HostAboutSection[] | null
}

/**
 * Everything an app would draw around its desktop, for the host to draw instead. The host's frame has
 * the one Settings and About: an app sends its sections and facts, and draws no gear and no About item
 * of its own. Widgets are not in it: they stay on the app's desktop.
 */
export interface DeskChrome {
  readonly menus: readonly HostMenu[]
  readonly dock: readonly HostDockEntry[]
  /** Empty for an app with no settings; one entry with the id `''` for one whose Settings is a window of its own. */
  readonly settings: readonly HostSettingsSection[]
  /** Null for an app that declared nothing about itself. */
  readonly about: HostAbout | null
}

/** Who sent a broadcast, as the host stamped it. */
export interface BroadcastSender {
  readonly id: string
  /** Present when the sender is the app whose theme every app wears. */
  readonly role?: 'primary'
}

/**
 * Whose broadcasts a subscription is for: an app's id, or `'primary'` for whichever app is the
 * primary, so a subscriber need not change when the host makes another app primary.
 */
export type Publisher = 'primary' | (string & {})

/** What a host's command is for: the app's menus, its dock, or its Settings. */
export type CommandTarget = 'menu' | 'dock' | 'settings'

/**
 * An Alt + two-finger horizontal swipe that started on the app's desktop background, passed to the host,
 * which moves between apps with it. One that starts inside a window is the window's, and never sent.
 */
export interface AppSwipe {
  readonly type: 'swipe'
  readonly phase: 'begin' | 'move' | 'end' | 'cancel'
  /**
   * How far the fingers have gone since `begin`, in CSS pixels, as the page scrolls: positive toward the
   * workspace on the right, the next one, or the previous where the host reads right to left (desk#606).
   * The total, not the step, so a host that drops moves loses nothing.
   */
  readonly delta: number
  /** At `end`: how fast they were going as they lifted, in pixels a second, signed as `delta`. */
  readonly velocity?: number
  /**
   * At `begin`: the swipe was begun with Alt (Option on a Mac) held, as every swipe `watchSwipes` passes on is. A
   * host's router refuses a swipe begun without it, so a plain two-finger swipe never switches workspaces.
   */
  readonly alt?: true
}

/**
 * A trackpad pinch that started on the app's desktop background: the host opens its overview with it.
 * One inside a window is the window's (its zoom, say), and never sent.
 */
export interface AppPinch {
  readonly type: 'pinch'
  readonly phase: 'begin' | 'move' | 'end' | 'cancel'
  /** How far the fingers have pinched since `begin`, as a scale: below 1 is pinching in. The total, not the step. */
  readonly scale: number
  /** At `end`: how fast the scale was changing as they lifted, per second. */
  readonly velocity?: number
}

/** A gesture on the desktop background, passed to the host. */
export type AppGesture = AppSwipe | AppPinch

/** The cancel that puts back `gesture`, where it had got to: its type, at its last distance or scale. */
export const cancelOf = (gesture: AppGesture): AppGesture =>
  gesture.type === 'swipe' ? { type: 'swipe', phase: 'cancel', delta: gesture.delta } : { type: 'pinch', phase: 'cancel', scale: gesture.scale }

/**
 * What the host says in place of an app's own welcome: plain text, for a host that knows how the app is used inside
 * it (which of its own controls reach the app's work, say). The app shows it where it would show its default
 * welcome, and its default when there is none. `action`, at most one, is a link the app opens as any link, or a
 * command the app sends back (`runWelcomeAction`) for the host to carry out.
 */
export interface HostWelcome {
  readonly title?: string
  readonly body: string
  readonly action?: { readonly label: string; readonly href: string } | { readonly label: string; readonly command: string }
}

/** The most characters a `HostWelcome`'s title, body and action label may have: `isHostWelcome` refuses longer. */
export const MAX_WELCOME_TITLE = 80
export const MAX_WELCOME_BODY = 500
export const MAX_WELCOME_LABEL = 40

/** What an app sends its host. Untrusted at the host's end: check it with `isAppToHost`. */
export type AppToHost =
  | { readonly desk: 1; readonly kind: 'chrome'; readonly chrome: DeskChrome }
  | { readonly desk: 1; readonly kind: 'publish'; readonly topic: string; readonly payload: unknown }
  | { readonly desk: 1; readonly kind: 'subscribe'; readonly publisher: Publisher; readonly topic: string }
  | { readonly desk: 1; readonly kind: 'unsubscribe'; readonly publisher: Publisher; readonly topic: string }
  /** Sent on connecting: the host answers with the app's `role`. */
  | { readonly desk: 1; readonly kind: 'hello' }
  | { readonly desk: 1; readonly kind: 'gesture'; readonly gesture: AppGesture }
  /** Asks for one of the host's own assets by name; the host answers with the same `id`. */
  | { readonly desk: 1; readonly kind: 'asset'; readonly id: number; readonly name: string }
  /** The person chose the welcome's action, a command: the host carries it out. */
  | { readonly desk: 1; readonly kind: 'welcome-action' }
  /** The answer to the host's `assist` list: the app's fields (assist.ts), with the request's `id`. */
  | { readonly desk: 1; readonly kind: 'assist-fields'; readonly id: number; readonly list: AssistList }
  /** The answer to the host's `assist` set or undo, with the request's `id`: done, or refused and why. */
  | { readonly desk: 1; readonly kind: 'assist-result'; readonly id: number; readonly ok: true }
  | { readonly desk: 1; readonly kind: 'assist-result'; readonly id: number; readonly ok: false; readonly reason: AssistRefusal }
  /** While the host watches (`assist-watch`): the app's fields changed, and the host may ask for them again. */
  | { readonly desk: 1; readonly kind: 'assist-changed' }
  /** The person pressed Stop on the assistant's sign (desk#372): the host ends its run in this app. */
  | { readonly desk: 1; readonly kind: 'assist-stop' }
  /** The answer to the host's `assist` queries (desk#371): what the app can answer, with the request's `id`. */
  | { readonly desk: 1; readonly kind: 'assist-queries'; readonly id: number; readonly queries: readonly AssistQueryInfo[] }
  /**
   * The answer to the host's `assist` query, with the request's `id`: its result, plain JSON within the bytes asked,
   * and `cut` when items were left out to fit; or refused and why, with the param at fault (`param`) for an argument
   * and the result's size (`bytes`) for one too large to cut.
   */
  | { readonly desk: 1; readonly kind: 'assist-answer'; readonly id: number; readonly ok: true; readonly result: unknown; readonly cut?: { readonly left: number } }
  | { readonly desk: 1; readonly kind: 'assist-answer'; readonly id: number; readonly ok: false; readonly reason: AssistRefusal; readonly param?: string; readonly bytes?: number }

/** What a host sends an app: a choice from the chrome it draws, or another app's broadcast, stamped. */
export type HostToApp =
  /** A menu item or dock item chosen by its id, or Settings opened at a section's id (`''` for the first). */
  | { readonly desk: 1; readonly kind: 'command'; readonly target: CommandTarget; readonly id: string }
  | { readonly desk: 1; readonly kind: 'broadcast'; readonly from: BroadcastSender; readonly topic: string; readonly payload: unknown }
  /**
   * Whether the app is the primary, whose theme the others wear: the answer to `hello`, and again when it changes.
   * `drawsWallpaper`, when true, says the host draws the wallpaper under the apps' views, so an app leaves its
   * desktop's ground transparent; absent (as from a host built before it) means false. `welcome`, when present, is
   * the host's welcome for this app (`HostWelcome`); absent means the app shows its own.
   */
  | { readonly desk: 1; readonly kind: 'role'; readonly primary: boolean; readonly drawsWallpaper?: boolean; readonly welcome?: HostWelcome }
  /** The answer to an `asset` request: its bytes, or null for none the app may have. */
  | { readonly desk: 1; readonly kind: 'asset'; readonly id: number; readonly asset: HostAsset | null }
  /**
   * The host's assistant asks for the app's fields (`list`), sets one (`set`, to `value`), or puts back what the last
   * set changed (`undo`). Fields are named by the ids the app listed. The app answers with the same `id`.
   */
  | { readonly desk: 1; readonly kind: 'assist'; readonly id: number; readonly verb: 'list' }
  | { readonly desk: 1; readonly kind: 'assist'; readonly id: number; readonly verb: 'set'; readonly field: string; readonly value: AssistValue }
  | { readonly desk: 1; readonly kind: 'assist'; readonly id: number; readonly verb: 'undo'; readonly field: string }
  /**
   * The host's assistant asks what queries the app answers (`queries`), or runs one (`query`) by name, with arguments
   * checked against its params and the most bytes it wants back (desk#371).
   */
  | { readonly desk: 1; readonly kind: 'assist'; readonly id: number; readonly verb: 'queries' }
  | { readonly desk: 1; readonly kind: 'assist'; readonly id: number; readonly verb: 'query'; readonly name: string; readonly args: Readonly<Record<string, string | number | boolean>>; readonly maxBytes: number }
  /** Whether the host wants `assist-changed` when the app's fields change. Off until it says on. */
  | { readonly desk: 1; readonly kind: 'assist-watch'; readonly on: boolean }
  /**
   * Whether the host's assistant is driving this app now (desk#372), and what its sign says: its name, and whether
   * the host opened the window for it. null when the run has ended. The app draws the sign; the host keeps the run.
   */
  | { readonly desk: 1; readonly kind: 'assist-driving'; readonly driving: { readonly name: string; readonly opened: boolean } | null }

/*
 * THE HOST'S OWN ASSETS.
 *
 * A theme passed from one app to another can't load anything from the app that made it: each app has its own
 * origin, and one app must not make the others fetch from wherever it likes. Fonts and wallpaper reach them
 * instead as the host's own assets, named in the theme as `asset:<name>`. The host lists the names it has,
 * passes a theme only if every asset it names is one of them, and hands the bytes over on request; nothing
 * from an app's origin crosses. A host that lets a person choose their own picture or font adopts it into
 * its store first, and lists it.
 */

/** One of the host's assets, as it hands it over: its media type and its bytes. */
export interface HostAsset {
  readonly type: string
  readonly bytes: ArrayBuffer
}

/** How a theme names a host asset: `asset:` and the name. */
export const ASSET_PREFIX = 'asset:'

/** A name a host may give an asset: words, dots and hyphens in up to four parts split by slashes, never `..`. */
export const isAssetName = (name: unknown): name is string =>
  typeof name === 'string' && name.length <= 120 && /^[\w-]+(\.[\w-]+)*(\/[\w-]+(\.[\w-]+)*){0,3}$/.test(name)

/** The asset `ref` names (`asset:wallpapers/dunes.jpg` → `wallpapers/dunes.jpg`), or null when it names none. */
export const assetName = (ref: string): string | null => {
  const name = ref.startsWith(ASSET_PREFIX) ? ref.slice(ASSET_PREFIX.length) : null
  return isAssetName(name) ? name : null
}

/**
 * Whether `value` is an asset as a host hands one over: a short media type and its bytes. The bytes are told
 * by their tag, not `instanceof`: copied across a bridge or a frame, they are another realm's ArrayBuffer.
 */
export const isHostAsset = (value: unknown): value is HostAsset =>
  isRecord(value) && typeof value.type === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(value.type) && Object.prototype.toString.call(value.bytes) === '[object ArrayBuffer]'

/**
 * The app's end of the connection to its host. The host provides it — an Electron preload through
 * `contextBridge`, a framed page through `postMessage` — as `globalThis.deskHost`.
 */
export interface DeskHostBridge {
  /** The protocol the host speaks. An app that does not speak it runs unhosted. */
  readonly version: number
  send(message: AppToHost): void
  /** Calls the listener with each message from the host; returns an unsubscribe. */
  onMessage(listener: (message: HostToApp) => void): () => void
  /** The logs of what the host runs, when it shares them with this (trusted) app: read them with `hostLogs` (hostLogs.ts). */
  readonly logs?: DeskHostLogs
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Whether `value` has a bridge's shape: `globalThis.deskHost` is set by code this page does not own. */
export function isDeskHostBridge(value: unknown): value is DeskHostBridge {
  return isRecord(value) && typeof value.version === 'number' && typeof value.send === 'function' && typeof value.onMessage === 'function'
}

/** Whether [win] is in a frame: it has a parent, and is not its own (a top window is). */
const isFramed = (win: { readonly parent: unknown }): boolean => !!win.parent && win.parent !== win

/**
 * The host this page runs in: one that put a bridge that speaks this protocol on `globalThis.deskHost` (an Electron
 * preload), else, in a frame, the page framing it when this page names that page's origin in its
 * `<meta name="desk-host-origins">` (`framedHost`); null otherwise.
 */
export function findDeskHost(): DeskHostBridge | null {
  const candidate = (globalThis as { deskHost?: unknown }).deskHost
  if (isDeskHostBridge(candidate)) return candidate.version === DESK_PROTOCOL ? candidate : null
  // Only a framed page looks for the tag: a top window (every page Electron hosts, or none) reads nothing from the
  // document, and a document without querySelector (a test's stub, a partial DOM) is no host rather than a throw.
  if (typeof window === 'undefined' || !isFramed(window)) return null
  const head = typeof document === 'undefined' ? undefined : document.head
  const meta = typeof head?.querySelector === 'function' ? head.querySelector(`meta[name="${HOST_ORIGINS_META}"]`) : null
  const origins = meta?.getAttribute('content')?.split(/\s+/).filter(Boolean) ?? []
  return origins.length > 0 ? framedHost(origins, window) : null
}

/*
 * A HOST THAT FRAMES THE APP: a web page running several Desk apps in iframes (the browser workspaces host), which
 * speaks the same protocol through `postMessage`.
 *
 * An app is framed by any page that wants to, so it takes as its host only a page it names: the origins in its
 * `<meta name="desk-host-origins" content="https://host.example http://127.0.0.1:8042">`, which its own server
 * writes (a development build's, say). Without the tag it never takes a framing page as its host, and runs as if
 * unhosted. A message is heard only from the window that frames it (`event.source` is its parent) at one of those
 * origins, and once one has been heard, at that origin alone; a message is sent only to those origins, never to '*',
 * so a page of another origin that frames it hears nothing: the browser drops a message whose target origin is not
 * the receiving page's. Where the browser says who frames the page (`location.ancestorOrigins`, not in Firefox), the
 * app knows its host's origin before anything is sent, and one not named is no host.
 *
 * The app's half of the host's checks, not a substitute for them: the host still checks every message it hears
 * (`isAppToHost`, its router) and knows which app sent it by the frame it came from, never by the message.
 */

/** The meta tag an app names the origins of the pages that may host it with, space-separated. */
export const HOST_ORIGINS_META = 'desk-host-origins'

/** [origin] as an origin exactly (`https://host.example`, `http://127.0.0.1:8042`): a URL's origin, nothing more. */
const isOrigin = (origin: string): boolean => {
  try {
    const url = new URL(origin)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === origin
  } catch {
    return false
  }
}

/** What `framedHost` uses of the page's window; a test gives its own. */
export interface FramedWindow {
  readonly parent: { postMessage(message: unknown, targetOrigin: string): void } | null
  readonly location?: { readonly ancestorOrigins?: { readonly length: number; readonly [index: number]: string } }
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

/**
 * The page that frames this one as its Desk host, when it is at one of [origins] (`HOST_ORIGINS_META`); null when the
 * page is not framed, names no origin, or is framed by a page the browser says is at another origin.
 */
export function framedHost(origins: readonly string[], win: FramedWindow): DeskHostBridge | null {
  const parent = win.parent
  if (!parent || !isFramed(win)) return null
  const allowed = origins.filter(isOrigin)
  if (allowed.length === 0) return null
  // The browser's word for who frames this page, where it gives it: the first is the parent's.
  const ancestor = win.location?.ancestorOrigins?.length ? win.location.ancestorOrigins[0] : undefined
  if (ancestor !== undefined && !allowed.includes(ancestor)) return null
  let host: string | null = ancestor ?? null
  const listeners = new Set<(message: HostToApp) => void>()
  const onMessage = (event: MessageEvent): void => {
    if (event.source !== (parent as unknown) || !allowed.includes(event.origin)) return
    if (host !== null && event.origin !== host) return
    if (!isHostToApp(event.data)) return
    host = event.origin
    for (const listener of [...listeners]) listener(event.data)
  }
  return {
    version: DESK_PROTOCOL,
    send(message) {
      // Before the host has spoken, to each origin it may be at: the browser delivers to the one it is at, if any.
      for (const origin of host !== null ? [host] : allowed) {
        try {
          parent.postMessage(message, origin)
        } catch {
          // Not data a frame can be sent (connectHost sends only data), or the frame went: nothing reaches the host.
        }
      }
    },
    onMessage(listener) {
      if (listeners.size === 0) win.addEventListener('message', onMessage)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) win.removeEventListener('message', onMessage)
      }
    },
  }
}

const isString = (value: unknown): value is string => typeof value === 'string'

/**
 * The longest topic, or publisher of a subscription, in characters. A host matches every broadcast against
 * each app's subscriptions: without a bound, one app's few hundred subscriptions of a megabyte each would make
 * every broadcast slow, and hold that much of the host's memory. Real topics are a few words (`ride.selected`),
 * and app ids short, so the limit is far above any. A message from an app with a
 * longer one is refused (`'malformed'`); `connectHost` does not send one, nor hear one from its host.
 */
export const MAX_TOPIC = 256

/** A topic or publisher a message may carry: a string of 1 to MAX_TOPIC characters. */
const isTopic = (value: unknown): value is string => isString(value) && value.length > 0 && value.length <= MAX_TOPIC

/** What plain text may not hold: a control character but a tab or line break, or one that overrides the text's direction. */
// eslint-disable-next-line no-control-regex
export const NOT_PLAIN = /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/
/** Text of at most `max` characters with something in it, plain (`NOT_PLAIN`), and one line (no U+2028/9 either) unless `lines`. */
export const isText = (value: unknown, max: number, lines = false): value is string =>
  isString(value) && value.trim() !== '' && value.length <= max && !NOT_PLAIN.test(value) && (lines || !/[\n\u2028\u2029]/.test(value))
const isWebLink = (value: unknown): value is string => {
  if (!isString(value) || value.length > 2048) return false
  try {
    const url = new URL(value)
    // No user or password: `https://example.com@elsewhere/` would read as the one and open the other.
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
  } catch {
    return false
  }
}

/** Whether `value` is a welcome a host may send: plain text within the limits, a web link or a command id for its action. */
export function isHostWelcome(value: unknown): value is HostWelcome {
  if (!isRecord(value) || !isText(value.body, MAX_WELCOME_BODY, true)) return false
  if (value.title !== undefined && !isText(value.title, MAX_WELCOME_TITLE)) return false
  const action = value.action
  if (action === undefined) return true
  if (!isRecord(action) || !isText(action.label, MAX_WELCOME_LABEL)) return false
  return 'href' in action ? !('command' in action) && isWebLink(action.href) : isTopic(action.command)
}
const isList = (value: unknown): value is unknown[] => Array.isArray(value)

/** Whether a message from an app has the shape of one. A host checks before acting on it: the app is not trusted. */
export function isAppToHost(value: unknown): value is AppToHost {
  if (!isRecord(value) || value.desk !== DESK_PROTOCOL) return false
  switch (value.kind) {
    case 'chrome': {
      const chrome = value.chrome
      return isRecord(chrome) && isList(chrome.menus) && isList(chrome.dock) && isList(chrome.settings) && (chrome.about === null || isRecord(chrome.about))
    }
    case 'publish':
      return isTopic(value.topic)
    case 'subscribe':
    case 'unsubscribe':
      return isString(value.publisher) && value.publisher.length <= MAX_TOPIC && isTopic(value.topic)
    case 'hello':
      return true
    case 'gesture':
      return isAppGesture(value.gesture)
    case 'asset':
      return Number.isSafeInteger(value.id) && isAssetName(value.name)
    case 'welcome-action':
    case 'assist-changed':
    case 'assist-stop':
      return true
    case 'assist-fields':
      return Number.isSafeInteger(value.id) && isRecord(value.list)
    case 'assist-result':
      return Number.isSafeInteger(value.id) && (value.ok === true || (value.ok === false && isString(value.reason) && value.reason.length <= 64))
    case 'assist-queries':
      // Each query is checked by the host (checkAssistQueries), dropped alone when it fails.
      return Number.isSafeInteger(value.id) && isList(value.queries)
    case 'assist-answer':
      if (!Number.isSafeInteger(value.id)) return false
      if (value.ok === true) return 'result' in value && (value.cut === undefined || (isRecord(value.cut) && isCount(value.cut.left)))
      return (
        value.ok === false &&
        isString(value.reason) &&
        value.reason.length <= 64 &&
        (value.param === undefined || isAssistParamName(value.param)) &&
        (value.bytes === undefined || isCount(value.bytes))
      )
    default:
      return false
  }
}

/** Whether `value` is a count of at least one: a whole number of bytes, items or the like. */
export const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

/** A field id as an app lists it: a short token of word characters and hyphens. */
export const isAssistFieldId = (value: unknown): value is string => isString(value) && /^[\w-]{1,64}$/.test(value)
/** A query's name (desk#371): a lower-case letter, then lower-case letters, digits and hyphens, at most 64 in all. */
export const isAssistQueryName = (value: unknown): value is string => isString(value) && /^[a-z][a-z0-9-]{0,63}$/.test(value)
/** A query param's name: a letter, then letters, digits, `_` and `-`, at most 64 in all; a key no object holds of its own. */
export const isAssistParamName = (value: unknown): value is string => isString(value) && /^[A-Za-z][\w-]{0,63}$/.test(value)
/** Whether `value` is arguments a query may be sent: at most `MAX_ASSIST_PARAMS`, by param name, each text, a finite number, or on or off. */
const isAssistArgs = (value: unknown): boolean =>
  isRecord(value) &&
  !isList(value) &&
  Object.keys(value).length <= MAX_ASSIST_PARAMS &&
  Object.entries(value).every(([key, v]) => isAssistParamName(key) && ((isString(v) && v.length <= MAX_ASSIST_VALUE) || isFiniteNumber(v) || typeof v === 'boolean'))

const PHASES: readonly unknown[] = ['begin', 'move', 'end', 'cancel']
export const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Whether `value` is a gesture as an app sends one: a known phase, and finite numbers; a pinch's scale above 0; a swipe's `alt` true if there. */
export const isAppGesture = (value: unknown): value is AppGesture =>
  isRecord(value) &&
  PHASES.includes(value.phase) &&
  (value.velocity === undefined || isFiniteNumber(value.velocity)) &&
  (value.type === 'swipe'
    ? isFiniteNumber(value.delta) && (value.alt === undefined || value.alt === true)
    : value.type === 'pinch' && isFiniteNumber(value.scale) && value.scale > 0)

/** Whether a message from a host has the shape of one. */
export function isHostToApp(value: unknown): value is HostToApp {
  if (!isRecord(value) || value.desk !== DESK_PROTOCOL) return false
  switch (value.kind) {
    case 'command':
      return (value.target === 'menu' || value.target === 'dock' || value.target === 'settings') && isString(value.id)
    case 'broadcast':
      return isRecord(value.from) && isString(value.from.id) && isTopic(value.topic)
    case 'role':
      // A welcome is not checked here: one this app refuses (a newer host's, say) leaves it its own, not its role unheard.
      return typeof value.primary === 'boolean' && (value.drawsWallpaper === undefined || typeof value.drawsWallpaper === 'boolean')
    case 'asset':
      return Number.isSafeInteger(value.id) && (value.asset === null || isHostAsset(value.asset))
    case 'assist':
      if (!Number.isSafeInteger(value.id)) return false
      if (value.verb === 'list' || value.verb === 'queries') return true
      if (value.verb === 'query') return isAssistQueryName(value.name) && isAssistArgs(value.args) && isCount(value.maxBytes) && (value.maxBytes as number) <= MAX_ASSIST_RESULT
      if (value.verb === 'undo') return isAssistFieldId(value.field)
      return value.verb === 'set' && isAssistFieldId(value.field) && isAssistValue(value.value)
    case 'assist-watch':
      return typeof value.on === 'boolean'
    case 'assist-driving':
      return (
        value.driving === null ||
        (isRecord(value.driving) && isText(value.driving.name, MAX_ASSIST_NAME) && typeof value.driving.opened === 'boolean')
      )
    default:
      return false
  }
}

/**
 * How much `value` takes as JSON, or Infinity when it is not data (a cycle, a BigInt, or an object but a plain
 * one or an array): how the host bounds what an app sends, and an app what it keeps of what it hears. A buffer, map or set crosses a structured clone
 * whole yet takes `{}` as JSON, so counted it would carry any size past the limit. Past `max` it stops early
 * and answers more than `max`: a sparse array, or one object named many times, crosses a clone as almost
 * nothing yet would take gigabytes and seconds as JSON, so the JSON is never built for one.
 */
export const jsonSize = (value: unknown, max: number): number => {
  // A lower bound on the JSON so far: an array a character per element, counted before any is read; a property its key; a string its length.
  let least = 0
  try {
    // Anything else is swapped for a BigInt, which JSON refuses.
    return JSON.stringify(value ?? null, function (this: unknown, key: string, v: unknown) {
      least += (Array.isArray(this) ? 0 : 1 + key.length) + (Array.isArray(v) ? v.length : typeof v == 'string' ? v.length : 0)
      if (least > max) throw TOO_LARGE
      return typeof v != 'object' || !v || /t (Object|Array)]/.test(Object.prototype.toString.call(v)) ? v : 0n
    }).length
  } catch (error) {
    return error === TOO_LARGE ? max + 1 : Infinity
  }
}

const TOO_LARGE = Symbol('too large')

/** A broadcast as an app hears it. */
export interface Broadcast<T = unknown> {
  readonly from: BroadcastSender
  readonly topic: string
  readonly payload: T
}

/** The app's side of hosted mode, over a bridge: what it sends the host, and what it hears back. */
export interface HostClient {
  readonly bridge: DeskHostBridge
  /** Replaces part of the chrome. Changes made in one task go to the host as one message. */
  setChrome(part: Partial<DeskChrome>): void
  /** Calls the listener with the id of each menu item, dock item or Settings section the host says was chosen. */
  onCommand(target: CommandTarget, listener: (id: string) => void): () => void
  /**
   * Says something on a topic. The host passes it on only if this app may publish it, and only plain JSON
   * data (objects, arrays, strings, numbers, booleans, null) of at most its `maxPayload` as JSON: a buffer,
   * typed array, map or set is dropped whatever its size, so send bytes as base64 or a list of numbers. A topic
   * longer than MAX_TOPIC is not sent.
   */
  publish(topic: string, payload: unknown): void
  /**
   * Hears `publisher`'s broadcasts on `topic` (`ride.*` takes a branch), if the host granted it. The
   * host replays the last one straight away, so an app that starts late still hears the current theme; the theme
   * up to a few times a second, the rest within the host's replay budget for this app (by default all a publisher
   * keeps, once a second), past which it comes as that second ends.
   * A topic or publisher longer than MAX_TOPIC, which the host would refuse, is not asked for: it hears nothing.
   */
  subscribe<T = unknown>(publisher: Publisher, topic: string, handler: (broadcast: Broadcast<T>) => void): () => void
  /** Whether the host says this app is the primary; null until it has said. */
  primary(): boolean | null
  /** Calls the listener when the host says whether this app is the primary, now and on any change. */
  onRole(listener: (primary: boolean) => void): () => void
  /**
   * Whether the host draws the wallpaper under this app's view, so the app leaves its desktop's ground and page
   * background transparent and the host's one picture shows through. False until the host says so, and always
   * from a host built before it. Said with the role.
   */
  drawsWallpaper(): boolean
  /** Calls the listener when the host says whether it draws the wallpaper: now if it has said it does, and on any change. */
  onDrawsWallpaper(listener: (draws: boolean) => void): () => void
  /** The host's welcome for this app, said with the role: null while it has said none (and always from a host built before it). */
  welcome(): HostWelcome | null
  /** Calls the listener with the host's welcome, or null: now if it has said one, and on any change. */
  onWelcome(listener: (welcome: HostWelcome | null) => void): () => void
  /** Tells the host the person chose the welcome's action, when it is a command; the host carries it out. */
  runWelcomeAction(): void
  /** Passes a swipe or pinch on the desktop background to the host. `DeskProvider`'s `Desktop` does this itself. */
  gesture(gesture: AppGesture): void
  /**
   * One of the host's own assets, by name: null when the host has none by that name for this app, doesn't
   * answer within ASSET_WAIT_MS, or the client closes first. `applyTheme` asks for the fonts and wallpaper a
   * theme names this way.
   */
  asset(name: string): Promise<HostAsset | null>
  /** Stops listening, takes the chrome away, and puts back a swipe or pinch under way. */
  close(): void
}

/** What reads and sets the page (`@liberation-data/desk/assist`): loaded the first time the host's assistant asks, and kept. */
let assistModule: Promise<typeof import('../assist/index.js')> | null = null
const loadAssist = () =>
  (assistModule ??= import('../assist/index.js').catch((error: unknown) => {
    // A load that failed (a chunk the network dropped) is tried again at the next ask, not given up for good.
    assistModule = null
    throw error
  }))

/**
 * The app's answer to its host's assistant. A page with no document has no fields, and is off; its queries still
 * answer, as they read the app's data, not its page. One that can't load what reads it gives no answer to a list of
 * fields or queries (the host gives up on it) and `failed` to a set, undo or query; a connection closed meanwhile,
 * nothing, and does nothing it was asked (a query running then is aborted through `signal`).
 */
async function answerAssist(message: Extract<HostToApp, { kind: 'assist' }>, doc: Document | null, closed: () => boolean, signal: AbortSignal): Promise<AppToHost | null> {
  const { id, verb } = message
  const query = verb === 'queries' || verb === 'query'
  if (!doc && !query) return verb === 'list' ? { desk: DESK_PROTOCOL, kind: 'assist-fields', id, list: { fields: [], unlabelled: 0, off: true } } : { desk: DESK_PROTOCOL, kind: 'assist-result', id, ok: false, reason: 'off' }
  try {
    const assist = await loadAssist()
    if (closed()) return null
    const answer = await assist.answerAssist(message, doc, signal)
    return closed() ? null : answer
  } catch {
    if (verb === 'list' || verb === 'queries') return null
    return { desk: DESK_PROTOCOL, kind: query ? 'assist-answer' : 'assist-result', id, ok: false, reason: 'failed' }
  }
}

const EMPTY_CHROME: DeskChrome = { menus: [], dock: [], settings: [], about: null }

/** How long an asset request waits for the host's answer before it is given up as none. */
export const ASSET_WAIT_MS = 10_000

/** Where this page's assets come from: the connected host's client, or in the host's own page its store (`serveAssets`). */
let assetSource: ((name: string) => Promise<HostAsset | null>) | null = null
/** The next asset request's id, counted across the page: two connections over one bridge both hear each answer. */
let nextAsset = 1

/** One of the host's assets, by name, from the connected host or the store it serves; null with neither, or none by that name. */
export const hostAsset = (name: string): Promise<HostAsset | null> => (assetSource ? assetSource(name) : Promise.resolve(null))

/**
 * Serves a host's own assets to its own page, which has no host to ask: `applyTheme` there (the host's
 * shell and overview wearing the theme it publishes) then wears `asset:` fonts and wallpaper too. `assets` is
 * the store the host gives its router, read as a method the way the router reads it; what it gives that is
 * no asset counts as none. Call it before the first theme is worn. Returns a stop.
 */
export function serveAssets(assets: { read(name: string): HostAsset | null | PromiseLike<HostAsset | null> }): () => void {
  // Read in a step of its own, so a store that throws as it is called fails like one that rejects, and
  // never into applyTheme's caller.
  const source = (name: string) =>
    Promise.resolve()
      .then(() => (isAssetName(name) ? assets.read(name) : null))
      .then(
        found => (isHostAsset(found) ? found : null),
        () => null,
      )
  assetSource = source
  return () => {
    if (assetSource === source) assetSource = null
  }
}

/**
 * How many topics, and how many bytes of payload as JSON, each subscription keeps the last broadcast of, for a
 * handler that joins it later. A branch subscription (`ride.*`) can hear ever-new topics, so without a bound
 * what it keeps would grow for as long as it listens. Past either, the topic heard least recently is forgotten;
 * a payload larger than the bytes alone, or not JSON data, is heard but not kept. The theme is not counted,
 * and never forgotten. As the host's own defaults for what it keeps for replay (`keptTopics`, `keptBytes`).
 */
const HEARD_TOPICS = 256
const HEARD_BYTES = 4 * 1024 * 1024

/** The last of something on each topic, the least recently set first, each with its size as JSON (the theme 0); and the bytes of those. */
export interface Latest<T extends { readonly size: number }> {
  readonly last: Map<string, T>
  bytes: number
}

/** Forgets what `latest` holds on `topic`, giving back its bytes; returns it. */
export function forgetLatest<T extends { readonly size: number }>(latest: Latest<T>, topic: string): T | undefined {
  const was = latest.last.get(topic)
  if (was) latest.last.delete(topic), (latest.bytes -= was.size)
  return was
}

/**
 * Sets `entry` as the most recent on `topic`, within `topics` topics and `bytes` bytes: forgets what was on `topic`,
 * and the least recently set to make room, handing each to `gone`. One larger than `bytes` alone is not kept. The
 * theme is not counted, and never forgotten to make room. What a host keeps for replay, per publisher, and
 * `connectHost` for a late handler, per subscription.
 */
export function keepLatest<T extends { readonly size: number }>(latest: Latest<T>, topic: string, entry: T, topics: number, bytes: number, gone?: (entry: T) => void): void {
  const forget = (old: string) => {
    const was = forgetLatest(latest, old)
    if (was) gone?.(was)
  }
  forget(topic)
  if (topic !== THEME_TOPIC && (entry.size > bytes || topics < 1)) return
  for (const old of [...latest.last.keys()]) {
    if (topic === THEME_TOPIC || (latest.last.size - Number(latest.last.has(THEME_TOPIC)) < topics && latest.bytes + entry.size <= bytes)) break
    if (old !== THEME_TOPIC) forget(old)
  }
  latest.last.set(topic, entry)
  latest.bytes += entry.size
}

/** Connects an app to its host over `bridge`. `DeskProvider` does this for a React app; a page without React calls it itself. */
export function connectHost(bridge: DeskHostBridge): HostClient {
  let chrome = EMPTY_CHROME
  let queued = false
  let closed = false
  /** The assistant's sign's Stop, through this bridge: also what marks the sign as this bridge's (core/assistSign.ts). */
  const stopSign = () => void (!closed && bridge.send({ desk: DESK_PROTOCOL, kind: 'assist-stop' }))
  /** Aborts the queries running for this connection's host when it closes: nobody is left to hear them. */
  const queries = new AbortController()
  const commands: Record<CommandTarget, Set<(id: string) => void>> = { menu: new Set(), dock: new Set(), settings: new Set() }
  type Handler = (broadcast: Broadcast<never>) => void
  /**
   * Per subscription, the broadcasts last heard on each topic it covers, for a second handler that joins later,
   * the least recently heard first, each with its size as JSON; and the bytes of those, the theme aside.
   */
  type Subscription = Latest<{ broadcast: Broadcast; size: number }> & { publisher: Publisher; topic: string; handlers: Set<Handler> }
  const subscriptions = new Map<string, Subscription>()
  const keyOf = (publisher: string, topic: string) => `${publisher}\u0000${topic}`
  let primary: boolean | null = null
  const roles = new Set<(primary: boolean) => void>()
  let drawsWallpaper = false
  const wallpapers = new Set<(draws: boolean) => void>()
  let welcome: HostWelcome | null = null
  const welcomes = new Set<(welcome: HostWelcome | null) => void>()
  /** A swipe or pinch under way, where it had got to, so closing puts it back: a watcher stopped after the close is not heard. */
  let open: AppGesture | null = null
  /** Asset requests waiting for their answer, by id. */
  const waiting = new Map<number, (asset: HostAsset | null) => void>()

  /** Stops watching the fields while the host watches them; and which watch request is the latest, as each waits for the module. */
  let unwatch: (() => void) | null = null
  let watchTurn = 0
  /** Whether the host wants to hear of changes; a watch whose load failed is armed at the next ask. */
  let watching = false
  const watch = (turn: number) => {
    if (!watching || !doc) return
    void loadAssist().then(
      fields => {
        if (closed || turn !== watchTurn || !watching || unwatch) return
        unwatch = fields.watchAssistFields(doc, () => !closed && bridge.send({ desk: DESK_PROTOCOL, kind: 'assist-changed' }))
      },
      () => {},
    )
  }
  const doc = typeof document === 'undefined' ? null : document

  const stop = bridge.onMessage(message => {
    if (closed || !isHostToApp(message)) return
    if (message.kind === 'assist') {
      // A watch whose load failed is tried again with the next ask.
      if (watching && !unwatch) watch(watchTurn)
      void answerAssist(message, doc, () => closed, queries.signal).then(answer => {
        if (answer && !closed) bridge.send(answer)
      })
      return
    }
    if (message.kind === 'assist-driving') {
      showAssistDriving(message.driving, stopSign)
      return
    }
    if (message.kind === 'assist-watch') {
      unwatch?.()
      unwatch = null
      watching = message.on && doc !== null
      watch(++watchTurn)
      return
    }
    if (message.kind === 'asset') {
      waiting.get(message.id)?.(message.asset)
      return
    }
    if (message.kind === 'role') {
      const said = isHostWelcome(message.welcome) ? message.welcome : null
      if (JSON.stringify(said) !== JSON.stringify(welcome)) {
        welcome = said
        tellEach(welcomes, listener => listener(said))
      }
      const draws = message.drawsWallpaper === true
      if (draws !== drawsWallpaper) {
        drawsWallpaper = draws
        tellEach(wallpapers, listener => listener(draws))
      }
      if (primary === message.primary) return
      primary = message.primary
      tellEach(roles, listener => listener(message.primary))
      return
    }
    if (message.kind === 'command') {
      tellEach(commands[message.target], listener => listener(message.id))
      return
    }
    const { from, topic, payload } = message
    // Measured once, however many subscriptions hear it.
    let size: number | undefined
    for (const sub of [...subscriptions.values()]) {
      const fromThem = sub.publisher === 'primary' ? from.role === 'primary' : sub.publisher === from.id
      if (!fromThem || !topicMatches(sub.topic, topic)) continue
      const broadcast: Broadcast = { from, topic, payload }
      size ??= topic === THEME_TOPIC ? 0 : jsonSize(payload, HEARD_BYTES)
      keepLatest(sub, topic, { broadcast, size }, HEARD_TOPICS, HEARD_BYTES)
      tellEach(sub.handlers, handler => (handler as (b: Broadcast) => void)(broadcast))
    }
  })

  // Listening first, so a host that answers at once is heard.
  bridge.send({ desk: DESK_PROTOCOL, kind: 'hello' })

  /**
   * Requests on their way, by name: a theme republished before its assets arrive (a slider dragged) asks for
   * them again, and sharing the one request keeps those repeats from spending the host's rate on bytes coming
   * anyway.
   */
  const asking = new Map<string, Promise<HostAsset | null>>()
  const asset = (name: string): Promise<HostAsset | null> => {
    // A caller that joins gets a copy, made before any caller's code runs: one that transfers or writes its
    // bytes spoils no other's.
    const already = asking.get(name)
    if (already) return already.then(found => found && { type: found.type, bytes: found.bytes.slice(0) })
    let pending = false
    const asked = new Promise<HostAsset | null>(resolve => {
      if (closed || !isAssetName(name)) return resolve(null)
      const id = nextAsset++
      const timer = setTimeout(() => answer(null), ASSET_WAIT_MS)
      const answer = (found: HostAsset | null) => {
        clearTimeout(timer)
        waiting.delete(id)
        asking.delete(name)
        pending = false
        resolve(found)
      }
      waiting.set(id, answer)
      pending = true
      bridge.send({ desk: DESK_PROTOCOL, kind: 'asset', id, name })
    })
    // Only a request still on its way is shared: one refused here, or answered within the send, has settled.
    if (!pending) return asked
    asking.set(name, asked)
    // Through a step of its own, so the copies above are all made before the first caller holds the bytes.
    return asked.then()
  }
  // The page's assets come from here while it is connected: `applyTheme` asks wherever it is called from.
  assetSource = asset

  return {
    bridge,
    asset,
    setChrome(part) {
      if (closed) return
      chrome = { ...chrome, ...part }
      if (queued) return
      queued = true
      queueMicrotask(() => {
        queued = false
        if (!closed) bridge.send({ desk: DESK_PROTOCOL, kind: 'chrome', chrome })
      })
    },
    onCommand(target, listener) {
      commands[target].add(listener)
      return () => {
        commands[target].delete(listener)
      }
    },
    publish(topic, payload) {
      // One the host would refuse is not sent.
      if (!closed && isTopic(topic)) bridge.send({ desk: DESK_PROTOCOL, kind: 'publish', topic, payload })
    },
    gesture(gesture) {
      if (closed) return
      open = gesture.phase === 'begin' || gesture.phase === 'move' ? gesture : null
      bridge.send({ desk: DESK_PROTOCOL, kind: 'gesture', gesture })
    },
    subscribe(publisher, topic, handler) {
      const key = keyOf(publisher, topic)
      const existing = subscriptions.get(key)
      const own = handler as Handler
      if (existing) {
        // The host replayed to the first handler only: this one gets what was heard since, here.
        existing.handlers.add(own)
        for (const { broadcast } of existing.last.values()) (handler as (b: Broadcast) => void)(broadcast)
      } else if (!closed && isTopic(topic) && publisher.length <= MAX_TOPIC) {
        // Added before the subscribe goes out, so a host that replays at once reaches it.
        subscriptions.set(key, { publisher, topic, handlers: new Set([own]), last: new Map(), bytes: 0 })
        bridge.send({ desk: DESK_PROTOCOL, kind: 'subscribe', publisher, topic })
      }
      const handlers = subscriptions.get(key)?.handlers
      return () => {
        if (!handlers) return
        handlers.delete(own)
        if (handlers.size === 0 && subscriptions.get(key)?.handlers === handlers) {
          subscriptions.delete(key)
          if (!closed) bridge.send({ desk: DESK_PROTOCOL, kind: 'unsubscribe', publisher, topic })
        }
      }
    },
    primary: () => primary,
    onRole(listener) {
      roles.add(listener)
      if (primary !== null) listener(primary)
      return () => {
        roles.delete(listener)
      }
    },
    drawsWallpaper: () => drawsWallpaper,
    welcome: () => welcome,
    onWelcome(listener) {
      welcomes.add(listener)
      if (welcome) listener(welcome)
      return () => {
        welcomes.delete(listener)
      }
    },
    runWelcomeAction() {
      if (!closed && welcome?.action && 'command' in welcome.action) bridge.send({ desk: DESK_PROTOCOL, kind: 'welcome-action' })
    },
    onDrawsWallpaper(listener) {
      wallpapers.add(listener)
      if (drawsWallpaper) listener(true)
      return () => {
        wallpapers.delete(listener)
      }
    },
    close() {
      if (closed) return
      roles.clear()
      welcomes.clear()
      welcome = null
      primary = null
      bridge.send({ desk: DESK_PROTOCOL, kind: 'chrome', chrome: EMPTY_CHROME })
      if (open) bridge.send({ desk: DESK_PROTOCOL, kind: 'gesture', gesture: cancelOf(open) })
      // So the host stops sending what nobody here hears.
      for (const { publisher, topic } of subscriptions.values()) bridge.send({ desk: DESK_PROTOCOL, kind: 'unsubscribe', publisher, topic })
      closed = true
      stop()
      unwatch?.()
      unwatch = null
      // No host to keep a run any more: its sign goes, and what it asked stops.
      dropAssistDriving(stopSign)
      queries.abort()
      if (assetSource === asset) assetSource = null
      for (const answer of [...waiting.values()]) answer(null)
      subscriptions.clear()
      for (const listeners of Object.values(commands)) listeners.clear()
      // Its own page again: it draws its own ground. Told last, so a listener that throws leaves nothing open.
      const told = drawsWallpaper
      drawsWallpaper = false
      if (told) tellEach(wallpapers, listener => listener(false))
      wallpapers.clear()
    },
  }
}
