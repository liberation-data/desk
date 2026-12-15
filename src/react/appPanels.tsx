import { useCallback, useEffect, useRef } from 'react'
import type { ReactNode, Ref } from 'react'
import { ABOUT_WORDMARK_WIDTH } from '../core/hosted.js'
import type { WordmarkImage } from '../core/hosted.js'
import { openAppSettings, useDeskApp } from './app.js'
import type { AboutSection, DeskApp, SettingsSection } from './app.js'
import { drawsSomething } from './appearance.js'
import { useOptionalDesk, useWindowRoute } from './context.js'
import { useMediaQuery } from './mediaQuery.js'
import { Button } from './controls.js'
import { useCopy } from './copy.js'
import { Pane, Section } from './pane.js'
import { Loading } from './progress.js'
import { Sidebar } from './sidebar.js'
import type { SidebarSection } from './sidebar.js'
import { Split } from './split.js'
import { useWindowBack, useWindowNote } from './windowDescription.js'

/*
 * The windows behind About and Settings, drawn from what the app declared. Both read the declaration from
 * the desk, so a section added at runtime, or a fact that changes, shows without the window being rebuilt.
 */

/**
 * The app's name and version, then every fact that may be copied, by section, each as its `copyValue` if it
 * has one: what About's Copy copies. A section still pending is left out.
 */
export function aboutText(app: Pick<DeskApp, 'name' | 'version'>, sections: readonly AboutSection[]): string {
  const blocks = [app.version ? `${app.name} ${app.version}` : app.name]
  for (const section of sections) {
    if (section.pending) continue
    const lines = section.facts.filter(fact => fact.copy !== false).map(({ name, value, copyValue }) => `${name}: ${copyValue ?? value}`)
    if (lines.length) blocks.push([...(section.title ? [section.title] : []), ...lines].join('\n'))
  }
  return blocks.join('\n\n')
}

/**
 * Opens Settings as the gear, the menu item and ⌘, do, on the section `route` names: Desk's panel, or the
 * app's own window when it has one. Nothing, when the app has no Settings to show. Read inside the desk,
 * because whether there are settings depends on what the desk knows: Appearance hides when a host themes it.
 */
export function useOpenSettings(): (route?: string) => void {
  const app = useDeskApp()
  const desk = useOptionalDesk()
  return useCallback((route?: string) => {
    if (desk) openAppSettings(desk, app, route)
  }, [desk, app])
}

const NO_FACTS = () => undefined

/** About the app: its icon, name, version and links, what is running if it says, and Copy for a bug report. */
export function AboutContent() {
  const app = useDeskApp()
  // A declaration that gains or loses its facts calls one hook more or fewer: drawn afresh, not misordered.
  return app ? <AboutPanel key={app.facts ? 'facts' : 'plain'} app={app} /> : null
}

function AboutPanel({ app }: { readonly app: DeskApp }) {
  // The app's hook, called on every render of this panel and only here, so its own hooks keep their order.
  const sections = (app.facts ?? NO_FACTS)()
  // Where there is no clipboard, the text is selected: this text, held out of sight, not the panel, which
  // shows facts marked not to be copied.
  const text = sections ? aboutText(app, sections) : ''
  const textRef = useRef<HTMLPreElement>(null)
  const copying = useCopy(text, textRef)
  const hasFacts = Boolean(app.facts)
  // Copy is for something to copy: not while facts are read, and not when there are none to report.
  const copyable = Boolean(sections?.some(section => !section.pending && section.facts.some(fact => fact.copy !== false)))
  return (
    <Pane
      padded
      label={`About ${app.name}`}
      className="desk-about"
      footer={
        copyable ? (
          <div className="desk-about-foot">
            <pre ref={textRef} className="desk-about-copied" aria-hidden="true">{text}</pre>
            <Button onClick={() => void copying.copy()}>{copying.button}</Button>
            <span className="desk-text-small desk-text-muted" role="status">{copying.copying === 'copied' ? 'Copied, for a bug report' : copying.status}</span>
          </div>
        ) : null
      }
    >
      <div className="desk-about-body desk-content">
        <div className="desk-about-brand">
          {app.wordmarkImage ? (
            <AboutWordmarkImage image={app.wordmarkImage} />
          ) : (
            <>
              {drawsSomething(app.icon) && <div className="desk-about-icon" aria-hidden="true">{app.icon}</div>}
              {drawsSomething(app.wordmark) && <div className="desk-about-wordmark" aria-hidden="true">{app.wordmark}</div>}
            </>
          )}
          <h2 className={app.wordmarkImage || drawsSomething(app.wordmark) ? 'desk-about-name desk-about-name-hidden' : 'desk-about-name'}>{app.name}</h2>
          {app.version && <p className="desk-about-version desk-text-muted">Version {app.version}</p>}
          {drawsSomething(app.description) && <p className="desk-about-description">{app.description}</p>}
        </div>
        {byGroup(app.links ?? [], link => link.group).map(({ group, items }) => (
          <nav key={group} className="desk-about-links" aria-label={group || 'Links'}>
            {group && <h3 className="desk-about-links-heading desk-text-small desk-text-muted">{group}</h3>}
            {/* By place, as facts are: a group may list one address twice, under two labels. */}
            {items.map((link, n) => (
              <a key={n} href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a>
            ))}
          </nav>
        ))}
        {drawsSomething(app.note) && <p className="desk-about-note desk-text-small desk-text-muted">{app.note}</p>}
        {hasFacts && !sections && <Loading label="Reading what is running" />}
        {sections?.length ? (
          // One grid for every section, so the names make one column down the panel, as wide as the longest.
          <div className="desk-about-sections">
            {/* By place: titles and names may repeat (two GPUs), and a fact keeps no state of its own. */}
            {sections.map((section, n) => (
              <AboutFacts key={n} section={section} />
            ))}
          </div>
        ) : null}
      </div>
      {drawsSomething(app.legal) && <p className="desk-about-legal desk-text-small desk-text-muted">{app.legal}</p>}
    </Pane>
  )
}

