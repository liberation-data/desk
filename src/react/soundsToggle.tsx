import { useSyncExternalStore, type ReactNode } from 'react'
import type { Fx } from '../fx/fx.js'
import { Toggle } from './controls.js'

/** What `SoundsToggle` mutes and how it is named: Appearance's `sounds` row draws one from its `fx`. */
export interface SoundsToggleProps {
  /** The app's sounds, from `createFx`: the switch is its mute, kept with the person's other choices. */
  readonly fx: Fx<string>
  /** `Sounds` unless the app names it otherwise. */
  readonly label?: ReactNode
  /** Say which events this app sounds for: the person deciding needs to know what they are silencing. */
  readonly description?: ReactNode
}

/**
 * The one switch for an app's sounds. A Toggle, because muting takes effect at once; it follows a
 * change made in another tab, since the mute is this browser's rather than this page's.
 */
export function SoundsToggle({ fx, label = 'Sounds', description }: SoundsToggleProps) {
  const on = useSyncExternalStore(fx.subscribe, () => !fx.muted(), () => true)
  return <Toggle checked={on} onChange={(next) => fx.setMuted(!next)} label={label} description={description} />
}
