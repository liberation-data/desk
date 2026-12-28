/*
 * The host's side of hosted mode: what a native or web shell uses to run several Desk apps under one
 * menu bar and dock. Apps never load it; they use `connectHost`, through `DeskProvider`, from core.
 */
export { ASSIST_CHANGED_RATE, ASSIST_DEFAULT_NAME, ASSIST_QUERY_WAIT_MS, ASSIST_QUIET_MS, ASSIST_SHARING_OFF, ASSIST_WAIT_MS, checkAssistList, checkAssistQueries } from './assist.js'
export type { AssistAppData, AssistDriving, AssistFieldsAnswer, AssistQueriesAnswer, AssistQueriesCheck, AssistQueryOutcome, AssistSharing, HostAssistField, AssistListCheck, AssistOutcome, AssistUnanswered, HostAssist } from './assist.js'
export { checkChrome } from './checkChrome.js'
export type { ChromeCheck } from './checkChrome.js'
export { checkTheme, isPlainValue } from './checkTheme.js'
export type { ThemeCheck } from './checkTheme.js'
export { ASSET_RATE, ASSET_TYPES, createBroadcastRouter, createMemoryHost, THEME_REPLAYS } from './router.js'
export type { BroadcastRouter, BroadcastRouterOptions, HostAssets, HostedApp, MemoryHost, Rate, RateLimits, Refusal, SubscribeGrant } from './router.js'
export { hostSplashPage } from './splashPage.js'
// The workspaces host's core, which the desktop and browser hosts share, and the browser's adapter for it (iframes).
export { WorkspaceSwitcher } from './workspaces.js'
export type { HostCapabilities, SwitchGestures, SwitchOutcome, WorkspaceSwitcherOptions, WorkspaceViews } from './workspaces.js'
export { prewarm, PREWARM_TIMEOUT_MS, slide, SLIDE_TIMEOUT_MS } from './slide.js'
export type { SlideMotion, SlideOptions, SlideResult, SlideView } from './slide.js'
export { createFrameViews, FRAME_CAPABILITIES, FRAME_SANDBOX } from './frameViews.js'
export type { FrameViews, FrameViewsOptions, FrameWorkspace } from './frameViews.js'
// An Electron app's native menus: the Mac's menu bar from the page's published menus, and its keys off a Mac.
export { createNativeMenus, menuBarKey, NATIVE_ROLES, nativeMenuItems, nativeWindowTitle, nextZoomLevel, rebuildsMenuBar, shortcutAccelerator, showsSublabels, whileMenuClosed } from './nativeMenus.js'
export type { MenuWhileClosed, NativeChooserItem, NativeKeyAction, NativeKeyInput, NativeKeyWindow, NativeMenuBarInput, NativeMenuBarState, NativeMenuItem, NativeMenus, NativeMenusOptions, NativeRole, ZoomLimits } from './nativeMenus.js'
