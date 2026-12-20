import { topicMatches } from '../core/events.js'
import { cancelOf, DESK_PROTOCOL, forgetLatest, isAppToHost, isHostAsset, isHostWelcome, jsonSize, keepLatest, MAX_TOPIC, THEME_TOPIC } from '../core/hosted.js'
import type { AppGesture, BroadcastSender, CommandTarget, DeskChrome, DeskHostBridge, HostAsset, HostToApp, HostWelcome, Latest, Publisher } from '../core/hosted.js'
import { createAssistPart } from './assist.js'
import type { HostAssist } from './assist.js'
import { checkChrome } from './checkChrome.js'
import { checkTheme, MAX_FONTS } from './checkTheme.js'

/*
 * THE HOST'S HALF: WHO MAY SAY WHAT, AND WHO HEARS IT.
 *
 * A host passes every broadcast between its apps, so it is where the rules hold. It stamps each
 * broadcast with the app it really came from; it passes on only topics that app was granted, and
 * the theme only from the primary, checked; and it keeps the last broadcast of each publisher on each
 * topic, so an app that starts late, or one listening while the publisher is down, hears the latest
 * at once. An app hears another's broadcasts only as far as it was granted (`subscribes`); the theme
 * every app may hear. A host builds its transport around this and hands it every message an app sends.
 */

/** An app as its host registers it. */
export interface HostedApp {
  /** Stable across runs. At most `MAX_TOPIC` characters, since a subscription names it as its publisher. */
  readonly id: string
  /** Where the app is served: its theme's fonts and images, and its dock's images, must come from here. */
  readonly origin: string
  /** The app whose theme every app wears. At most one. */
  readonly primary?: boolean
  /** Topics it may publish (`ride.*` grants a branch). Granted by the host, never by the app. The primary needs `theme` among them. */
  readonly publishes?: readonly string[]
  /**
   * Whose broadcasts it may hear: a publisher (an app's id, or `'primary'`) and topics (`ride.*` grants a
   * branch, `*` all). Granted by the host, never by the app. A subscription they don't cover is refused
   * (`'not granted'`) and replays nothing. The theme needs no grant, nor an app's own broadcasts. An app holds
   * at most 256 subscriptions at once: past that, a new subscribe is refused (`'rate limited'`) until it unsubscribes.
   * Each subscribe replays what it covers at once, within the app's `limits.replayBudget` and `THEME_REPLAYS`: see there.
   */
  readonly subscribes?: readonly SubscribeGrant[]
  /**
   * The host's welcome for this app, in place of the app's own: plain text, and at most one action, a web link or a
   * command the host carries out (`welcomeAction`). Sent with its role. Register throws for one `isHostWelcome` refuses.
   */
  readonly welcome?: HostWelcome
}

/** One `subscribes` grant: what an app may hear from one publisher. */
export interface SubscribeGrant {
  readonly from: Publisher
  readonly topic: string
}

/** True when grant topic `granted` covers subscription topic `wanted`, itself maybe a branch (`ride.*`) or `*`. */
function covers(granted: string, wanted: string): boolean {
  if (granted === '*' || granted === wanted) return true
  if (wanted === '*') return false
  return topicMatches(granted, wanted.endsWith('.*') ? wanted.slice(0, -2) : wanted) && (!wanted.endsWith('.*') || granted.endsWith('.*'))
}

/** True when an app may subscribe to `topic` from `publisher`: the theme and its own broadcasts always, anything else as granted. */
function mayHear(app: HostedApp, publisher: Publisher, topic: string): boolean {
  // 'primary' always means the primary's broadcasts, even to an app given that id.
  if (topic === THEME_TOPIC || (publisher === app.id && publisher !== 'primary')) return true
  return (app.subscribes ?? []).some(grant => grant.from === publisher && covers(grant.topic, topic))
}

