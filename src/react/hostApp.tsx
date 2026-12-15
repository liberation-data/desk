import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import type { HostAbout, HostAboutSection, HostSettingsSection, WordmarkImage } from '../core/hosted.js'
import { hasSettings, useDeskApp } from './app.js'
import type { AboutSection, AppLink, DeskApp } from './app.js'
import { useOpenSettings } from './appPanels.js'
import { badgeText } from './hostDock.js'
import { useHost, usePublishAppliedTheme } from './hosted.js'

/*
 * SETTINGS AND ABOUT, WHEN A HOST HAS THEM.
 *
 * A host that runs several apps has one Settings and one About in its own frame, so a hosted app draws
 * no gear and no About item. It sends what it declared instead: its Settings sections by name (their
 * controls are React and stay in the app), and its name, wordmark picture, version, links and facts as plain data. When
 * the person picks a section in the host's Settings, the app opens its own Settings there.
 */

/** An app without facts has nothing to report. */
const NO_FACTS = (): readonly AboutSection[] | null => []

const linkOf = ({ label, url }: AppLink) => ({ label, url })

const wordmarkImageOf = ({ light, dark, width }: WordmarkImage): WordmarkImage => ({ light, dark, ...(width === undefined ? {} : { width }) })

/** A note as text, when it is text; a note drawn with React cannot cross, and is left out. */
const noteText = (note: ReactNode): string | undefined => (typeof note === 'string' || typeof note === 'number' ? String(note) : undefined)

/**
 * An app's About as data: its note and each fact's link, `copy: false` kept, and facts `[]` for nothing
 * to report as against null while they are read. A fact's own note is React, and stays behind.
 */
export function hostAbout(app: DeskApp, facts: readonly AboutSection[] | null): HostAbout {
  const sections = facts?.map(
    (section): HostAboutSection => ({
      ...(section.title === undefined ? {} : { title: section.title }),
      facts: section.facts.map(({ name, value, link, copy }) => ({
        name,
        value,
        ...(link === undefined ? {} : { link: linkOf(link) }),
        ...(copy === false ? { copy } : {}),
      })),
    }),
  )
  const note = noteText(app.note)
  return {
    name: app.name,
    ...(app.wordmarkImage === undefined ? {} : { wordmarkImage: wordmarkImageOf(app.wordmarkImage) }),
    ...(app.version === undefined ? {} : { version: app.version }),
    links: (app.links ?? []).map(linkOf),
    ...(note === undefined ? {} : { note }),
    facts: sections ?? null,
  }
}

/**
 * An app's Settings sections as data, in order; none for an app without settings to show, such as one that
 * declares only Appearance when the host themes every row of it (its Settings opens nothing). An app whose Settings
 * is a window of its own, with no sections declared, is listed as one entry with the id `''`.
 */
export function hostSettings(app: DeskApp | null): HostSettingsSection[] {
  if (!app || !hasSettings(app)) return []
  const sections = app.settings?.sections ?? []
  if (sections.length === 0) return [{ id: '', title: 'Settings' }]
  return sections.map(({ id, title, group, badge }) => {
    const text = badgeText(badge)
    return { id, title, ...(group === undefined ? {} : { group }), ...(text === undefined ? {} : { badge: text }) }
  })
}

/** Sends the host the app's Settings sections and About, and opens Settings where the host says. Draws nothing. */
export function HostedApp({ publishTheme = true }: { readonly publishTheme?: boolean }) {
  const host = useHost()
  usePublishAppliedTheme(publishTheme)
  const app = useDeskApp()
  const openSettings = useOpenSettings()
  // The facts are a hook, read here as the About panel reads them, so they can change.
  const facts = (app?.facts ?? NO_FACTS)()
  const settings = hostSettings(app)
  const about = app ? hostAbout(app, facts) : null
  const key = JSON.stringify([settings, about])
  const open = useRef(openSettings)
  open.current = openSettings

  useEffect(() => {
    host?.setChrome({ settings, about })
    // key stands for both, which are rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, key])

  useEffect(() => host?.onCommand('settings', id => open.current(id === '' ? undefined : id)), [host])

  return null
}
