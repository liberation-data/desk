import { memo, useCallback, useEffect, useId, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react'
import { addCommandHandler, addDeskCommands, DeskCommands, isCovered, keyWindowFree, setDeskStage, STAGE_ATTRIBUTE, subscribeSheets, WINDOW_ATTRIBUTE, windowElement } from '../core/commands.js'
import { focusedId, isMinimized, onDesk } from '../core/desk.js'
import type { Desk } from '../core/desk.js'
import type { DeskWindow, Frame, WindowId, WindowLimits } from '../core/types.js'
import { MIN } from '../core/layouts.js'
import { Widgets, widgetsKeptClear } from './widgets.js'
import type { Widget, WidgetCorner } from './widgets.js'
import { arrangement, areaAround } from './arrange.js'
import { InfoTip } from './infoTip.js'
import { OwnerContext, useDesk, useDeskState, useLook, WindowContext } from './context.js'
import type { WindowBack } from './context.js'
import { TOUCH, useMediaQuery } from './mediaQuery.js'
import type { DeskApp } from './app.js'
import { ABOUT_WINDOW, appWindowLimits, appWindowTitle, desksWindow, SETTINGS_WINDOW, useDeskApp } from './app.js'
import { AboutContent, SettingsContent } from './appPanels.js'
import { WindowBoundary } from './windowBoundary.js'
import { dragged } from './dragContext.js'
import { nextKeyed } from './keyedWindow.js'
import type { Keyed, KeyedEvent } from './keyedWindow.js'
import { watchSwipes } from '../core/swipe.js'
import { useHost } from './hosted.js'
import type { HostWindow } from '../core/hostWindow.js'
import { useHostFrameMark, useHostWindowState } from './hostWindowState.js'
import { hostRow, stageOrigin } from './hostRow.js'
import { TitleProgress } from './windowProgress.js'
import { AssistSignLabel, useAssistSign } from './assistSign.js'
import { BAR_CONTROL, TitleActions, useTitleFold } from './titleActions.js'
import { WindowControls } from './windowControls.js'
import { observeSize } from './place.js'
import type { WindowProgress } from './windowProgress.js'
import type { WindowFailed, WindowLoading } from './windowBoundary.js'

/** `desktop`: windows layered, filled or free, moved and resized. `fullscreen`: one window at a time, as on a phone. */
export type DeskLayout = 'desktop' | 'fullscreen'

/** What `Desktop` draws each window with, by its id, and how it lays the windows out. */
export interface DesktopProps {
  /**
   * What is inside each window. Memoised on this function, `loading` and `failed`: given the same ones, moving or
   * focusing a window never re-renders it. A new function (made inline in a component that re-renders) is called again.
   */
  readonly renderWindow: (id: WindowId) => ReactNode
  /** Each window's name, in its title bar; it is also what a screen reader hears the window called. */
  readonly title: (id: WindowId) => ReactNode
  /**
   * A quiet line on the trailing side of the title bar, saying what this window is looking at: the
   * request behind it, the file it is editing, how many rows it found. Text, not a control — it
   * gives way to the actions and disappears before the title does when the window is narrow.
   */
  readonly note?: (id: WindowId) => ReactNode
  /**
   * How big this window may be. Most windows want the whole desk when filled and whatever they are
   * dragged to when free, which is what `null` says. A window whose content has a natural size —
   * an About box, a small form — says so, and is never stretched past it, however it is filled,
   * arranged or dragged. `preferredWidth` and `preferredHeight` are what it likes to open at instead, free
   * and in unused space, and limit nothing. Leave this out when the desk was created with `limits`.
   */
  readonly limits?: (id: WindowId) => WindowLimits | null
  /**
   * The limits a window gets when `limits` gives it none: `WINDOW_SIZES.document`, so every window opens at a
   * comfortable size on a large desk rather than filling it. A window with limits of its own keeps them, About
   * and Settings keep Desk's, and on a desk too small for this size a window still opens filling. Left out, a
   * window that declares nothing fills the desk.
   */
  readonly defaultLimits?: WindowLimits
  /**
   * What this window is, behind an (i) on the far edge of its title bar, opposite the controls — the
   * same place in every window, so a person who wonders what they are looking at always knows where to ask. Explanation only: a
   * warning, or anything that changes what someone is about to do, belongs in the window itself.
   */
  readonly info?: (id: WindowId) => ReactNode
  /** Window-wide controls on the trailing side of the title bar. One or two; more belongs in a toolbar. */
  readonly actions?: (id: WindowId) => ReactNode
  /** Shown when no window is on the desk — none open, or every one of them minimized. */
  readonly empty?: ReactNode
  /** Shown inside a window while its code loads. Default: `Loading`, its ring and the word "Loading", as any wait shows. */
  readonly loading?: WindowLoading
  /** Shown inside a window that could not open, with a way to try again. */
  readonly failed?: WindowFailed
  /**
   * `auto` (the default) reads the device: a touch screen gets `fullscreen`, one
   * window at a time; anything with a pointer gets the layered `desktop`.
   */
  readonly layout?: DeskLayout | 'auto'
  /**
   * Glances stacked in a corner of the desk, clear of the dock: behind the windows, unless the person keeps
   * one in front from the Window menu (`widgetMenuItems`). Not shown in the fullscreen layout, or on a desk
   * too small to spare the room.
   */
  readonly widgets?: readonly Widget[]
  /** The corner they stand in: `top-right` unless said. Keep it clear in the app's default layout. */
  readonly widgetCorner?: WidgetCorner
  /** Added to the stage's own class, for an app that sizes or places the desk. */
  readonly className?: string
  /**
   * Windows drawn without a frame: no title bar, edges or corners, no border, radius or shadow, filling the stage
   * whatever their frame says. For an app's one main window in a host window that draws no frame, where the menu
   * bar is the frame (`<MenuBar frame>`) and a title bar inside it would be a frame inside a frame. Such a window
   * can't be moved, resized, zoomed, minimized or arranged, and is named for its title; it takes focus, answers commands and
   * comes forward when pressed as any other, and the app's other windows float over it.
   */
  readonly bare?: (id: WindowId) => boolean
  /**
   * The host window a `bare` window fills when the system draws its controls over the page: a Mac's, with a hidden
   * title bar. The stage's top then drags the host window, and a bare window has the controls' room in
   * `--desk-host-controls-width` and `--desk-host-bar-height`, for the app's first row to keep clear of; all of it
   * goes in full screen, where the system hides them. Where the menu bar is the frame, `<MenuBar frame>` instead.
   */
  readonly frame?: HostWindow
}

const NO_WIDGETS: readonly Widget[] = []

/*
 * Tab is on its way to its next stop. Only that brings a window forward on focus: focus that code moves — a
 * dialog giving it back to its opener, a field focusing itself — leaves the windows where the person put them.
 */
let tabbing = false
const onTab = (event: KeyboardEvent) => {
  if (event.key !== 'Tab') return
  tabbing = true
  setTimeout(() => (tabbing = false))
}

const { width: MIN_WIDTH, height: MIN_HEIGHT } = MIN
/** How close to the edge a dragged window has to get before it takes that half. */
const SNAP_MARGIN = 56

/** The part of the stage windows are arranged in: inside its padding, with its gap, from where frames are (hostRow.ts). */
function arrangementArea(stage: HTMLElement) {
  const style = getComputedStyle(stage)
  const left = parseFloat(style.paddingLeft) || 0
  const right = parseFloat(style.paddingRight) || 0
  const top = parseFloat(style.paddingTop) || 0
  const bottom = parseFloat(style.paddingBottom) || 0
  const gap = parseFloat(style.columnGap) || 0
  return { x: left, y: top - hostRow(stage), width: stage.clientWidth - left - right, height: stage.clientHeight - top - bottom, gap }
}

const systemLimits = (app: DeskApp | null, id: WindowId): WindowLimits | null => {
  const which = desksWindow(app, id)
  return which ? appWindowLimits(app, which) : null
}

const halfFrame = (stage: HTMLElement, side: 'start' | 'end'): Frame => {
  const area = arrangementArea(stage)
  const width = (area.width - area.gap) / 2
  return { x: side === 'start' ? area.x : area.x + width + area.gap, y: area.y, width, height: area.height }
}

/**
 * A press inside a frame a window hosts makes that window key, as a press anywhere else in it does (desk#343). The page
 * hears little of it: Chromium sends the frame element no focus, only a blur to the page, with the frame then its
 * active element, and a press from one frame into another sends the page nothing at all. So once the keys have left
 * the page, for a frame or another app, one watch for the whole desk reads the active element until they come back,
 * and the window holding a frame newly given them comes forward. A frame left active, as when the person switches apps
 * or moves a window forward from the keyboard, raises nothing again. The watch is one read ten times a second, for as
 * long as the page is without the keys. Focus that code moves into a frame (the frame's page focusing a field of its
 * own) looks the same to the page, so it raises too.
 */
function useFrameKeys(desk: ReturnType<typeof useDesk>, stage: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let watch: ReturnType<typeof setInterval> | undefined
    let first: ReturnType<typeof setTimeout> | undefined
    let seen: Element | null = null
    const check = () => {
      const active = document.activeElement
      // Not in a frame, as when the one with the keys is taken away: the next press into a frame tells the page nothing.
      // Told by its tag, as the focus handler below does: a test's DOM may lack the HTMLIFrameElement global (desk#367).
      if (active?.tagName !== 'IFRAME') return void (seen = null)
      if (active === seen) return
      seen = active
      // The nearest window on this desk's stage around the frame: in a desk inside another's window, each raises its
      // own, even where the two desks use the same window id.
      for (let at: Element | null | undefined = active.closest(`[${WINDOW_ATTRIBUTE}]`); at; at = at.parentElement?.closest(`[${WINDOW_ATTRIBUTE}]`)) {
        if (at.closest(`[${STAGE_ATTRIBUTE}]`) !== stage.current) continue
        const id = at.getAttribute(WINDOW_ATTRIBUTE)
        if (id && focusedId(desk.getState()) !== id) desk.focus(id)
        return
      }
    }
    const stop = () => {
      clearInterval(watch)
      clearTimeout(first)
    }
    const onBlur = () => {
      seen = null
      stop()
      watch = setInterval(check, 100)
      // Read once the blur is done: Firefox moves the active element after it.
      first = setTimeout(check)
    }
    addEventListener('blur', onBlur)
    addEventListener('focus', stop)
    return () => {
      stop()
      removeEventListener('blur', onBlur)
      removeEventListener('focus', stop)
    }
  }, [desk, stage])
}