/**
 * The name as one wide picture, in place of the icon and the name as text. Both schemes' pictures are in the page
 * and the stylesheet shows the one for the scheme in use, as it picks the scheme's colours, so it follows a change
 * of scheme, or a host's theme, at once. Decorative: the heading under it names the app.
 */
function AboutWordmarkImage({ image }: { readonly image: WordmarkImage }) {
  return (
    <div className="desk-about-wordmark-image" aria-hidden="true" style={{ width: image.width ?? ABOUT_WORDMARK_WIDTH }}>
      <img className="desk-about-wordmark-light" src={image.light} alt="" />
      <img className="desk-about-wordmark-dark" src={image.dark} alt="" />
    </div>
  )
}

/** Items by their group, in the order each group first appears; those with none (or '') first, as group ''. */
function byGroup<T>(items: readonly T[], groupOf: (item: T) => string | undefined): { group: string; items: T[] }[] {
  const groups: { group: string; items: T[] }[] = []
  for (const item of items) {
    const group = groupOf(item) ?? ''
    let found = groups.find(g => g.group === group)
    if (!found) {
      found = { group, items: [] }
      if (group) groups.push(found)
      else groups.unshift(found)
    }
    found.items.push(item)
  }
  return groups
}

function AboutFacts({ section }: { readonly section: AboutSection }) {
  const list = section.pending ? (
    <Loading label="Checking" size="small" />
  ) : (
    <dl className="desk-about-facts">
      {section.facts.map(({ name, value, note, link }, n) => (
        <div key={n}>
          <dt>{name}</dt>
          <dd>
            {value}
            {(drawsSomething(note) || link) && (
              <span className="desk-about-fact-note desk-text-small desk-text-muted">
                {note}
                {drawsSomething(note) && link && ' '}
                {link && <a href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a>}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
  return section.title ? <Section title={section.title}>{list}</Section> : <section aria-label="Facts">{list}</section>
}

/** The sidebar's groups, in the order each first appears; sections with no group come first, unheaded. */
export function settingsGroups(sections: readonly SettingsSection[]): SidebarSection[] {
  return byGroup(sections, section => section.group).map(({ group, items }) => ({
    id: group || 'settings',
    ...(group ? { label: group } : {}),
    items: items.map(s => ({ id: s.id, label: s.title, ...(s.icon != null ? { icon: s.icon } : {}), ...(drawsSomething(s.badge) ? { badge: s.badge } : {}) })),
  }))
}

/**
 * The app's settings sections, Appearance first when it has one, laid out as it declared: on one page, or a sidebar beside the chosen one.
 * Desk's Settings window is this; an app whose Settings window is its own can draw it there. The window's
 * route is the section: a link to `settings` with a route opens on it, and choosing one in the sidebar moves
 * the route, so the address says where Settings is.
 */
export function SettingsContent() {
  const app = useDeskApp()
  const sections = app?.settings?.sections ?? []
  const [route, setRoute] = useWindowRoute()
  const page = useRef<HTMLDivElement>(null)
  const sidebar = app?.settings?.layout === 'sidebar'
  // On a narrow screen the list and the section take turns: with no route the list, then the section with Back.
  const narrow = useMediaQuery(NARROW)
  const listing = narrow && !route
  const returnTo = useRef('')
  const list = useRef<HTMLDivElement>(null)
  const entered = useRef(false)
  const section = useRef<HTMLDivElement>(null)

  // Back puts focus on the row it came from, so a keyboard or a screen reader carries on from there; a row
  // chosen puts it on the section it opens, named for it, rather than dropping it to the page with the list.
  useEffect(() => {
    if (listing && returnTo.current) list.current?.querySelector<HTMLElement>(`[data-item="${CSS.escape(returnTo.current)}"]`)?.focus()
    const active = document.activeElement
    if (!listing && entered.current && (!active || active === document.body)) section.current?.focus()
    entered.current = false
  }, [listing])

  // On one page, a link to a section scrolls it into view.
  useEffect(() => {
    if (sidebar || !route) return
    page.current?.querySelector(`[data-settings-section="${CSS.escape(route)}"]`)?.scrollIntoView?.({ block: 'start' })
  }, [route, sidebar])

  if (!sections.length) return null
  if (!sidebar) {
    return (
      <Pane padded label="Settings" className="desk-settings">
        <div ref={page} className="desk-settings-page desk-content">
          {sections.map(section => (
            <div key={section.id} data-settings-section={section.id}>
              <SettingsSectionView section={section} />
            </div>
          ))}
        </div>
      </Pane>
    )
  }
  // With no route, or one to a section that has gone, the first section as listed, not as declared.
  const groups = settingsGroups(sections)
  const chosen = sections.find(s => s.id === route) ?? sections.find(s => s.id === groups[0]?.items[0]?.id) ?? sections[0]!
  if (listing) {
    return (
      <div ref={list} className="desk-settings-list">
        {/* The row come back from is the current one, and the list's tab stop, as it has focus. */}
        <Sidebar label="Settings" sections={groups} value={sections.find(s => s.id === returnTo.current)?.id ?? chosen.id} onChange={id => ((entered.current = true), setRoute(id))} focusOnly />
      </div>
    )
  }
  const back = () => {
    returnTo.current = chosen.id
    setRoute('')
  }
  if (narrow) return <NarrowSection section={chosen} onBack={back} bodyRef={section} />
  const pane = (
    <Pane padded label={chosen.title} className="desk-settings">
      <SettingsSectionView section={chosen} windowNote className="desk-content" />
    </Pane>
  )
  return (
    <Split side={<Sidebar label="Settings" sections={groups} value={chosen.id} onChange={setRoute} />} size={220} min={180} label="Resize the list of settings">
      {pane}
    </Split>
  )
}

/**
 * One section on a narrow screen, as a phone shows a page one step in: "‹ Settings" leads the title row and
 * the title is the section's. Outside a window, with no title row, the way back is a button of its own.
 */
function NarrowSection({ section, onBack, bodyRef }: { readonly section: SettingsSection; readonly onBack: () => void; readonly bodyRef: Ref<HTMLDivElement> }): ReactNode {
  const inTitleBar = useWindowBack({ label: 'Settings', title: section.title, onBack })
  return (
    <Pane padded label={section.title} className="desk-settings" bodyRef={bodyRef}>
      {!inTitleBar && <Button className="desk-settings-back" onClick={onBack} aria-label="Back to Settings">‹ Settings</Button>}
      {/* The title row names the section, so the page does not again; it has no room for the note, which stays here. */}
      <SettingsSectionView section={section} heading={!inTitleBar} />
    </Pane>
  )
}

/** Narrow enough that a list beside a section leaves neither room: an upright phone. */
const NARROW = '(max-width: 600px)'

/**
 * One section: its heading, its note and its controls. With `windowNote`, the note is the window's, in the
 * title bar, while this section is the one shown; outside a window it stays under the heading.
 */
function SettingsSectionView({ section, windowNote, heading = true, className }: { readonly section: SettingsSection; readonly windowNote?: boolean; readonly heading?: boolean; readonly className?: string }): ReactNode {
  // An empty note is none, as `false` is: the title bar carries no empty line.
  const note = section.note === '' ? false : section.note
  const inTitleBar = useWindowNote(windowNote ? note : undefined) && windowNote
  const body = (
    <>
      {drawsSomething(note) && !inTitleBar && <p className="desk-settings-note">{note}</p>}
      {section.content}
    </>
  )
  // Without a heading of its own, where the title row already names it: still a section, named for it.
  return heading ? (
    <Section title={section.title} {...(className ? { className } : {})}>{body}</Section>
  ) : (
    <section aria-label={section.title} className={['desk-section', className].filter(Boolean).join(' ')}>{body}</section>
  )
}
