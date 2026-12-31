/*
 * What a size budget measures: the shipped code without its comments, gzipped. The shipped files keep
 * their comments (and the .d.ts files their docs); only the measurement drops them, so an explanation
 * costs nothing while a stray dependency or a duplicated module still counts in full.
 *
 * JavaScript goes through oxc (rolldown's, a dev dependency vite shares) with compression, mangling and
 * whitespace removal all off: it prints the same code back without comments, strings untouched. CSS
 * has no regular expressions to confuse a scanner, so its comments are cut directly, skipping strings,
 * and its whitespace evened out, as oxc's reprinting evens out the JavaScript's.
 */
import { gzipSync } from 'node:zlib'
import { minifySync } from 'rolldown/utils'

/** JavaScript without its comments, otherwise as written. Throws on code that does not parse. */
export function stripJs(code, filename = 'module.js') {
  const result = minifySync(filename, code, { compress: false, mangle: false, codegen: { removeWhitespace: false, legalComments: 'none' } })
  if (result.errors?.length) throw new Error(`${filename}: ${result.errors[0].message}`)
  return result.code
}

const STRING = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/.source
/** An unquoted url(), in any case, which CSS reads as one token: `/*` inside it (`url(icons/*.svg)`) opens no comment. */
const UNQUOTED_URL = /url\([^"')]*\)/.source

/**
 * CSS without its comments (one left open runs to the end, as in CSS), and with each run of whitespace
 * outside strings as one space, so taking a comment out leaves no trace either. Strings and unquoted
 * url()s are left alone.
 */
export const stripCss = css =>
  css
    .replace(new RegExp(`(${STRING}|${UNQUOTED_URL})|\\/\\*[\\s\\S]*?(?:\\*\\/|$)`, 'gi'), (match, string) => string ?? ' ')
    .replace(new RegExp(`(${STRING})|\\s+`, 'g'), (match, string) => string ?? ' ')
    .trim()

/** The gzipped size in KiB of these sources, each stripped of comments by its kind. */
export function measure(sources) {
  return sources.reduce((total, { name, code }) => total + gzipSync(name.endsWith('.css') ? stripCss(code) : stripJs(code, name)).length, 0) / 1024
}

/**
 * Hard caps, in KiB gzipped, that no budget may be raised past (#550). Set by the project's owner; see size.mjs.
 */
export const CAPS = { react: 150 }

/**
 * Each entry's line, and what fails: an entry over its budget, an entry over its cap whatever its budget, a
 * budget set above its cap, which would let the raises a KiB at a time walk past it, and a cap with no budget.
 */
export function checkSizes(measured, budgets, caps = CAPS) {
  const lines = []
  const errors = []
  for (const [name, budget] of Object.entries(budgets)) {
    const actual = measured[name]
    const cap = caps[name]
    const room = budget - actual
    const capped = cap === undefined ? '' : `, cap ${cap}`
    lines.push(`${name.padEnd(6)} ${actual.toFixed(1).padStart(6)} KiB of ${budget}${capped} — ${room < 0 ? 'OVER' : `${room.toFixed(1)} spare`}`)
    if (cap !== undefined && actual > cap)
      errors.push(
        `${name} is ${actual.toFixed(1)} KiB, over its hard cap of ${cap} KiB: no budget raise can cover it. ` +
          'Trim it, or move rarely used parts into an optional entry, as editor and fx are.',
      )
    else if (room < 0) errors.push(`${name} is ${actual.toFixed(1)} KiB, over its budget of ${budget} KiB.`)
    if (cap !== undefined && budget > cap)
      errors.push(`${name}'s budget of ${budget} KiB is above its hard cap of ${cap} KiB: a budget may not pass the cap.`)
  }
  for (const name of Object.keys(caps))
    if (!(name in budgets)) errors.push(`${name} has a hard cap of ${caps[name]} KiB but no budget, so nothing checks it.`)
  return { lines, errors }
}
