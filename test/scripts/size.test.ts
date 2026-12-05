import { describe, expect, it } from 'vitest'
import { measure, stripCss, stripJs } from '../../scripts/measure.mjs'

/*
 * The size budgets measure code, not comments: an explanation must cost nothing, while code added, a
 * dependency bundled in, or a module shipped twice must still count in full.
 */

const CODE = `export function topicMatches(pattern, topic) {
  if (pattern === '*' || pattern === topic) return true
  if (!pattern.endsWith('.*')) return false
  const branch = pattern.slice(0, -2)
  return topic === branch || topic.startsWith(branch + '.')
}
export const label = "/* not a comment */ // nor this"
`
const PROSE = Array.from({ length: 40 }, (_, n) => `the reason this is done the way it is, line ${n}`).join('\n * ')

describe('measured size', () => {
  it('does not change when a long comment is added, in JavaScript', () => {
    const commented = `/**\n * ${PROSE}\n */\n${CODE.replace('const branch', `// ${'and why this line is here, '.repeat(6)}\n  const branch`)}`
    expect(measure([{ name: 'a.js', code: commented }])).toBe(measure([{ name: 'a.js', code: CODE }]))
  })

  it('does not change when a long comment is added, in CSS', () => {
    const css = ':root { --desk-a: #fff; content: "/* kept */"; }\n.desk-b { color: var(--desk-a) }\n'
    expect(measure([{ name: 'a.css', code: `/* ${PROSE} */\n${css}` }])).toBe(measure([{ name: 'a.css', code: css }]))
  })

  it('still counts code, and a module shipped twice', () => {
    const once = measure([{ name: 'a.js', code: CODE }])
    expect(measure([{ name: 'a.js', code: CODE }, { name: 'copy/a.js', code: CODE }])).toBeCloseTo(once * 2, 5)
    expect(measure([{ name: 'a.js', code: CODE + CODE.replaceAll('topicMatches', 'other').replace('label', 'label2') }])).toBeGreaterThan(once)
  })

  it('leaves strings that look like comments alone', () => {
    expect(stripJs(CODE)).toContain('"/* not a comment */ // nor this"')
    expect(stripCss('a { content: "/* kept */" }\n\n/* gone */')).toBe('a { content: "/* kept */" }')
  })

  it('leaves an unquoted url() alone, though it holds a /*', () => {
    const css = 'a { background: url(icons/*.svg) }\n.desk-b { color: red }'
    expect(stripCss(`${css} /* gone */`)).toBe(css.replace('\n', ' '))
  })

  it('reads url() in any case, as CSS does', () => {
    const css = 'a { background: URL(icons/*.svg) }\n.desk-b { color: red }'
    expect(stripCss(`${css} /* gone */`)).toBe(css.replace('\n', ' '))
  })

  it('takes an unterminated comment to the end of the file, as CSS does', () => {
    expect(stripCss('a { color: red }\n/* never closed')).toBe('a { color: red }')
  })

  it('leaves a string with an escaped quote, and the whitespace inside it, alone', () => {
    const css = 'a { content: "a\\"/*  b" }\n:root { --desk-x: "a  b" }'
    expect(stripCss(`${css} /* gone */`)).toBe(css.replace('\n', ' '))
  })

  it('names the file when its JavaScript does not parse, rather than measuring nothing', () => {
    expect(() => measure([{ name: 'dist/react/broken.js', code: 'const = ;' }])).toThrow(/dist\/react\/broken\.js/)
  })

})
