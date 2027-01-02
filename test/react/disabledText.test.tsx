// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import {
  ActionSheet,
  Button,
  Checkbox,
  ChoiceGroup,
  Composer,
  DeskProvider,
  Dock,
  dockItem,
  dockStack,
  IconView,
  List,
  ListRow,
  Loading,
  MenuBar,
  menuAction,
  Outline,
  PopUpButton,
  RadioGroup,
  SegmentedControl,
  Sidebar,
  Tabs,
  TextField,
  Thread,
  Toggle,
  TokenField,
} from '../../src/react/index.js'
import { HostShell } from '../../src/shell/index.js'
import { inMedia, parse, PARTS, SEPARATE, subject, winner } from '../stylesheet.js'
import type { Rule } from '../stylesheet.js'

/*
 * desk#475: a disabled control keeps its dimmed look, but the words that say why (a reason, description, detail,
 * caption or subtitle), and any text already in muted, are never dimmed by opacity. Muted is the quietest text still
 * read in full (4.5:1 on every layer, test/react/lightLayers.test.ts), and opacity on a box dims all in it, which
 * nothing inside can undo. So a disabled row's control parts carry the opacity, never the row that holds the text.
 *
 * Checked as an invariant, not a list: which classes explain is read from the stylesheet, every rule that dims is
 * matched against every component drawn in its disabled or inactive state, and a new rule that dims fails until
 * something here draws what it dims.
 */