/** What a router needs from its host: a way to reach each app, and the host's own rules. */
export interface BroadcastRouterOptions {
  /** Sends a message to an app, through the host's transport. One that throws keeps no other app from hearing: the first error is thrown once all have. */
  readonly deliver: (appId: string, message: HostToApp) => void
  /**
   * An app's menus and dock changed: the host draws them. Checked first (`checkChrome`): a part that
   * fails is dropped and named in `dropped`, for the host to log; chrome of the wrong shape is not
   * passed on, and the app keeps what it last sent. Null when the app is unregistered: the host stops
   * drawing its chrome. At most `limits.chrome`'s rate: over it, the latest is held, replacing one held before,
   * and drawn when the rate allows, so the host always ends on the app's last chrome. `dropped` names the parts
   * the check refused in the chrome being drawn; a hold is never in it, and one replaced is counted in `limited`.
   * One held when the app says `hello` again is the last page's, and is dropped: the new page sends its own.
   */
  readonly chrome?: (appId: string, chrome: DeskChrome | null, dropped: readonly string[]) => void
  /**
   * Checks a broadcast's payload on topics the host knows: return the payload to pass on, or
   * `undefined` to drop it. The theme is always checked as well, whatever this does.
   */
  readonly check?: (topic: string, payload: unknown, from: HostedApp) => unknown
  /**
   * Runs `check` again on what an app kept when it is registered again, with the new registration, and drops
   * what it now refuses. Off by default: the router can't know a host's check is pure, and register would
   * otherwise call it, once for each kept value, at a time the host didn't choose. A host whose check depends
   * on the app's registration should set it. It is given each value as it last passed it, so a check that
   * changes payloads must pass its own output unchanged.
   */
  readonly recheckOnRegister?: boolean
  /**
   * A swipe or pinch on an app's desktop background: the host's shell moves between apps, or opens the
   * overview, with it. A pinch always; a swipe begun with Alt only while `swipe` says so; from the app in front (`front`); moves come no faster than the `gesture` rate,
   * the latest held over it; a begin over it is refused (`'rate limited'`), still putting back its app's
   * gesture under way, so the moves after it are dropped; a begin that goes, an end or a cancel goes
   * after any move held before it. A
   * gesture under way whose app leaves the front, is unregistered or connects again, or that another
   * begin overtakes (its own app's too), gets a cancel here at its last distance or scale, and a move of
   * it still held is dropped. A move, end or cancel with no gesture of its app and type under way is not
   * passed on.
   */
  readonly gesture?: (appId: string, gesture: AppGesture) => void
  /**
   * Whether an Alt + two-finger swipe switches workspaces now: the person's setting (`swipeToSwitch` in the shell
   * package), asked as each swipe begins. A system's own gestures (GNOME's, a gesture tool's, a remapped
   * trackpad's) can't be read from a page, and a swipe the system also acts on does two things at once, so the
   * person decides. Without it, while it says no, or for a swipe not begun with Alt (`alt: true`), a swipe's begin
   * is refused (`'not granted'`), still putting back its app's gesture under way: a plain two-finger swipe never
   * switches. A pinch, which opens the overview, always passes.
   */
  readonly swipe?: () => boolean
  /**
   * Carries out an app's welcome action, a command, when the person chooses it in the app. Only an app whose
   * welcome has a command action gets here; any other's `welcome-action` is refused (`'not granted'`), and one past
   * a person's pace, about one a second, too (`'rate limited'`, counted in `limited`).
   */
  readonly welcomeAction?: (appId: string, command: string) => void
  /** The app in front, whose swipes and pinches count. Without it, a gesture from any app does. */
  readonly front?: () => string | null
  /** The most a payload may take as JSON. Default 64 KiB; larger ones are dropped (`'too large'`), and so is one that is not plain JSON data, a buffer or a map (`'malformed'`). */
  readonly maxPayload?: number
  /** How fast each publisher may broadcast on each topic: see `RateLimits`. */
  readonly limits?: RateLimits
  /**
   * The host's own assets, which a theme names as `asset:<name>` for its fonts and wallpaper: what it has,
   * and their bytes on request. A theme naming one the host doesn't list is refused; an app asks for one by
   * name and gets it only if it is listed, of a font or image type, and no larger than `maxAsset`, at most
   * ASSET_RATE a second. Without it, a theme naming any asset is refused and every request gets none.
   */
  readonly assets?: HostAssets
  /** The most bytes one asset may have. Default 16 MiB; a larger one is handed over as none. */
  readonly maxAsset?: number
  /**
   * The host draws the wallpaper under the apps' views, as one picture across its whole page (HostShell's
   * `drawsWallpaper`): each app is told so with its role (`drawsWallpaper: true`), and a Desk app then leaves its
   * desktop's ground and page background transparent, so the host's picture shows through and there is no seam
   * at the edge of an app's view. Off by default: the role says nothing of it, and each app draws its own.
   */
  readonly drawsWallpaper?: boolean
  /** The time, for tests: `now` in milliseconds, and `later` to run something after a delay, returning a canceller. */
  readonly clock?: { readonly now: () => number; readonly later: (run: () => void, ms: number) => () => void }
}

/** A host's own assets: the names it has, and the bytes of one. Only its own: nothing an app sent it. */
export interface HostAssets {
  list(): readonly string[]
  /**
   * The asset's bytes, in an ArrayBuffer of its own: the whole buffer is handed over, and a Node `Buffer`'s
   * `.buffer` may be a pool shared with other data (`readFileSync` of a small file gives 64 KiB), so copy it
   * out (`new Uint8Array(buf).buffer`).
   */
  read(name: string): HostAsset | null | PromiseLike<HostAsset | null>
}

/** The types an asset may be: fonts, and the images a wallpaper may be. */
export const ASSET_TYPES = /^(font\/(woff2?|ttf|otf|sfnt)|image\/(png|jpeg|webp|avif|gif))$/

/** How often an app may ask for an asset: every font and the wallpaper of the fullest theme at once, then a few a second. */
export const ASSET_RATE: Rate = { burst: MAX_FONTS + 1, perSecond: 4 }

/**
 * How often each app's subscribes replay the theme at once in a `replayWindow`: more than an app taking it again,
 * as under React's StrictMode, ever needs. Past it, the theme is owed, once, and sent when the window ends; it is
 * never counted against `replayBudget`.
 */
export const THEME_REPLAYS = 8

/** A token bucket: `burst` broadcasts at once, then `perSecond`. */
export interface Rate {
  readonly burst: number
  readonly perSecond: number
}

/**
 * Per publisher and topic, a bucket of broadcasts. Gestures have a bucket per app of their own, at
 * `gestures` rate or 30 at once then 120 a second: enough to follow fingers frame by frame. Over it, nothing is queued and nothing lost: the
 * latest payload is held, replacing any held before, and goes out when the bucket allows, so every
 * subscriber still ends on the last value. Defaults: 20 at once then 10 a second; the theme 2 then 1
 * a second, since it changes on a person's choice; and 64 topics per publisher at once, past which a
 * broadcast on yet another topic is refused (`'rate limited'`) unless one of them is idle and full.
 */
