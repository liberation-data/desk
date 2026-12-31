import { describe, expect, it } from 'vitest'
import { CAPS, checkSizes, measure, stripCss, stripJs } from '../../scripts/measure.mjs'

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

/*
 * The react entry's hard cap (#550): its budget can be raised a KiB at a time, but neither its size nor its
 * budget may pass 150 KiB, so the raises cannot add up unnoticed.
 */
describe('the react hard cap', () => {
  it('is 150 KiB', () => {
    expect(CAPS.react).toBe(150)
  })

  it('fails a react entry measured over the cap, whatever its budget, and names the cap', () => {
    const { errors } = checkSizes({ react: 150.2 }, { react: 150 })
    expect(errors.join('\n')).toMatch(/react.*150\.2 KiB.*hard cap of 150 KiB/)
  })

  it('fails a react budget set above the cap, though the entry fits', () => {
    const { errors } = checkSizes({ react: 104.1 }, { react: 151 })
    expect(errors.join('\n')).toMatch(/react.*budget of 151 KiB.*above its hard cap of 150 KiB/)
  })

  it('passes a react entry at the cap within a budget at the cap', () => {
    expect(checkSizes({ react: 150 }, { react: 150 }).errors).toEqual([])
    expect(checkSizes({ react: 104.1 }, { react: 105.1 }).errors).toEqual([])
  })

  it('shows the cap on the react line, and none on an entry without one', () => {
    const { lines } = checkSizes({ react: 104.1, core: 30 }, { react: 105.1, core: 32.9 })
    expect(lines[0]).toMatch(/^react\s+104\.1 KiB of 105\.1, cap 150 — 1\.0 spare$/)
    expect(lines[1]).not.toMatch(/cap/)
  })

  it('fails a cap on an entry with no budget, as a typo would leave it checking nothing', () => {
    expect(checkSizes({ react: 104.1 }, { react: 105.1 }, { reakt: 150 }).errors.join('\n')).toMatch(/reakt.*no budget/)
  })

  it('still fails an entry over its own budget, under the cap', () => {
    expect(checkSizes({ react: 106 }, { react: 105.1 }).errors.join('\n')).toMatch(/react.*over its budget of 105\.1 KiB/)
  })
})
