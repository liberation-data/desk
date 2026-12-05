import { topicMatches } from '../core/events.js'
import { DESK_PROTOCOL, isAppToHost, THEME_TOPIC } from '../core/hosted.js'
import type { BroadcastSender, CommandTarget, DeskChrome, DeskHostBridge, HostToApp, Publisher } from '../core/hosted.js'
import { checkChrome } from './checkChrome.js'
import { checkTheme } from './checkTheme.js'

/*
 * THE HOST'S HALF: WHO MAY SAY WHAT, AND WHO HEARS IT.
 *
 * A host passes every broadcast between its apps, so it is where the rules hold. It stamps each
 * broadcast with the app it really came from; it passes on only topics that app was granted, and
 * the theme only from the primary, checked; and it keeps the last broadcast of each publisher on each
 * topic, so an app that starts late, or one listening while the publisher is down, hears the latest
 * at once. A host builds its transport around this and hands it every message an app sends.
 */

/** An app as its host registers it. */
export interface HostedApp {
  /** Stable across runs. */
  readonly id: string
  /** Where the app is served: its theme's fonts and images, and its dock's images, must come from here. */
  readonly origin: string
  /** The app whose theme every app wears. At most one. */
  readonly primary?: boolean
  /** Topics it may publish (`ride.*` grants a branch). Granted by the host, never by the app. The primary needs `theme` among them. */
  readonly publishes?: readonly string[]
}

/** What a router needs from its host: a way to reach each app, and the host's own rules. */
export interface BroadcastRouterOptions {
  /** Sends a message to an app, through the host's transport. One that throws keeps no other app from hearing: the first error is thrown once all have. */
  readonly deliver: (appId: string, message: HostToApp) => void
  /**
   * An app's menus and dock changed: the host draws them. Checked first (`checkChrome`): a part that
   * fails is dropped and named in `dropped`, for the host to log; chrome of the wrong shape is not
   * passed on, and the app keeps what it last sent. Null when the app is unregistered: the host stops
   * drawing its chrome.
   */
  readonly chrome?: (appId: string, chrome: DeskChrome | null, dropped: readonly string[]) => void
  /**
   * Checks a broadcast's payload on topics the host knows: return the payload to pass on, or
   * `undefined` to drop it. The theme is always checked as well, whatever this does.
   */
  readonly check?: (topic: string, payload: unknown, from: HostedApp) => unknown
  /** The most a payload may take as JSON. Default 64 KiB; larger ones are dropped. */
  readonly maxPayload?: number
}

/** Why a message was not acted on, or null when it was. */
export type Refusal = 'unknown app' | 'malformed' | 'not granted' | 'not the primary' | 'refused by check' | 'too large' | null

/** The rules of a host's broadcasts, kept in one place so every transport keeps them alike. */
export interface BroadcastRouter {
  /** Adds an app, or updates one. Throws for a second primary: two looks cannot both be worn. */
  register(app: HostedApp): void
  /** Forgets an app: its chrome (`chrome` is called with null), its subscriptions, and what it published, except its last theme. */
  unregister(appId: string): void
  /** Acts on a message an app sent. The app is identified by the transport, never by the message. */
  receive(appId: string, message: unknown): Refusal
  /** The primary's id, or null while none is registered. */
  primary(): string | null
  /** The last broadcast `publisher` made on `topic`, if it is kept. */
  kept(publisher: string, topic: string): unknown
}

const DEFAULT_MAX_PAYLOAD = 64 * 1024