/**
 * The desk's windows, drawn: each in a titled, labelled region with its controls, layered by the desk's stack,
 * moved and resized by pointer, with keyboard focus following the key window. Inside a `DeskProvider`.
 */
export function Desktop({ renderWindow, title, note, info, actions, limits, defaultLimits, empty, loading, failed, layout = 'auto', widgets = NO_WIDGETS, widgetCorner = 'top-right', className, bare, frame }: DesktopProps) {
  const desk = useDesk()
  const state = useDeskState()
  const stage = useRef<HTMLDivElement>(null)
  // Marked by the time any window's content runs its layout effects, as a Sheet open from the first render does; then
  // by its element, which two React roots in one page, each with its own useId, can't mistake for another's.
  const stageKey = useId()
  useInsertionEffect(() => setDeskStage(desk, stageKey), [desk, stageKey])
  useLayoutEffect(() => (stage.current ? setDeskStage(desk, stageKey, stage.current) : undefined), [desk, stageKey])
  const hostWindow = useHostWindowState(frame)
  const hostControls = hostWindow !== null && !hostWindow.fullScreen
  useHostFrameMark(hostControls)
  useFrameKeys(desk, stage)
  const touch = useMediaQuery(TOUCH)
  const mode: DeskLayout = layout === 'auto' ? (touch ? 'fullscreen' : 'desktop') : layout
  // Read when asked, so the effects below that ask need not start again for a new function each render.
  const bareNow = useRef(bare)
  bareNow.current = bare
  const isBare = useCallback((id: WindowId) => bareNow.current?.(id) ?? false, [])
  // About and Settings, when the app has declared itself: Desk draws them, unless the app's Settings is its own.
  const app = useDeskApp()
  const ownsAbout = app !== null
  const ownsSettings = desksWindow(app, SETTINGS_WINDOW) !== null
  const render = useCallback(
    (id: WindowId): ReactNode =>
      ownsAbout && id === ABOUT_WINDOW ? <AboutContent /> : ownsSettings && id === SETTINGS_WINDOW ? <SettingsContent /> : renderWindow(id),
    [renderWindow, ownsAbout, ownsSettings],
  )

  // Hosted: an Alt + two-finger swipe on the background moves between the host's apps (if the person turned that
  // on, which the host asks), and a pinch opens its overview, so both go to the host.
  const host = useHost()
  useEffect(() => (host && stage.current ? watchSwipes(stage.current, gesture => host.gesture(gesture)) : undefined), [host])

  // Not for Desk's own windows, which have limits of their own.
  const defaultsFor = useMemo(
    () => (defaultLimits ? (id: WindowId) => (desksWindow(app, id) ? null : defaultLimits) : undefined),
    [app, defaultLimits],
  )

  // Before the stage: a window already open is placed as soon as the desk has both. The window's own limits and
  // the defaults go in one step, so neither places a window before the other is known.
  useLayoutEffect(() => desk.setLimits(limits, { defaults: defaultsFor }), [desk, limits, defaultsFor])

  useLayoutEffect(() => {
    desk.setStage(() => {
      const element = stage.current
      if (!element) return { width: 1024, height: 768, guess: true }
      return { width: element.clientWidth, height: element.clientHeight - hostRow(element), area: arrangementArea(element) }
    })
  }, [desk])

  /*
   * The desk changing size is not a layout decision, but it can undo one: unplug an external
   * display and the windows you spread across it are past the edge of the laptop screen, where
   * nothing can drag them back. They are brought in; plug the display back in and they go out
   * again exactly as they were.
   *
   * Filled windows need none of this — they are whatever size the desk is — so a desk of only
   * filled windows never commits anything here.
   */
  useEffect(() => {
    const element = stage.current
    if (!element || mode !== 'desktop') return undefined
    let frame = 0
    // Once per paint: dragging the browser window's edge fires this continuously.
    const refit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const fit = desk.fitToStage()
        /*
         * One window that no longer fits is brought in and made smaller, and that is enough. Two or
         * more means the layout itself is gone: each was clamped on its own, so windows that sat
         * side by side now sit on top of each other, and the desk is left looking like one window.
         * At that point it is laid out the way Arrange would — which is a layout for THIS screen,
         * while the frames from the big one are remembered and come back with it.
         */
        // A bare window was never placed, so it being squeezed says nothing about the layout.
        if (fit.squeezed.filter(id => !isBare(id)).length > 1) arrangeNow(desk, element, isBare)
      })
    }
    // The stage can change size without the window doing so — a sidebar opening beside it — so the
    // element is watched where that can be watched, and the window is the fallback where it cannot.
    if (typeof ResizeObserver === 'undefined') {
      addEventListener('resize', refit)
      return () => {
        cancelAnimationFrame(frame)
        removeEventListener('resize', refit)
      }
    }
    const observer = new ResizeObserver(refit)
    observer.observe(element)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [desk, mode, isBare])

  useEffect(() => (stage.current ? addDeskCommands(stage.current, desk) : undefined), [desk])

  // Each desk its own listener: one function added twice is one listener, and the first desk to go would take it.
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onTab(event)
    document.addEventListener('keydown', listen, true)
    return () => document.removeEventListener('keydown', listen, true)
  }, [])

  // Arrange lays every window out once, as free windows that can be moved again straight away.
  useEffect(() => {
    const element = stage.current
    if (!element || mode !== 'desktop') return undefined
    return addCommandHandler(
      element,
      DeskCommands.arrange,
      () => arrangeNow(desk, element, isBare),
      {
        enabled: () => {
          const windows = onDesk(desk.getState()).filter(w => !isBare(w.id))
          return windows.length > 1 || windows.some(w => w.mode === 'floating')
        },
      },
    )
  }, [desk, mode, isBare])

  const focused = focusedId(state)

  /*
   * Moving or resizing the key window from the keyboard (#158): the frame lives here until Return keeps it, as a
   * drag's lives in its window until release, so Escape changes nothing, not even where a filled window goes when
   * zoomed out. When it ends, and how, is keyedWindow.ts's.
   */
  const [keyed, setKeyed] = useState<Keyed | null>(null)
  const [said, say] = useState('')
  const nameOf = (id: WindowId) => {
    const name = appWindowTitle(app, id) ?? title(id)
    return typeof name === 'string' ? name : 'The window'
  }
  // The limits a window is drawn with: what WindowView is given.
  const limitsOf = (id: WindowId) => (limits ? limits(id) : desk.limits(id)) ?? systemLimits(app, id) ?? defaultsFor?.(id) ?? null
  // Every render, not on [desk, mode] as Arrange's: it reads the latest keyed, title and limits, and costs only listeners.
  useEffect(() => {
    const element = stage.current
    if (!element || mode !== 'desktop') return undefined
    // As the desk's own for the key window: off while a sheet covers it (desk#526).
    const enabled = { enabled: () => keyWindowFree(desk, element) }
    const start = (gesture: 'move' | 'resize') => () => {
      const id = focusedId(desk.getState())
      const window = id && desk.getState().windows.find(w => w.id === id)
      const shown = id && windowElement(element, id)
      if (!window || !(shown instanceof HTMLElement)) return
      const drawn = shown.getBoundingClientRect()
      // The mode has only the keys in its window: started from elsewhere, as a toolbar, it takes the keyboard there.
      if (!shown.contains(document.activeElement)) shown.focus({ preventScroll: true })
      // Already moving or resizing it: the other gesture carries on from what is shown.
      if (keyed?.id === id) {
        setKeyed({ ...keyed, gesture, origin: keyed.frame })
        say(`${gesture === 'move' ? 'Moving' : 'Resizing'} ${nameOf(id)}.`)
        return
      }
      const box = stageOrigin(element)
      // As a drag starts: from the frame, or from where a filled or capped window is drawn.
      const origin: Frame = window.mode === 'floating' && !limitsOf(id) ? window.frame : { x: drawn.left - box.left, y: drawn.top - box.top, width: drawn.width, height: drawn.height }
      setKeyed({ id, gesture, origin, frame: origin, from: origin, was: window })
      say(`${gesture === 'move' ? 'Moving' : 'Resizing'} ${nameOf(id)}. Arrow keys, Shift for bigger steps; Return to keep, Escape to put back.`)
    }
    const snap = (side: 'start' | 'end') => () => {
      const id = focusedId(desk.getState())
      if (!id) return
      desk.float(id, halfFrame(element, side))
      say(`${nameOf(id)} takes the ${side === 'start' ? 'left' : 'right'} half.`)
    }
    const removers = [
      addCommandHandler(element, DeskCommands.moveWindow, start('move'), enabled),
      addCommandHandler(element, DeskCommands.resizeWindow, start('resize'), enabled),
      addCommandHandler(element, DeskCommands.snapWindowLeft, snap('start'), enabled),
      addCommandHandler(element, DeskCommands.snapWindowRight, snap('end'), enabled),
    ]
    return () => removers.forEach(remove => remove())
  })

  useEffect(() => {
    const element = stage.current
    if (!keyed || !element) return undefined
    const { id, gesture, origin } = keyed
    const windowNow = () => windowElement(element, id)
    // One decision for every event (keyedWindow.ts): returns whether the mode took it.
    const run = (event: KeyedEvent): boolean => {
      const next = nextKeyed(keyed, event)
      if (next.kind === 'pass') return false
      if (next.kind === 'end') {
        setKeyed(null)
        if (next.apply === 'float') desk.float(id, keyed.frame)
        else if (next.apply === 'place') desk.placeAll({ [id]: keyed.frame })
        if (next.how !== 'quiet') say(`${nameOf(id)} ${next.how === 'keep' ? 'kept there' : 'put back'}.`)
        return true
      }
      const area = arrangementArea(element)
      const lowest = area.y + area.height - (windowNow()?.querySelector<HTMLElement>('.desk-titlebar')?.offsetHeight ?? 0)
      const { frame: at } = keyed
      // Through the drag's own rules, so the keyboard holds a window to the desk exactly as a pointer does.
      const sized =
        gesture === 'move'
          ? reshape('move', origin, at.x - origin.x + next.dx, at.y - origin.y + next.dy, lowest)
          : reshape('bottom-right', origin, at.width - origin.width + next.dx, at.height - origin.height + next.dy, lowest)
      setKeyed({ ...keyed, frame: sized })
      say(gesture === 'move' ? `${Math.round(sized.x)}, ${Math.round(sized.y)}` : `${Math.round(sized.width)} by ${Math.round(sized.height)}`)
      return true
    }
    if (run({ type: 'desk', window: state.windows.find(w => w.id === id), key: focused, desktop: mode === 'desktop' })) return undefined
    // In the moving window, or with nothing focused at all, as when the mode starts on a window with no field.
    const inside = (target: EventTarget | null) =>
      target === document.body || target === document.documentElement || (target instanceof Node && Boolean(windowNow()?.contains(target)))
    const onKey = (event: KeyboardEvent) => {
      const plain = !(event.isComposing || event.ctrlKey || event.altKey || event.metaKey)
      if (run({ type: 'key', key: event.key, shift: event.shiftKey, plain, inside: inside(event.target) })) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const onPointer = () => void run({ type: 'pointer' })
    // Focus taken outside the window, as a menu opened from the keyboard takes it, is a click elsewhere: the keys are its.
    const onFocus = (event: FocusEvent) => void run({ type: 'focus', inside: inside(event.target) })
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('focusin', onFocus, true)
    const onBlur = () => void run({ type: 'blur' })
    addEventListener('blur', onBlur)
    // A sheet in the window takes its keys, though they stay in the window: it ends the mode (#530). A desk's is outside, so focus ends it.
    const unsheet = subscribeSheets(() => void (isCovered(windowNow()) && run({ type: 'sheet' })))
    return () => {
      unsheet()
      removeEventListener('blur', onBlur)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('focusin', onFocus, true)
    }
  }, [keyed, focused, mode, state])

  // Keyboard focus follows the key window, so commands and typing reach the window the person just chose.
  // Not on first render: loading a page should not pull focus away from wherever the browser put it.
  const previousFocus = useRef<WindowId | null | undefined>(undefined)
  useEffect(() => {
    const before = previousFocus.current
    previousFocus.current = focused
    if (before === undefined || before === focused || !focused || !stage.current) return
    const element = windowElement(stage.current, focused)
    if (element instanceof HTMLElement && !element.contains(document.activeElement)) element.focus({ preventScroll: true })
  }, [focused])

  return (
    <div
      ref={stage}
      className={['desk-stage', className].filter(Boolean).join(' ')}
      data-layout={mode}
      data-host-frame={hostControls || undefined}
      {...{ [STAGE_ATTRIBUTE]: stageKey }}
    >
      {/* First in the stage: what drags is worked out in document order, so all after it can take its own place back. */}
      {hostControls && <div className="desk-host-strip" aria-hidden="true" />}
      {/* Still there with none to draw, so one taken away while it had the keyboard can hand it on. */}
      <Widgets widgets={mode === 'desktop' ? widgets : NO_WIDGETS} corner={widgetCorner} />
      {onDesk(state).length === 0 && empty}
      <p className="desk-stage-announce" aria-live="polite">
        {said}
      </p>
      {state.windows.map(window => (
        <WindowView
          key={window.id}
          window={window}
          layout={mode}
          depth={state.stack.indexOf(window.id)}
          focused={window.id === focused}
          // Offstage, not gone: it keeps its DOM, so nothing in it is lost. One window at a time on
          // touch, and minimizing, are the same thing to everything below this line.
          hidden={(mode === 'fullscreen' && window.id !== focused) || isMinimized(state, window.id)}
          minimized={isMinimized(state, window.id)}
          title={appWindowTitle(app, window.id) ?? title(window.id)}
          note={note?.(window.id)}
          info={info?.(window.id)}
          limits={limitsOf(window.id)}
          actions={actions?.(window.id)}
          keyed={keyed?.id === window.id ? keyed.frame : null}
          bare={isBare(window.id)}
          hostControls={hostControls && mode === 'desktop'}
        >
          {/* Memoised on the id and the render function: moving or focusing a window
              re-renders its chrome, never the app's content inside it. */}
          <WindowContent id={window.id} render={render} loading={loading} failed={failed} />
        </WindowView>
      ))}
    </div>
  )
}

