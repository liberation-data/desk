import { isRecord } from './hosted.js'

/*
 * THE HOST'S LOGS.
 *
 * A hosted app may show the logs of what its host runs: the host itself, a server it starts for the app, another
 * service. The host shares them, when it chooses to, as `deskHost.logs`, beside the bridge's messages, each log a
 * source with an id and a name. It is optional: absent, the host shares no log, and the app says so where it would
 * show one.
 *
 * A log can hold what the logged program wrote, prompts and keys among it. So a host offers `deskHost.logs` only to
 * the apps it trusts, over its bridge, and never on a network route; it redacts the secrets it can recognise, with
 * `redactLogLine` (redactLogLine.ts), before a line crosses the bridge. `hostLogs`, on the app's side, never does:
 * by then the line has crossed.
 *
 * Lines are bounded, and `hostLogs` holds a host to the bounds, so a log of hours costs an app no more than this.
 */

/** One line of a host's log. */
export interface DeskLogLine {
  /** The host's number for the line: unique and rising within its log, so lines sort by it and a page of earlier ones fits below. */
  readonly n: number
  /** When it was logged, as ISO 8601, if the line says. */
  readonly time: string | null
  readonly level: 'info' | 'warn' | 'error'
  /** Where it came from, in a word or two the host chooses ("Server"). */
  readonly source: string
  readonly text: string
}

/** Lines added live. `dropped` counts lines the host left out because too many came at once. */
export interface DeskLogBatch {
  readonly lines: readonly DeskLogLine[]
  readonly dropped: number
}

/**
 * Some lines, and `older`: where still earlier lines end, to pass to `older()` for them, or null when there are
 * none.
 */
export interface DeskLogPage {
  readonly lines: readonly DeskLogLine[]
  readonly older: number | null
}

/** One of the host's logs: `id` to ask for it by, `name` to show ("Server"). */
export interface DeskLogSource {
  readonly id: string
  readonly name: string
}

/**
 * The host's logs, as `deskHost.logs`. `start` and `older` may answer null: the log is gone, or was never there.
 * Through `hostLogs`, `sources` answers `[]` and `start` and `older` null for a host that throws or rejects, and
 * `stop`, `onLines` and its unsubscribe never throw.
 */
export interface DeskHostLogs {
  /** The logs the host shares, in the order it would list them. */
  sources(): Promise<readonly DeskLogSource[]>
  /** The lines the host holds now of `source`, and from now on sends what is added, to `onLines`. */
  start(source: string): Promise<DeskLogPage | null>
  /** Stops sending `source`'s lines: to every listener, since each `hostLogs()` shares the host's one log of it. */
  stop(source: string): void
  /** Lines of `source` before `before`, a point `start` or an earlier `older` gave: each below every line given so far. */
  older(source: string, before: number): Promise<DeskLogPage | null>
  /** Calls the listener with each batch of `source`'s lines added live; returns an unsubscribe. */
  onLines(source: string, listener: (batch: DeskLogBatch) => void): () => void
}

/** The most lines in a page: what `start` or `older` answers. A host keeps no more than it can page. */
export const MAX_LOG_PAGE = 5000
/** The most lines in a live batch: the rest of a burst is counted in `dropped`. */
export const MAX_LOG_BATCH = 1000
/** The most characters of a line's text; a longer one is cut, ending in `…`. */
export const MAX_LOG_TEXT = 8192
/** The most characters of a line's source, and of a source's name. */
export const MAX_LOG_SOURCE = 40
/** The most logs a host shares. */
export const MAX_LOG_SOURCES = 16
/** The most characters of a source's id. */
export const MAX_LOG_SOURCE_ID = 64

const LEVELS = new Set(['info', 'warn', 'error'])

/** `text` cut to MAX_LOG_TEXT characters, ending in `…` when it was longer. */
export const cutLogText = (text: string): string => (text.length > MAX_LOG_TEXT ? `${text.slice(0, MAX_LOG_TEXT - 1)}…` : text)