/** A router for a host to put behind its transport: see `BroadcastRouter`. */
export function createBroadcastRouter(options: BroadcastRouterOptions): BroadcastRouter {
  const apps = new Map<string, HostedApp>()
  const subscriptions = new Map<string, Map<string, { publisher: Publisher; topic: string }>>()
  /** Per publisher, its last broadcast on each topic. */
  const kept = new Map<string, Map<string, { from: BroadcastSender; payload: unknown }>>()
  const maxPayload = options.maxPayload ?? DEFAULT_MAX_PAYLOAD
  /** Fan-outs waiting their turn; the first is the one being delivered. */
  const pending: (() => void)[] = []
  /** What deliveries threw while they went out. */
  const failures: unknown[] = []
  /** The primary last registered, kept while it is down so its theme still reaches apps that start meanwhile. */
  let lastPrimary: string | null = null

  const primaryId = () => [...apps.values()].find(app => app.primary)?.id ?? null
  const senderOf = (app: HostedApp): BroadcastSender => (app.primary ? { id: app.id, role: 'primary' } : { id: app.id })
  const hears = (publisher: Publisher, from: BroadcastSender) => (publisher === 'primary' ? from.role === 'primary' : publisher === from.id)

  const deliver = (appId: string, from: BroadcastSender, topic: string, payload: unknown) =>
    options.deliver(appId, { desk: DESK_PROTOCOL, kind: 'broadcast', from, topic, payload })

  const sizeOf = (payload: unknown) => {
    try {
      return JSON.stringify(payload ?? null).length
    } catch {
      return Infinity
    }
  }

  const publish = (app: HostedApp, topic: string, raw: unknown): Refusal => {
    if (!(app.publishes ?? []).some(pattern => topicMatches(pattern, topic))) return 'not granted'
    if (sizeOf(raw) > maxPayload) return 'too large'
    let payload = raw
    if (topic === THEME_TOPIC) {
      if (!app.primary) return 'not the primary'
      const checked = checkTheme(payload, app.origin)
      if (!checked.ok) return 'refused by check'
      payload = checked.theme
    }
    if (options.check) {
      payload = options.check(topic, payload, app)
      if (payload === undefined) return 'refused by check'
    }
    const from = senderOf(app)
    const own = kept.get(app.id) ?? new Map()
    own.set(topic, { from, payload })
    kept.set(app.id, own)
    // One broadcast reaches everyone before the next goes out, even one published by a handler while
    // this one is delivered in-process; otherwise an app could hear the newer first and end on the older.
    // A transport that throws for one app (a window already gone) does not keep the rest from hearing:
    // the first failure is thrown once every broadcast has gone out.
    pending.push(() => {
      for (const [appId, subs] of subscriptions) {
        if ([...subs.values()].some(s => hears(s.publisher, from) && topicMatches(s.topic, topic))) {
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

  /** Replays to a new subscription what it would have heard: the last broadcast on each topic it covers. */
  const replay = (appId: string, publisher: Publisher, pattern: string) => {
    const source = publisher === 'primary' ? (primaryId() ?? lastPrimary) : publisher
    if (source === null) return
    for (const [topic, { from, payload }] of kept.get(source) ?? []) {
      if (topicMatches(pattern, topic)) deliver(appId, from, topic, payload)
    }
  }

  return {
    register(app) {
      if (app.primary && primaryId() !== null && primaryId() !== app.id) throw new Error(`${primaryId()} is already the primary`)
      apps.set(app.id, app)
      if (app.primary) lastPrimary = app.id
      else if (lastPrimary === app.id) lastPrimary = null
      // A primary registered again after it went: what it kept still carries its role.
      const own = kept.get(app.id)
      if (own) for (const [topic, entry] of own) own.set(topic, { ...entry, from: senderOf(app) })
    },

    unregister(appId) {
      if (apps.delete(appId)) options.chrome?.(appId, null, [])
      subscriptions.delete(appId)
      const own = kept.get(appId)
      if (!own) return
      for (const topic of [...own.keys()]) if (topic !== THEME_TOPIC) own.delete(topic)
      if (own.size === 0) kept.delete(appId)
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
          options.chrome?.(appId, checked.chrome, checked.dropped)
          return null
        }
        case 'publish':
          return publish(app, message.topic, message.payload)
        case 'subscribe': {
          const subs = subscriptions.get(appId) ?? new Map()
          subs.set(`${message.publisher}\u0000${message.topic}`, { publisher: message.publisher, topic: message.topic })
          subscriptions.set(appId, subs)
          replay(appId, message.publisher, message.topic)
          return null
        }
        case 'unsubscribe':
          subscriptions.get(appId)?.delete(`${message.publisher}\u0000${message.topic}`)
          return null
      }
    },

    primary: primaryId,

    kept(publisher, topic) {
      return kept.get(publisher)?.get(topic)?.payload
    },
  }
}

/** A host that lives in one page: for tests, examples, and apps that host others in-process. */
export interface MemoryHost {
  readonly router: BroadcastRouter
  /** Registers an app and gives it a bridge to this host. */
  connect(app: HostedApp): DeskHostBridge
  /** The chrome each app last sent. */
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
export function createMemoryHost(options: Pick<BroadcastRouterOptions, 'check' | 'maxPayload'> = {}): MemoryHost {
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