interface WindowContentProps {
  readonly id: WindowId
  readonly render: (id: WindowId) => ReactNode
  readonly loading: WindowLoading | undefined
  readonly failed: WindowFailed | undefined
}

// Each window loads and fails on its own: one fetching its code, or throwing, never blanks another.
const WindowContent = memo(function WindowContent({ id, render, loading, failed }: WindowContentProps) {
  return (
    <WindowBoundary id={id} loading={loading} failed={failed}>
      {render(id)}
    </WindowBoundary>
  )
})

interface WindowViewProps {
  readonly window: DeskWindow
  readonly layout: DeskLayout
  readonly hidden?: boolean
  /** Hidden because it was minimized, rather than because another window has the screen. */
  readonly minimized?: boolean
  readonly depth: number
  readonly focused: boolean
  readonly title: ReactNode
  readonly note?: ReactNode
  readonly info?: ReactNode
  readonly limits?: WindowLimits | null
  readonly actions?: ReactNode
  /** Its frame while it is moved or resized from the keyboard. */
  readonly keyed?: Frame | null
  /** Drawn without a frame, filling the stage (`DesktopProps.bare`). */
  readonly bare?: boolean
  /** Placed below the row of the host window's own controls (`DesktopProps.frame`); one at a time, the grid's room is without it already. */
  readonly hostControls?: boolean
  readonly children: ReactNode
}

