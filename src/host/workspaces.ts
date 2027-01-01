import { neighbour } from '../shell/keys.js'
import { slide, type SlideMotion, type SlideView } from './slide.js'

/*
 * THE WORKSPACES HOST'S CORE: which workspace is in front, and how a switch to another runs, whatever draws them.
 *
 * A host that shows several Desk apps as workspaces (the desktop app's WebContentsViews, the browser host's iframes)
 * keeps one rule for switching: the person's switch is never dropped, one asked for while a slide runs follows it
 * (the latest winning), the overview holds the workspaces while it is open, and a page's swipe under way is put back
 * or carried on first. This is that rule, moved out of the desktop host so both hosts keep it the same way, and the
 * same specs (specs.ts) hold each of them to it.
 *
 * It never asks which host it runs in. What differs is the adapter, `WorkspaceViews`: how a workspace's view is
 * opened, placed and shown, and what the host can do besides, listed as its `capabilities`.
 */

/**
 * What a host can do that another may not: the core and a host's shell read these, never the platform. Each `false` is
 * an entry in Desk's docs, "Browser host: what's different and why".
 */
export interface HostCapabilities {
  /** The host can take a picture of a workspace's view as it is (Electron's capturePage): the overview's and the glass's. */
  readonly capture: boolean
  /** The host hears the switching keys before the app in front does, whichever app has the keys (Electron's before-input-event). */
  readonly keysBeforePage: boolean
  /** The system draws the menu bar (a Mac's), or the host draws it from the apps' menus. */
  readonly nativeMenus: boolean
  /** A workspace can be opened in a tab of its own. */
  readonly openInTab: boolean
  /** The apps' two-finger swipes and pinches move the workspaces. */
  readonly gestures: boolean
  /** The host starts and supervises the apps' backends. */
  readonly backends: boolean
  /** The host proves each response came from the backend it started (challenge headers, a signed login token). */
  readonly attestation: boolean
}

/** How a host draws its workspaces: the one adapter the core runs on. */
export interface WorkspaceViews {
  readonly capabilities: HostCapabilities
  /** [id]'s view, opened (and its page loaded) if it was not: placed and shown by the slide. */
  open(id: string): SlideView
  /** Whether [id]'s view has been opened. */
  opened(id: string): boolean
  /** The desktop area's size, which every view fills. */
  size(): { readonly width: number; readonly height: number }
  /** Whether anyone can see the host now: one nobody sees gets no frames, so a slide jumps. */
  visible(): boolean
}

/** A page's swipe or pinch under way, as the desktop host's gestures keep them; a host without gestures has none. */
export interface SwitchGestures {
  /** Puts back a swipe or pinch under the fingers. */
  cancel(): void
  /** True while a swipe is under the fingers or settling. */
  busy(): boolean
  /** Carries a swipe under way on to [id], on its own spring. */
  slideTo(id: string): void
  /** Stops a swipe at rest at once. */
  rest(): void
}

/**
 * What became of a switch asked for (switchTo), for the log: a click that seems to do nothing says which. Only
 * 'switched', 'switched after the slide under way' and 'already in front' leave the workspace in front.
 */
export type SwitchOutcome =
  | 'switched'
  | 'switched after the slide under way'
  | 'replaced by a later switch'
  | 'already in front'
  | 'given to the overview'
  | 'given to the swipe'
  | 'unknown workspace'

export interface WorkspaceSwitcherOptions {
  /** The workspaces' ids in the dock's order: a switch to a later one slides in from the right (from the left, right to left). */
  readonly order: () => readonly string[]
  /** The workspace in front at start: the primary's. */
  readonly front: string
  readonly views: WorkspaceViews
  /** Desk's shell motion (`animate`, `spring`, `slideOffsets`, `slidePlan`); a test drives its own. */
  readonly motion: SlideMotion
  /** True when the person asked for less motion. */
  readonly reducedMotion?: () => boolean
  /**
   * True where the host's page reads right to left: then the next workspace slides in from the left, as the switcher's
   * row runs (desk#606). Read as each slide begins: the shell page's computed `direction`, as the host learns it.
   */
  readonly rightToLeft?: () => boolean
  /** A page's swipes and pinches, where the host has them (capabilities.gestures). */
  readonly gestures?: SwitchGestures
  /** [id] has come to the front from [previous] (the same id at start), however it got there: the host's title, its backends' idle clocks. */
  readonly onFront?: (id: string, previous: string) => void
  /** A slide has landed on [id]: the host lays its views out again and gives [id] the keys. */
  readonly onArrived?: (id: string) => void
  /** Whether the workspaces move changed (a slide began or ended, the overview took or let them go). */
  readonly onMoving?: () => void
  /** A switch asked for while the overview holds the workspaces: the overview carries it on, or refuses it. */
  readonly onHeldSwitch?: (id: string) => void
  /** The overview's key was pressed. */
  readonly onOverviewKey?: () => void
}

/** The switching rule both hosts keep: see the top of this file. */
export class WorkspaceSwitcher {
  private current: string
  private switching = false
  /** The switch asked for while a slide runs: the latest wins, and it follows once the slide ends. */
  private pending: string | null = null
  /** The workspace the slide under way is going to: a step asked for meanwhile goes on from there. */
  private target: string | null = null
  /** The slide under way and any switch queued behind it, for a caller that asked meanwhile to wait on. */
  private run: Promise<void> = Promise.resolve()
  /** The overview has the workspaces, from its request until it lets them go (release): no slide meanwhile. */
  private held = false
  private closed = false

