/*
 * ROTATION: the theme changes by itself, every hour, day or week, through the list in order. Which theme
 * is on is worked out from the clock alone, so every tab, and every reload, agrees without telling the
 * others. Periods start on the local hour, local midnight, and local Monday.
 */

/** How often the theme changes by itself. */
export type ThemeRotation = 'off' | 'hourly' | 'daily' | 'weekly'

const HOUR = 3_600_000
const LENGTH = { hourly: HOUR, daily: 24 * HOUR, weekly: 7 * 24 * HOUR } as const
// 1 January 1970 was a Thursday: four days on is the first Monday.
const START = { hourly: 0, daily: 0, weekly: 4 * 24 * HOUR } as const

/* The time as the local clock reads it, counted from the epoch: local hours and days are whole steps of it. */
const local = (now: Date) => now.getTime() - now.getTimezoneOffset() * 60_000

/** Which period `now` is in, counted from the epoch; null when rotation is off. */
export function rotationPeriod(rotation: ThemeRotation, now: Date = new Date()): number | null {
  if (rotation === 'off') return null
  return Math.floor((local(now) - START[rotation]) / LENGTH[rotation])
}

/** The index in a list of `count` themes that `now` gives; null when rotation is off or there are none. */
export function rotationIndex(rotation: ThemeRotation, count: number, now: Date = new Date()): number | null {
  const period = rotationPeriod(rotation, now)
  return period === null || count < 1 ? null : ((period % count) + count) % count
}

/** How long from `now` until the next period starts, in milliseconds; null when rotation is off. */
export function untilNextRotation(rotation: ThemeRotation, now: Date = new Date()): number | null {
  const period = rotationPeriod(rotation, now)
  if (period === null || rotation === 'off') return null
  return (period + 1) * LENGTH[rotation] + START[rotation] - local(now)
}