/** Moving by the title bar, or resizing from the corner or from the left, right or bottom edge. */
/** Lays every open window out at once: what Window → Arrange does, and what a shrunken desk needs. */
function arrangeNow(desk: Desk, element: HTMLElement, bare: (id: WindowId) => boolean) {
  const state = desk.getState()
  // Minimized windows are off the desk: laying one out would put it back without being asked. A bare window is
  // the ground the others are arranged over, never one of them.
  const windows = onDesk(state).filter(w => !bare(w.id))
  const stack = state.stack.filter(id => !isMinimized(state, id) && !bare(id))
  const [focused, previous] = [stack.at(-1), stack.at(-2)]
  // Widgets kept in front have their corner; the windows are laid out in the rest.
  const area = arrangementArea(element)
  const clear = widgetsKeptClear(element, area.gap)
  if (windows.length === 1 && !clear) {
    if (focused) desk.fill(focused)
    return
  }
  const frames = arrangement(
    windows.map(w => w.id),
    focused ?? null,
    previous ?? null,
    clear ? areaAround(area, clear) : area,
    { minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT },
  )
  desk.placeAll(frames)
  // Windows that cascade come in front of the half they cascade over; the focused window stays in front of all.
  if (previous) desk.focus(previous)
  windows.forEach(w => w.id !== focused && w.id !== previous && desk.focus(w.id))
  if (focused) desk.focus(focused)
}

