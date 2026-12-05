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