export interface RateLimits extends Partial<Rate> {
  /**
   * Rates for particular topics, by exact name. The theme keeps its own unless named here. A rate for `gesture`
   * here is also read as `gestures` while that is unset, as it was before `gestures` had its own key; that reading
   * is deprecated and goes in a later release.
   */
  readonly topics?: Readonly<Record<string, Partial<Rate>>>
  /**
   * Each app's rate for its chrome (menus, dock, settings, about), apart from its broadcasts': default 30 at once
   * then 20 a second. Every chrome is measured, checked and copied before the host redraws, so this bounds that
   * work; an app redrawing a live badge each frame is held to it, and its last chrome still drawn.
   */
  readonly chrome?: Partial<Rate>
  /**
   * Each app's rate for swipe and pinch gestures, apart from every topic's: default 30 at once then 120 a second.
   * Its own key, so a broadcast topic that happens to be named `gesture` has a rate of its own.
   */
  readonly gestures?: Partial<Rate>
  readonly maxTopics?: number
  /**
   * How many topics of each publisher the host keeps the last broadcast of, for replay to a later subscriber.
   * Default 256. A branch grant (`ride.*`) lets a publisher name ever-new topics, so without a bound what a host
   * keeps for replay would grow for as long as it publishes. Past it, the topic it published least recently is
   * no longer kept, nor replayed. The theme is not counted, and always kept.
   */
  readonly keptTopics?: number
  /**
   * How many bytes, as JSON, of each publisher's broadcasts the host keeps for replay. Default 4 MiB: 64 payloads
   * of the most `maxPayload` allows by default. Past it, the least recently published topics are no longer
   * kept, oldest first; a single payload larger than this is passed on but not kept. The theme is not counted.
   */
  readonly keptBytes?: number
  /**
   * The window, in milliseconds, of each app's `replayBudget`. Default 1000; 0 replays everything on every subscribe.
   */
  readonly replayWindow?: number
  /**
   * How much the host replays to one app each `replayWindow`, across every publisher: `values` kept values and
   * `bytes` of them as JSON. Defaults: `keptTopics` and `keptBytes`, so replaying all one publisher keeps, once a
   * window, waits for nothing. Within it, a subscribe's replay goes at once; past it, what the subscribe covers is
   * owed, and sent when the window ends, from the next window's budget, if the app still subscribes to it and it is
   * still the one kept. The first value of a window always goes, whatever its size. The theme is not counted: it has
   * an allowance of its own, `THEME_REPLAYS` a window, past which it too is owed, once. So an app subscribing and unsubscribing in a loop is replayed about one budget a
   * window, while one taking many subscriptions as it starts, or taking one back (as under React's StrictMode),
   * hears at once what fits the budget, shared by all it subscribes to, and the rest as the window ends. A subscribe always stands, and hears every new broadcast at once, at the publisher's rate.
   */
  readonly replayBudget?: { readonly values?: number; readonly bytes?: number }
}

/** Why a message was not acted on, or null when it was. */
export type Refusal = 'unknown app' | 'malformed' | 'not in front' | 'not granted' | 'not the primary' | 'refused by check' | 'too large' | 'rate limited' | null

/** The rules of a host's broadcasts, kept in one place so every transport keeps them alike. */
export interface BroadcastRouter {
  /**
   * Adds an app, or updates one. Throws for a second primary: two looks cannot both be worn; and for an id
   * longer than `MAX_TOPIC`, which no subscription could name. An update
   * drops what the app had held over its rate, unsent: it was vetted under the grants and origin it replaces;
   * a chrome held, only on a new origin, as chrome needs no grant.
   * It also drops the app's subscriptions its new `subscribes` no longer cover, and what it kept on topics
   * its new `publishes` no longer cover; its kept theme too, once it is not the primary or the theme fails
   * the check on its new `origin`, and a down primary's once another app is the primary. With
   * `recheckOnRegister`, what the host's own `check` now refuses goes too. One that changes `primary` or `welcome`
   * tells the app its new `role`, if it has said `hello`. Throws too for a `welcome` that `isHostWelcome` refuses.
   */
  register(app: HostedApp): void
  /** Forgets an app: its chrome (`chrome` is called with null), its subscriptions, and what it published, except its last theme. */
  unregister(appId: string): void
  /** Acts on a message an app sent. The app is identified by the transport, never by the message. */
  receive(appId: string, message: unknown): Refusal
  /** The primary's id, or null while none is registered. */
  primary(): string | null
  /** The last broadcast `publisher` made on `topic` that went out, if it is kept: see `keptTopics` and `keptBytes`. */
  kept(publisher: string, topic: string): unknown
  /** How many of an app's broadcasts and chromes were held and replaced by a newer one, or refused for its rate; and its asset requests and welcome actions refused for theirs. */
  limited(appId: string): number
  /**
   * The host's assistant: an app's fields, read from its view, and setting one; and the app's queries, asking one
   * (host/assist.ts). Each answer names the app by the id the host registered. Which app to ask, and whether the person
   * asked for a set or a query, are the host's.
   */
  readonly assist: HostAssist
}

const DEFAULT_MAX_PAYLOAD = 64 * 1024
const DEFAULT_MAX_ASSET = 16 * 1024 * 1024
const DEFAULT_KEPT_TOPICS = 256
const DEFAULT_KEPT_BYTES = 4 * 1024 * 1024
const DEFAULT_REPLAY_WINDOW = 1000
const RATE: Rate = { burst: 20, perSecond: 10 }
const THEME_RATE: Rate = { burst: 2, perSecond: 1 }
const GESTURE_RATE: Rate = { burst: 30, perSecond: 120 }
const CHROME_RATE: Rate = { burst: 30, perSecond: 20 }
/** A welcome action is a person's click: a double click goes, a page sending more does not. */
const WELCOME_RATE: Rate = { burst: 2, perSecond: 1 }
/** The key of an app's gesture bucket among its topics': no topic can be empty. */
const GESTURES = ''

/** A broadcast kept for replay, with its size as JSON. Replaced by a newer one, a new value; only its sender changes, in place, when its app is registered again. */
interface Kept {
  from: BroadcastSender
  readonly topic: string
  readonly payload: unknown
  readonly size: number
}

interface Bucket {
  tokens: number
  at: number
  readonly rate: Rate
  /** The latest payload over the limit, and the cancel of the timer that sends it. */
  held?: { from: BroadcastSender; payload: unknown; readonly cancel: () => void }
}

