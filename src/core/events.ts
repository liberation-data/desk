import type { WindowId } from './types.js'

/*
 * Windows talk to each other by publishing what happened, not by calling each
 * other: Rides says a ride was chosen, and whoever cares — the map, a chat
 * window — answers. Nobody holds a reference to anybody.
 *
 * Topics are dotted names. A subscriber can take a whole branch with `ride.*`,
 * or everything with `*`.
 */

export interface DeskEvent<T = unknown> {
  readonly topic: string
  readonly payload: T
  /** The window it came from, when it came from one. */
  readonly from: WindowId | null
  readonly at: number
}

export type EventHandler<T = unknown> = (event: DeskEvent<T>) => void

export interface SubscribeOptions {
  /**
   * Deliver the last event on this topic straight away, if there was one. A window
   * opened by the event that concerns it would otherwise miss it by a frame.
   */
  readonly replay?: boolean
}

/** One desk's events: windows publish what happened and subscribe to what they care about. */
export interface Bus {
  publish<T>(topic: string, payload: T, options?: { readonly from?: WindowId | null }): DeskEvent<T>
  subscribe<T>(topic: string, handler: EventHandler<T>, options?: SubscribeOptions): () => void
  /** The last event on a topic, if one has been published. */
  last<T>(topic: string): DeskEvent<T> | undefined
}

/**
 * Tells each listener as they stood when the change came: one added meanwhile waits for the next change, and
 * one an earlier listener removed is not told.
 */
export function tellEach<L>(listeners: ReadonlySet<L>, tell: (listener: L) => void): void {
  for (const listener of [...listeners]) if (listeners.has(listener)) tell(listener)
}

/** Whether a subscription takes a topic: the topic itself, `*` for all, or `a.*` for `a` and everything under it. */
export function topicMatches(pattern: string, topic: string): boolean {
  if (pattern === '*' || pattern === topic) return true
  if (!pattern.endsWith('.*')) return false
  const branch = pattern.slice(0, -2)
  return topic === branch || topic.startsWith(`${branch}.`)
}

/** A bus for windows to publish what happened on, keeping the last event on each topic for a late subscriber's replay. */
export function createBus(): Bus {
  const subscribers = new Set<{ pattern: string; handler: EventHandler<never> }>()
  const latest = new Map<string, DeskEvent<unknown>>()

  return {
    publish(topic, payload, options = {}) {
      const event: DeskEvent<typeof payload> = { topic, payload, from: options.from ?? null, at: Date.now() }
      // Moved to the end, so the map runs oldest to newest: events in the same millisecond still have an order.
      latest.delete(topic)
      latest.set(topic, event as DeskEvent<unknown>)
      tellEach(subscribers, subscriber => {
        if (topicMatches(subscriber.pattern, topic)) (subscriber.handler as EventHandler<typeof payload>)(event)
      })
      return event
    },

    subscribe(topic, handler, options = {}) {
      const subscriber = { pattern: topic, handler: handler as EventHandler<never> }
      subscribers.add(subscriber)
      if (options.replay) {
        const previous = [...latest.values()].filter(event => topicMatches(topic, event.topic)).at(-1)
        if (previous) (handler as EventHandler<unknown>)(previous)
      }
      return () => {
        subscribers.delete(subscriber)
      }
    },

    last(topic) {
      return latest.get(topic) as DeskEvent<never> | undefined
    },
  }
}

/* ── Typed input: text with no target, which goes to the key window ── */

/** The commands the desk's input bar sends along the responder chain, so typed text reaches the key window. */
export const InputCommands = {
  /** Brings up the bar. A menu item can perform this, as a shortcut does. */
  open: 'desk.input.open',
  /** Sent with the text. A window that takes typed input answers this. */
  submit: 'desk.input.submit',
  /** Asks the chain how the bar should present itself for the key window. */
  describe: 'desk.input.describe',
} as const

/** Filled in by whichever responder answers `desk.input.describe`. */
export interface InputDescription {
  placeholder?: string
  /** What the text will reach, for the bar to show: "Rides", "Chat". */
  target?: string
  disabled?: boolean
}