const RULES = parse([...PARTS, ...SEPARATE].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
const FORCED = 'forced-colors: active'
const plain = (rule: Rule) => !inMedia(rule, FORCED) && !rule.at.some(at => at.startsWith('@keyframes'))

/**
 * The classes that explain, read from the stylesheet: each whose own rule, for no state of it, colours it muted (a
 * subject that is the class alone, or an :is() of classes alone), and .desk-help, the line under a control. Not the
 * controls a rule dims, by their own class, when disabled (a tab, a segment), whose muted is their resting look and
 * whose dimming is a disabled control's. Of these, what is drawn counts when it holds words: a glyph hidden from assistive
 * technology (a chevron, an icon) dims with its control. Nor a field's placeholder (::placeholder, a PopUpButton's
 * [data-placeholder]): a hint for typing or choosing, which can't happen while the field is disabled, so it is part
 * of the disabled look and dims with its field (desk#479).
 */
const DISABLED = /:disabled|\[aria-disabled|\[data-disabled/
const dimmedWhole = new Set(RULES.filter(rule => plain(rule) && dims(rule)).flatMap(rule => rule.selectors.filter(s => DISABLED.test(s)).map(subject)).flatMap(s => s.match(/^\.[\w-]+/) ?? []))
const EXPLAINS = [...new Set(['.desk-help', ...RULES.filter(rule => plain(rule) && rule.decls.get('color') === 'var(--desk-muted)')
  .flatMap(rule => rule.selectors.map(subject))
  .flatMap(s => /^\.[\w-]+$/.test(s) ? [s] : /^:is\(\.[\w-]+(, \.[\w-]+)*\)$/.test(s) ? s.slice(4, -1).split(', ') : [])])]
  .filter(c => !dimmedWhole.has(c))

function dims(rule: Rule) {
  const opacity = Number(rule.decls.get('opacity') ?? 1)
  return opacity > 0 && opacity < 1
}

/** Every rule outside forced colours and keyframes that dims by opacity. */
const DIMMING = RULES.filter(rule => plain(rule) && dims(rule))

/** A selector as the drawn page can match it: hover and focus are states a test does not hold. */
const matchable = (selector: string) => selector.replace(/:hover|:focus-visible/g, '')

/**
 * The rules that dim no text, so that nothing here needs to draw what they match, each with why. A rule not here that
 * matches nothing drawn fails: whoever adds one draws it below.
 */
const HOLDS_NO_TEXT: Record<string, string> = {
  '[data-look="windows"] .desk-window:not([data-focused]) .desk-control-glyph': 'a window control\'s glyph, an icon with no words (looks.css)',
  '[data-look="windows"] .desk-menubar-window:not([data-focused]) .desk-control-glyph': 'a window control\'s glyph in the menu bar, an icon with no words (looks.css)',
}

interface Scene {
  readonly name: string
  readonly draw: () => ReactNode
  /** What opens the part that is drawn only when open: a list, a menu, a stack. */
  readonly open?: () => void | Promise<void>
}

const icon = <svg />
const noop = () => {}

const SCENES: readonly Scene[] = [
  {
    name: 'PopUpButton, open',
    draw: () => (
      <PopUpButton label="Model" value="wan" onChange={noop} options={[
        { value: 'wan', label: 'Wan', description: 'Ready' },
        { value: 'ltx', label: 'LTX', description: 'Needs 24 GB free', icon, disabled: true },
      ]} />
    ),
    open: () => { fireEvent.click(screen.getByRole('button', { name: /Model/ })) },
  },
  {
    name: 'List, a row that opens something and one with a switch, disabled',
    draw: () => (
      <List label="Bikes">
        <ListRow title="Gravel" subtitle="Sign in to see it" leading={icon} detail="3" onOpen={noop} disabled />
        <ListRow title="Sync rides" subtitle="Set by your club" trailing={<Toggle checked={false} onChange={noop} disabled />} disabled />
      </List>
    ),
  },
  {
    name: 'a disabled PopUpButton',
    draw: () => <PopUpButton label="Size" value={null} onChange={noop} options={[{ value: 'a', label: 'A' }]} placeholder="Choose a size" disabled />,
  },
  {
    name: 'ChoiceGroup, a card chosen and disabled',
    draw: () => (
      <ChoiceGroup label="Map source" value="offline" onChange={noop} options={[
        { value: 'offline', label: 'Offline', description: 'Needs the map downloaded first.', icon, tag: 'Slow', disabled: true },
        { value: 'online', label: 'Online', description: 'Works anywhere with a signal.', disabled: true },
        { value: 'none', label: 'None', description: 'No map.' },
      ]} />
    ),
  },
  {
    name: 'RadioGroup, Checkbox, Toggle',
    draw: () => (
      <>
        <RadioGroup label="Surface" value="road" onChange={noop} disabled options={[
          { value: 'road', label: 'Road', description: 'Paved' },
          { value: 'gravel', label: 'Gravel', description: 'Loose' },
        ]} />
        <RadioGroup label="Background" value="none" onChange={noop} options={[
          { value: 'none', label: 'None', description: 'Plain', picture: icon },
          { value: 'hills', label: 'Hills', description: 'Not downloaded yet', picture: icon, disabled: true },
        ]} />
        <Checkbox checked={false} onChange={noop} label="Share rides" description="Sign in to share" disabled />
        <Toggle checked={false} onChange={noop} label="Service reminders" description="Remind me at 90% wear" disabled />
      </>
    ),
  },
  {
    name: 'Button, SegmentedControl, TextField, Composer',
    draw: () => (
      <>
        <Button disabled>Export</Button>
        <SegmentedControl label="View" value="day" onChange={noop} disabled options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]} />
        <TextField label="Name" help="Sign in to change it" disabled />
        <Composer label="Message" value="" onChange={noop} onSubmit={noop} disabled />
      </>
    ),
  },
  {
    name: 'an open menu',
    draw: () => (
      <MenuBar menus={[{ id: 'ride', label: 'Ride', items: [
        menuAction('New ride', noop, { shortcut: 'mod+n' }),
        menuAction('Export rides', noop, { disabled: true, detail: 'Nothing to export', shortcut: 'mod+e' }),
      ] }]} />
    ),
    open: () => { fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Ride' })) },
  },
  {
    name: 'Dock, a disabled item and an open stack',
    draw: () => (
      <Dock entries={[
        dockItem({ id: 'rides', label: 'Rides', icon }),
        dockItem({ id: 'off', label: 'Off', icon, disabled: true }),
        // Disabled but with a menu still to open: aria-disabled, not disabled.
        dockItem({ id: 'held', label: 'Held', icon, disabled: true, contextMenu: () => [menuAction('Remove from Dock', noop)] }),
        dockStack({ id: 'more', label: 'More', items: [
          { id: 'a', label: 'A', icon, description: 'Every bike you own' },
          { id: 'b', label: 'B', icon, description: 'Waiting for the sync', disabled: true },
        ] }),
      ]} />
    ),
    open: () => { fireEvent.click(screen.getByRole('button', { name: 'More' })) },
  },
  {
    name: 'IconView',
    draw: () => (
      <IconView label="Apps" onOpen={noop} items={[
        { id: 'mail', label: 'Mail', icon: '✉', subtitle: 'App' },
        { id: 'locked', label: 'Locked', icon: '🔒', subtitle: 'Needs a licence', disabled: true },
      ]} />
    ),
  },
  {
    name: 'TokenField with suggestions, and one disabled',
    draw: () => (
      <>
        <TokenField<string> label="To" value={['ada']} onChange={noop} parse={text => [text]} format={s => s} suggest={() => ['ada', 'alan']} />
        <TokenField<string> label="Cc" value={['grace']} onChange={noop} parse={text => [text]} format={s => s} disabled />
      </>
    ),
    open: () => {
      const field = screen.getByRole('combobox', { name: 'To' })
      fireEvent.focus(field)
      fireEvent.change(field, { target: { value: 'a' } })
    },
  },
  {
    name: 'Tabs, Sidebar, Outline',
    draw: () => (
      <>
        <Tabs label="Garage" value="rides" onChange={noop} tabs={[
          { value: 'rides', label: 'Rides' },
          { value: 'parts', label: 'Parts', disabled: true },
          { value: 'photo', label: 'Photo', disabled: 'Waiting for the aerial photo' },
        ]} />
        <Sidebar label="Places" value="home" onChange={noop} sections={[{ id: 's', label: 'Places', items: [
          { id: 'home', label: 'Home', icon },
          { id: 'away', label: 'Away', icon, badge: 2, disabled: true },
        ] }]} />
        <Outline label="Sections" value="intro" onChange={noop} rows={[
          { id: 'intro', label: 'Intro', depth: 1 },
          { id: 'kit', label: 'Kit list', depth: 2, disabled: true },
          { id: 'deep', label: 'Deep', depth: 3, disabled: true },
        ]} />
      </>
    ),
  },
  {
    name: 'ActionSheet',
    draw: () => (
      <ActionSheet open onDismiss={noop} title="Qwen3 4B is pinned" message="Unloading it frees 3 GB." actions={[
        { label: 'Unload', destructive: true, onSelect: noop },
        { label: 'Keep for now', disabled: true, onSelect: noop },
      ]} />
    ),
  },
  {
    name: 'Thread, a message sending',
    draw: () => <Thread me="me" messages={[{ id: '1', from: 'ada', body: 'Hello' }, { id: '2', from: 'me', body: 'Send this', state: 'sending' }]} />,
  },
  {
    name: 'Loading, slow',
    draw: () => <Loading label="Loading the realms" slow="The directory is being fetched." slowAfterMs={1} />,
    open: async () => { await act(() => new Promise(resolve => setTimeout(resolve, 20))) },
  },
]

/** HostShell has no DeskProvider of its own to sit in: drawn alone, with an asleep workspace. */
const SHELL: Scene = {
  name: 'HostShell, an asleep workspace',
  draw: () => (
    <HostShell
      workspaces={[
        { id: 'notes', title: 'Notes', primary: true, accent: '#5b57f5', state: 'live' },
        { id: 'mail', title: 'Mail', state: 'suspended' },
        { id: 'maps', title: 'Maps', icon: 'data:image/png;base64,iVBORw0KGgo=', state: 'discarded' },
      ]}
      current="notes"
      chrome={{ notes: { menus: [], dock: [], settings: [], about: null } }}
      onSwitch={noop}
      onCommand={noop}
      onOverview={noop}
    />
  ),
}

/** Words a person reads: text in it, not hidden from assistive technology as a glyph (a chevron, an icon) is. */
const words = (element: Element) => !element.closest('[aria-hidden="true"]') && Boolean(element.textContent?.trim())
/** Whether dimming [element] dims words of [explains]: it is one, holds one, or sits in one and has words, its own colour that one's. */
const dimsWordsOf = (element: Element, explains: string) =>
  [...(element.closest(explains) ? [element] : []), ...element.querySelectorAll(explains)].some(words)

/** What each scene drew, once open: the rules that dimmed something there, and what. */
interface Drawn {
  readonly scene: string
  readonly matched: Map<string, Element[]>
  readonly dimmed: Element[]
}

async function draw(scene: Scene, inDesk: boolean): Promise<Drawn> {
  render(inDesk ? <DeskProvider desk={createDesk()}>{scene.draw()}</DeskProvider> : scene.draw())
  await scene.open?.()
  const matched = new Map<string, Element[]>()
  for (const rule of DIMMING) for (const selector of rule.selectors) {
    const found = [...document.querySelectorAll(matchable(selector))]
    if (found.length) matched.set(selector, found)
  }
  const result = { scene: scene.name, matched, dimmed: [...new Set([...matched.values()].flat())] }
  cleanup()
  return result
}

let drawn: Drawn[] | null = null
/** Each scene in turn, each alone, so one's open list or menu is never closed by the next one's opening. */
async function everything(): Promise<Drawn[]> {
  if (drawn) return drawn
  const all: Drawn[] = []
  for (const scene of SCENES) all.push(await draw(scene, true))
  all.push(await draw(SHELL, false))
  return (drawn = all)
}

afterEach(cleanup)
// jsdom scrolls nothing, and a thread scrolls to its end as it is drawn.
beforeAll(() => { Element.prototype.scrollTo = vi.fn() })
afterAll(() => { delete (Element.prototype as Partial<Element>).scrollTo })

describe('the words that say why, never dimmed (desk#475)', () => {
  it('reads which classes explain from the stylesheet', () => {
    // A few that must be among them, so a parse that found none cannot pass the rest.
    for (const known of ['.desk-help', '.desk-stack-description', '.desk-menu-detail', '.desk-icon-subtitle', '.desk-loading-slow', '.desk-shell-workspace']) {
      expect(EXPLAINS, known).toContain(known)
    }
    expect(DIMMING.length).toBeGreaterThan(10)
  })

  it('dims, by opacity, nothing that is, holds or sits in the words that say why, or muted text', async () => {
    const missed: string[] = []
    for (const { scene, matched } of await everything()) {
      for (const [selector, elements] of matched) {
        for (const element of elements) {
          const explains = EXPLAINS.filter(c => dimsWordsOf(element, c))
          if (explains.length) missed.push(`${scene}: ${selector} dims ${explains.join(', ')}`)
        }
      }
    }
    expect(missed).toEqual([])
  })

  it('draws something every rule that dims matches, but those that dim no words', async () => {
    const all = await everything()
    const unmatched = DIMMING.flatMap(rule => rule.selectors).filter(selector => !(selector in HOLDS_NO_TEXT) && !all.some(d => d.matched.has(selector)))
    expect(unmatched).toEqual([])
    // An allowance for a rule that is gone, or that is drawn after all, is one to take out.
    const stale = Object.keys(HOLDS_NO_TEXT).filter(selector => !DIMMING.some(rule => rule.selectors.includes(selector)) || all.some(d => d.matched.has(selector)))
    expect(stale).toEqual([])
  })

  it('still dims a disabled row\'s label: every word in it but those that explain sits in a part that is dimmed', async () => {
    // A row dimmed by its parts (`row > :not(…)`) leaves a bare text node in it at full strength: none may be.
    const missed: string[] = []
    let rows = 0
    for (const { scene, dimmed } of await everything()) {
      const disabled = new Set(dimmed.map(part => part.closest(':disabled, [aria-disabled="true"], [aria-disabled=""], [data-disabled]')).filter(row => row !== null))
      for (const row of disabled) {
        rows++
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          if (!text.textContent?.trim()) continue
          const holder = text.parentElement!
          if (EXPLAINS.some(c => holder.closest(c))) continue
          if (!dimmed.some(part => part.contains(holder) || part.contains(row))) missed.push(`${scene}: "${text.textContent.trim()}" in ${row.className}`)
        }
      }
    }
    expect(rows).toBeGreaterThan(8)
    expect(missed).toEqual([])
  })
})

describe('what is hidden stays hidden in a disabled card (desk#475)', () => {
  it('keeps a disabled ChoiceGroup card\'s native radio at no opacity, under the rule that dims its parts', () => {
    render(
      <ChoiceGroup label="Map source" value="offline" onChange={noop} options={[
        { value: 'offline', label: 'Offline', disabled: true },
        { value: 'online', label: 'Online', disabled: true },
      ]} />,
    )
    const radios = [...document.querySelectorAll<HTMLElement>('.desk-choice-input')]
    expect(radios).toHaveLength(2)
    for (const radio of radios) {
      // The rule that wins the cascade for the radio's opacity, outside forced colours, which undim by design.
      expect(winner(RULES.filter(rule => rule.at.length === 0), radio, 'opacity')?.decls.get('opacity')).toBe('0')
    }
  })
})
