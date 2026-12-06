/*
 * The text size a person chooses in Settings' Appearance: one number, `--desk-text-scale` on the root, that
 * every one of Desk's text sizes is multiplied by (tokens.css), and the rows and controls that hold text
 * with them. Kept with no React, like the scheme, for the page's head script and for a host.
 */
import { getPreference, setPreference } from './preferences.js'
import { TEXT_SCALE_KEY, TEXT_SCALE_TOKEN, TEXT_SCALES } from './scheme.js'
import { themeChanged, watchThemeChanges } from './themeChange.js'
import { isApplePlatform } from './shortcuts.js'

export { TEXT_SCALE_KEY, TEXT_SCALE_TOKEN, TEXT_SCALES }

/** The smallest and largest scale a host may send: a little past the steps, for a host with steps of its own. */
const LIMITS = { min: 0.75, max: 2 }

/** A scale Desk will wear, or null: a finite number within the limits. */
export function textScaleOf(value: unknown): number | null {
  const scale = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof scale === 'number' && Number.isFinite(scale) && scale >= LIMITS.min && scale <= LIMITS.max ? scale : null
}

/** The text size chosen in Appearance: one of `TEXT_SCALES`, 1 while none is chosen. */
export function textScale(): number {
  const kept = Number(getPreference(TEXT_SCALE_KEY))
  return TEXT_SCALES.find(scale => scale === kept) ?? 1
}

/** Chooses a text size, one of `TEXT_SCALES`, and remembers it; 1 forgets the choice. */
export function setTextScale(scale: number): void {
  const step = TEXT_SCALES.find(s => s === scale)
  if (step === undefined) throw new RangeError(`a text size is one of ${TEXT_SCALES.join(', ')}`)
  setPreference(TEXT_SCALE_KEY, step === 1 ? null : String(step))
}

/** The next size up (1) or down (-1) from [scale], staying at the ends; ⌘= and ⌘-. */
export function steppedTextScale(scale: number, by: 1 | -1): number {
  const at = TEXT_SCALES.findIndex(s => s >= scale)
  const index = at === -1 ? TEXT_SCALES.length - 1 : TEXT_SCALES[at] === scale ? at + by : by > 0 ? at : at - 1
  return TEXT_SCALES[Math.min(TEXT_SCALES.length - 1, Math.max(0, index))]!
}

/**
 * Puts a text size on the page; 1 removes it, so the stylesheet's own stands. Watched from here, as a theme
 * is: a desk shows the chosen size as it mounts, before it starts the watcher, and a title bar folded at the
 * size before must still hear of it.
 */
export function showTextScale(scale: number, root: HTMLElement = document.documentElement): void {
  watchThemeChanges(root.ownerDocument)
  sayingNewScale(root, () => {
    if (scale === 1) root.style.removeProperty(TEXT_SCALE_TOKEN)
    else root.style.setProperty(TEXT_SCALE_TOKEN, String(scale))
  })
}

/**
 * Makes a change to the root, and fires `desk-themechange` if it changed the text size: the root's attributes
 * don't show one, so the watcher can't. Shared by the person's choice here and a host's size worn with its theme.
 */
export function sayingNewScale(root: HTMLElement, change: () => void): void {
  const was = root.style.getPropertyValue(TEXT_SCALE_TOKEN)
  change()
  if (root.style.getPropertyValue(TEXT_SCALE_TOKEN) !== was) themeChanged(root.ownerDocument)
}

/** The key that steps the text size, from a keydown with ⌘ (Mac) or Ctrl: 1, -1, 0 to reset, or null. */
export function textSizeKey(event: Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'shiftKey'>): 1 | -1 | 0 | null {
  if (event.altKey) return null
  // `=` and `+` share a key on most layouts, as `-` and `_` do; the numpad's too.
  if (event.key === '=' || event.key === '+' || event.code === 'NumpadAdd') return 1
  if ((event.key === '-' || event.key === '_' || event.code === 'NumpadSubtract') && !event.shiftKey) return -1
  // The 0 key by place too: on AZERTY it types `à` unshifted.
  if ((event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0') && !event.shiftKey) return 0
  return null
}

/**
 * ⌘= ⌘- ⌘0 (Ctrl elsewhere) step the text size and reset it, as a browser's zoom does, in place of that zoom;
 * on the window, after an app's own shortcuts there, so a menu's ⌘= stays the app's. Returns the stop.
 *
 * A mounted DeskProvider runs this itself. An app with a screen before its desk — a splash, a sign-in — runs it
 * there too, or the keys reach the browser's zoom, which the browser keeps for the site, and the desk then draws
 * at that zoom times its own size. Stop it as the desk mounts: left running, it was added before the app's
 * own shortcuts and comes first, so it would take a menu's ⌘= from the app. Not in a hosted app: its size is its
 * host's, and this would put the one kept here over it.
 */
export function watchTextSizeKeys(): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !(isApplePlatform() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return
    const step = textSizeKey(event)
    if (step === null) return
    event.preventDefault()
    const scale = step === 0 ? 1 : steppedTextScale(textScale(), step)
    setTextScale(scale)
    // Shown here too, for a screen before the desk, which has nothing else to show it.
    showTextScale(scale)
  }
  addEventListener('keydown', onKey)
  return () => removeEventListener('keydown', onKey)
}