type Side = 'top' | 'bottom' | 'left' | 'right'
type Corner = `${'top' | 'bottom'}-${'left' | 'right'}`
type Gesture = 'move' | Side | Corner

/** The frame a gesture makes of `origin` after the pointer has travelled dx, dy; moved or pulled down, its top is no lower than `lowest`. */
function reshape(gesture: Gesture, origin: Frame, dx: number, dy: number, lowest: number): Frame {
  if (gesture === 'move') return { ...origin, x: origin.x + dx, y: Math.max(0, Math.min(lowest, origin.y + dy)) }
  // A corner pulls its two sides at once; the sides opposite stay put, however far they are pulled.
  const sides = gesture.split('-') as Side[]
  const left = Math.min(dx, origin.width - MIN_WIDTH)
  const top = Math.max(-origin.y, Math.min(dy, origin.height - MIN_HEIGHT, lowest - origin.y))
  return {
    ...origin,
    ...(sides.includes('left') && { x: origin.x + left, width: origin.width - left }),
    ...(sides.includes('right') && { width: Math.max(MIN_WIDTH, origin.width + dx) }),
    ...(sides.includes('top') && { y: origin.y + top, height: origin.height - top }),
    ...(sides.includes('bottom') && { height: Math.max(MIN_HEIGHT, origin.height + dy) }),
  }
}

