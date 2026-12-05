/*
 * The shell of a host that runs several Desk apps side by side: one dock and one switcher drawn for
 * all of them, and the curve the host moves their views on. Only the host's own page loads it; no
 * app does, and nothing in core or react imports it.
 */
export { dockFromHost, HostShell } from './HostShell.js'
export type { HostShellProps, ShellInsets, ShellWorkspace, SwitchHow } from './HostShell.js'
export { neighbour, platformOf, switchKeyAction, switchKeys } from './keys.js'
export type { KeyInput, ShellPlatform, SwitchKey, SwitchKeys } from './keys.js'
export { animate, FADE_MS, linear, pageClock, SLIDE_MS, slideOffsets, slidePlan, spring, timerClock } from './motion.js'
export type { Animation, AnimateOptions, FrameClock, SlideOffsets, SlidePlan } from './motion.js'
