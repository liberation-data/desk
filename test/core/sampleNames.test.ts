import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/*
 * Sample names are neutral (desk#576): the people in tests, the catalog and the examples are Alex, Sam, Robin and
 * alex@example.org, never anyone real. These are the real people the fixtures once named, so none comes back. Not a
 * list of everyone famous: a new real name found goes here when it is replaced.
 */
const REAL = [
  'Lovelace',
  'Turing',
  'Hopper',
  'Katherine Johnson',
  'Margaret Hamilton',
  'Dijkstra',
  'Liskov',
  'Knuth',
  'Frances Allen',
  'Berners-Lee',
  'Perlman',
  'Lamport',
  'Jasper Blues',
]

/* Where a name is said as itself, not as a sample: the site's credit to Desk's author. */
const CREDITED: Record<string, readonly string[]> = { 'Jasper Blues': ['website/src/pages/index.astro'] }

const TEXT = /\.(tsx?|mjs|js|astro|md|html|css|json|txt)$/
const SKIP = /(^|\/)(node_modules|dist|\.astro)\//
const SELF = 'test/core/sampleNames.test.ts'

const files = ['test', 'website/src', 'examples'].flatMap(folder =>
  readdirSync(folder, { recursive: true })
    .map(name => `${folder}/${name}`)
    .filter(path => TEXT.test(path) && !SKIP.test(path) && path !== SELF),
)

describe('sample names (desk#576)', () => {
  it('reads the fixtures it guards', () => {
    expect(files).toContain('test/react/tokenField.test.tsx')
    expect(files).toContain('website/src/catalog/components/TokenField.tsx')
    expect(files).toContain('examples/garage/app.tsx')
  })

  it('names no real person in tests, the catalog or the examples', () => {
    const found = files.flatMap(path => {
      const text = readFileSync(path, 'utf8')
      return REAL.filter(name => !CREDITED[name]?.includes(path) && new RegExp(`\\b${name}\\b`).test(text)).map(name => `${path}: ${name}`)
    })
    expect(found).toEqual([])
  })
})
