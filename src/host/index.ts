/*
 * The host's side of hosted mode: what a native or web shell uses to run several Desk apps under one
 * menu bar and dock. Apps never load it; they use `connectHost`, through `DeskProvider`, from core.
 */
export { checkChrome } from './checkChrome.js'
export type { ChromeCheck } from './checkChrome.js'
export { checkTheme, isPlainValue } from './checkTheme.js'
export type { ThemeCheck } from './checkTheme.js'
export { createBroadcastRouter, createMemoryHost } from './router.js'
export type { BroadcastRouter, BroadcastRouterOptions, HostedApp, MemoryHost, Rate, RateLimits, Refusal, SubscribeGrant } from './router.js'
