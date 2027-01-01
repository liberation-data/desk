import { createContext, forwardRef, lazy, memo } from 'react'
import { describe, expect, it } from 'vitest'
import { componentsOf, coverageProblems, isComponent, pagesIn, PAGES } from '../../scripts/catalog-check.mjs'
import { NOT_DRAWN, NOT_YET } from '../../website/src/catalog/coverage.mjs'
import * as react from '../../src/react/index.js'

/*
 * scripts/catalog-check.mjs (desk#442): CI fails while an exported component has no catalog page, and isn't listed
 * as drawing nothing or as not catalogued yet; and while a listed one has a page, so the not-yet list only shrinks.
 */

const given = { components: ['Button', 'DeskProvider', 'Table'], pages: ['Button'], notDrawn: { DeskProvider: 'Context only.' }, notYet: ['Table'] }

describe('catalog-check: what a component is', () => {
  it('is a PascalCase function or React component object', () => {
    expect(isComponent('Button', () => null)).toBe(true)
    expect(isComponent('TextField', forwardRef(() => null))).toBe(true)
    expect(isComponent('Led', memo(() => null))).toBe(true)
    expect(isComponent('Pane', lazy(async () => ({ default: () => null })))).toBe(true)
  })

  it('is one whose name holds an acronym', () => {
    expect(isComponent('URLField', () => null)).toBe(true)
    expect(isComponent('QRCode', forwardRef(() => null))).toBe(true)
    expect(isComponent('OKButton', () => null)).toBe(true)
  })

  it('is not a context or its provider, which draw nothing of their own', () => {
    const DeskContext = createContext(null)
    expect(isComponent('DeskContext', DeskContext)).toBe(false)
    expect(isComponent('DeskConsumer', DeskContext.Consumer)).toBe(false)
  })

  it('is not a constant, a hook or a command name', () => {
    expect(isComponent('APP_BRIDGE_SCRIPT', '<script>')).toBe(false)
    expect(isComponent('OUTLINE_MAX_DEPTH', 4)).toBe(false)
    expect(isComponent('useDesk', () => null)).toBe(false)
    expect(isComponent('SettingsCommand', 'desk.settings')).toBe(false)
    expect(isComponent('PANEL_LIMITS', {})).toBe(false)
    expect(isComponent('TEXT_SCALES', [1])).toBe(false)
  })

  it('counts a component exported under a second name as a component of its own', () => {
    const Button = () => null
    expect(componentsOf({ Button, PushButton: Button })).toEqual(['Button', 'PushButton'])
  })

  it('finds them among a module’s exports, sorted', () => {
    expect(componentsOf({ Toggle: () => null, Button: forwardRef(() => null), SearchCommand: 'desk.search', useLook: () => null })).toEqual(['Button', 'Toggle'])
  })
})

describe('catalog-check: coverage', () => {
  it('passes when every component is in exactly one place', () => {
    expect(coverageProblems(given)).toEqual([])
  })

  it('fails for a component with no page and no list', () => {
    expect(coverageProblems({ ...given, components: [...given.components, 'Dock'] })).toEqual([
      expect.stringContaining('Dock is exported and has no catalog page'),
    ])
  })

  it('fails for a listed component that has a page, so the list only shrinks', () => {
    expect(coverageProblems({ ...given, pages: ['Button', 'Table'] })).toEqual([expect.stringContaining('Table is in a page and NOT_YET: it has a page, so take it off the list')])
    expect(coverageProblems({ ...given, pages: ['Button', 'DeskProvider'] })).toEqual([expect.stringContaining('DeskProvider is in a page and NOT_DRAWN')])
  })

  it('fails for a component in both lists', () => {
    expect(coverageProblems({ ...given, notYet: ['Table', 'DeskProvider'] })).toEqual([expect.stringContaining('DeskProvider is in NOT_DRAWN and NOT_YET: list it once')])
  })

  it('fails for a page or a listed name that isn’t an exported component', () => {
    expect(coverageProblems({ ...given, pages: ['Button', 'Gauge'] })).toEqual([expect.stringContaining('components/Gauge.tsx is for Gauge, which isn\'t an exported component')])
    expect(coverageProblems({ ...given, notYet: ['Table', 'Gone'] })).toEqual([expect.stringContaining('Gone is listed in coverage.mjs and isn\'t an exported component')])
  })

  it('fails for a component said to draw nothing with no reason', () => {
    expect(coverageProblems({ ...given, notDrawn: { DeskProvider: ' ' } })).toEqual([expect.stringContaining('DeskProvider is in NOT_DRAWN with no reason')])
  })

  it('fails for a name listed twice as not yet', () => {
    expect(coverageProblems({ ...given, components: [...given.components, 'Dock'], notYet: ['Table', 'Dock', 'Dock'] })).toEqual(['NOT_YET names a component twice'])
  })

  it('holds for Desk itself: the react entry, the pages and the lists', () => {
    const problems = coverageProblems({ components: componentsOf(react), pages: pagesIn(PAGES), notDrawn: NOT_DRAWN, notYet: NOT_YET })
    expect(problems).toEqual([])
    expect(pagesIn(PAGES)).toEqual(['Avatar', 'Banner', 'Button', 'Checkbox', 'ChoiceGroup', 'List', 'ListFact', 'ListRow', 'RadioGroup', 'SegmentedControl', 'Slider', 'TabBar', 'TextField', 'Toggle', 'TokenField'])
  })
})
