/*
 * The shell of a host that runs several Desk apps side by side: one dock and one switcher or menu bar
 * drawn for all of them, and the curve the host moves their views on. Only the host's own page loads it; no
 * app does, and nothing in core or react imports it.
 */
export { dockFromHost, HostShell } from './HostShell.js'
// Also in the core entry, with no React, for a host's main process that builds a native menu bar.
export { shownMenus } from '../core/menus.js'
export type { ShownMenu, ShownMenus, ShownMenusOptions, ShownMenusWorkspace } from '../core/menus.js'
export { HostOverview } from './HostOverview.js'
export type { MenuBarClose } from '../react/MenuBar.js'
export type { HostOverviewProps, OverviewRequest } from './HostOverview.js'
export type {
  HostShellHandle,
  HostShellProps,
  ShellBackdrop,
  ShellInsets,
  ShellRect,
  ShellWorkspace,
  SwitchHow,
  WorkspacesButton,
  WorkspacesButtonPlace,
} from './HostShell.js'
export { formatSwitchKey, linuxDesktopOf, neighbour, platformOf, switchKeyAction, switchKeys, switchKeyShortcut, switchKeysHint, workspaceMenuAction, workspaceMenuItems } from './keys.js'
export { SWIPE_TRY_MS, swipeToSwitch, SwipeToSwitchSetting } from './swipeSetting.js'
export type { SwipeToSwitch, SwipeToSwitchSettingProps } from './swipeSetting.js'
export type { KeyInput, LinuxDesktop, ShellPlatform, SwitchKey, SwitchKeys } from './keys.js'
export { animate, FADE_MS, linear, pageClock, SLIDE_MS, slideOffsets, slidePlan, spring, timerClock } from './motion.js'
export type { Animation, AnimateOptions, FrameClock, SlideOffsets, SlidePlan } from './motion.js'
export {
  CAPTURE_WAIT_MS,
  cubicBezier,
  easeIn,
  easeInOut,
  easeOut,
  OVERVIEW_SCALE,
  overviewTiles,
  planZoom,
  poseAt,
  ZOOM_ACROSS_MS,
  ZOOM_FADE_MS,
  ZOOM_IN_MS,
  ZOOM_SLIDE_MS,
  ZOOM_OUT_MS,
} from './zoom.js'
export type { OverviewPose, TilePlace, TileTitle, ZoomPhase, ZoomPlan } from './zoom.js'
export { COMMIT_DISTANCE, COMMIT_SPEED, createSwipeController, swipeDecision, swipeProgress } from './swipe.js'
export type { SlideFrame, SwipeController, SwipeControllerOptions } from './swipe.js'
export { createGestureGate, createPinchFeed, OPEN_SCALE, OPEN_SPEED, pinchOpens, pinchSpeed, pinchZoom } from './pinch.js'
export type { GestureGateOptions, PinchFeed } from './pinch.js'