/** A line as `hostLogs` passes it on, its text and source cut to the bounds; null when it isn't a line. */
function line(value: unknown): DeskLogLine | null {
  if (!isRecord(value)) return null
  const { n, time, level, source, text } = value
  if (!Number.isSafeInteger(n) || !(time === null || typeof time === 'string') || !LEVELS.has(level as string)) return null
  if (typeof source !== 'string' || typeof text !== 'string') return null
  return {
    n: n as number,
    time: time === null ? null : time.slice(0, 40),
    level: level as DeskLogLine['level'],
    source: source.slice(0, MAX_LOG_SOURCE),
    text: cutLogText(text),
  }
}

/** The lines of `value` (an array), at most `most`: the newest, the others counted as left out. */
function lines(value: unknown, most: number): { lines: DeskLogLine[]; left: number } {
  const all = Array.isArray(value) ? value.map(line).filter((l): l is DeskLogLine => l !== null) : []
  return { lines: all.slice(-most), left: Math.max(0, all.length - most) }
}

function page(value: unknown): DeskLogPage | null {
  if (!isRecord(value)) return null
  const { older } = value
  return {
    lines: lines(value.lines, MAX_LOG_PAGE).lines,
    older: Number.isSafeInteger(older) ? (older as number) : null,
  }
}

/** The sources of `value` (an array): each with a short id, unique, and a name cut to its bound; at most MAX_LOG_SOURCES. */
function sources(value: unknown): DeskLogSource[] {
  const seen = new Set<string>()
  const kept: DeskLogSource[] = []
  for (const each of Array.isArray(value) ? value : []) {
    if (!isRecord(each) || typeof each.id !== 'string' || typeof each.name !== 'string') continue
    if (!each.id || each.id.length > MAX_LOG_SOURCE_ID || seen.has(each.id)) continue
    seen.add(each.id)
    kept.push({ id: each.id, name: each.name.slice(0, MAX_LOG_SOURCE) })
    if (kept.length === MAX_LOG_SOURCES) break
  }
  return kept
}

/**
 * The host's logs, when the host this page runs in shares them (`deskHost.logs`), held to the bounds above: lines
 * that aren't lines are left out, text and source are cut, and a page or batch past its bound keeps its newest
 * lines (a batch counting the rest in `dropped`); sources past theirs are left out. Null when the host shares none.
 */
export function hostLogs(host: unknown = (globalThis as { deskHost?: unknown }).deskHost): DeskHostLogs | null {
  const logs = isRecord(host) ? host.logs : undefined
  if (!isRecord(logs) || !['sources', 'start', 'stop', 'older', 'onLines'].every(name => typeof logs[name] === 'function')) return null
  const theirs = logs as unknown as DeskHostLogs
  // Asked in a step of its own, so a host that throws as it is called fails like one that rejects: as no log.
  const ask = <T>(asking: () => unknown, read: (value: unknown) => T, none: T) =>
    Promise.resolve().then(asking).then(read, () => none)
  // Stopping, or unsubscribing, from a log that is gone: there is nothing left to stop.
  const quietly = (stopping: () => void) => {
    try {
      stopping()
    } catch {
      // Gone already.
    }
  }
  return {
    sources: () => ask(() => theirs.sources(), sources, []),
    start: source => ask(() => theirs.start(source), page, null),
    stop: source => quietly(() => theirs.stop(source)),
    older: (source, before) => ask(() => theirs.older(source, before), page, null),
    onLines: (source, listener) => {
      try {
        const off = theirs.onLines(source, batch => {
          const kept = lines(batch?.lines, MAX_LOG_BATCH)
          const dropped = Number.isSafeInteger(batch?.dropped) && batch.dropped > 0 ? batch.dropped : 0
          if (kept.lines.length || dropped || kept.left) listener({ lines: kept.lines, dropped: dropped + kept.left })
        })
        return typeof off === 'function' ? () => quietly(off) : () => {}
      } catch {
        // The log is gone: no lines will come, and there is nothing to unsubscribe.
        return () => {}
      }
    },
  }
}
