import { useCallback, useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { openAppSettings, useDeskApp } from './app.js'
import type { AboutSection, AppLink, DeskApp, SettingsSection } from './app.js'
import { useOptionalDesk, useWindowRoute } from './context.js'
import { Button } from './controls.js'
import { useCopy } from './copy.js'
import { Pane, Section } from './pane.js'
import { Loading } from './progress.js'
import { Sidebar } from './sidebar.js'
import type { SidebarSection } from './sidebar.js'
import { Split } from './split.js'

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
      <div className="desk-about-body">
        <div className="desk-about-brand">
          {app.icon != null && <div className="desk-about-icon" aria-hidden="true">{app.icon}</div>}
          {app.wordmark != null && <div className="desk-about-wordmark" aria-hidden="true">{app.wordmark}</div>}
          <h2 className={app.wordmark != null ? 'desk-about-name desk-about-name-hidden' : 'desk-about-name'}>{app.name}</h2>
          {app.version && <p className="desk-about-version desk-text-muted">Version {app.version}</p>}
          {app.description != null && <p className="desk-about-description">{app.description}</p>}
        </div>
        {linkGroups(app.links ?? []).map(({ group, links }) => (
          <nav key={group ?? ''} className="desk-about-links" aria-label={group ?? 'Links'}>
            {group && <h3 className="desk-about-links-heading desk-text-small desk-text-muted">{group}</h3>}
            {links.map(link => (
              <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a>
            ))}
          </nav>
        ))}
        {app.note != null && <p className="desk-about-note desk-text-small desk-text-muted">{app.note}</p>}
        {hasFacts && !sections && <Loading label="Reading what is running" />}
        {sections?.length ? (
          // One grid for every section, so the names make one column down the panel, as wide as the longest.
          <div className="desk-about-sections">
            {sections.map((section, n) => (
              <AboutFacts key={section.title ?? `facts-${n}`} section={section} />
            ))}
          </div>
        ) : null}
      </div>
      {app.legal != null && <p className="desk-about-legal desk-text-small desk-text-muted">{app.legal}</p>}
    </Pane>
  )
}

/** Links by their group, in the order each group first appears; those with none first, unheaded. */
export function linkGroups(links: readonly AppLink[]): { group?: string; links: AppLink[] }[] {
  const groups: { group?: string; links: AppLink[] }[] = []
  for (const link of links) {
    let found = groups.find(g => g.group === link.group)
    if (!found) {
      found = { ...(link.group === undefined ? {} : { group: link.group }), links: [] }
      if (link.group === undefined) groups.unshift(found)
      else groups.push(found)
    }
    found.links.push(link)
  }
  return groups
}

function AboutFacts({ section }: { readonly section: AboutSection }) {
  const list = section.pending ? (
    <Loading label="Checking…" />
  ) : (
    <dl className="desk-about-facts">
      {section.facts.map(({ name, value, note, link }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            {value}
            {(note != null || link) && (
              <span className="desk-about-fact-note desk-text-small desk-text-muted">
                {note}
                {note != null && link && ' '}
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
  const groups: { id: string; label?: string; items: SettingsSection[] }[] = []
  for (const section of sections) {
    const id = section.group ?? ''
    let group = groups.find(g => g.id === id)
    if (!group) {
      group = { id, ...(section.group ? { label: section.group } : {}), items: [] }
      if (id) groups.push(group)
      else groups.unshift(group)
    }
    group.items.push(section)
  }
  return groups.map(({ id, label, items }) => ({
    id: id || 'settings',
    ...(label ? { label } : {}),
    items: items.map(s => ({ id: s.id, label: s.title, ...(s.icon != null ? { icon: s.icon } : {}), ...(s.badge != null ? { badge: s.badge } : {}) })),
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

  // On one page, a link to a section scrolls it into view.
  useEffect(() => {
    if (sidebar || !route) return
    page.current?.querySelector(`[data-settings-section="${CSS.escape(route)}"]`)?.scrollIntoView?.({ block: 'start' })
  }, [route, sidebar])

  if (!sections.length) return null
  if (!sidebar) {
    return (
      <Pane padded label="Settings" className="desk-settings">
        <div ref={page} className="desk-settings-page">
          {sections.map(section => (
            <div key={section.id} data-settings-section={section.id}>
              <Section title={section.title}>{section.content}</Section>
            </div>
          ))}
        </div>
      </Pane>
    )
  }
  // With no route, or one to a section that has gone, the first section as listed, not as declared.
  const groups = settingsGroups(sections)
  const chosen = sections.find(s => s.id === route) ?? sections.find(s => s.id === groups[0]?.items[0]?.id) ?? sections[0]!
  return (
    <Split side={<Sidebar label="Settings" sections={groups} value={chosen.id} onChange={setRoute} />} size={220} min={180} label="Resize the list of settings">
      <Pane padded label={chosen.title} className="desk-settings">
        <SettingsSectionView section={chosen} />
      </Pane>
    </Split>
  )
}

function SettingsSectionView({ section }: { readonly section: SettingsSection }): ReactNode {
  return <Section title={section.title}>{section.content}</Section>
}
