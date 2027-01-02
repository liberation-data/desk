#!/usr/bin/env node
/*
 * A budget, so the package cannot quietly grow. Numbers are KiB gzipped of what a consumer loads, measured
 * without comments (`measure.mjs`): the shipped files keep theirs, and the .d.ts files their docs, so an
 * explanation costs nothing while code, a stray dependency or a duplicated module counts in full. `css` is
 * the whole stylesheet, which is what an app that imports `desk.css` loads; the parts are printed under
 * it, because an app can import only the ones it draws, and because a part growing is easier to notice
 * than a total growing.
 *
 * Each budget is its entry's measured size plus 1 KiB (some older budgets were also rounded up to the next half
 * KiB). A KiB is room for a feature or two of the size Desk adds, and less than any dependency worth noticing or a
 * module bundled twice; a percentage would give the big entries room to hide one. When a budget is reached, set it
 * to the measured size plus the same margin, in a commit that says what grew; the history is in git.
 *
 * `react` also has a hard cap of 150 KiB (`CAPS` in measure.mjs), set by the project's owner, 2026-12-31 (#550).
 * The budget still catches each change; the cap catches the sum of raises. The check fails if react measures
 * over the cap, whatever its budget, and if its budget is set above the cap, so no raise passes it without
 * the owner changing the cap. As react nears the cap, move rarely used parts into optional entries an app
 * imports only if it uses them, as `editor` and `fx` are.
 *
 * core 13.5 → 15: the preference store (#85), shared by Appearance and the sounds' mute.
 * react 70.5 → 72.5: Settings as a resizable window, section notes, the phone layout and useWindowBack (#87).
 * react 72.5 → 74.5: ActionSheet (#125), 0.9 of it, after sharing the popover's window bounds with it.
 * react 74.5 → 76: a narrow title bar folds its actions behind More and keeps focus through it (#70, #71), measured
 *   75.0 after reusing the layers' tabbable(), and named themes' controls landing first; 75 + 1 = 76.
 * react 76 → 77: the window review (#83): keyboard focus, drags kept on the desk, nested drop targets, Reload
 *   keeping focus; measured 76.0 after dropping an unused import; 76 + 1 = 77.
 * react 77 → 78.5: the overlays review: Escape per window, toasts' pause, the focus trap's stack, Return in a sheet;
 *   measured 77.2.
 * react 78.5 → 79.5: the menu bar a host's shell draws: search, icons and badges in titles, an app's menus
 *   giving way to the host's and the status menus, and a callback as a menu opens (78.6 measured).
 * react 79.5 → 81: a long press opens a context menu on touch screens, Safari on iPhone and iPad too (#186);
 *   measured 79.6 with 0.58.0's changes.
 * react 81 → 82.5: moving, resizing and snapping a window from the keyboard, announced (#158); measured 81.5 with 0.58.0 and the long press.
 * core 25 → 26.5, react 82.5 → 83.5, host 9 → 10.5: the hosted splash (#226), its style sheet and markup in core,
 *   shared by hostSplashPage and <Splash>; measured 25.3, 82.5 and 9.4.
 * core 26.5 → 28: the host's log (#245): hostLogs, holding a host's lines to their bounds; measured 26.8.
 * core 28 → 29.5, host 10.5 → 16: the browser host (#324): framedHost in core, an app's bridge to a framing page; and
 *   in host the workspaces' core both hosts share (WorkspaceSwitcher, slide) with the iframes' adapter
 *   (createFrameViews), and the shared specs; measured 28.2 and 14.7.
 * host 16 → 19.5, react 87.5 → 89: assistant fields (#322): in host, the router's assistant (asking, checking what an
 *   app lists, watching) and its shared specs; in react, Toggle, SegmentedControl and PopUpButton registering
 *   themselves (useAssistField); measured 18.4 and 87.7. Core stays 29.5 (29.3 measured): it keeps only the types, the
 *   registry and the messages, and what reads a page is the `assist` entry.
 * core 29.5 → 30.7: each desk its own windows when one is drawn inside another's (#357): setDeskStage, deskWindow, and
 *   windowElement given a stage taking only its own; measured 29.7.
 * core 30.7 → 31.9, css 17 → 18.2: the assistant's sign (#372): the run's state, the page frame and the live region
 *   every hosted app loads (core/assistSign.ts), and the border, label and Stop styles; measured 30.9 and 17.2.
 * host 19.5 → 20.8: the person's choice of what an app's fields share (#370): the router's per-app policy, applied to
 *   what an app lists, and its shared spec over each transport; measured 19.8.
 * assist 7 → 11.1, host 20.8 → 23.1: app queries (#371). In assist, the runner (listing, the argument checks, the
 *   time limit, cutting a result to its bytes) and the param checks it shares with the host (assist/params.js, which a
 *   host's page loads too); in host, asking, the busy and size checks, the person's choice for queries, and the shared
 *   query specs; measured 10.1 and 22.1. Core stays 31.9 (31.8 measured): only the registry, the types and the messages.
 *
 * css 18.2 → 19.5: 44px touch targets for segments, checkboxes, radios and sliders (HIG.md §9), after sharing the
 *   segment's area with the button's rule; measured 18.26 (18.15 before it).
 *
 * `assist` (7, from 6.0 measured, #322; 11.1 with queries, #371) is what reads and sets a page for a host's assistant: the gate, the shapes,
 *   names, set, undo and the live list. A hosted app loads it only when its host's assistant first asks (connectHost
 *   imports it then), so it is no part of core.
 * css 14 → 15.5: the CSS review (#83): reduced motion reaching every moving part, system colours for parts a forced
 *   palette would take, focus rings that survive it, color-scheme for the dark scheme; measured 14.3.
 * css 15.5 → 17: filled destructive buttons (#250) and quiet buttons' hover and pressed tints (#251); measured 15.53.
 * react 83.5 → 86.5: a full dock folds (#274): fitting its size and fold to its room (dockFit), the More stack with its
 *   count, attention dot and owner, the fold held under the pointer and the keyboard, focus kept as More goes, and the
 *   sizes read through a probe; measured 85.2 (84.6 before the review's fixes).
 * react 86.5 → 87.5: the menu bar as a host window's frame and a bare main window (#303): the window's controls
 *   shared by title bar and menu bar, the host window's state followed, a bare window's refused commands, and the text
 *   size's segmented control (#306) beside it; measured 86.52.
 * react 89 → 90.2: what the release with #352, #358, #361 and #362 adds together, each within 89 alone: the host
 *   window's frame on a Mac (#352, +0.7), a press in a window's frame making it key (#358, +0.2), a key a context menu
 *   doesn't use going on from its item, and a keyboard-opened menu enabled from where the keyboard was (#361, +0.4), and
 *   a menu action's shortcut bound (#362, +0.2); measured 89.2.
 * react 90.2 → 91.5: the tab indicator (#235): one label-width mark under the selected tab, sliding only between
 *   placements that were drawn and following the strip's size, and each label's bold width reserved; +0.4 from main's
 *   90.1, measured 90.5.
 * core 31.9 → 32.9: commands that end editing (desk#461): a handler or menu action marked `endsEditing` first tells what
 *   holds the focus, so a field being typed in makes its text tokens before Send acts; measured 31.9 (over 31.9 by a fraction).
 * react 91.5 → 99.6: TokenField (desk#461): tokens typed, pasted, suggested, edited, selected, copied and dragged between
 *   fields, with its keyboard and menus; measured 98.6 (7.9 of it the new module), with each token's state kept by a stable id, and menu actions
 *   marked endsEditing run as redrawn from the menu they were chosen in.
 * react 108.2 → 109.9, css 20.7 → 22.6 on 2027-01-02: TabBar (desk#617), a phone app's main places as a bar at the
 *   bottom or a rail when wide: the component, its keys and badges, and its stylesheet (the rail's rules twice, once for
 *   the media query and once for `layout`, and the room it tells content to keep); measured 108.9 and 21.6.
 *   `react` again to 111.2 on 2027-01-02 with main merged in (#644, #646, #649, #629 and the rest of the day's
 *   merges): 110.2 measured, + 1.
 *   `css` again to 24.5 on 2027-01-02 with List (#616) merged in beside it and the room scoped to the bar's own window
 *   (#617's API review): the room set on the window (or the root for a bar in no window), the stage's own
 *   scroll-padding for a bar in one of its windows, and the toasts' own room; 23.48 measured, + 1. `react` needed no
 *   raise for layout, count and countLabel (112.67 measured, under the 112.7 main's merge set).
 *   `react` to 114.2 later that day, with Banner (#615) merged in from main as well: 113.2 measured, + 1.
 *
 * `editor` (10.3, from 9.5 measured with struck-through text, desk#359: its mark, ⇧⌘X, typed ~~text~~, the plain
 *   text's ~~ and a copy's plain text; 9 from 7.9 before it, desk#312, with Paste and Match Style) is the rich text editor's own code and `css/editor.css`, which an app loads
 *   only when it imports `@liberation-data/desk/editor`. ProseMirror isn't counted: it is the app's own dependency
 *   (an optional peer), about 35 KiB more for an app that uses the editor.
 *
 * `references` (17.7, from 16.7 measured) is naming things in a text field, and `css/references.css`, which an app loads
 *   only when it imports `@liberation-data/desk/references`. Placing its list and the stack of layers are `react`'s, and
 *   counted there. A third of it reads the text as Markdown does (code, escapes, line ends), so what the field shows as
 *   a reference and what a server reads as one are the same; the rest is the draft, its Undo, the list and the keys.
 *
 * `shell` is what a host's own page loads to draw one dock and switcher for several apps: its code and
 * `css/shell.css`, which is not in desk.css or the `css` total, as no app draws it. Its code imports the
 * drawn dock from `react`, which that page loads too, and is counted there. It went from 5.5 to 9.5 with
 * the overview and the zoom (HostOverview, the zoom plan and their styles): 8.5 measured, plus the margin;
 * and to 11.5 with the swipe controller (10.1 measured). `core` went from 15 to 17 with the swipe a
 * hosted desktop passes to its host: the wheel watcher and the gesture message (15.9 measured, with #107's theme publishing in).
 * `shell` went to 13 with the pinch: its numbers and gate, and HostOverview's driven mode (12.0 measured).
 * `shell` went to 14.5 with the Workspaces button (#144): the button and its dots, in a corner or at the dock's end,
 *   its insets, and the overview growing out of it (13.3 measured).
 * `shell` went to 16 with the dots: the Workspaces control as a pill and dots with a picture of a workspace over a dot,
 *   leaving the switcher out, and the overview fitting its row and keeping each title in view (15.2 measured).
 * `shell` went to 17.5 with the menu bar: the host's menus, the front app's and the status menus in one bar,
 *   status menus named for their app, and an app's menu named like one of the host's left out (17.1 measured).
 * `shell` went to 19 on 2026-12-08 with the dock's hover (#216): the shell marking a hovered dock and clearing its
 *   ground meanwhile, and telling the host, so a host can lift its page and draw the tips whole (17.55 measured, after
 *   sharing one helper among the shell's three mark-and-tell callbacks, which took 0.01 back). The host drawing the
 *   wallpaper (#217) fits in the same 19: the wallpaper across the whole page and its cut while lifted, under the
 *   backdrop, and under each overview tile's picture (18.7 measured with both).
 * `shell` went to 20.5 on 2026-12-08 with the switching keys per desktop (#221): telling the Linux desktop from
 *   XDG_CURRENT_DESKTOP, its keys, and naming a key for a host's tooltip or Settings (19.1 measured with the wallpaper).
 * `shell` went to 22 on 2026-12-14 with one dock for every workspace (#252): the host's items, the workspaces with
 *   their menus, the Workspaces folder and its mark (20.8 measured).
 * `shell` went to 23 on 2026-12-21 with an Escape as the overview opens (#379): an open's layer taking the focus, and
 *   going back from mid-move (22.0 measured).
 * `shell` went to 24 on 2026-12-28 with telling the host once the page has painted (#490, #491): a mark-and-tell
 *   callback's opening told two frames on, the ground cleared under an overview that has not covered the views, and
 *   onOver and a painted onCover (23.2 measured, after one shared after-paint helper for all three).
 * `shell` went to 26 on 2027-01-01 with the overview's shadow as a picture (#573): the SVG blur it was is redrawn at
 *   a tile's size on every raster, about a second's work per opening on a software renderer, so the mask is now
 *   Chrome's own drawing of it as an 80px PNG, inline (1.6 KiB, base64 that hardly compresses; 25.0 measured, + 1).
 *   In the overview, at 1920x1080 2x in software Chrome, the mask alone keeps the shadow round the tiles within 1–2/255
 *   of the SVG's; a 160px PNG, 2 KiB more, or image-set at 2x, is no closer. With the shadow's own layer (will-change)
 *   it is up to 2–4/255 off at zoom 1 and 7–10 at mid-zoom, and the antialiasing of the tile's edge (18–22/255 at
 *   mid-zoom) and title (up to 62 on a few glyph pixels) shifts. Side by side, old and new can't be told apart.
 * `react` went from 99.6 to 100.7 on 2026-12-29 with Split's `sideScrolls` (#497): a classic scroll bar's room, measured
 *   on the side's own scroller and added to `min`, a remembered size below `min` clamped to it; with Sidebar's
 *   `data-section` and `asWritten` (100.0 measured, 0.4 over).
 * `react` went from 100.7 to 102 on 2026-12-30 with Sidebar sections that fold under their heading (#513): the
 *   heading as a disclosure button with Left and Right, the fold controlled or held and remembered, a folded
 *   section's summary, the arrows walking past folded items and on from a heading, and a folded heading holding the
 *   chosen item (100.9 measured; 100.9 + 1 = 101.9, rounded up to 102).
 * `react` went from 102 to 103.7 on 2026-12-31 with a control's list drawn in the body (#529, #532) and the
 *   attached-sheet commands of #526 together: the list placed beside its control and kept to its window, a layer for
 *   Escape, every window around a popover, an action sheet or a list followed, closed as one minimizes or goes behind
 *   (102.7 measured; 102.7 + 1 = 103.7).
 * `react` went from 103.7 to 105.1 on 2026-12-31 with Split's sizes as a fraction of the split and in sp (#541, #501):
 *   `"50%"` drawn as CSS that follows the split, `"200sp"` growing with the text size, the split's own length and the
 *   text size followed for the drag, the keys and the edge's drawn aria values, and a size remembered in its unit;
 *   after two trims (one localStorage reader and writer for Split, Sidebar and widgets, one observeSize for five
 *   ResizeObserver sites, 103.67 → 103.50), 104.1 measured; 104.1 + 1 = 105.1.
 * `core` went from 32.9 to 35.2, `react` from 105.1 to 107.1 and `css` from 19.5 to 20.7 on 2027-01-01 with pull to
 *   refresh (#580): in core, watching a trackpad and a touch screen for a pull (pull.ts), whose run
 *   tracking the swipe now shares; in react, usePull and Pane's `pull`; in css, the gap, its spinner and reduced motion's
 *   (34.2, 106.1 and 19.7 measured, from 32.6, 105.0 and 19.4).
 * `css` went from 20.7 to 22.0 on 2027-01-01 with the bottom sheet (#612): Sheet's placement="bottom" at its window's
 *   foot, its top corners, its rise and reduced motion's fade, and a bare window's home-bar band in its surface under it
 *   (21.0 measured with --desk-sheet-width; 21.0 + 1).
 * `react` went from 107.1 to 107.7 on 2026-12-31 as what its placing and layers do without React moved to files of its
 *   own (follow, layerStack), for `references` to use in a page that has none: the same code, compressed as four files
 *   instead of two, with the composer's `fieldRef` (106.7 measured, from 106.1; 106.7 + 1 = 107.7).
 * `react` went from 107.1 to 108.2 on 2027-01-01 with Left and Right following the line in MenuBar and the Dock (#603):
 *   the bar's keys, an open menu's and roveFocus read through lineKey (107.13 measured; 107.13 + 1, rounded up).
 * `react` needed no raise on 2027-01-02 for a one-line composer field the control height under the touch ramp (#629):
 *   its auto-grow counts the padding and border of a border-box field, and fits under the budget #613 set (109.2
 *   measured with #644, #649 and #613).
 * `css` went from 20.7 to 21.8 on 2027-01-01 with an open menu placed by the line's start and end (#605), so it is
 *   mirrored right to left: `inset-inline-start`/`-end` where `left`/`right` were (20.71 measured, from 20.70; 20.71 + 1,
 *   rounded up).
 * `react` went from 108.2 to 109.5 and `css` from 20.7 to 22.2 on 2027-01-01 with Split's `fixed`, `gap` and `fold`
 *   (#613): in react, the edge that doesn't move and the split measuring its own place in the viewport; in css, the
 *   fixed edge, the gap strip, and the tracks from the fold tokens in both directions and orientations, each falling
 *   back to the split's own while the host sets none or the hinge is outside the split (108.5 and 21.2 measured; + 1).
 * `react` and `css` needed no raise on 2027-01-02 for the toasts' words read from live regions that stay (#649): the
 *   two regions, each toast's message text followed into one, and the visually hidden block that holds them fit under
 *   the budgets #613 set (109.1 and 21.5 measured with both).
 * `react` went from 108.2 to 111 and `css` from 20.7 to 22.5 on 2027-01-02 with List, ListRow and ListFact (#616), a
 *   phone's inset-grouped list: in react, its rows, the one tab stop kept through rows coming and going, the arrows
 *   between its rows and controls, and a control named by its row; in css, the card, the rows and hairlines, the
 *   chevron, the states and forced colours' (109.96 and 21.48 measured; + 1, rounded up).
 *   `react` again to 112.7 on 2027-01-02 with main merged in (#644, #646, #649, #629 and the rest of the day's
 *   merges): 111.7 measured, + 1.
 * `react` went from 108.2 to 109.5 and `css` from 20.7 to 22.2 on 2027-01-02 with Banner (#615): a status line that
 *   stays beside what it qualifies, its live region, marks, busy ring and action, and its tones, forced colours and
 *   wrapping (108.5 and 21.2 measured; each + 1).
 *   With main merged in later that day (List #616 and the day's other merges), `react` fits under List's 112.7
 *   (112.2 measured) and `css` went to 23.8 (22.8 measured, + 1).
 * `react` went from 114.2 to 115.4 on 2027-01-02 with Avatar (#614): a person's circle or an agent's square, its
 *   initials (avatarInitials), the seed's hue, a picture shown once loaded and dropped if it fails (114.4 measured, + 1). Its review's fixes left it at 114.7, under that.
 *   `css` needed no raise: its sizes, tones, hues and the palette's tokens fit under 24.5 (24.4 measured).
 *   `css` went from 24.5 to 25.6 on 2027-01-02 with the avatar's edge on a row filled with the accent (#614), so its
 *   shape holds 3:1 on a suggestion or menu item reached and a selected token, and its return to a forced palette
 *   inside a highlighted row (24.6 measured, + 1).
 * `core` went to 18.5 with the text size: its steps, the head script's part, and a host's size worn with the theme (17.4 measured).
 * `core` went to 20 with the host's assets (#130): asking a host for one, and wearing the fonts and wallpaper a theme
 *   names as `asset:<name>` (18.9 measured).
 * `core` went to 23 with preferred sizes (#61): where a window opens among the others, waiting for a measured
 *   desk, and placing what a URL names (21.7 measured, with the core review in). Core, not an entry of its own, because `open` places a
 *   window synchronously, and a placer an app must remember to wire in would leave its windows filling unseen.
 *
 * `core` went to 25 with shownMenus (#176): the menus a host's bar shows, moved out of the shell so a host's
 *   process without React can build its own key menu from the same list (23.7 measured).
 *
 * `memory` is what an Electron app's tests and nightly load to measure its PSS and hold it to a budget (#302), and
 * no app at run time (2.0 measured, with the programs an app starts kept apart).
 *
 * `backend` is what a hosted app's server loads to attest its responses and check the host's login token
 * (1.8 measured), and no page.
 *
 * `host` is what a host's page loads to route messages between apps. It went from 7.5 to 9 with the hosted
 *   review (#83): payload sizes counting only plain data and stopping past the limit, the cap on an app's
 *   subscriptions, the limit on topics, and chrome taken away whatever the host's gesture callback does (7.8 measured).
 *
 * `menus` is the host entry's native menus (#489): an Electron app's main process turning the menus its page
 *   publishes into native ones, shared from the apps' copies. No page loads it, so it is measured apart from
 *   `host`, which is what a host's page loads (4.5 measured with the review's rule table, within the 5.2 set at 4.2 + 1).
 *
 * `themes` is named themes (#86): the picker, rotation and wallpaper rows, applying a theme and its head
 * script (6.6 measured). Its rows import the controls from `react`, counted there; an app without named
 * themes loads none of it.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { checkSizes, measure } from './measure.mjs'

const BUDGETS = { core: 35.2, assist: 11.1, react: 115.4, css: 25.6, fx: 4, host: 23.1, menus: 5.2, shell: 26, backend: 3, memory: 3, themes: 7, editor: 10.3, references: 17.7 }

const walk = dir =>
  readdirSync(dir).flatMap(entry => {
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })

const sizeOf = paths => measure(paths.map(path => ({ name: path, code: readFileSync(path, 'utf8') })))

const js = walk('dist').filter(path => path.endsWith('.js'))
const parts = walk('dist/css').filter(path => path.endsWith('.css') && !/\/(shell|editor|references)\.css$/.test(path)).sort()
const measured = {
  core: sizeOf(js.filter(path => path.includes('/core/'))),
  assist: sizeOf(js.filter(path => path.includes('/assist/'))),
  react: sizeOf(js.filter(path => path.includes('/react/'))),
  fx: sizeOf(js.filter(path => path.includes('/fx/'))),
  host: sizeOf(js.filter(path => path.includes('/host/') && !path.endsWith('/host/nativeMenus.js'))),
  menus: sizeOf(js.filter(path => path.endsWith('/host/nativeMenus.js'))),
  backend: sizeOf(js.filter(path => path.includes('/backend/'))),
  memory: sizeOf(js.filter(path => path.includes('/memory/'))),
  themes: sizeOf(js.filter(path => path.includes('/themes/'))),
  shell: sizeOf([...js.filter(path => path.includes('/shell/')), 'dist/css/shell.css']),
  editor: sizeOf([...js.filter(path => path.includes('/editor/')), 'dist/css/editor.css']),
  references: sizeOf([...js.filter(path => path.includes('/references/')), 'dist/css/references.css']),
  css: sizeOf(['dist/desk.css']),
}

const { lines, errors } = checkSizes(measured, BUDGETS)
for (const line of lines) console.log(line)

console.log(
  '\ncss parts:  ' +
    parts.map(path => `${path.split('/').pop().replace('.css', '')} ${sizeOf([path]).toFixed(1)}`).join('  '),
)

if (errors.length) {
  console.error(`\n${errors.join('\n')}`)
  console.error('\nTrim the code, or set a budget to the measured size plus the margin, and say what grew. A cap is not raised that way.')
  process.exit(1)
}