/** A router for a host to put behind its transport: see `BroadcastRouter`. */
export function createBroadcastRouter(options: BroadcastRouterOptions): BroadcastRouter {
  const apps = new Map<string, HostedApp>()
  const subscriptions = new Map<string, Map<string, { publisher: Publisher; topic: string }>>()
  /** Per publisher, its last broadcast on each topic, the least recently published first, within `keptTopics` and `keptBytes`. */
  const kept = new Map<string, Latest<Kept>>()
  const maxPayload = options.maxPayload ?? DEFAULT_MAX_PAYLOAD
  /** Fan-outs waiting their turn; the first is the one being delivered. */
  const pending: (() => void)[] = []
  /** What deliveries threw while they went out. */
  const failures: unknown[] = []
  /** The primary last registered, kept while it is down so its theme still reaches apps that start meanwhile. */
  let lastPrimary: string | null = null
  const limits = options.limits ?? {}
  // setTimeout runs a delay past 2^31 - 1 ms at once, which would let a very slow rate send every held value.
  const clock = options.clock ?? { now: Date.now, later: (run: () => void, ms: number) => clearTimeout.bind(null, setTimeout(run, Math.min(ms, 2 ** 31 - 1))) }
  // A rate that cannot refill (0, negative, NaN) would hold a value for ever or, through setTimeout, not at all.
  for (const rate of [limits, ...Object.values(limits.topics ?? {}), limits.gestures ?? {}, limits.chrome ?? {}]) {
    if (!((rate.burst ?? 0) >= 0 && (rate.perSecond ?? 1) > 0)) throw new RangeError('limits: burst >= 0, perSecond > 0')
  }
  const keptTopics = limits.keptTopics ?? DEFAULT_KEPT_TOPICS
  const keptBytes = limits.keptBytes ?? DEFAULT_KEPT_BYTES
  const replayWindow = limits.replayWindow ?? DEFAULT_REPLAY_WINDOW
  const budget = { values: limits.replayBudget?.values ?? keptTopics, bytes: limits.replayBudget?.bytes ?? keptBytes }
  if (!(keptTopics >= 0 && keptBytes >= 0 && replayWindow >= 0 && budget.values >= 0 && budget.bytes >= 0 && (limits.maxTopics ?? 0) >= 0)) {
    throw new RangeError('limits: maxTopics, keptTopics, keptBytes, replayWindow and replayBudget >= 0')
  }
  // Anything else would throw at each swipe's begin.
  if (options.swipe != null && typeof options.swipe !== 'function') throw new TypeError('swipe: a function')
  /** Per publisher, a bucket per topic; and how many of its broadcasts the limits held or refused. */
  const buckets = new Map<string, Map<string, Bucket>>()
  const overLimit = new Map<string, number>()
  const count = (appId: string) => overLimit.set(appId, (overLimit.get(appId) ?? 0) + 1)
  /** Refills a bucket at its own topic's rate; a clock that goes back counts as no time passing. */
  const refill = (b: Bucket) => {
    const now = clock.now()
    if (now > b.at) b.tokens = Math.min(b.rate.burst, b.tokens + ((now - b.at) * b.rate.perSecond) / 1000)
    b.at = Math.max(now, b.at)
  }

  const listed = () => options.assets?.list() ?? []
  const maxAsset = options.maxAsset ?? DEFAULT_MAX_ASSET
  const assetBuckets = new Map<string, Bucket>()
  /** Per app, a bucket for its chrome: apart from its topics, so neither counts against the other. */
  const chromeBuckets = new Map<string, Bucket>()
  /** Per app, a bucket for its welcome actions: a page sending them as fast as it likes would have the host run its command as often. */
  const welcomeBuckets = new Map<string, Bucket>()
  /** Takes one from the app's bucket in `map`, at `rate`; false, counted, when it has none left. */
  const take = (map: Map<string, Bucket>, app: HostedApp, rate: Rate): boolean => {
    const bucket = map.get(app.id) ?? { tokens: rate.burst, at: clock.now(), rate }
    map.set(app.id, bucket)
    refill(bucket)
    if (bucket.tokens < 1) return count(app.id), false
    return bucket.tokens--, true
  }
  /** Hands an app one of the host's assets, or none, under the same id it asked with. */
  const asset = (app: HostedApp, id: number, name: string): Refusal => {
    if (!take(assetBuckets, app, ASSET_RATE)) return 'rate limited'
    const hello = greeted.get(app.id)
    const answer = (found: HostAsset | null) => {
      // Gone, registered afresh on another origin, or connected afresh, while it was read: the answer is not for
      // whoever is there now.
      if (apps.get(app.id)?.origin !== app.origin || greeted.get(app.id) !== hello) return
      const fits = found !== null && isHostAsset(found) && ASSET_TYPES.test(found.type) && found.bytes.byteLength <= maxAsset
      options.deliver(app.id, { desk: DESK_PROTOCOL, kind: 'asset', id, asset: fits ? { type: found.type, bytes: found.bytes } : null })
    }
    if (!options.assets || !listed().includes(name)) {
      answer(null)
      return 'not granted'
    }
    void Promise.resolve()
      .then(() => options.assets!.read(name))
      .then(answer, () => answer(null))
    return null
  }

  const primaryId = () => [...apps.values()].find(app => app.primary)?.id ?? null
  const senderOf = (app: HostedApp): BroadcastSender => (app.primary ? { id: app.id, role: 'primary' } : { id: app.id })
  const hears = (publisher: Publisher, from: BroadcastSender) => (publisher === 'primary' ? from.role === 'primary' : publisher === from.id)
  const mayPublish = (app: HostedApp, topic: string) => (app.publishes ?? []).some(pattern => topicMatches(pattern, topic))

  const deliver = (appId: string, from: BroadcastSender, topic: string, payload: unknown) =>
    options.deliver(appId, { desk: DESK_PROTOCOL, kind: 'broadcast', from, topic, payload })
  /** True when one of an app's subscriptions hears `from` on `topic`. */
  const listens = (appId: string, from: BroadcastSender, topic: string) =>
    [...(subscriptions.get(appId)?.values() ?? [])].some(s => hears(s.publisher, from) && topicMatches(s.topic, topic))
  /** No caller to throw to: reported as any uncaught error is, after the others have heard. */
  const report = (error: unknown) =>
    queueMicrotask(() => {
      throw error
    })

  const publish = (app: HostedApp, topic: string, raw: unknown): Refusal => {
    if (!mayPublish(app, topic)) return 'not granted'
    const size = jsonSize(raw, maxPayload)
    if (size === Infinity) return 'malformed'
    if (size > maxPayload) return 'too large'
    let payload = raw
    if (topic === THEME_TOPIC) {
      if (!app.primary) return 'not the primary'
      const checked = checkTheme(payload, app.origin, listed())
      if (!checked.ok) return 'refused by check'
      payload = checked.theme
    }
    if (options.check) {
      payload = options.check(topic, payload, app)
      if (payload === undefined) return 'refused by check'
    }
    return limit(app, topic, senderOf(app), payload)
  }

  /**
   * Sends now if the topic's bucket has a token; else holds the payload, replacing one held before,
   * until it has. A held topic's latest can so go out after a later broadcast on another topic: order
   * holds within a topic, and across topics only while under the limits.
   */
  const limit = (app: HostedApp, topic: string, from: BroadcastSender, payload: unknown): Refusal => {
    const rate = { ...(topic === THEME_TOPIC ? THEME_RATE : { ...RATE, ...limits }), ...limits.topics?.[topic] }
    const own = buckets.get(app.id) ?? new Map<string, Bucket>()
    buckets.set(app.id, own)
    let bucket = own.get(topic)
    if (!bucket) {
      // A new topic starts with a full burst, so a flood across topics is bounded by how many a
      // publisher may have at once. A full, idle bucket says nothing a new one would not: it can go.
      // The gesture bucket is not a topic: it neither counts nor makes room.
      if (own.size - Number(own.has(GESTURES)) >= (limits.maxTopics ?? 64)) {
        const idle = [...own].find(([t, b]) => !b.held && (refill(b), b.tokens >= b.rate.burst) && t)
        if (!idle) return count(app.id), 'rate limited'
        own.delete(idle[0])
      }
      own.set(topic, (bucket = { tokens: rate.burst, at: clock.now(), rate }))
    }
    refill(bucket)
    if (bucket.held) {
      count(app.id)
      bucket.held.from = from
      bucket.held.payload = payload
      return null
    }
    if (bucket.tokens >= 1) {
      bucket.tokens--
      return send(app.id, topic, from, payload)
    }
    const b = bucket
    const cancel = clock.later(() => {
      const held = b.held
      if (!held) return
      delete b.held
      refill(b)
      b.tokens = Math.max(0, b.tokens - 1)
      try {
        send(app.id, topic, held.from, held.payload)
      } catch (error) {
        report(error)
      }
    }, Math.ceil(((1 - b.tokens) * 1000) / rate.perSecond))
    b.held = { from, payload, cancel }
    return null
  }

  /** Forgets that any app is owed a value no longer kept. */
  const unreplay = (entry: Kept) => {
    for (const r of replays.values()) r.owed.delete(entry)
  }

  /** Forgets what a publisher kept on `topic`; and the publisher too once nothing is left. */
  const forget = (appId: string, topic: string) => {
    const own = kept.get(appId)
    const entry = own && forgetLatest(own, topic)
    if (entry) unreplay(entry)
    if (own?.last.size === 0) kept.delete(appId)
  }

  /**
   * Keeps `payload` as the publisher's last on `topic`, as its most recent, within `keptTopics` and `keptBytes`
   * (`keepLatest`): the topics it published least recently are forgotten to make room, and one larger than
   * `keptBytes` alone is not kept, nor what was kept on its topic, being older.
   */
  const keep = (appId: string, topic: string, from: BroadcastSender, payload: unknown) => {
    // A host's check may pass on what is not JSON data: counted as the most a payload may take.
    const measured = topic === THEME_TOPIC ? 0 : jsonSize(payload, keptBytes)
    const own = kept.get(appId) ?? { last: new Map<string, Kept>(), bytes: 0 }
    kept.set(appId, own)
    keepLatest(own, topic, { from, topic, payload, size: measured === Infinity ? maxPayload : measured }, keptTopics, keptBytes, unreplay)
    if (own.last.size === 0) kept.delete(appId)
  }

  /** Keeps `payload` as the publisher's last on `topic` and passes it to every app that subscribed. */
  const send = (appId: string, topic: string, from: BroadcastSender, payload: unknown): Refusal => {
    keep(appId, topic, from, payload)
    // One broadcast reaches everyone before the next goes out, even one published by a handler while
    // this one is delivered in-process; otherwise an app could hear the newer first and end on the older.
    // A transport that throws for one app (a window already gone) does not keep the rest from hearing:
    // the first failure is thrown once every broadcast has gone out.
    pending.push(() => {
      for (const appId of subscriptions.keys()) {
        if (listens(appId, from, topic)) {
          try {
            deliver(appId, from, topic, payload)
          } catch (error) {
            failures.push(error)
          }
        }
      }
    })
    if (pending.length > 1) return null
    failures.length = 0
    for (let next = pending[0]; next; next = pending[0]) {
      next()
      pending.shift()
    }
    if (failures.length > 0) throw failures[0]
    return null
  }

  /**
   * Per app, its replay window: when it began and what was replayed within it; the values the app is owed, past
   * the budget, once it ends; and the timer that sends them. Only values still kept are owed: `forget` takes the rest out.
   */
  const replays = new Map<string, { start: number; values: number; bytes: number; themes: number; readonly owed: Set<Kept>; cancel?: () => void }>()
  const replaysOf = (appId: string) => {
    const r = replays.get(appId) ?? { start: clock.now(), values: 0, bytes: 0, themes: 0, owed: new Set<Kept>() }
    replays.set(appId, r)
    return r
  }

  /** Counts `entry` against an app's budget, the theme against `THEME_REPLAYS`, and says whether it fits; a window that has ended starts afresh. */
  const spend = (r: { start: number; values: number; bytes: number; themes: number }, entry: Kept) => {
    const now = clock.now()
    // A clock gone back counts as no time passing: the window runs from now.
    r.start = Math.min(r.start, now)
    if (now >= r.start + replayWindow) Object.assign(r, { start: now, values: 0, bytes: 0, themes: 0 })
    if (entry.topic === THEME_TOPIC) return r.themes < THEME_REPLAYS && ++r.themes > 0
    // The first of a window goes whatever its size, so a value larger than the budget is still replayed.
    if (r.values > 0 && (r.values + 1 > budget.values || r.bytes + entry.size > budget.bytes)) return false
    r.values++
    r.bytes += entry.size
    return true
  }

  /**
   * Replays to a new subscription what it would have heard: the last broadcast on each topic it covers, at once
   * within the app's `replayBudget`, the theme within `THEME_REPLAYS`; past them, owed until the window ends (`settle`). A delivery
   * that throws keeps neither the rest nor what is owed from going: the first failure is thrown once all have.
   */
  const replay = (appId: string, publisher: Publisher, pattern: string) => {
    const source = publisher === 'primary' ? (primaryId() ?? lastPrimary) : publisher
    if (source === null) return
    const r = replaysOf(appId)
    const failed: unknown[] = []
    for (const entry of kept.get(source)?.last.values() ?? []) {
      if (!topicMatches(pattern, entry.topic)) continue
      if (!spend(r, entry)) {
        r.owed.add(entry)
        continue
      }
      r.owed.delete(entry)
      try {
        deliver(appId, entry.from, entry.topic, entry.payload)
      } catch (error) {
        failed.push(error)
      }
    }
    // Only a timer: going through all it is owed on every subscribe would let a loop of them cost the host that each time.
    awaitWindow(appId, r)
    if (failed.length > 0) throw failed[0]
  }

  /**
   * Sends an app what it is owed, as far as its budget goes, if a subscription still covers it; and waits for
   * the window to end to send the rest.
   */
  const settle = (appId: string) => {
    const r = replays.get(appId)
    if (!r) return
    const stop = () => (r.cancel?.(), delete r.cancel)
    stop()
    for (const entry of [...r.owed]) {
      // Sent by a subscribe's replay a delivery led to.
      if (!r.owed.has(entry)) continue
      if (!listens(appId, entry.from, entry.topic)) {
        r.owed.delete(entry)
        continue
      }
      if (!spend(r, entry)) continue
      r.owed.delete(entry)
      try {
        deliver(appId, entry.from, entry.topic, entry.payload)
      } catch (error) {
        report(error)
      }
    }
    // Taken after the deliveries, as one may lead to a subscribe, and so to more owed and a timer: it goes for this one.
    stop()
    awaitWindow(appId, r)
  }

  /** Settles what an app is owed when its window ends, with one timer. */
  const awaitWindow = (appId: string, r: { start: number; readonly owed: Set<Kept>; cancel?: () => void }) => {
    if (r.owed.size > 0 && !r.cancel) r.cancel = clock.later(() => settle(appId), Math.max(0, r.start + replayWindow - clock.now()))
  }

  /**
   * Apps that have said hello, told their role again when it changes, each with which hello it was: a page
   * connecting afresh numbers its asset requests from 1 again, so an answer read for the page before is dropped.
   */
  const greeted = new Map<string, number>()
  let hellos = 0
  const tellRole = (app: HostedApp) =>
    options.deliver(app.id, {
      desk: DESK_PROTOCOL, kind: 'role', primary: Boolean(app.primary),
      ...(options.drawsWallpaper ? { drawsWallpaper: true } : {}), ...(app.welcome ? { welcome: app.welcome } : {}),
    })
  const assist = createAssistPart({ deliver: options.deliver, known: appId => apps.has(appId), clock, refill })
  /** The app whose swipe or pinch is under way, and where it had got to, to cancel it should the app leave the front or go. */
  let open: { appId: string; last: AppGesture } | null = null
  const endGesture = (appId: string) => {
    if (open?.appId !== appId) return
    const last = open.last
    open = null
    options.gesture?.(appId, cancelOf(last))
  }
  /** Puts back an app's swipe or pinch under way, and drops any move of it held over the rate, unsent. */
  const dropGesture = (appId: string) => {
    const b = buckets.get(appId)?.get(GESTURES)
    if (b?.held) b.held.cancel(), delete b.held
    endGesture(appId)
  }
  /**
   * A gesture from the app in front. A move over the rate is held, replacing one held before; a begin
   * over it is refused, so a page cannot begin and cancel as fast as it likes. A refused begin still puts
   * back its app's gesture under way, as any begin does, so the moves after it, of a gesture the host
   * never heard begin, are dropped and never go to the one before. A begin that goes, an end or a cancel
   * is never held, and sends any move held before it first, so the host hears the phases in order.
   */
  const gesture = (app: HostedApp, g: AppGesture): Refusal => {
    // A swipe already under way goes on: the setting is asked as one begins. Refused, a begin still puts back
    // its app's gesture under way, as one over the rate does, so the moves after it go to none. Only true is
    // a yes: a host's setting from JS may answer a stored string, and 'off' is truthy.
    // A swipe switches only while the person has it on, and only one begun with Alt: never a plain two-finger swipe.
    if (g.type === 'swipe' && g.phase === 'begin' && (options.swipe?.() !== true || g.alt !== true)) return dropGesture(app.id), 'not granted'
    const front = options.front?.()
    if (options.front && front !== app.id) return dropGesture(app.id), 'not in front'
    // A move, end or cancel of a gesture the host never heard begin, or already put back, or of another
    // type than the one open: nothing to go on with.
    if (g.phase !== 'begin' && (open?.appId !== app.id || open.last.type !== g.type)) return null
    const own = buckets.get(app.id) ?? new Map<string, Bucket>()
    buckets.set(app.id, own)
    let b = own.get(GESTURES)
    if (!b) {
      const rate = { ...GESTURE_RATE, ...(limits.gestures ?? limits.topics?.gesture) }
      own.set(GESTURES, (b = { tokens: rate.burst, at: clock.now(), rate }))
    }
    refill(b)
    // Refused, it still puts back its app's gesture under way: at most one cancel, as only a begin that
    // went can leave one open.
    if (g.phase === 'begin' && b.tokens < 1) return dropGesture(app.id), count(app.id), 'rate limited'
    // A gesture still open as another begins (another app's, its app gone from the front without a word,
    // or this app's, never finished): put back first, with any move of it held.
    if (g.phase === 'begin' && open) dropGesture(open.appId)
    const out = (next: AppGesture) => {
      if (next.phase === 'begin' || open?.appId === app.id) open = next.phase === 'begin' || next.phase === 'move' ? { appId: app.id, last: next } : null
      options.gesture?.(app.id, next)
    }
    if (g.phase !== 'move') {
      const held = b.held
      if (held) held.cancel(), delete b.held, out(held.payload as AppGesture)
      b.tokens = Math.max(0, b.tokens - 1)
      return out(g), null
    }
    if (b.held) return count(app.id), (b.held.payload = g), null
    if (b.tokens >= 1) return b.tokens--, out(g), null
    const bucket = b
    const cancel = clock.later(() => {
      const held = bucket.held
      if (!held) return
      delete bucket.held
      // Its app has left the front meanwhile: the move is not sent, and its gesture is put back.
      if (options.front && options.front() !== app.id) return endGesture(app.id)
      refill(bucket)
      bucket.tokens = Math.max(0, bucket.tokens - 1)
      out(held.payload as AppGesture)
    }, Math.ceil(((1 - b.tokens) * 1000) / b.rate.perSecond))
    b.held = { from: senderOf(app), payload: g, cancel }
    return null
  }

  /** Forgets what a publisher kept on the topics `goes` picks, and the publisher too once nothing is left. */
  const dropKept = (appId: string, goes: (topic: string) => boolean) => {
    for (const topic of [...(kept.get(appId)?.last.keys() ?? [])]) if (goes(topic)) forget(appId, topic)
  }

  /** Cancels what an app held over its rate; its chrome unless `keepChrome`, as chrome is checked against its origin alone. */
  const dropHeld = (appId: string, keepChrome = false) => {
    for (const bucket of buckets.get(appId)?.values() ?? []) bucket.held?.cancel(), delete bucket.held
    if (!keepChrome) dropChrome(appId)
  }

  /** Cancels an app's chrome held over its rate, unsent. */
  const dropChrome = (appId: string) => {
    const chrome = chromeBuckets.get(appId)
    if (chrome?.held) chrome.held.cancel(), delete chrome.held
  }

  /**
   * Draws an app's checked chrome now if its bucket has a token; else holds it, replacing one held before, and
   * draws the latest when the bucket allows, through the clock, so a host's clock hears when it goes out.
   */
  const drawChrome = (app: HostedApp, chrome: DeskChrome, dropped: readonly string[]): Refusal => {
    let b = chromeBuckets.get(app.id)
    if (!b) {
      const rate = { ...CHROME_RATE, ...limits.chrome }
      chromeBuckets.set(app.id, (b = { tokens: rate.burst, at: clock.now(), rate }))
    }
    refill(b)
    if (b.held) return count(app.id), (b.held.payload = { chrome, dropped }), null
    if (b.tokens >= 1) {
      b.tokens--
      options.chrome?.(app.id, chrome, dropped)
      return null
    }
    const bucket = b
    const cancel = clock.later(() => {
      const held = bucket.held
      if (!held) return
      delete bucket.held
      refill(bucket)
      bucket.tokens = Math.max(0, bucket.tokens - 1)
      const last = held.payload as { chrome: DeskChrome; dropped: readonly string[] }
      try {
        options.chrome?.(app.id, last.chrome, last.dropped)
      } catch (error) {
        report(error)
      }
    }, Math.ceil(((1 - bucket.tokens) * 1000) / bucket.rate.perSecond))
    bucket.held = { from: senderOf(app), payload: { chrome, dropped }, cancel }
    return null
  }

  return {
    register(app) {
      if (app.primary && primaryId() !== null && primaryId() !== app.id) throw new Error(`${primaryId()} is already the primary`)
      if (app.id.length > MAX_TOPIC) throw new RangeError(`app id longer than ${MAX_TOPIC} characters`)
      if (app.welcome !== undefined && !isHostWelcome(app.welcome)) throw new TypeError('welcome: plain text within the limits')
      // A chrome held on the same origin is still the app's last, checked as it would be now: it still goes out.
      dropHeld(app.id, apps.get(app.id)?.origin === app.origin)
      const was = apps.get(app.id)
      apps.set(app.id, app)
      // Registered again with fewer grants: what they no longer cover stops being heard.
      const subs = subscriptions.get(app.id)
      if (subs) for (const [key, sub] of subs) if (!mayHear(app, sub.publisher, sub.topic)) subs.delete(key)
      // A new primary while the last is down: the old one's theme is no longer the primary's, so it goes.
      if (app.primary && lastPrimary !== null && lastPrimary !== app.id) dropKept(lastPrimary, topic => topic === THEME_TOPIC)
      if (app.primary) lastPrimary = app.id
      else if (lastPrimary === app.id) lastPrimary = null
      // What it kept on topics it may no longer publish goes, the theme too once it is not the primary or no
      // longer passes the check on its new origin: it was said under a grant the host took away, and would
      // otherwise be replayed as its latest for ever. A primary registered again after it went: what it kept
      // still carries its role.
      const keptTheme = kept.get(app.id)?.last.get(THEME_TOPIC)
      const themeGoes = !app.primary || (keptTheme !== undefined && !checkTheme(keptTheme.payload, app.origin, listed()).ok)
      dropKept(app.id, topic => !mayPublish(app, topic) || (topic === THEME_TOPIC && themeGoes))
      const own = kept.get(app.id)?.last
      // In place: the same value still, already replayed when it was.
      if (own) for (const entry of own.values()) entry.from = senderOf(app)
      // The host's own check, asked of the new registration, when the host says it may be: a value it would
      // refuse now goes, as a value said under a grant taken away does, and what it passes is kept as passed.
      // Each goes back only once passed, so a check that throws partway leaves nothing kept unasked.
      if (own && options.check && options.recheckOnRegister) {
        const before = [...own]
        // Whom each is owed to carries over to what the check passes: still the value kept.
        const owed = [...replays.values()].flatMap(r => before.flatMap(([topic, e]) => (r.owed.has(e) ? [{ r, topic }] : [])))
        dropKept(app.id, () => true)
        try {
          for (const [topic, entry] of before) {
            const payload = options.check(topic, entry.payload, app)
            if (payload !== undefined) keep(app.id, topic, entry.from, payload)
          }
        } finally {
          // Even past a check that throws: what it had passed is still owed.
          for (const { r, topic } of owed) {
            const entry = kept.get(app.id)?.last.get(topic)
            if (entry) r.owed.add(entry)
          }
        }
      }
      // Told last, once all of the above holds: a transport that throws for a window gone leaves nothing undone.
      const changed = was && (Boolean(was.primary) !== Boolean(app.primary) || JSON.stringify(was.welcome) !== JSON.stringify(app.welcome))
      if (changed && greeted.has(app.id)) tellRole(app)
    },

    unregister(appId) {
      greeted.delete(appId)
      const known = apps.delete(appId)
      // What it had held goes with it, unsent; a swipe or pinch it had under way is put back.
      dropHeld(appId)
      buckets.delete(appId)
      assetBuckets.delete(appId)
      welcomeBuckets.delete(appId)
      chromeBuckets.delete(appId)
      replays.get(appId)?.cancel?.()
      replays.delete(appId)
      subscriptions.delete(appId)
      dropKept(appId, topic => topic !== THEME_TOPIC)
      assist.gone(appId)
      // The host's callbacks last, so one that throws leaves nothing of the app behind, nor its chrome drawn.
      try {
        endGesture(appId)
      } finally {
        if (known) options.chrome?.(appId, null, [])
      }
    },

    receive(appId, message) {
      const app = apps.get(appId)
      if (!app) return 'unknown app'
      if (!isAppToHost(message)) return 'malformed'
      switch (message.kind) {
        case 'chrome': {
          // Drawn in the host's own frame, so checked as a theme is, and only the checked copy drawn.
          const checked = checkChrome(message.chrome, app.origin)
          if (!checked.ok) return 'refused by check'
          return drawChrome(app, checked.chrome, checked.dropped)
        }
        case 'publish':
          return publish(app, message.topic, message.payload)
        case 'subscribe': {
          if (!mayHear(app, message.publisher, message.topic)) return 'not granted'
          const subs = subscriptions.get(appId) ?? new Map()
          // The theme and its own topics need no grant, so only a cap bounds what an app holds here, and what
          // every broadcast is matched against. One it holds already adds nothing, so is taken again (and replayed).
          const key = `${message.publisher}\u0000${message.topic}`
          if (!subs.has(key) && subs.size > 255) return 'rate limited'
          subs.set(key, { publisher: message.publisher, topic: message.topic })
          subscriptions.set(appId, subs)
          replay(appId, message.publisher, message.topic)
          return null
        }
        case 'unsubscribe':
          subscriptions.get(appId)?.delete(`${message.publisher}\u0000${message.topic}`)
          return null
        case 'hello':
          greeted.set(appId, ++hellos)
          // A page connecting afresh (reloaded) has no gesture under way, whatever its last one left open; and a
          // chrome held from it is the last page's menus and dock, which the new page sends its own of.
          dropGesture(appId)
          dropChrome(appId)
          tellRole(app)
          assist.hello(appId)
          return null
        case 'gesture':
          return gesture(app, message.gesture)
        case 'asset':
          return asset(app, message.id, message.name)
        case 'welcome-action': {
          const action = app.welcome?.action
          if (!action || !('command' in action)) return 'not granted'
          if (!take(welcomeBuckets, app, WELCOME_RATE)) return 'rate limited'
          options.welcomeAction?.(app.id, action.command)
          return null
        }
        case 'assist-fields':
        case 'assist-result':
        case 'assist-changed':
        case 'assist-queries':
        case 'assist-answer':
          return assist.receive(appId, message)
        case 'assist-stop':
          return assist.stopped(appId)
      }
    },

    primary: primaryId,

    kept(publisher, topic) {
      return kept.get(publisher)?.last.get(topic)?.payload
    },

    limited: appId => overLimit.get(appId) ?? 0,

    assist: assist.api,
  }
}

