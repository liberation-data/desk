export {
  createDesk,
  cascadeFrame,
  cascadeSlot,
  focusedId,
  instancesOf,
  isMinimized,
  isOpen,
  nextCascadeFrame,
  onDesk,
  normalise,
  routeOf,
  windowType,
  EMPTY,
} from './desk.js'
export { checkSplash, MAX_SPLASH_TITLE, SPLASH_CSS, splashMarkup } from './splash.js'
export type { SplashMarker, SplashSpec } from './splash.js'
export type { Desk, FitResult } from './desk.js'
export {
  addCommandHandler,
  addDeskCommands,
  announcePerform,
  canPerform,
  chainStart,
  DeskCommands,
  deskWindow,
  perform,
  STAGE_ATTRIBUTE,
  WILL_PERFORM,
  WINDOW_ATTRIBUTE,
  windowElement,
} from './commands.js'
export type { ChainOptions, CommandHandler, CommandId, CommandOptions } from './commands.js'
export { createService, holdAll } from './services.js'
export { isHostWindow } from './hostWindow.js'
export type { HostWindow, HostWindowState } from './hostWindow.js'
export { watchSwipes } from './swipe.js'
export type { SwipeOptions } from './swipe.js'
export { PULL_HELD, PULL_MOST, PULL_PX, pullDrawn, watchPulls } from './pull.js'
export type { PullHandlers, PullOptions } from './pull.js'
export type { Holdable, Service, ServiceOptions, ServiceRun } from './services.js'
export { attended, attentionOn, becomesNews, watchAttention } from './attention.js'
export type { Attention } from './attention.js'
export { createBus, InputCommands, topicMatches } from './events.js'
export type { Bus, DeskEvent, EventHandler, InputDescription, SubscribeOptions } from './events.js'
export { bindShortcuts, declareInstalledApp, formatShortcut, isApplePlatform, isInstalledApp, isWindowsPlatform, matchesShortcut, parseShortcut } from './shortcuts.js'
export type { KeyBinding, Keymap, Shortcut, ShortcutOptions } from './shortcuts.js'
export { deviceLook, lookFor, resolveLook } from './look.js'
export { COLOR_SCHEME_KEY, COLOR_SCHEME_SCRIPT, colorSchemeScript, LOOK_KEY } from './scheme.js'
export { setTextScale, showTextScale, steppedTextScale, TEXT_SCALE_KEY, TEXT_SCALE_TOKEN, TEXT_SCALES, textScale, textScaleOf, textSizeKey, watchTextSizeKeys } from './textSize.js'
export { getPreference, localPreferences, setPreference, setPreferenceStore, subscribePreferences } from './preferences.js'
export type { PreferenceStore } from './preferences.js'
export type { ColorScheme } from './scheme.js'
export { applyTheme, applyThemeBasics, appliedTheme } from './theme.js'
export { drawnTheme, THEME_CHANGE, watchThemeChanges } from './themeChange.js'
export type { ThemeChange } from './themeChange.js'
export type { AppTheme, DeskTheme, ThemeFont } from './theme.js'
// Reading and setting a page is its own entry, `@liberation-data/desk/assist` (src/assist), loaded only when a host's assistant asks.
export { ASSIST_HIGHLIGHT, ASSIST_HIGHLIGHT_MS, ASSIST_REFUSALS, ASSIST_SETTLE_MS, isAssistValue, MAX_ASSIST_FIELDS, MAX_ASSIST_NAME, MAX_ASSIST_OPTIONS, MAX_ASSIST_VALUE, registerAssistField } from './assist.js'
export type { AssistField, AssistFieldSpec, AssistFormat, AssistKind, AssistList, AssistOption, AssistRefusal, AssistValue } from './assist.js'
// Queries: what an app answers its host's assistant from its own data, read-only (desk#371). The runner is in the `assist` entry.
export { ASSIST_QUERIES_IN_FLIGHT, ASSIST_QUERY_MS, ASSIST_RESULT_DEFAULT, MAX_ASSIST_PARAMS, MAX_ASSIST_QUERIES, MAX_ASSIST_RESULT, registerAssistQuery } from './assist.js'
export type { AssistArgs, AssistParam, AssistParamKind, AssistParamSpec, AssistQueryInfo, AssistQuerySpec } from './assist.js'
// The assistant's sign: while the host's assistant drives this app, the window it works in says so (desk#372).
export { assistSign, assistSignText, drawAssistSignIn, stopAssistSign, watchAssistSign } from './assistSign.js'
export type { AssistSign } from './assistSign.js'
export { hostLogs, MAX_LOG_BATCH, MAX_LOG_PAGE, MAX_LOG_SOURCE, MAX_LOG_SOURCE_ID, MAX_LOG_SOURCES, MAX_LOG_TEXT } from './hostLogs.js'
export type { DeskHostLogs, DeskLogBatch, DeskLogLine, DeskLogPage, DeskLogSource } from './hostLogs.js'
export { ABOUT_WORDMARK_WIDTH, ASSET_PREFIX, ASSET_WAIT_MS, assetName, connectHost, DESK_ICONS, DESK_PROTOCOL, findDeskHost, framedHost, HOST_ORIGINS_META, hostAsset, isAppGesture, isAppToHost, isAssetName, isAssistFieldId, isAssistParamName, isAssistQueryName, isDeskHostBridge, isHostAsset, isHostToApp, isHostWelcome, MAX_ABOUT_WORDMARK_WIDTH, MAX_TOPIC, MAX_WELCOME_BODY, MAX_WELCOME_LABEL, MAX_WELCOME_TITLE, serveAssets, THEME_TOPIC } from './hosted.js'
export type {
  AppGesture,
  AppPinch,
  AppSwipe,
  AppToHost,
  Broadcast,
  BroadcastSender,
  CommandTarget,
  DeskChrome,
  DeskHostBridge,
  DeskIcon,
  FramedWindow,
  HostAbout,
  HostAboutFact,
  HostAboutSection,
  HostAsset,
  HostClient,
  HostDockEntry,
  HostDockItem,
  HostDockStack,
  HostMenu,
  HostMenuItem,
  HostSettingsSection,
  HostToApp,
  HostWelcome,
  Publisher,
  WordmarkImage,
} from './hosted.js'
export type { Look, LookChoice } from './look.js'
export { shownMenus } from './menus.js'
export type { ShownMenu, ShownMenus, ShownMenusOptions, ShownMenusWorkspace } from './menus.js'
export { parse, serialize, syncWithLocation } from './location.js'
export { isTitleCase, titleCase } from './titles.js'
export { fitFrame, localLayoutStore, openFrame, preferredSize, stepFrom, WINDOW_SIZES } from './layouts.js'
export { deskStorageKey } from './storageKey.js'
export type { LayoutStore, Placement, SavedLayout } from './layouts.js'
export type { LocationEnv, LocationOptions } from './location.js'
export type {
  CascadeOptions,
  DeskOptions,
  DeskState,
  DeskWindow,
  Frame,
  OpenOptions,
  RestoreOptions,
  Size,
  Stage,
  WindowId,
  WindowLimits,
  WindowMode,
} from './types.js'