/** How far outside its frame a window's resize band reaches (windows.css), where the stage leaves room for it. */
const EDGE_OUT = 4
const SIDES = ['top', 'left', 'right', 'bottom'] as const
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const

/**
 * Lays a window's edges over its box: beside the window, in the stage, as the window clips what is in it to its
 * corners. Where the stage would cut the band off, a window against its edge or filling it, that side comes in by as
 * much (`--desk-edge-out-*`), so it is still 5px and still resizes; elsewhere the stylesheet's band stands. Under a
 * host window's controls the top's room ends at their strip's bottom (hostRow.ts): a band over the strip would take
 * its presses, and the host window is dragged by them.
 */
function placeEdges(window: HTMLElement | null, edges: HTMLElement | null) {
  const stage = window?.parentElement
  if (!window || !edges || !stage) return
  // From the boxes drawn, not offset*, which round to whole px: a window snapped to half the desk is often at a half
  // px, and the band has to lie on its 1px border. In the stage's padding box, as the layer is placed (stageOrigin's way).
  const box = window.getBoundingClientRect()
  const from = stage.getBoundingClientRect()
  const x = box.left - from.left - stage.clientLeft + stage.scrollLeft
  const y = box.top - from.top - stage.clientTop + stage.scrollTop
  const { width, height } = box
  Object.assign(edges.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` })
  const room = { top: y - hostRow(stage), left: x, right: stage.clientWidth - x - width, bottom: stage.clientHeight - y - height }
  for (const side of SIDES) {
    if (room[side] >= EDGE_OUT) edges.style.removeProperty(`--desk-edge-out-${side}`)
    else edges.style.setProperty(`--desk-edge-out-${side}`, `${Math.max(0, room[side])}px`)
  }
}

function WindowView({ window, layout, hidden, minimized, depth, focused, title, note: givenNote, info: givenInfo, actions, limits: givenLimits, keyed, bare = false, hostControls = false, children }: WindowViewProps) {
  const desk = useDesk()
  const look = useLook()
  // While dragging, the frame lives here and commits once on release, so a drag
  // re-renders one window rather than notifying every subscriber per pixel.
  const [live, setLive] = useState<Frame | null>(null)
  const element = useRef<HTMLElement>(null)
  const bar = useRef<HTMLElement>(null)
  const edges = useRef<HTMLDivElement>(null)
  const [progress, setProgress] = useState<WindowProgress | undefined>(undefined)
  // What the content reports in place of the note and the (i) it was given: nothing, until it does.
  const [reportedNote, setNote] = useState<ReactNode>(undefined)
  const [reportedInfo, setInfo] = useState<ReactNode>(undefined)
  const [back, setBack] = useState<WindowBack | undefined>(undefined)
  const context = useMemo(() => ({ id: window.id, element, setProgress, setNote, setInfo, setBack }), [window.id])
  const note = reportedNote ?? givenNote
  const info = reportedInfo ?? givenInfo
  // Not made from the window's id: two desks on a page may both open `notes`, and an id may hold a space.
  const titleId = useId()
  // Back was pressed: should the button go with it, the keyboard stays in the window rather than dropping to the page.
  const leaving = useRef(false)
  useLayoutEffect(() => {
    const active = document.activeElement
    if (leaving.current && !back && (!active || active === document.body)) element.current?.focus()
    leaving.current = false
  }, [back])
  /*
   * One window at a time offers no zoom, from the menu either: it would change a mode nobody can see. Nor does a bare
   * window, which always fills the stage, move, resize or snap, nor minimize: it is the ground, and off the desk it would
   * leave an empty stage with no title bar or dock to bring it back. Answered here, ahead of the stage on the chain,
   * those menu items are disabled while it is the key window.
   */
  useEffect(() => {
    const at = element.current
    const commands = bare
      ? [DeskCommands.zoomWindow, DeskCommands.minimizeWindow, DeskCommands.moveWindow, DeskCommands.resizeWindow, DeskCommands.snapWindowLeft, DeskCommands.snapWindowRight]
      : layout === 'fullscreen' ? [DeskCommands.zoomWindow] : []
    const removers = at ? commands.map(command => addCommandHandler(at, command, () => {}, { enabled: () => false })) : []
    return () => removers.forEach(remove => remove())
  }, [layout, bare])
  // A bare window fills the stage, whatever its limits.
  const limits = bare ? null : givenLimits

  const startGesture = (gesture: Gesture) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || layout === 'fullscreen') return
    if (gesture === 'move' && (event.target as HTMLElement).closest(BAR_CONTROL)) return
    // A popover from the bar (More, the (i)) is drawn elsewhere, but React passes its events up through the bar.
    if (!event.currentTarget.contains(event.target as Node)) return
    event.preventDefault()
    const stage = event.currentTarget.closest<HTMLElement>(`[${STAGE_ATTRIBUTE}]`)
    const stageBox = stage && stageOrigin(stage)
    const windowBox = element.current?.getBoundingClientRect()
    // A filled window is freed exactly where it already sits, so it does not jump under the pointer; a capped one
    // is pulled from the size it is drawn at, which may not be its frame's.
    // One being moved from the keyboard starts from where it is shown: this press ends that mode, too late for this render.
    const origin: Frame =
      window.mode === 'floating' && !limits
        ? (keyed ?? window.frame)
        : {
            x: (windowBox?.left ?? 0) - (stageBox?.left ?? 0),
            y: (windowBox?.top ?? 0) - (stageBox?.top ?? 0),
            width: windowBox?.width ?? 480,
            height: windowBox?.height ?? 360,
          }
    // A drag once the pointer has really travelled: a click with a shaking hand neither frees nor snaps a window.
    let travelled = false
    const startX = event.clientX
    const startY = event.clientY
    const handle = event.currentTarget
    handle.setPointerCapture?.(event.pointerId)
    // The bar stays on the desk, moved or its top edge pulled: let go of below it, past the browser even, it could never be dragged back.
    const area = stage && arrangementArea(stage)
    const lowest = area ? area.y + area.height - (bar.current?.offsetHeight ?? 0) : Infinity
    let latest = origin
    let snap: 'start' | 'end' | null = null

    // Dragging a window against an edge offers it that half of the desk.
    const snapAt = (clientX: number) => {
      if (gesture !== 'move' || !stage) return null
      const box = stage.getBoundingClientRect()
      if (clientX - box.left < SNAP_MARGIN) return 'start' as const
      if (box.right - clientX < SNAP_MARGIN) return 'end' as const
      return null
    }

    const onMove = (move: PointerEvent) => {
      const dx = move.clientX - startX
      const dy = move.clientY - startY
      if (!travelled && dragged(dx, dy)) {
        travelled = true
        if (window.mode === 'filled') desk.float(window.id, origin)
      }
      latest = reshape(gesture, origin, dx, dy, lowest)
      setLive(latest)
      snap = travelled ? snapAt(move.clientX) : null
      if (stage) {
        if (snap) stage.dataset.snap = snap
        else delete stage.dataset.snap
      }
    }
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
      setLive(null)
      if (stage) delete stage.dataset.snap
      // Dropped against an edge, it takes that half of the desk — and nothing else moves.
      if (snap && stage) desk.float(window.id, halfFrame(stage, snap))
      else if ((travelled || window.mode === 'floating') && latest !== origin) desk.float(window.id, latest)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
  }

  const bringForward = () => {
    if (!focused) desk.focus(window.id)
  }

  // Double-clicking a title bar, or the zoom control, fills the desk with the window and back.
  const zoom = () => {
    if (layout === 'desktop' && !bare) desk.toggleMode(window.id)
  }

  // Its edges follow its box, placed after every render (a drag's too) and as it or the stage changes size.
  const framed = layout === 'desktop' && !bare && !hidden
  useLayoutEffect(() => placeEdges(element.current, edges.current))
  useEffect(() => {
    if (!framed) return undefined
    const place = () => placeEdges(element.current, edges.current)
    const stops = [observeSize(element.current, place), observeSize(element.current?.parentElement, place)]
    return () => stops.forEach(stop => stop?.())
  }, [framed])

  const frame = layout === 'desktop' && !bare ? (live ?? keyed ?? (window.mode === 'floating' ? window.frame : null)) : null
  /*
   * A window that says how big it may be is capped in the browser rather than in the state: filling
   * the desk, being arranged into a cell and being dragged wider all end at the same place, and the
   * window sits in the middle of whatever room it was given rather than pinned to a corner of it.
   */
  // Filled and capped: it sits in the middle of the room, not in the corner of it.
  const centred = Boolean(limits && (limits.maxWidth || limits.maxHeight) && !frame)
  const capped: CSSProperties = {
    ...(limits?.maxWidth ? { maxWidth: limits.maxWidth } : {}),
    ...(limits?.maxHeight ? { maxHeight: limits.maxHeight } : {}),
    // Never wider or taller than the room: a phone is narrower than many windows' least.
    ...(limits?.minWidth ? { minWidth: `min(${limits.minWidth}px, 100%)` } : {}),
    ...(limits?.minHeight ? { minHeight: `min(${limits.minHeight}px, 100%${hostControls ? ' - var(--desk-host-bar-height)' : ''})` } : {}),
    ...(centred ? { margin: 'auto' } : {}),
  }
  const style: CSSProperties | undefined =
    layout !== 'desktop'
      ? capped
      : frame
        ? { left: frame.x, top: frame.y, width: frame.width, height: frame.height, zIndex: 10 + depth, ...capped }
        : { zIndex: 10 + depth, ...capped }

  const controls = (
    <WindowControls
      look={look}
      layout={layout}
      filled={window.mode === 'filled' && !(live ?? keyed)}
      onClose={() => desk.close(window.id)}
      onMinimize={() => desk.minimize(window.id)}
      onZoom={zoom}
    />
  )
  const app = useDeskApp()
  const bareName = typeof title === 'string' && title ? title : (app?.name ?? 'Main window')
  const heading = (
    <h2 id={titleId} className="desk-title">
      {back ? back.title : title}
    </h2>
  )
  // A view one step in: the way back leads the title, as on a phone's navigation bar.
  const backButton = back && (
    <button
      type="button"
      className="desk-window-back"
      aria-label={`Back to ${back.label}`}
      onClick={() => {
        leaving.current = true
        back.onBack()
      }}
    >
      <span aria-hidden="true">‹</span> {back.label}
    </button>
  )
  const windowNote = note != null && note !== false && <p className="desk-window-note">{note}</p>
  // A window off the screen (minimized, or behind a full-screen one) leaves the sign to the page frame, so it stays seen.
  const assisted = useAssistSign(element, !bare && !hidden)
  const assistLabel = assisted && <AssistSignLabel sign={assisted} />
  // A narrow bar folds the actions behind More, then is crowded: the count's words and the note go (titleActions.tsx).
  const hasActions = actions != null && actions !== false
  // What the bar holds besides the actions, title and note (read from the bar), and the look that lays it out:
  // when any of it changes, what was measured no longer holds. A count that ends, an (i) or a way back that goes,
  // or a look with less around the title, each leaves room a folded bar would otherwise never take back.
  const content = [look, back?.label, progress && 'count', info != null && info !== false && 'info']
  const folded = useTitleFold(bar, Number(hasActions) + 1, content.map(part => part || '').join('\n'))
  const actionsFolded = hasActions && folded >= 1
  const crowded = folded > Number(hasActions)
  const windowActions = hasActions && <TitleActions actions={actions} folded={actionsFolded} />

  /*
   * The (i) is on the bar's far edge, opposite the controls: last on a Mac bar, whose start is the
   * controls', and first on the others, whose end is. It is put there in the document, not moved there
   * by CSS, so Tab reaches it where it is seen, and it is in the same corner of every window of a look.
   */
  const windowInfo = info != null && info !== false && (
    <InfoTip
      className="desk-window-info"
      label={typeof title === 'string' ? `About ${title}` : 'About this window'}
      align={look === 'mac' ? 'end' : 'start'}
    >
      {info}
    </InfoTip>
  )

  return (
    <WindowContext.Provider value={context}><OwnerContext.Provider value={element}>
      <section
        ref={element}
        tabIndex={-1}
        {...{ [WINDOW_ATTRIBUTE]: window.id }}
        className="desk-window"
        data-mode={layout === 'fullscreen' ? 'fullscreen' : bare ? 'filled' : (live ?? keyed) ? 'floating' : window.mode}
        data-bare={bare || undefined}
        data-centred={centred || undefined}
        data-fit={(centred && limits?.fitContent) || undefined}
        data-hidden={hidden || undefined}
        data-minimized={minimized || undefined}
        inert={hidden || undefined}
        data-focused={focused || undefined}
        data-assisted={assisted ? true : undefined}
        data-dragging={live ? true : undefined}
        // Bare, there is no heading to name it: its title does, as a string, or the app's name.
        aria-labelledby={bare ? undefined : titleId}
        aria-label={bare ? bareName : undefined}
        style={style}
        onPointerDownCapture={bringForward}
        // Tabbing into a window behind makes it the key window too, so Close Window and the rest reach it. So does
        // focus arriving in a frame it hosts: a press inside the frame is never seen here, only the focus it moves.
        onFocusCapture={event => (tabbing || event.target.tagName === 'IFRAME') && bringForward()}
      >
        {!bare && (
          <header
            ref={bar}
            className="desk-titlebar"
            onPointerDown={startGesture('move')}
            onDoubleClick={event => {
              if (event.currentTarget.contains(event.target as Node) && !(event.target as HTMLElement).closest(BAR_CONTROL)) zoom()
            }}
            data-draggable={layout === 'desktop' || undefined}
            data-progress={progress ? true : undefined}
            data-crowded={crowded || undefined}
          >
            {look === 'gnome' ? (
              /*
               * A GNOME header bar: the (i) and the way back at the start, title over note in the middle, and the
               * count, the actions and the controls at the end. The middle is centred on the bar while the ends
               * leave it room, and cut, never overlapped, when they don't.
               */
              <>
                <div className="desk-titlebar-start">
                  {windowInfo}
                  {backButton}
                </div>
                <div className="desk-titlebar-heading">
                  {heading}
                  {windowNote}
                </div>
                <div className="desk-titlebar-end">
                  {assistLabel}
                  {progress && <TitleProgress progress={progress} />}
                  {windowActions}
                  {controls}
                </div>
              </>
            ) : (
              <>
                {look === 'mac' ? controls : windowInfo}
                {backButton}
                {heading}
                {progress && <TitleProgress progress={progress} />}
                {windowNote}
                {assistLabel}
                {windowActions}
                {look === 'mac' ? windowInfo : controls}
              </>
            )}
          </header>
        )}
        <div className="desk-body">{children}</div>
      </section>
      {framed && (
        <div ref={edges} className="desk-window-edges" data-desk-edges={window.id} aria-hidden="true" style={{ zIndex: 10 + depth }} onPointerDownCapture={bringForward}>
          {SIDES.map(side => (
            <div key={side} className="desk-edge" data-edge={side} onPointerDown={startGesture(side)} />
          ))}
          {CORNERS.map(corner => (
            <div key={corner} className="desk-grip" data-corner={corner} onPointerDown={startGesture(corner)} />
          ))}
        </div>
      )}
    </OwnerContext.Provider></WindowContext.Provider>
  )
}
