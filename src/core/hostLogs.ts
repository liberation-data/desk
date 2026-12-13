import { isRecord } from './hosted.js'

/*
 * THE HOST'S LOG.
 *
 * A hosted app may show the log of something its host runs for it: a server the host starts and the app talks to.
 * The host shares it, when it chooses to, as `deskHost.logs`, beside the bridge's messages. It is optional: absent,
 * the host shares no log, and the app says so where it would show one. A host redacts before it sends: a line
 * never carries a secret (a key, a token, a password), whichever app asks.
 *
 * Lines are bounded, and `hostLogs` holds a host to the bounds, so a log of hours costs an app no more than this.
 */

/** One line of the host's log. */
export interface DeskLogLine {
  /** The host's number for the line: unique and rising, so lines sort by it and a page of earlier ones fits below. */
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

/** The host's log, as `deskHost.logs`. `start` and `older` may answer null: the log is gone, or was never there (`hostLogs` answers null for a host that throws or rejects, and its stop, onLines and unsubscribe never throw). */
export interface DeskHostLogs {
  /** The lines the host holds now, and from now on sends what is added, to `onLines`. */
  start(): Promise<DeskLogPage | null>
  /** Stops sending lines: to every listener, since each `hostLogs()` shares the one host log. */
  stop(): void
  /** Lines before `before`, a point `start` or an earlier `older` gave: each below every line given so far. */
  older(before: number): Promise<DeskLogPage | null>
  /** Calls the listener with each batch of lines added live; returns an unsubscribe. */
  onLines(listener: (batch: DeskLogBatch) => void): () => void
}

/** The most lines in a page: what `start` or `older` answers. A host keeps no more than it can page. */
export const MAX_LOG_PAGE = 5000
/** The most lines in a live batch: the rest of a burst is counted in `dropped`. */
export const MAX_LOG_BATCH = 1000
/** The most characters of a line's text; a longer one is cut, ending in `…`. */
export const MAX_LOG_TEXT = 8192
/** The most characters of a line's source. */
export const MAX_LOG_SOURCE = 40

const LEVELS = new Set(['info', 'warn', 'error'])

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
    text: text.length > MAX_LOG_TEXT ? `${text.slice(0, MAX_LOG_TEXT - 1)}…` : text,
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

/**
 * The host's log, when the host this page runs in shares one (`deskHost.logs`), held to the bounds above: lines
 * that aren't lines are left out, text and source are cut, and a page or batch past its bound keeps its newest
 * lines (a batch counting the rest in `dropped`). Null when the host shares no log.
 */
export function hostLogs(host: unknown = (globalThis as { deskHost?: unknown }).deskHost): DeskHostLogs | null {
  const logs = isRecord(host) ? host.logs : undefined
  if (!isRecord(logs) || !['start', 'stop', 'older', 'onLines'].every(name => typeof logs[name] === 'function')) return null
  const theirs = logs as unknown as DeskHostLogs
  // Asked in a step of its own, so a host that throws as it is called fails like one that rejects: as no log.
  const ask = (asking: () => Promise<unknown>) => Promise.resolve().then(asking).then(page, () => null)
  // Stopping, or unsubscribing, from a log that is gone: there is nothing left to stop.
  const quietly = (stopping: () => void) => {
    try {
      stopping()
    } catch {
      // Gone already.
    }
  }
  return {
    start: () => ask(() => theirs.start()),
    stop: () => quietly(() => theirs.stop()),
    older: before => ask(() => theirs.older(before)),
    onLines: listener => {
      try {
        const off = theirs.onLines(batch => {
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