/** A host that lives in one page: for tests, examples, and apps that host others in-process. */
export interface MemoryHost {
  readonly router: BroadcastRouter
  /** Registers an app and gives it a bridge to this host. */
  connect(app: HostedApp): DeskHostBridge
  /** The chrome each app last sent that was drawn: one held over `limits.chrome` shows once it goes out. */
  chrome(appId: string): DeskChrome | undefined
  /** Sends an app a choice from its menus, its dock or its Settings, as a host's frame would. */
  command(appId: string, target: CommandTarget, id: string): void
  /** Every message an app sent and how it went, newest last. */
  readonly log: readonly { readonly appId: string; readonly message: unknown; readonly refusal: Refusal }[]
}

/**
 * A host in memory. Messages are copied with `structuredClone` each way, as a real boundary would,
 * so an app that sends something that cannot cross fails here too.
 */
export function createMemoryHost(options: Pick<BroadcastRouterOptions, 'check' | 'recheckOnRegister' | 'maxPayload' | 'gesture' | 'swipe' | 'front' | 'limits' | 'clock' | 'assets' | 'maxAsset' | 'drawsWallpaper' | 'welcomeAction'> = {}): MemoryHost {
  const listeners = new Map<string, Set<(message: HostToApp) => void>>()
  const chromes = new Map<string, DeskChrome>()
  const log: { appId: string; message: unknown; refusal: Refusal }[] = []
  const send = (appId: string, message: HostToApp) => {
    for (const listener of [...(listeners.get(appId) ?? [])]) listener(structuredClone(message))
  }
  const router = createBroadcastRouter({ ...options, deliver: send, chrome: (appId, chrome) => (chrome ? chromes.set(appId, chrome) : chromes.delete(appId)) })
  return {
    router,
    connect(app) {
      router.register(app)
      return {
        version: DESK_PROTOCOL,
        send(message) {
          const copy: unknown = structuredClone(message)
          log.push({ appId: app.id, message: copy, refusal: router.receive(app.id, copy) })
        },
        onMessage(listener) {
          const set = listeners.get(app.id) ?? new Set()
          set.add(listener)
          listeners.set(app.id, set)
          return () => {
            set.delete(listener)
          }
        },
      }
    },
    chrome: appId => chromes.get(appId),
    command: (appId, target, id) => send(appId, { desk: DESK_PROTOCOL, kind: 'command', target, id }),
    log,
  }
}
