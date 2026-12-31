import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/*
 * Sample names are neutral (desk#576): the people in tests, the catalog, the examples and the docs have first names
 * such as Alex, Sam and Robin and example.org addresses, never anyone real. These are the famous people the fixtures
 * once named, so none comes back. Not a list of everyone famous: a new famous name found goes here when it is replaced.
 * Not a list of private people either, whose names a guard would only repeat: those are caught in review.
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
]

const TEXT = /\.(tsx?|mjs|js|astro|md|html|css|json|txt)$/
const SKIP = /(^|\/)(node_modules|dist|\.astro)\//
const SELF = 'test/core/sampleNames.test.ts'

const files = [
  ...['test', 'website/src', 'examples', 'src', 'docs'].flatMap(folder =>
    readdirSync(folder, { recursive: true })
      .map(name => `${folder}/${name}`)
      .filter(path => TEXT.test(path) && !SKIP.test(path) && path !== SELF),
  ),
  'README.md',
  'HIG.md',
]

describe('sample names (desk#576)', () => {
  it('reads the fixtures it guards', () => {
    expect(files).toContain('test/react/tokenField.test.tsx')
    expect(files).toContain('website/src/catalog/components/TokenField.tsx')
    expect(files).toContain('examples/garage/app.tsx')
    expect(files).toContain('src/react/tokenField.tsx')
  })

  it('names no real person in tests, the catalog, the examples or the docs', () => {
    const found = files.flatMap(path => {
      const text = readFileSync(path, 'utf8')
      return REAL.filter(name => new RegExp(`\\b${name}\\b`).test(text)).map(name => `${path}: ${name}`)
    })
    expect(found).toEqual([])
  })
})
