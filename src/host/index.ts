/*
 * The host's side of hosted mode: what a native or web shell uses to run several Desk apps under one
 * menu bar and dock. Apps never load it; they use `connectHost`, through `DeskProvider`, from core.
 */
export { checkChrome } from './checkChrome.js'
export type { ChromeCheck } from './checkChrome.js'
export { checkTheme, isPlainValue } from './checkTheme.js'
export type { ThemeCheck } from './checkTheme.js'
export { ASSET_RATE, ASSET_TYPES, createBroadcastRouter, createMemoryHost, THEME_REPLAYS } from './router.js'
export type { BroadcastRouter, BroadcastRouterOptions, HostAssets, HostedApp, MemoryHost, Rate, RateLimits, Refusal, SubscribeGrant } from './router.js'
export { hostSplashPage } from './splashPage.js'