  constructor(private readonly options: WorkspaceSwitcherOptions) {
    this.current = options.front
  }

  /** The workspace in front. */
  get front(): string {
    return this.current
  }

  /** True while a slide runs. */
  get sliding(): boolean {
    return this.switching
  }

  /** True while the overview holds the workspaces. */
  get holding(): boolean {
    return this.held
  }

  /** True when [id] is in front and staying there: no slide, swipe or overview is moving the workspaces. */
  inFront(id: string): boolean {
    return this.current === id && !this.switching && !this.held && !(this.options.gestures?.busy() ?? false)
  }

  /**
   * Brings [id] to the front with the live slide; the next workspace slides in from the right (the left, right to left). The person's own switch
   * (a key, a dot, the dock): a page's swipe or pinch under way is put back first, so it never holds one off. One asked
   * for while a slide runs follows it, the latest winning, and resolves once the slide and any queued after it end.
   */
  async switchTo(id: string): Promise<SwitchOutcome> {
    if (!this.options.order().includes(id)) return 'unknown workspace'
    const gestures = this.options.gestures
    gestures?.cancel()
    // The overview holds the workspaces: the shell carries a switch on through a pinch's overview, and refuses it otherwise.
    if (this.held) {
      this.options.onHeldSwitch?.(id)
      return 'given to the overview'
    }
    // A swipe springing back or settling is caught and carried there on its own spring.
    if (gestures?.busy()) {
      gestures.slideTo(id)
      return 'given to the swipe'
    }
    // A click while a slide runs is never dropped: the latest one asked for follows the slide.
    if (this.switching) {
      this.pending = id
      await this.run
      return this.current === id ? 'switched after the slide under way' : 'replaced by a later switch'
    }
    if (id === this.current) return 'already in front'
    this.run = this.slideThenPending(id)
    await this.run
    return this.current === id ? 'switched' : 'replaced by a later switch'
  }

  /**
   * The next or previous workspace, for the keys. Does not wrap: Desk's `neighbour` decides. During a slide it steps on
   * from where the slide, or the switch queued behind it, is going, so two quick presses go two workspaces.
   */
  async step(direction: 1 | -1): Promise<void> {
    const from = this.pending ?? this.target ?? this.current
    const next = neighbour(this.options.order().map((id) => ({ id })), from, direction === 1 ? 'next' : 'previous')
    if (next) await this.switchTo(next.id)
  }

  /** What a switching key does: the overview as its key opens it, or a step. */
  runSwitch(action: 'previous' | 'next' | 'overview'): void {
    if (action === 'overview') this.options.onOverviewKey?.()
    else void this.step(action === 'next' ? 1 : -1)
  }

  /**
   * The person's own move through the overview: a page's swipe or pinch under way is put back, and a swipe under the
   * fingers or settling stops at rest at once, so hold() takes the views from there.
   */
  cancelGesture(): void {
    this.options.gestures?.cancel()
    this.options.gestures?.rest()
  }

  /** The overview takes the workspaces until it lets them go (release). Refused while a slide runs: the two would race. */
  hold(): boolean {
    if (this.switching || (this.options.gestures?.busy() ?? false)) return false
    this.held = true
    this.options.onMoving?.()
    return true
  }

  /** The overview has landed, or given up: slides may run again. */
  release(): void {
    this.held = false
    this.options.onMoving?.()
  }

  /** [id] is in front now, put there by the overview or a swipe rather than a slide. */
  land(id: string): void {
    const previous = this.current
    this.current = id
    this.options.onFront?.(id, previous)
  }

  /** A switch asked for during a slide does not follow it into a closed host: it would open a view. */
  close(): void {
    this.closed = true
    this.pending = null
  }

  /** Slides to [id], then on to the switch asked for meanwhile, through switchTo's own checks. */
  private async slideThenPending(id: string): Promise<void> {
    let next: string | null
    try {
      await this.slideTo(id)
    } finally {
      // A failed slide takes the switch asked for meanwhile with it: a stale one would follow the next slide.
      next = this.pending
      this.pending = null
    }
    if (next !== null && next !== this.current && !this.closed) await this.switchTo(next)
  }

  private async slideTo(id: string): Promise<void> {
    const { views, motion } = this.options
    const order = this.options.order()
    const from = views.open(this.current)
    const to = views.open(id)
    this.switching = true
    this.target = id
    this.options.onMoving?.()
    try {
      const { width, height } = views.size()
      await slide({
        from,
        to,
        direction: order.indexOf(id) > order.indexOf(this.current) ? 1 : -1,
        width,
        height,
        visible: views.visible(),
        reducedMotion: this.options.reducedMotion?.() ?? false,
        rightToLeft: this.options.rightToLeft?.() ?? false,
        motion,
      })
      this.land(id)
      // The keys follow the workspace in front, not the one now hidden; the host lays out a resize made meanwhile.
      this.options.onArrived?.(id)
    } finally {
      this.switching = false
      this.target = null
      this.options.onMoving?.()
    }
  }
}
