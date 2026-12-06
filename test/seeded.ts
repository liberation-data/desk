/** A small seeded generator for tests driven at random, so a failure names its sequence and replays it. */
export const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
