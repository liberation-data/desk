// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { exampleFor } from '../../website/src/catalog/mount.js'
import { indexOrder, isShown, slugOf, STATES } from '../../website/src/catalog/types.js'
import type { CatalogEntry, Example } from '../../website/src/catalog/types.js'

/*
 * The catalog's pages (desk#442), as their entries in website/src/catalog/components/ make them: each is named for
 * its component, shows every state or says why it has none, links rules that are in HIG.md, and every example draws.
 */

// From the repository's root, where Vitest runs: jsdom's import.meta.url isn't a file URL.
const ROOT = '.'
const read = (path: string) => readFileSync(`${ROOT}/${path}`, 'utf8')
// As scripts/catalog-check.mjs counts them: a .tsx file per component.
const pages = readdirSync(`${ROOT}/website/src/catalog/components`, { recursive: true }).filter(f => f.endsWith('.tsx')).map(f => f.slice(0, -4)).sort()

afterEach(() => cleanup())

const entries: [string, CatalogEntry][] = await Promise.all(
  pages.map(async name => [name, ((await import(`../../website/src/catalog/components/${name}.tsx`)) as { default: CatalogEntry }).default] as [string, CatalogEntry]),
)

/** HIG.md's headings as GitHub anchors them: lower case, punctuation dropped, spaces as hyphens. */
const anchors = new Set(
  [...read('HIG.md').matchAll(/^#{1,6} (.+)$/gm)].map(m => (m[1] ?? '').trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-')),
)

const examplesOf = (entry: CatalogEntry): [string, Example][] => [
  ...STATES.flatMap(id => {
    const state = entry.states[id]
    return isShown(state) ? state.examples.map((example, at) => [`${id}:${at}`, example] as [string, Example]) : []
  }),
  ...(entry.doDont ?? []).flatMap((pair, at) => [[`do:${at}`, pair.do], [`dont:${at}`, pair.dont]] as [string, Example][]),
]

describe('the catalog’s pages', () => {
  it('slugs a name as its page’s path', () => {
    expect(slugOf('Button')).toBe('button')
    expect(slugOf('TextField')).toBe('text-field')
    expect(slugOf('PopUpButton')).toBe('pop-up-button')
  })

  it('reads HIG.md’s anchors as GitHub makes them', () => {
    expect(anchors).toContain('6-controls')
    expect(anchors).toContain('text-input')
    expect(anchors).toContain('labels-make-your-app-drivable')
  })

  it.each(entries)('%s is named for its file, and says what it is', (name, entry) => {
    expect(entry.name).toBe(name)
    expect(entry.summary).toMatch(/^[A-Z].+\.$/)
  })

  it.each(entries)('%s shows every state, or says why it has none', (_, entry) => {
    expect(Object.keys(entry.states).sort()).toEqual([...STATES].sort())
    for (const id of STATES) {
      const state = entry.states[id]
      if (isShown(state)) {
        expect(state.examples.length, id).toBeGreaterThan(0)
        for (const example of state.examples) expect(example.caption.trim(), id).not.toBe('')
      } else expect(state.none, id).toMatch(/^[A-Z].+\.$/)
    }
  })

  it.each(entries)('%s links only rules that are in HIG.md', (_, entry) => {
    expect(entry.hig.length).toBeGreaterThan(0)
    for (const rule of entry.hig) expect(anchors, `${rule.section} (#${rule.anchor})`).toContain(rule.anchor)
  })

  it.each(entries)('%s draws every example, and each do and don’t says why', (_, entry) => {
    for (const pair of entry.doDont ?? []) expect(pair.why).toMatch(/^[A-Z].+\.$/)
    for (const [where, example] of examplesOf(entry)) {
      const View = () => <>{example.view()}</>
      const { container } = render(<View />)
      expect(container.childElementCount, where).toBeGreaterThan(0)
      cleanup()
    }
  })

  it('finds the example a placeholder names, and none for one it doesn’t', () => {
    const [, button] = entries.find(([name]) => name === 'Button')!
    const rest = button.states.rest
    expect(isShown(rest) && exampleFor(button, 'rest', 1) === rest.examples[1]).toBe(true)
    expect(exampleFor(button, 'do', 0) === button.doDont![0]!.do).toBe(true)
    expect(exampleFor(button, 'dont', 0) === button.doDont![0]!.dont).toBe(true)
    expect(exampleFor(button, 'empty', 0)).toBeNull()
    expect(exampleFor(button, 'rest', 99)).toBeNull()
    expect(exampleFor(button, 'nothing', 0)).toBeNull()
  })

  it('leads the index with the entries whose examples need room, then the rest, each by name', () => {
    const all = entries.map(([, entry]) => entry)
    const choices = all.find(entry => entry.name === 'ChoiceGroup')!
    expect(choices.wide).toBe(true)
    const ordered = indexOrder(all)
    const wide = all.filter(entry => entry.wide)
    // The same entries, by identity: the wide ones first, then the others by name.
    expect(ordered).toHaveLength(all.length)
    ordered.slice(0, wide.length).forEach(entry => expect(entry.wide).toBe(true))
    const rest = ordered.slice(wide.length)
    rest.forEach(entry => expect(entry.wide ?? false).toBe(false))
    expect(rest.map(entry => entry.name)).toEqual(rest.map(entry => entry.name).sort((a, b) => a.localeCompare(b)))
    // The wide ones by name too: Banner (desk#615), ChoiceGroup, List (desk#616), TabBar (desk#617).
    expect(ordered.slice(0, wide.length).map(entry => entry.name)).toEqual(['Banner', 'ChoiceGroup', 'List', 'TabBar'])
    expect(ordered).toContain(choices)
    expect(new Set(ordered)).toEqual(new Set(all))
  })

  it('spans a wide card two columns on the index only where the grid has two, and stretches no card', () => {
    const css = read('website/src/catalog/catalog.css').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(read('website/src/pages/catalog/index.astro')).toMatch(/data-wide=\{entry\.wide \|\| undefined\}/)
    expect(css).toMatch(/\.catalog-cards \{[^}]*container-type: inline-size;[^}]*align-items: start;/)
    // Two 17rem columns and the 16px gap: narrower, span 2 would make a second column of its own.
    expect(css).toMatch(/@container \(min-width: calc\(34rem \+ 16px\)\) \{\s*\.catalog-card\[data-wide\] \{\s*grid-column: span 2;/)
    expect(css).toMatch(/minmax\(17rem, 1fr\)/)
  })

  it('keeps each option of a narrow screen’s switches at least as wide as its name', () => {
    // Shared out from nothing (flex: 1 1 0), as Fill is: under a finger Desk sets a segment's least width to 44px, which
    // would let a long name ("Windows") run past its option into the next.
    const css = read('website/src/catalog/catalog.css').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).toMatch(/\.catalog-switch \.desk-segment \{\s*flex: 1 1 0;\s*min-width: auto;/)
  })

  it('wears Desk’s stylesheet from its source parts, in desk.css’s order', () => {
    const parts = [...(/export const PARTS = \[([^\]]*)\]/.exec(read('scripts/css.mjs'))?.[1] ?? '').matchAll(/'([a-z]+)'/g)].map(m => m[1])
    const imported = [...read('website/src/catalog/styles.ts').matchAll(/^import '\.\.\/\.\.\/\.\.\/src\/css\/([a-z]+)\.css'$/gm)].map(m => m[1])
    expect(parts.length).toBeGreaterThan(5)
    expect(imported).toEqual(parts)
  })
})
