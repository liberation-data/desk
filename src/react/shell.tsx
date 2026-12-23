import { useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createDesk } from '../core/desk.js'
import type { Desk } from '../core/desk.js'
import type { Bus } from '../core/events.js'
import type { DeskHostBridge } from '../core/hosted.js'
import type { LookChoice } from '../core/look.js'
import type { Holdable } from '../core/services.js'
import { setPreferenceStore } from '../core/preferences.js'
import type { PreferenceStore } from '../core/preferences.js'
import type { DeskApp } from './app.js'
import type { DeskTheme } from '../core/theme.js'
import type { DeskOptions } from '../core/types.js'
import { DeskProvider } from './context.js'
import { BusProvider } from './events.js'
import { ToastProvider } from './overlays.js'

export interface DeskShellProps {
  /** An existing desk. One is made from `options` when this is left out. */
  readonly desk?: Desk
  readonly options?: DeskOptions
  /** Share a bus across desks, or supply your own. A desk already carries one. */
  readonly bus?: Bus
  /** Leave toasts out when the app does not use them. Default true. */
  readonly toasts?: boolean
  /** The platform chrome: `auto` (the default) matches the device. See `DeskProviderProps.look`. */
  readonly look?: LookChoice
  /** What the desk keeps going while it is on screen. See `DeskProviderProps.services`. */
  readonly services?: readonly Holdable[]
  /** What the app says about itself, for its About and its Settings. See `DeskProviderProps.app`. */
  readonly app?: DeskApp
  /** Hosted mode: see `DeskProviderProps.host`. Found on `globalThis.deskHost` when left out. */
  readonly host?: DeskHostBridge | null
  /** How a hosted app wears the theme it is sent. See `DeskProviderProps.onTheme`. */
  readonly onTheme?: (theme: DeskTheme) => void
  /** Hosted, whether the primary publishes the theme it wears. See `DeskProviderProps.publishTheme`. */
  readonly publishTheme?: boolean
  /** Whether ⌘= ⌘- ⌘0 step the person's text size. See `DeskProviderProps.textSizeKeys`. */
  readonly textSizeKeys?: boolean
  /**
   * Where every choice Desk remembers is kept: scheme, look, sounds. This browser's localStorage when left
   * out. Desk copies the store's values to localStorage too, for the head script's first paint.
   */
  readonly preferences?: PreferenceStore
  readonly children: ReactNode
}

/* The stores mounted shells were given, the latest last: it is the one in use, until its shell goes. */
const givenStores: PreferenceStore[] = []

/** Everything an app needs around it, in one component: the desk, its bus, and toasts. */
export function DeskShell({ desk, options, bus, toasts = true, look = 'auto', services = [], app, host, onTheme, publishTheme, textSizeKeys, preferences, children }: DeskShellProps) {
  const [made] = useState(() => desk ?? createDesk(options))
  useLayoutEffect(() => {
    if (!preferences) return
    givenStores.push(preferences)
    setPreferenceStore(preferences)
    return () => {
      const inUse = givenStores.at(-1)
      givenStores.splice(givenStores.lastIndexOf(preferences), 1)
      if (givenStores.at(-1) !== inUse) setPreferenceStore(givenStores.at(-1))
    }
  }, [preferences])
  const inner = toasts ? <ToastProvider>{children}</ToastProvider> : children
  const given = { ...(app ? { app } : {}), ...(host === undefined ? {} : { host }), ...(onTheme === undefined ? {} : { onTheme }), ...(publishTheme === undefined ? {} : { publishTheme }), ...(textSizeKeys === undefined ? {} : { textSizeKeys }) }
  return <DeskProvider desk={made} look={look} services={services} {...given}>{bus ? <BusProvider bus={bus}>{inner}</BusProvider> : inner}</DeskProvider>
}
