# desk

A desktop environment for React apps: windows that fill the desk, layered, and arrange when asked.

![Four windows arranged on the desk, with a menu bar and a dock](https://raw.githubusercontent.com/liberation-data/desk/main/docs/screenshots/arrange.png)

<sub>The `examples/garage` sample, after Window → Arrange. Every screenshot below is that same sample — run it with `npm run example`.</sub>

```bash
npm install @liberation-data/desk
```

It is an ES module. CommonJS code, such as an Electron main process, can `require()` it too on Node 22.12
or later.

## Window manager defaults

A window opens filling the desk, over the ones already open, and keeps filling it when the browser
resizes; one that declares a [preferred size](#how-big-a-window-may-be) opens free, in unused space. Nothing is
laid out behind anyone's back.

**Window → Arrange** (⌥⌘A) lays the open windows out once: two side by side, three one tall and two stacked,
four a grid. After that they are ordinary windows. Move or resize one and only that one changes.

Drag a window by its title bar to free it where it sits. Drop it against the left or right edge and it takes
that half. Resize from any edge or corner, just outside the window's frame or on its border, so a scroll bar
against the window's edge keeps its presses. At the desk's edge, with no room outside, that side resizes from
just inside. Double-click the title bar, or press the green
control, to fill the desk and back.

Without a pointer, the same goes from the keyboard. `DeskCommands.moveWindow` and `resizeWindow` let the arrow
keys move or resize the key window, 10 px a step or 50 with Shift, held to the desk as a drag is. Return keeps
it, and Escape, or the page losing the focus, puts it back. A sheet opening, in the window or on the desk, ends it as Return
would, and the arrows are the sheet's. `snapWindowLeft` and `snapWindowRight` give it a half. Each is announced to a
screen reader. A mounted `Desktop` answers them; put them in the Window menu with keys, as the garage does
(⌥⌘M, ⌥⌘R, ⌥⌘[ and ⌥⌘]).

**Minimize** (⌘M, or the amber control) takes a window off the desk without closing it. It stays open and
stays loaded — the half-written message, the paused video, the request still running — and comes back to the
mode and the place it had. Its dock item still says it is open, with a hollow dot; the Window menu lists it
and says it is minimized. Choosing it anywhere brings it back, so there is no un-minimize to hunt for.

Windows survive the desk changing size. Unplug an external display and the ones you spread across it
are past the edge of the laptop screen, where nothing can drag them back — so they are brought in,
shrunk if they must be, and a window too small to be one fills the desk instead. Plug the display
back in and each goes out again exactly as it was. Move one yourself while the desk is small and
that is a decision, so it stays where you put it.

When more than one window has to be made smaller, the layout itself is gone — each was clamped on
its own, so windows that sat side by side now sit on top of each other — and they are laid out the
way **Arrange** would, for the screen there is now. The frames from the big screen are still
remembered, and come back with it.

A mounted `<Desktop>` watches its own size and does all of this. Without one, call
`desk.fitToStage()`: it returns which windows it `moved`, `squeezed` and `restored`.

Give the desk somewhere to keep layouts and windows come back the way they were left:

```ts
const desk = createDesk({ layouts: localLayoutStore('rides') })
```

A window you made small and moved to a corner opens small and in the corner next time; one you zoomed opens
filling the desk. It is remembered per kind of window, so `query#2` opens where `query` was left. If the desk
has shrunk since, the window is moved back on and made smaller, and opens filled if it would be too small to
use. Another window of a kind already open steps down and to the right of it, wrapping to the top-left at the
edge. Arrange and a frame passed to `open` are not remembered. `LayoutStore` is two synchronous functions,
`load(type)` and `save(type, layout)`, for keeping layouts somewhere other than this browser. What `load`
gives back is checked: anything that is not a layout, or a `load` that throws, opens the window as if nothing
were kept. A `save` that throws keeps nothing, and the window still moves.

Desk apps that share an origin share this browser's storage, so a split called `main` in one would open at
the other's size. Give each its own `storageScope` and what it remembers stays its own:
`createDesk({ storageScope: 'mail' })` (or `<DeskShell options={{ storageScope: 'mail' }}>`) keeps split sizes,
widgets in front and `useSetupProgress` under `desk.mail.…`, and `localLayoutStore(key, scope)` and
`localSetupStore(key, scope)` take the same scope. `desk.storageScope` reads it back, and
`widgetMenuItems(widgets, desk.storageScope)` and the `isWidgetInFront` and `setWidgetInFront` functions take
it as their last argument. Without one, the keys are as they always were. A person's own choices (scheme,
look, text size, theme, sounds) are theirs across the origin and are not scoped.
`deskStorageKey(scope, kind, name)` builds every key Desk keeps an app's state under.

## Use it

```tsx
import { createDesk } from '@liberation-data/desk'
import { Desktop, DeskProvider } from '@liberation-data/desk/react'
import '@liberation-data/desk/desk.css'

const desk = createDesk()

export function App() {
  return (
    <DeskProvider desk={desk}>
      <button onClick={() => desk.open('notes')}>Notes</button>
      <Desktop
        title={id => TITLES[id]}
        renderWindow={id => SURFACES[id]}
        empty={<p>Nothing open</p>}
      />
    </DeskProvider>
  )
}
```

Two windows onto the same thing are the same kind with different ids: `desk.openInstance('query')` gives
`query`, then `query#2`. `windowType(id)` says what to render; the whole id says which one it is.

A window's code can wait until the window opens, and each window loads and fails on its own:

```tsx
const RoutePlanner = lazyWindow(() => import('./apps/RoutePlanner'))
```

While it loads, that window says so and the rest of the desk carries on; if it cannot open, that window says
what went wrong and offers Reload, which tries the import again rather than remembering the failure.
`<Desktop loading={…} failed={…}>` replaces the wording.

`renderWindow` is called with a window's id. The desk never owns your content, and a window keeps its DOM
when focus moves, so scroll positions, carets and iframes survive. A press inside a window's iframe makes
that window key, as a press anywhere else in it does; so, unavoidably, does the frame's page focusing a field itself.

### How big a window may be

```tsx
<Desktop
  title={id => TITLES[id]}
  limits={id => (id === 'about' ? { maxWidth: 720, maxHeight: 560 } : null)}
  renderWindow={render}
/>
```

Most windows want the whole desk when filled and whatever they are dragged to when free, which is
what `null` says. A window whose content has a natural size — an About box, a short form — says so
and is never stretched past it, however it is filled, arranged or dragged; filled, it sits in the
middle of the room it was given rather than in a corner of it. `minWidth` and `minHeight` work the
same way. `fitContent` makes such a window as tall as its content, up to `maxHeight`, while it sits in the
middle, so a short form is not a tall window with room to spare under it; longer content scrolls inside it.

A window that only *likes* a size says that instead:

```tsx
const LIMITS = {
  chat: { preferredWidth: 860, preferredHeight: 820, minWidth: 480, minHeight: 400 },
  search: { preferredWidth: 480 },
}
<Desktop limits={id => LIMITS[windowType(id)] ?? null} title={title} renderWindow={render} />
```

`preferredWidth` and `preferredHeight` limit nothing: the window is dragged bigger, zoomed, filled and
arranged as any other. They are the size it opens at, free, where it covers no visible window: the nearest
such place to the middle of the desk, the same every time. If it would cover one wherever it went, it opens in
front of the focused window, a step down and to the right and whole on the desk. A minimized window uses no
space, and one that fills the desk uses all of it. On a desk too small for it and a margin around it, it opens
filling, and zoomed out of it later it takes its preferred size in unused space. The preferred size is held
between the minimum and the maximum; given in one dimension only, the window opens as big as the desk allows in
the other. Opening a window never moves or resizes another.

A frame or mode given to `open` comes first, then the place the window was left in, if the desk keeps layouts,
then a `size` given to `open`, centred, then this. So a free window in a URL opens at its preferred size, and
one the URL says fills the desk fills it. A window opened before the desk is measured opens filling, and takes
its place as soon as it is.

`createDesk({ limits })` says the same without React, and before `<Desktop>` mounts; `<Desktop>` then draws
those limits unless it is given its own, which replace them. Without `<Desktop>`, the desk also needs to be
told its size (`stage` or `setStage`): its `area` is the part to keep to, inside any padding and clear of a
dock. `openFrame` is the placement on its own, a pure function.

### On a large desk

A window that declares nothing opens filling the desk, which is right on a laptop and a sprawl on a 27-inch
screen. `defaultLimits` gives such windows a comfortable size instead, said once:

```tsx
import { WINDOW_SIZES } from '@liberation-data/desk'

<Desktop defaultLimits={WINDOW_SIZES.document} limits={id => LIMITS[windowType(id)] ?? null} … />
```

It is used only where `limits` gives `null`: a window with limits of its own keeps them, and About and
Settings keep Desk's. It is a preferred size like any other, so on a desk too small for it and its margin, as a
laptop's usually is, the window still opens filling. Left out, a window that declares nothing fills the desk, as
before, and `<Desktop>` clears any defaults set earlier with `desk.setDefaultLimits`, as its `limits` replaces the
desk's. `desk.setDefaultLimits(id => …)` says the same without React; return `null` to leave a window out.

`WINDOW_SIZES` is the scale to choose from, so apps' windows sit together rather than each at a size of its own:

| | Opens at | For |
|---|---|---|
| `WINDOW_SIZES.form` | 720 × 640 | a form or a settings window |
| `WINDOW_SIZES.document` | 960 × 820 | a document or a conversation |
| `WINDOW_SIZES.workspace` | 1280 × 900 | a graph, an editor, a table |

Each is a preferred size and limits nothing, so it can go anywhere limits do: `limits: id => WINDOW_SIZES.form`.

### What a window is looking at

```tsx
<Desktop
  title={id => TITLES[id]}
  note={id => (id === 'logs' ? 'GET /api/v1/admin/logs' : null)}
  renderWindow={render}
/>
```

`info` puts an (i) on the far edge of the title bar, opposite the controls — at the end on a Mac, at the
start on GNOME and Windows — holding what this window is. Every window that has one keeps it in the same place, so somebody who wonders what they are looking at always knows where to ask;
a window with nothing to explain has none. Explanation only, as with `InfoTip` — a warning belongs in the
window itself.

`note` puts a quiet line on the trailing side of a window's title bar: the request behind it, the file being
edited, how many rows were found. It is text, not a control — the title names the window, the note says what
this one is looking at, and in a narrow window the note is cut before the title is. Return null for a window
with nothing to say. Controls belong in `actions`, which sits after it. In a bar too narrow for them, the
actions fold behind a More button (⋯) whose popover lists them; choosing one closes it. They fold only once the
note has given up its room and the count its track, and come back when the bar is wide enough again or the text
smaller (HIG.md, Title bars).

A window whose content holds a real count — steps done out of steps declared, files imported out of files
chosen — reports it from inside, and the title bar draws a bar and "3 of 8" in its middle (at the end on GNOME, whose middle is the title):

```tsx
function Steps({ steps }) {
  const done = steps.filter(s => s.done).length
  const inTitleBar = useWindowProgress({ value: done, max: steps.length, label: 'Steps done' })
  return <>{!inTitleBar && <p>{done} of {steps.length} done</p>}{/* … */}</>
}
```

It returns whether a title bar took it, so the same content can draw the count itself on a page with no
desk. Report null while there is nothing to count. A bar is for something real to measure (HIG.md §7): a
single request's wait is a `Spinner`, never this.

A window with views of its own — tabs, say — describes whichever one is showing. The view reports its note and
its (i) from inside, in place of what `Desktop` gave the window:

```tsx
function Runs() {
  useWindowNote('/api/v1/runs')
  useWindowInfo(<p>Every run this world has made.</p>)
  return <RunList />
}
```

`null` or `undefined` leaves the window's own; `false` takes the note, or the (i), away. The window's own comes back when the
view unmounts, so switching tabs switches the title bar with them.

A view one step into its window, as a page a list led to on a phone, reports the way back:
`useWindowBack({ label: 'Settings', title: 'Maps', onBack })` puts "‹ Settings" before the title, as a button
read "Back to Settings", and makes the title the view's own until it unmounts or reports `null`. It returns
false outside a window, where the view draws its own way back.

## Touch: one window at a time

`<Desktop layout="auto">` (the default) reads the device. A touch screen that cannot hover gets
`fullscreen`: the key window fills the stage, the dock stays as the way to switch, and windows are not
moved or arranged. Windows you are not looking at stay mounted — their drafts, scroll positions and carets survive —
and are simply offstage and `inert`. A tablet with a trackpad reports a fine pointer, so it gets the
desktop. Pass `layout="desktop"` or `layout="fullscreen"` to decide for yourself.

On a phone, let the page run under the notch, the Dynamic Island and the home bar, and Desk keeps what matters clear
of them. Ask for the whole screen in the page's viewport tag:

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
```

The browser then reports the screen's safe area, and Desk reads it into four tokens:

| Token | From | On a desktop |
|---|---|---|
| `--desk-safe-top`, `--desk-safe-right`, `--desk-safe-bottom`, `--desk-safe-left` | `env(safe-area-inset-*, 0px)` | `0px` |
| `--desk-fold-left`, `--desk-fold-width`, `--desk-fold-top`, `--desk-fold-height` | the host, on an open folding phone | unset |

The fold tokens are the host's to set: the browser reports no hinge in CSS. A `Split` with `fold` meets the hinge
([On a folding phone](#on-a-folding-phone-at-the-hinge)).

In the fullscreen layout the stage adds them to its padding, so a framed window stands inside the safe area (its
sheet dims that window alone, as on a desktop), while the wallpaper runs under the system's bars. A bare window (`bare`, below) is the
app's whole screen, as a phone's app is: it stands inside the safe area with no other stage padding round it
(`--desk-inset-bottom` is still left at the bottom), and the stage paints the bands under the notch and the home bar
in the window's surface colour, dimmed with it while a sheet is open, so the two read as one. The window's box is the
safe area, so anything placed in it keeps clear: a sheet, an action sheet, a popover or a control's list. Toasts keep
clear of the tokens in either layout. The desktop layout reads none of them otherwise, and on a desktop they are
`0px`, so nothing there moves.

The tokens are the screen's, so they fit a stage that reaches the screen's edges. Where something stands between the
stage and an edge and keeps clear of the safe area itself, the stage doesn't keep clear a second time: Desk sets that
side's token to `0px` on the stage beside an overlay dock on that side, and an app does the same (`className`) for a bar
of its own across the top, say. An app that wants its own colour in a band, or its list to scroll under the home bar,
sets that side's token to `0px` on the stage too and pads its own content by the screen's inset, as
`padding-bottom: env(safe-area-inset-bottom, 0px)` (the token inside the stage is `0px` now). Then the window reaches
that edge, and so do the sheets, popovers and lists placed in it: keeping them clear there is the app's to do.

The text stays the desk's size on touch. A phone app that wants a phone's sizes asks for them with
`data-type-ramp="touch"` and titles its screens with `PaneHeader` `large` ([Inside a window: a pane](#inside-a-window-a-pane)).

Links work the same everywhere: a link opens the same windows, shown one at a time on touch.

### A phone app's main places: a tab bar

```tsx
import { TabBar } from '@liberation-data/desk/react'

<TabBar
  label="Mail"
  items={[
    { id: 'inbox', label: 'Inbox', icon: <InboxIcon />, count: 3, countLabel: n => `${n} unread` },
    { id: 'flagged', label: 'Flagged', icon: <FlagIcon /> },
    { id: 'outbox', label: 'Outbox', icon: <OutboxIcon />, count: 120, countLabel: n => `${n} waiting to send` },
    { id: 'settings', label: 'Settings', icon: <GearIcon /> },
  ]}
  value={place}
  onChange={setPlace}
/>
```

A phone app's two to five main places, in a capsule of glass floating over the content at the bottom, clear of the home
bar and the screen's sides; from 600px wide (Material's line between a compact window and a medium one: an open folding
phone, a tablet, a phone on its side) a rail at the inline start, its labels under the icons, on the right in a
right-to-left page. It is a media query, no script: `layout` is `'auto'` by default, and `'rail'` or `'bar'` fixes
either way at any width.
The rail is for a phone on its side, an open fold or a tablet: on a desktop layout, a Desk window on a pointer device,
the same places are a `Sidebar`.
It is navigation, as `Sidebar` is, not tabs: each place is a whole screen, not a view under a strip, so it is a `<nav>`
named by `label` with a list of buttons, the current one `aria-current="page"`. Choosing the current place again calls
`onChange` again, so an app can take that screen back to its top. It is one tab stop, on the current place; the arrows
move the focus without choosing (Left and Right along the line, swapped right to left; Up, Down, Home and End in the
list's order, on the bar and the rail alike), and Return or Space chooses.

An icon is the app's own, drawn at 24px in `currentColor`, and decorative: the label names the place. A `count` is
drawn over the icon's corner, "99+" past 99, none at 0; a screen reader hears it after the name, and the name stays the
place's alone, so a voice command or a host's assistant finds it by the same name whatever the count. It is heard in
the app's words: `countLabel` is given the whole number (120, not 99+) and returns them, "120 waiting to send". Desk
has no words of its own for what a place counts, in English or any other language, so without `countLabel` the number
alone is heard ("Outbox, 120"), as the Dock's badges are: give it, in the app's language, wherever a count is shown. On the bar a label keeps to one line, cut with an ellipsis if it
must be (the bar's height stays known, below, and the whole name is still what a screen reader reads); in the rail it
wraps to two. The current place is an opaque tint of the accent with its label heavier and its icon in the accent, so it
is not told by colour alone. The glass is the surface at 90%, blurred: thicker than the menu bar's 70% because a
list's words scroll under it, and where a WebView draws no blur (no compositor, saving power) they show through as no
more than a shadow (1.35:1), never as words over the labels. It is the opaque surface in a browser without
`backdrop-filter` and under less transparency, and Canvas with the current place in
the highlight in forced colours. It is the same in every look: it is the app's navigation, not the platform's chrome.

The bar floats over the content, so content keeps room for it: pad the bottom of what scrolls by
`var(--desk-tab-bar-room)` and its inline start by `var(--desk-tab-bar-room-start)`. While a bar is drawn the first is
its height, its distance from the screen's bottom and a gap, and the second `0px`; while it is a rail, the other way
round; with none drawn, or only one in a `hidden` view, both `0px`. They are set on the Desk window the bar is in, so
only that window's content and scrollers keep the room: another window on the desk keeps `0px`, and so does the page.
A bar in no Desk window (an app drawn without Desk's windows, the bar over everything) sets them on the root instead.
The stage, which holds the windows and scrolls them on a narrow screen, keeps clear of a bar in one of them by its own
scroll-padding. The toasts are portalled outside every window and fixed to the screen, as the bar is, so they stand
above a bar drawn in any window by themselves (not beside a rail, at the screen's other end, nor for one in a window
Desk keeps hidden). They are measured from the screen's edges (set the touch ramp on the root, as a phone app does),
so a list that scrolls under the home bar gets exactly the room, and one standing in the safe area a little more. The bar keeps clear of the home bar even where the app has set `--desk-safe-bottom` to
`0px` on the stage to run its list under it. `--desk-tab-bar-height`, `--desk-tab-bar-rail-width`,
`--desk-tab-bar-opacity` and `--desk-tab-bar-inset-*` are the parts.

The padding and the scroll-padding do two jobs, and a list under the bar wants both. The padding, on the content, gives
the scroller the room to scroll its last rows up out from under the bar; scroll-padding can't scroll past the content's
end, so it needs that room. The scroll-padding, on what scrolls (the scroll container, not its content), makes what Tab focuses, or a
link or a find scrolls to, stop clear of the bar rather than behind it (WCAG 2.2's Focus Not Obscured): without it a
row tabbed to can land under the glass. Desk's own scrollers take it by themselves: the page, a window's body, a
`Pane`'s body, the narrow stage, a thread, a table, a sidebar and an outline, and beside the rail those that fill the
screen from its edge (the page, a window's body, a `Pane`'s body, the stage). A scroller of the app's own takes it the
same way (the inline start only where it reaches under the rail):

```css
.my-list {
  overflow: auto;
  padding-block-end: var(--desk-tab-bar-room);         /* the last rows scroll clear */
  scroll-padding-block-end: var(--desk-tab-bar-room);  /* a focused row stops clear */
  padding-inline-start: var(--desk-tab-bar-room-start);
  scroll-padding-inline-start: var(--desk-tab-bar-room-start);
}
```

`npm run check:tabbar` lays it out in Chrome, and tabs down a list under the bar and beside the rail.

Put the `TabBar` after the content it switches, so Tab reaches the content first and the places last, on the bar and the
rail alike. In a Desk window, put it inside the window, after its `Pane`: the window's sheets then cover it, where a
bar outside the window would lie over their foot.

## Dock

![The Window menu open over a filled window, with the dock beside it](https://raw.githubusercontent.com/liberation-data/desk/main/docs/screenshots/menus.png)

<sub>The dock on the left, with a badge and stacks; the Window menu listing what is open.</sub>

```tsx
import { Dock, dockItem, dockSeparator, dockStack } from '@liberation-data/desk/react'

<Dock
  entries={[
    dockItem({ id: 'rides', label: 'Rides', icon: <RideIcon /> }),
    dockItem({ id: 'service', label: 'Service', icon: <WrenchIcon />, badge: 2 }),
    dockSeparator('stacks'),
    dockStack({ id: 'plan', label: 'Plan', items: [routes, weather, calendar] }),
  ]}
/>
```

An item opens the window with its id (or `window`), and shows a dot while that window is open. A stack fans
its items out toward the desk and previews the first four icons, drawn larger than one glyph; given an `icon` of
its own, it is drawn the size of an item's. A host's dock previews an app's stack from its members' `image`s, 2×2,
even when the stack has an `image` of its own; that one (else the stack's initial) when none of the first four has
one. `onSelect` replaces opening a window.

`side` puts the dock on the `left` (the default), `right` or `bottom` of the desk. Left, because a bottom
dock takes height from every window — which is what a laptop has least of — and on a Mac it sits on top
of the real one.

The dock is one tab stop: arrow keys move along it (Up and Down when it stands at a side; Left and Right along the
line at the bottom and in a stack, swapped under `dir="rtl"`), Enter opens,
Escape folds a stack away and returns focus to it. `onStackOpenChange(open)` says `true` as a stack opens (its
panel on the page, not yet painted) or an item's or stack's menu does, and `false` as the last one closes or the dock goes, nothing between stacks
or as a menu takes over from a stack's panel or another menu, or a stack's panel from a menu,
for a host whose page sits under its apps' views to lift it meanwhile. `onHoverChange(hovered)` says `true` as the
pointer comes over the dock or keyboard focus (focus-visible) lands on one of its items, and `false` once neither
holds or the dock goes; moving along the dock says nothing, and a touch is not a hover. Such a host lifts its page
meanwhile too, so an item's tip and the magnified item, which reach toward the desk, are drawn whole.

A dock never runs past its panel. When its buttons don't fit, they grow smaller, from `--desk-dock-size` down to
`--desk-dock-size-min` (both 48 px, so an app's dock never shrinks; a `HostShell` dock starts at 56 px), and then the
items named in `fold` go, from the last, into one **More** stack at the first folded one's place, named "More, 5
items" and drawn with its count. The dock reads both sizes from its parent, through an element drawn at them, so either
may be any length (`rem`, `calc()`, `var()`); `--desk-dock-size-min` is `var(--desk-dock-size)` by default, so a dock
whose app sets a larger size keeps it. A size that draws nothing (unset, or a page without `tokens.css`) leaves the fit off. A host whose dock shows one workspace's items at a time passes `foldKey` (the
workspace's id): the dock refits at once when it changes, and More stays one stack while it holds. Without `fold` nothing folds. `HostShell` folds the front workspace's own items
(with `dockWorkspaces`, the host's among them while the primary is in front), never a workspace or Workspaces.

With `placement="overlay"` (the default) it floats over
its positioned parent and makes its own room: a `<Desktop>` beside it starts where the dock ends, so no
window opens underneath it. That needs the dock and the desktop to be siblings; composed any other way,
set `--desk-inset-bottom` (or pad the stage) yourself.

### Keeping things in the dock

```tsx
<Dock
  entries={[
    ...fixed,
    dockSeparator('kept'),
    ...kept.map(app =>
      dockItem({
        id: `app#${app.id}`,
        label: app.name,
        icon: <AppIcon app={app} />,
        movable: true,
        contextMenu: () => [menuAction('Open', () => desk.open(`app#${app.id}`)), menuAction('Remove from Dock', () => unpin(app.id))],
      }),
    ),
  ]}
  pins={{ accepts: 'app', onPin: (drag, before) => pin(drag.payload, before), onMove: (id, before) => move(id, before) }}
/>
```

The dock does not store what is kept; the app does, beside its other preferences, and passes it back as
entries. Drop something the dock `accepts` on it to keep it: on the dock it goes at the end, on a `movable`
item it goes in front of that one, and the fixed items are never split. A `movable` item can be carried along
the dock to a new place. `contextMenu` gives any item a right-click menu; an item that is `disabled` but has
a menu stays reachable, so something that can no longer open can still be removed.

A stack can be kept the same way: `dockStack({ …, movable: true, contextMenu })` takes drops, is carried
along the dock, and offers its own right-click menu.

## Widgets

Glances on the desk itself, for state that is always there and is not worth a window: what is loaded, a
job's progress, a connection. Each opens the window it is about, which says the same in full.

```tsx
const widgets: Widget[] = [
  {
    id: 'due',
    label: 'Service',
    content: <><Led color="amber" /> 2 jobs due</>,
    onSelect: () => desk.open('service'),
  },
  { id: 'distance', label: 'This fortnight', content: <b>231 km</b>, onSelect: () => desk.open('rides') },
]

<Desktop title={id => TITLES[id]} renderWindow={renderWindow} widgets={widgets} />

// The Window menu: "Widgets in front", a tick for each.
{ id: 'window', label: 'Window', items: () => [
  menuCommand('Arrange', DeskCommands.arrange, { shortcut: 'mod+alt+a' }),
  ...(widgets.length ? [menuSeparator(), ...widgetMenuItems(widgets)] : []),
] }
```

They stack in a corner of the desk, `top-right` unless `widgetCorner` says `top-left`, `bottom-left` or
`bottom-right`, in the order given, clear of the dock wherever `<Desktop>` does. Each is as tall as its content
and `--desk-widget-width` (200px) wide; more than the desk is tall scroll. A desk 640px wide or less, or 400px
tall or less, and the one-window-at-a-time layout, show none.

**Behind the windows** is where they are, on the desk surface. `widgetMenuItems(widgets)` gives the Window
menu a "Widgets in front" header and a checkable item for each (`menuitemcheckbox`); a tick keeps that widget
in front of the windows, in a frame of the dock's glass around an opaque surface, and nearest the corner, ahead of
those behind; it is remembered in this browser under `desk.widgets.<id>` (`desk.<scope>.widgets.<id>` with a
`storageScope`, passed as the last argument). `isWidgetInFront(id)`, `setWidgetInFront(id, front)` and
`useWidgetsInFront()` read and change the same choice; the hook takes the desk's scope itself.
It returns nothing when there are no widgets, so the section goes with them. Window → Arrange leaves the corner of
the widgets in front to them, taking a column or a strip along the edge, whichever leaves the windows more room,
and the strip stops where the widgets behind begin, so the windows cover those whole; widgets behind take nothing.

With `onSelect` a widget is a button, so its `content` holds no controls of its own; without it, it only
shows. `label` says what it is: it is read before the content and not drawn, so don't repeat it there; it is
also the widget's name in the Window menu. A widget behind the windows that a window covers is `inert`, so Tab
and a screen reader pass it by; one with no window over it, or kept in front, can be reached. Those that can be
clicked are one tab stop, with the arrow keys along them; Escape goes back to the key window. A widget taken
away while it has the keyboard hands it to the next one, or to the key window, and so does one a window comes
over.

Nothing is read out as content changes. `announce` is said, politely, when it changes: give it for what
somebody would want to hear, such as "Backup finished", and not for every percent of the way there.

## Inside a window: a pane

```tsx
import { Button, InfoTip, Pane, Toolbar } from '@liberation-data/desk/react'

<Pane
  label="Log"
  header={
    <Toolbar
      label="Log controls"
      trailing={<><Button onClick={pause}>Pause</Button><Button onClick={load}>Refresh</Button></>}
    >
      <TextField className="desk-grow" label="Filter" value={filter} onChange={…} />
      <InfoTip label="About these logs">This process only, and nothing that survives a restart.</InfoTip>
    </Toolbar>
  }
  footer={<p>{lines.length} lines</p>}
>
  {lines.map(line => <LogLine key={line.id} line={line} />)}
</Pane>
```

A window is a fixed height, so something inside it has to give. A pane fills the window and scrolls only
its middle: the toolbar and the footer stay where the pointer left them, and the window itself never
scrolls. Name the pane and the scrolling part can be reached and scrolled from the keyboard. `bodyRef` and `onScroll`
hand over the scrolling element itself, for a view that follows its own tail.

`Toolbar` is one aligned row — every control on the same centre line whatever its own height, `trailing`
pushed to the end, and `className="desk-grow"` on the one item that should take the spare room.

A pane that titles itself and holds a page of content, rather than a table or a log, takes a `PaneHeader`
and `padded`:

```tsx
<Pane padded header={<PaneHeader title="Keys and connections" actions={<Button onClick={load}>Refresh</Button>} />}>
  <p>Keys are kept in this world and never leave it.</p>
  <Section title="Handlers" actions={<Button>Add</Button>}>…</Section>
</Pane>
```

`PaneHeader` puts the title and what acts on the whole pane on one line, at the title size. A control that belongs
right beside the title, such as an Add (+), goes in `beside`: after the heading rather than inside it, so the heading
is named by its title alone. `padded` keeps
the HIG's 16px clear edge and spaces the children with a gap, so none of them sets a margin. `recessed` puts the
scrolling part on the recessed ground (`--desk-recess`), for white cards or a white list that stand on it, such as a
reading pane's messages; the header stays on the band. `Section` is a
titled group inside it. Text that is not body text picks a step of the scale by class — `desk-text-small`,
`desk-text-caption`, `desk-text-muted` — and the sizes themselves are tokens (`--desk-text-body`,
`--desk-text-title`, …), so a window that has to differ does it by token, on purpose.

A phone app asks for a phone's sizes with one attribute, `data-type-ramp="touch"`, on `<html>` or on any element it
should size: body 17 instead of 14, up to a large title of 34 instead of 30 (caption 13, small 15, body 17, lead 20,
title 22, display 28, hero 34), each still times the person's text size. The controls grow with it: the two control
heights, `--desk-control-height` and `--desk-control-height-small`, are a phone's 44 and 34 instead of 28 and 22, times
the text size too (66 and 51 at 150%), so a button, field, pop-up button, segmented control, token field, chip or
disclosure keeps room round its words at every size, and a toolbar or a pane's title band grows to hold them. Nothing
turns it on by itself, not the fullscreen layout nor a touch screen, so an app that doesn't ask looks as it did. A phone's screen titles itself with
a large title, in the content rather than on a band: `PaneHeader` `large` draws it at `--desk-text-hero`, bold, with
`beside` and `actions` on its line.

```tsx
document.documentElement.dataset.typeRamp = 'touch'   // or <html data-type-ramp="touch"> in the page

<Pane header={<PaneHeader large title="Inbox" actions={<Button>Edit</Button>} />}>…</Pane>
```

A list that can be refreshed takes `pull`: pulling it down past its top, on a trackpad or a touch screen, refreshes it.

```tsx
<Pane label="Inbox" pull={{ label: 'Checking for new mail', busy: checking, onPull: check }}>
```

Set `busy` in `onPull` itself. The list stays down with a spinner until it is false again, and `label` is read aloud. While
`busy` is true for any other reason nothing is drawn, and no pull counts. A scroll that arrives at the top is never a
pull, nor are a mouse wheel's notches. Nothing on the screen says it is there, so keep a Refresh or a menu command too.
A list that scrolls itself takes the hook: `const mark = usePull(list, pull)`, with `{mark}` drawn right before the
scroller, in the same parent. The parent must have no `gap`, and is `overflow: clip` while the list is
drawn down. The browser's own bounce is off, unless the list sets its `overscroll-behavior-y`. A page without React watches the scroller itself with
`watchPulls(element, { onMove, onPull, onCancel }, { ready })`, and draws what it is told.

Text that is read at length, such as a document's section, an answer or a report, lies on a `Page`:

```tsx
<Pane label="Field guide">
  <Page fill label="Finding water">
    <h2>Finding water</h2>
    <p>Follow the birds at dusk; they fly toward water.</p>
  </Page>
</Pane>
```

A window's surface takes the theme's colour, which is right for chrome and tiring behind paragraphs. A
page is a sheet on a neutral ground of its own, `--desk-page`: a shade off the window in a light theme
and a terminal's grey in a dark one. A trace of the accent is mixed into it, `--desk-page-tint`, so the
sheet belongs to the theme it is read in; set that to `0%` for the neutral alone. `fill` makes it at least as tall as the room it is given, so a short
section is still a whole sheet.

A page of forms, cards or settings keeps to a column on a large desk rather than running edge to edge:

```tsx
<Pane padded label="Account">
  <div className="desk-content">…</div>   {/* or <Content>…</Content> */}
</Pane>
```

`.desk-content` is at most `--desk-content-max` wide (60rem, times the text size), centred with even margins
in a wide window, filling a narrow one, with `--desk-space-5` either side (none in a padded pane, which already
keeps the edge clear). `data-measure` (`<Content measure>`) holds running text to `--desk-measure` (68ch)
instead. Both are tokens, so a theme can change them. It is opted into, because a table, a log, a graph or a
canvas should still run edge to edge. Desk's own About, Settings and `Thread` use it.

### Two sections of one app: a split

```tsx
import { Split } from '@liberation-data/desk/react'

<Split side={<Catalogue />} remember="studio.explore">
  <Canvas />
</Split>
```

A picker and the canvas it fills, or a list and its detail, are one app, so they are one window. Two windows
placed side by side drift apart and can be pulled apart. In a split they open, close and move together, and
only the edge between them moves. Drag the edge, or focus it and use the arrow keys. Home makes the side
section as narrow as it goes, and Enter or a double-click puts it back. With `remember`, the width is kept
in this browser, so the section opens the way it was left (under the desk's `storageScope`, if it has one).

`size` is where the side section starts (280px), `min` the narrowest it goes (200px), and `max` the most of
the window it may take (`50%`), so a width remembered from a big screen still leaves room on a
small one. `size`, `min` and `max` are each a `SplitSize` (`max` may be any other CSS length too, such as `"30rem"`): a number is px, as it always was; `"50%"` is that much of
the split, and follows the window as it resizes (a chat at half the window beside a reader, `size="50%"`); and
`"200sp"` is px at 100% text that grow with the text size chosen in Appearance, as Desk's text does, so a side
panel's `min="200sp"` that holds its rows at 100% still holds them at 150%, and a `max="320sp"` beside it grows with it (named for Android's sp; not rem, which
Desk's text size doesn't change). A plain number never grows with the text. Dragged or stepped, the size
is remembered as drawn, within `min` and `max`, in the unit of `size`, so a fraction goes on following the window (reset, `size` itself is; under a `max` in other CSS an arrow key at the most stores a step past it, which CSS caps); a number remembered by an
earlier version still opens as px. The edge tells assistive technology the size as drawn, in px, and the most it may take: `max` where that is in px, % or sp (or the split's length where that is less),
else the split's own length (other CSS, such as `calc()`, is left to the browser, and the size is then read from the panel). A remembered width below `min` opens at `min`, so raising `min` keeps people who sat at the old
narrowest there. `sideScrolls` says the side section scrolls, as a long `Sidebar` does: a classic scroll bar's room
(Windows', GNOME's with overlay scrolling off), measured on the side's own scroller (its `Sidebar`, else the panel's
first element), is added to `min`, so what `min` was chosen to hold still fits once the bar shows (side by side only;
nothing where bars are drawn over the content). Once seen it is kept, so
widening the panel until it no longer scrolls doesn't narrow it again. A `Sidebar` that is a section's own child fills
the rest of its height, its recess down to the section's end however short its list, and a long one scrolls itself. `at="end"` puts the side section on the
right. Under `dir="rtl"` the sections are mirrored, `at="start"` on the right, and so is the edge: it follows the
pointer, and the arrow pointing away from the side section widens it. The direction is read as each drag or key
begins, so a `dir` changed later is followed; the size kept and announced is the same either way. `orientation="vertical"` puts one above the other instead, such as an
editor over the results it runs: `at` is then the top or the bottom, the sizes are heights, and the edge moves up
and down. Dragging from one section to the other is the ordinary
`useDragSource` and `useDropTarget` (see [Dragging between windows](#dragging-between-windows)), which
works the same inside one window. The garage sample's Workshop window is Service beside Rides.

`fixed` is an edge that doesn't move, for panes a layout places itself: no edge to grab, focus or announce (no
separator), no keys and no resize cursor. `size`, within `min` and `max`, places it, and `remember` is ignored.
`gap` (px) with `fixed` leaves an empty strip that wide between the sections, where the 1px line would be: no line is
drawn, and what is behind the split (the window's ground) shows; in forced colours, where both sections are `Canvas`, a 1px
`CanvasText` line runs down its middle. A `gap` on an edge that moves is ignored, as that
edge needs its line to grab.

#### On a folding phone: at the hinge

`fold` puts the edge at an open folding phone's hinge: the sections meet it exactly, and its width is left empty. It
is fixed, as `fixed`. Where the hinge is comes from the host, which reads it natively and sets four tokens, in px from
the viewport, as the Viewport Segments API and Jetpack WindowManager give them:

| Token | What | Without a hinge |
|---|---|---|
| `--desk-fold-left`, `--desk-fold-width` | a hinge from top to bottom, the sections side by side | unset |
| `--desk-fold-top`, `--desk-fold-height` | a hinge across, with `orientation="vertical"` | unset |

```js
// On the web: the Viewport Segments API (window.viewport.segments), where the browser has it.
const place = () => {
  const [first, second] = window.viewport?.segments ?? []
  const root = document.documentElement.style
  for (const token of ['left', 'width', 'top', 'height']) root.removeProperty(`--desk-fold-${token}`)
  if (!first || !second) return // one segment: no hinge, or folded shut
  if (second.left > first.left) {
    root.setProperty('--desk-fold-left', `${first.right}px`)
    root.setProperty('--desk-fold-width', `${second.left - first.right}px`)
  } else {
    root.setProperty('--desk-fold-top', `${first.bottom}px`)
    root.setProperty('--desk-fold-height', `${second.top - first.bottom}px`)
  }
}
place()
addEventListener('resize', place) // the segments change with a resize
// In Capacitor: the same four tokens, from a plugin that reads Jetpack WindowManager's FoldingFeature bounds each
// time the posture changes. Those are physical px from the app window's corner: less the WebView's own place in that
// window (where the app isn't edge to edge), then divided by devicePixelRatio.
```

```tsx
<Split side={<Mailboxes />} fold>
  <Message />
</Split>
```

The section before the hinge ends at it and the one after starts past it, whichever side the side section is at and
whichever way the layout reads (a hinge is where it is, so under `dir="rtl"` the side section at the start is the one
on the right of it); `min` and `max` don't apply there. The split measures where it starts in the viewport, as it and
the viewport resize, as anything around it scrolls, as an animation or transition ends (a sheet it opened in has slid
into place) and as a window frame around it moves, so it may start after a sidebar, inside a framed window, or inset
by the safe area. A hinge outside the split, or across one of its ends (the split in a window on one screen only), is
no place for the sections to meet: it is drawn at `size` with its line. Set the tokens on the root's own style (or in a rule after Desk's CSS, which declares them unset): the split reads them in CSS, so
setting or changing them needs no other call. Where the screen folds with no gap (a width of `0px`), the 1px line is
drawn over the crease, so two sections of one colour still read as two; where the hinge has width, the strip is empty.
Without the tokens (a desktop, a phone that doesn't fold, or one folded shut) the split is drawn at `size` with its
line, as `fixed`.

`InfoTip` is an (i) holding what the view would explain if asked, so a window does not open with a
paragraph everyone reads once. Explanation only: a warning belongs in front of people, not behind a
disclosure.

## Controls

Each control is in the [component catalog](https://liberation-data.com/desk/catalog/), drawn live in every state it
has (empty, disabled, loading, error, long text, right to left, focus), with switches for light and dark, the look
and the theme, and the HIG rules it follows linked beside it. The catalog is built from `main`, so it shows the
components as they are there, which may be ahead of the latest release.

```tsx
import { Button, SegmentedControl, TextField, Toggle } from '@liberation-data/desk/react'

<Button intent="default" onClick={save}>Save ride</Button>
<SegmentedControl label="Filter by bike" options={BIKES} value={bike} onChange={setBike} />
<Tabs label="Garage" tabs={VIEWS} value={view} onChange={setView}>{view === 'rides' && <Rides />}</Tabs>
<Toggle checked={metric} onChange={setMetric} label="Kilometres and metres" description="Off shows miles" />
<TextField label="Wheel size" value={wheel} onChange={e => setWheel(e.target.value)} error={wheelError} />
```

Each control carries its own behaviour and accessibility; the look comes only from tokens, and there are few
style props on purpose. `intent="default"` marks the one action a view leads with; `intent="tinted"` is a
secondary action beside it, as a phone draws one: the accent's words on a pale fill of the accent, with an edge
in the accent that holds 3:1 on every opaque ground, for any accent, light and dark. A browser without relative
colour keeps the pale fill but a normal button's words and edge. It is never the default, and forced
colours draw it as a normal button. `quiet` recedes beside the content, and `destructive` is filled in the bad
colour. A segmented control is one
tab stop whose arrow keys move the selection past disabled options (Left and Right along the line, swapped under
`dir="rtl"`), and Home and End go to the first and last.
Two to five options is best; a filter row may have more, and those that don't fit scroll sideways, the
selection kept in view. An option whose label is shorthand, "Chat (6)", says something fuller with
`accessibleLabel`, "Chat, 6 matches". Its selection is a raised thumb, lighter
than the track on a dark ground and on a light one, which slides to the option chosen. Tabs look similar and are not the same
thing: a segmented control chooses a value and what it governs stays on screen, while tabs switch the view
beneath them, which sits in a panel the selected tab names. The selected tab is marked by an indicator the
width of its label, which slides to the tab chosen (not under reduced motion), and by its label in ink and bold;
each label keeps its bold width, so choosing a tab never moves the row. Left and Right step along the strip as it
reads, swapped under `dir="rtl"`; Home and End go to the first and last tab. `actions` puts controls for the whole window,
such as Refresh, at the end of the strip, so a window with tabs needs no header row above them. A tab that
can't be chosen yet takes `disabled`, or a string saying why (`disabled: 'Waiting for the aerial photo'`),
which a screen reader hears and a pointer sees on hover. A toggle is a `switch` for settings that
apply at once — a checkbox is for one that waits for Save. A text field always has a label (`labelHidden`
keeps it for screen readers), and an `error` marks it invalid and replaces the help text. A choice group
is the handful of cards a setup step turns on — an icon, a label, a line of why — with native radios
underneath, so it is one tab stop and the arrow keys move the choice. A radio group stays the choice in
Settings, even between pictures: an option's `picture`, a thumbnail or an icon, sits in a small square
before its label, and clicking it chooses.

```tsx
<Disclosure label="Filter" open={open} onOpenChange={setOpen}
            summary={tag && <Chip onRemove={() => setTag('')} removeLabel="Clear the tag">tagged {tag}</Chip>}>
  {the filter fields}
</Disclosure>
```

A disclosure folds the settings most people leave alone behind one line, and its `summary` says what they
are set to: a chip for each one off its default, so the folded line is never a mystery. The body stays
mounted while folded, so a field keeps its value. Folded, its caret points along the line, so left in a right-to-left
page or subtree; open, it points down. A chip is one thing that is set or chosen; with `onRemove`
it ends in a × that takes it away, named by `removeLabel`.

```tsx
import { TokenField } from '@liberation-data/desk/react'

<TokenField<Person> label="To" value={to} onChange={setTo}
  parse={parseAddresses}                         // text → items: "Ada <ada@x.org>, alan@x.org" is two
  format={p => p.name || p.address}              // the token's label
  fullText={p => `${p.name} <${p.address}>`}     // shown on hover and focus, and what editing starts from
  validate={p => (isAddress(p.address) ? null : 'Add the part after the @.')}
  suggest={text => contacts.search(text)}        // may be async: a later keystroke wins
  suggestionDetail={p => p.foundAs}              // optional: a suggestion's second line ("Mum (Robin Sample)"); '' for none
  suggestionIcon={p => <Avatar name={p.name || p.address} size="small" decorative />} // optional: a picture before each suggestion, 24px, never read
  tokenTint={p => p.colour}                      // optional: a CSS colour per token (the initials circle's), or undefined
  markMatch                                      // optional: the typed letters marked in each suggestion
  tokenMenu={(p, token) => [menuAction('Copy address', …), menuAction('Remove', token.remove)]}
  copyText={items => items.map(fullText).join(', ')}
  itemKey={p => p.address}                       // optional: what makes an item the same one when the app makes it anew
  accept={items => items.every(p => isAddress(p.address))} /> // optional: whether tokens dropped from another field may come in
```

A token field holds a list of people or things typed into one field, as a mail app's To and Cc do: each item
becomes one block. Return, Tab, a comma or a semicolon, a suggestion chosen, leaving the field, or a command that
acts on the form (one the app marks `endsEditing`, e.g. Send: see the responder chain below) makes a token of the
text, and pasting several items makes several. **What is committed is exactly what the person chose:** the
suggestions open with nothing highlighted, the arrows only move the highlight, which clears when the text changes,
and only Return or Tab on a highlight, or a click, takes a suggestion; hovering one only shows it, and a separator,
leaving the field, or Escape and then leaving keeps the text as typed. Nothing is ever completed inline. Tab still
moves on after it commits; only Return keeps the focus. A bad item stays a token, in the bad colour with a mark,
its reason under the field and in its description. `tokenTint` tints a token with its item's colour: Desk sets it as
the token's `--desk-tint`, which only the fill reads (its drop bar, drag light and focus ring keep the app's accent),
a pale fill that keeps the label and × at 4.5:1 in light and dark for any hue; a bad token is never tinted, a selected
or focused one shows Desk's own selected fill and focus ring, and a forced palette, a colour the browser can't read or
a browser without relative colour leaves the chip's own surface.
Backspace at the start of the text selects the token before it
and a second removes it; the arrows move between tokens and the text (Left and Right along the line, swapped under
`dir="rtl"`; from typed text, by the text's own direction), Shift with them (or a press on the field's
ground carried across) selects several, and Delete, Cut and Copy act on the selection, Copy putting `copyText`'s
plain text on the clipboard. Return or a double-click edits a token in place. Its menu opens on a right-click, a
long press, the Menu key or Shift+F10. A token dragged moves within its field, or to another field with the same
`dragType` (`TOKEN_DRAG` unless set; `null` turns dragging off): the field it lands on asks `accept` with the
carried items, if given; refused, both fields stay as they were and it says "Can't add that here." Accepted, it
inserts them and, once it has redrawn with them, calls the `TokenDrag` payload's `take`, which removes them from where they came from. The payload's `ids` say which tokens were
carried, so of two equal tokens only the dragged one goes, and `take` removes only those still there. A field refuses a drop with `accept`; a target that takes the change but doesn't keep it still takes the tokens from their source. A token's
menu gets `token` (`remove()`, `replace(items)`) bound to that token alone, never to an equal one beside it. A
token's edit, the selection and the focus follow the token itself as the value changes from outside: moved, it
keeps them; removed, its edit ends with nothing put back (its changed text moves into the field's text if that is
empty, else it is dropped and announced). A suggestion shows `fullText` under its label when the two differ;
`suggestionDetail` gives a line of the app's own instead (how the person was found, the address alone), `''` none,
and `undefined` keeps `fullText`. `suggestionIcon` draws a picture before each one, an avatar's photo or initials (a small `Avatar`, `decorative`),
24px at the default text size and hidden from assistive technology, so an option's name stays its label and its second line. `markMatch`
marks the typed letters, the first match of the trimmed text in any case, in bold in the row's own ink, cut from
plain text and never read as HTML. As the list opens and its count changes, the field says it politely: "4
suggestions", "1 suggestion", or "No suggestions" when a search finds none. Typing on says nothing while the count
stays the same; the list reopened, or asked for with Down, says it again. For an app that makes its items anew each time, `itemKey`
says what makes one the same; without it, the same object, then the same place, decide. Fields pass tokens to each other under one
`DragProvider` (a `DeskProvider` is one); a field with none above it still reorders its own.

```tsx
<CodeBlock language="shell" label="Install" code="npm install @liberation-data/desk" />
<CodeBlock language="python" code={snippet} highlight={(code, language) => <Highlighted code={code} language={language} />} />
```

A code block is code people copy: a snippet to paste into a program, a command to run. It keeps its lines
and scrolls sideways, since a wrapped command reads as two, and it is a named region that takes focus, so it
scrolls from the keyboard. Copy sits in its corner and says Copied for a moment, politely announced; where
the page has no clipboard it selects the code and says which keys copy it. `language` is `python`,
`typescript`, `javascript`, `kotlin`, `yaml`, `shell`, `json` or `text` (the default), and the built-in
highlighting marks comments, strings, keywords, numbers and the keys of YAML and JSON, in
`--desk-code-comment`, `-string`, `-keyword`, `-number` and `-key`, each 4.5:1 on the block's ground in
light and dark. It is a reading aid, not a parser, and it builds React nodes, so code is always text, never
HTML. A host with a highlighter of its own passes `highlight`, which is used instead.

```tsx
<CodeBlock label="Install" variants={[
  { value: 'pip', label: 'pip', language: 'shell', code: 'pip install desk' },
  { value: 'uv', label: 'uv', language: 'shell', code: 'uv add desk' },
]} />
```

The same code in several forms (an install with pip or uv, a client in two languages) is one block with
`variants`. Their tabs, a small segmented control, sit in a bar across the top of the frame with Copy at its
other end, so the choice and the code read as one card rather than a control above a box. The tabs are one
tab stop and the arrow keys move between them; Copy copies the variant shown. The block keeps its own choice
unless `value` and `onValueChange` hold it, and `label` then names the tabs instead of being drawn.

## Waiting

```tsx
import { Loading, Spinner } from '@liberation-data/desk/react'

<Spinner label="Saving the ride" />                      // inline: beside a control, in a toolbar
<Loading label="Asking the weather service"              // a view with nothing else on it yet
         slow="It answers slowly on a Friday. The garage works without it." />
```

A wait says so within a moment, and if it goes on it says more. `Spinner` is the mark on its own — its
label is read aloud rather than drawn, because inline the thing it sits beside has usually said it already.
`Loading` fills the space the content will take, names what is on its way, and adds `slow` once the wait
passes three seconds, which is where a spinner alone stops being an answer.

There is no determinate bar for a wait, and that is deliberate. A bar needs a fraction the browser can actually see,
and one request whose progress the server never reports has none — a bar drawn over it invents the single
number it exists to report. Work that has real steps has them named instead, in order, with the
[setup assistant's](#setup-assistant) `Checklist`, and a window holding a real count puts it in its title bar
with [`useWindowProgress`](#what-a-window-is-looking-at).

Each is one `role="status"`, and `slow` arrives inside that same region so a screen reader hears the
explanation as news. Under `prefers-reduced-motion` the ring stops turning and breathes instead: nothing
travels, and the view still reads as alive rather than as one that has died mid-load.

## Status lamps

```tsx
import { Led } from '@liberation-data/desk/react'

<Led color="green" /> Connected                           // words beside it: the lamp stays out of the reading
<Led color="amber" label="Still reading" />               // nothing beside it: the label is read aloud
```

Off, green, amber or red. The colour is named for what it looks like, because what it means belongs to the
app: amber is "still reading" for a document and "checking" for a key. It is never the only thing carrying a
state — somebody who cannot tell green from red still has to be told.

It has its own colours, `--desk-led-green`, `--desk-led-amber`, `--desk-led-red` and `--desk-led-off`, rather
than the state tokens. Those are tuned to be read as text, which on a light ground means dark, and a dark green
lamp on white looks switched off. A lamp stays bright on both grounds; on a light one it takes a thin darker rim
(`--desk-led-rim`), because the glow that makes it look lit on a dark one (`--desk-led-glow`) has nothing to
glow against.

## Banners

```tsx
import { Banner, Button } from '@liberation-data/desk/react'

<Banner tone="warn" busy>Last read at 9:12. Trying again</Banner>        // above a list whose readings may be old
<Banner tone="bad" action={<Button size="small" onClick={retry}>Try again</Button>}>
  Couldn’t reach the cellar sensor. Check that it is switched on.
</Banner>
<Banner>Readings are from the garage sensor, every five minutes.</Banner>  // info, the default
```

A status that stays in the content, beside what it qualifies, for as long as it is true. A toast says something
finished and goes away; a lamp (`Led`) is a colour that words beside it name; a banner is those words. It runs the
full width of its container, its words no wider than the measure, and short of room its action goes under them.

- **Tones:** `info` (the default), `warn` and `bad`, Desk's status names. A toast's are `neutral`, `ok` and `bad`:
  a toast says something finished, and done well is news for a moment; a banner says what is still true, and there
  is no `ok`, because that things are fine needs no line that stays (say it with a toast as it comes right). Each tone is its status token (`--desk-warn`, `--desk-bad`; info is the ink) in the
  edge, a pale fill over the surface and a mark, never colour alone: Desk's info icon, a "!" in a ring for warn and
  on a filled disc for bad (the failed task's mark: Desk has no warning icon). The words are ink.
- **Read out when it changes.** Its words are a live region that stays in the page: a `role="status"` in every tone,
  polite for info and warn and assertive for bad (`aria-live`), so bad interrupts and a change of tone never changes
  its role, which a screen reader can take for a new element and not read. A live region reads its changes,
  not what it held when it arrived, so a moment after a banner arrives it puts its words in again, and they are read
  (the first render, on the server too, holds them). Show it as its news becomes true (`{stale && <Banner …>}`); while
  it stays, change its words or tone rather than showing another. The mark, the spinner and the action are outside
  it, so a change reads the news, not "Try again".
- **Plain words in its children, the button in `action`.** About 150 ms after it arrives its words are put in again,
  so whatever is in its children mounts a second time: a control there would lose its state and its focus.
- **`busy`** shows the spinner's ring after the words while something is being done about it; the words say what.
- **`action`** is one button, what the person can do about it. Leave it out where trying again can't help, and say
  what to do instead (HIG.md §8, "No Try again where trying again can't help").
- A look changes only its radius, a step inside the window's. Forced colours keep its edge and the mark's shape.

## Avatars

```tsx
import { Avatar, avatarInitials } from '@liberation-data/desk/react'

<Avatar name="Alex Rivera" />                                  // a person's circle, "AR", a hue from the name
<Avatar name="Alex" seed={contact.id} src={contact.photo} />   // the photo once it loads; "A" until then, and if it fails
<Avatar name="Build bot 2" kind="agent" tone="accent" size="large" />
<Avatar name="Build bot 2" kind="agent" background={look.fill} foreground={look.ink}>{look.pattern}</Avatar>
<Avatar name={person.name} size="small" decorative />          // the name written beside it: a row, a suggestion
```

Who, at a glance: a person is a circle, an agent a rounded square, so people and agents side by side are told apart by
shape. A picture of someone, never a control: for something to press, put it in a `Button` or a row.

- **Named by `name`.** It is `role="img"` with `name` as its label, and what is drawn in it is hidden from the reader.
  Where the name is written beside it (a row, a TokenField suggestion), `decorative` hides it altogether
  (`aria-hidden`), so the name is read once.
- **Initials** (`avatarInitials(name)`, exported for an app's own use): the first letter of each of the first two words,
  split on anything that isn't a letter, upper-cased (the same in every locale, so a server and a browser agree). What is in brackets, round, square or curly (full-width too), is
  a note on the name and skipped ("Sam (ops)" → "S", "[bot] Build" → "B"), unless nothing else is left ("(ops)" → "O").
  One word gives one letter ("Alex" → "A"); an address is read by its part before the @ ("alex.rivera@example.org" →
  "AR"); a Chinese, Japanese or Korean name gives its first character ("山田太郎" → "山"); a letter keeps its combining
  marks; a letter that upper-cases to two (ß) stays as it is. Where no letter is left (an emoji, a number) it is "?",
  never empty. Their own direction (`dir="auto"`), so a right-to-left name's letters are in its order. Two letters of a
  joining script (Arabic, Syriac, N'Ko, Mongolian and others) are drawn with a zero-width non-joiner between them, so
  they read as two initials rather than one joined word; `avatarInitials` returns the two letters alone.
- **`children`** replace the initials: an app's own letters (as its server computes them) or mark (an SVG fills the
  shape, in the avatar's ink as `currentColor`). Drawn in the shape at the initials' size, and hidden from the reader too,
  so nothing in them may take focus: a link or a button goes beside the avatar, or round it.
- **`src`**: a picture's URL (a `data:` URL too), over the initials (or `children`) once it has loaded, cropped to the
  shape. Until then the initials show, and for good if it fails (before the page was hydrated too), so there is never a broken image; a new `src` starts again, and an empty one is none. It is
  `loading="lazy"`, `decoding="async"` and `referrerPolicy="no-referrer"`, with `alt=""`: the avatar's name says who.
- **The fill.** `tone`: `neutral` (a quiet fill of the ink, with ink, and an edge, as the fill alone is far under 3:1 on
  the window: an app's `--desk-control-edge`, else `--desk-muted`, which Desk holds at 4.5:1 on every layer; the edge
  holds 4.7:1 or more on every selected, current, hovered or pressed row's tint, light and dark, where a control's 55% of
  the ink fell to 2.5:1 on a light current sidebar item), `accent` (the accent under white, as the default
  button), `ok` and `bad` (`--desk-ok-fill` and `--desk-bad-fill` under white). Without a tone, one of eight hues
  (`--desk-avatar-1` … `--desk-avatar-8`, under `--desk-on-avatar`) chosen by a stable hash of `seed`, the name unless
  given: pass the person's id, and two people called Alex differ. A seed keeps its hue from one version of Desk to the
  next. Each tone and hue holds its letters at 4.5:1 or more, and its shape, which tells a person from an agent, at 3:1
  or more on the window (the hues, ok and bad by their fill), light and dark. A theme that sets its own hues sets
  `--desk-on-avatar` with them, in each scheme it sets them for, and keeps that: Desk's dark letters under a deep hue
  would not read. No hue is red or green, which read as bad and ok.
- **Dark mode: light fills with dark letters**, as Google Contacts draws them. Each hue is a light one of its light
  hue, and `--desk-on-avatar` is a dark ink; ok and bad take `--desk-avatar-ok` and `--desk-avatar-bad`, and the
  accent the filled accent with `--desk-avatar-accent-white` (70%) of white, all under `--desk-on-avatar-tone`. Set only
  in dark, so light's status fills stay a destructive button's. A deep fill would hold only about 3:1 on the dark window
  and fall under it on a selected or hovered row's tint; these hold 3:1 or more with no edge on every dark surface (a
  `Page` and GNOME's shell included) and every selected, current, hovered or pressed row's tint: 4.9:1 or more in a window.
- **On a selected or highlighted row** filled with the accent (a suggestion or menu item reached, a selected token, an
  app's `.desk-accent-filled`), where every fill is close to the accent, it keeps its shape with an edge in the row's
  text colour (`--desk-on-accent`, as an outline over a picture too), its letters held at 0.38 inside it.
- **`background` and `foreground`**: an app's own colours (an agent's chosen look), any CSS colours, over the tone and
  the hue. They are set on the avatar as `--desk-avatar-background` and `--desk-avatar-foreground`; their contrast is
  then the app's to keep.
- **A tone is never a state by itself.** "Needs you" or "Working" is said in words beside it (HIG.md §2, never colour
  alone); there is no status dot.
- **Sizes**: `small`, `regular` (the default) and `large`, 24, 32 and 44px at the default text size, and times the
  person's text size, as a control that holds text is; the letters are from the type scale (caption, small and title:
  12, 13 and 18 at the default text size), but never over 0.41 of the avatar, so two wide capitals, a capital with a
  mark over it or an Arabic pair are never cut by the shape, on the touch ramp too (`small` is 9.8 at the default text
  size; 0.38 and 9.1 in the neutral tone, whose edge is inside the shape; `npm run check:avatar` measures them in every
  look). `small` fits a TokenField
  suggestion's slot, which grows with the text too; `large` is a phone's 44px row.
- The same in every look: an avatar is content, not chrome. Forced colours drop the fill and keep the shape with a
  line, its letters and the line in the ink of whatever it stands in: `CanvasText`, `ButtonText` in a button, `GrayText`
  in a disabled row. On a row the palette fills in the highlight (a selected List, Table or outline row, the current
  Sidebar item or tab, a reached option, menu item or search row, a selected token) it follows the row as the row's
  icons do: no fill, its letters and line in `HighlightText` on `Highlight`; in a button, chip or segmented control on a
  selected List or Table row, which goes back to the palette, in that control's ink. It is laid out in logical properties and is not drawn while `hidden`.

## Page dots

```tsx
import { PageDots } from '@liberation-data/desk/react'

<PageDots count={tips.length} value={index} label="Tip" />
```

Where you are in a short run of pages: a row of dots, the current one drawn longer. It takes less room than
"3 of 9" and sits in a footer beside the button that moves on. It is a picture, not a control: nothing in
it is pressed, and the row reads aloud as "Tip 3 of 9", so the dots are never the only thing saying it.

It does not grow with the count. Past `max` (default 7) only a window of dots is drawn, around the current
one, and the dots at an edge with more beyond it shrink — a hundred pages take the room of seven and still
show which way there is further to go. Fewer than two pages draws nothing.

## Setup assistant

![A setup assistant on its welcome step](https://raw.githubusercontent.com/liberation-data/desk/main/docs/screenshots/setup.png)

<sub>First run: one question at a time, with the steps named along the bottom.</sub>

```tsx
const steps: WizardStep[] = [
  { id: 'welcome', name: 'Welcome', title: 'Welcome to the garage', continueLabel: 'Get started' },
  { id: 'rider', name: 'Rider', title: 'Who is riding?', complete: name.length > 1, body: <TextField … /> },
  { id: 'weather', name: 'Weather', title: 'Connect a weather service', complete: key.length > 0,
    continueLabel: 'Connect', busyLabel: 'Checking the key…', onContinue: checkKey,
    skip: { label: 'Set up later', onSkip: skipWeather } },
  { id: 'finishing', name: 'Finishing', title: 'Setting up', working: true, complete: done, onEnter: install },
]

<Wizard steps={steps} index={index} onIndexChange={setIndex} onFinish={start} />
```

One pane, one question at a time, Back and Continue where the eye already is. `complete` gates Continue, so
a step cannot be passed until it is answered; `skip` is the quiet way past a step that can wait; `working`
is a step with nothing to do but wait, which offers no Back. `onContinue` is the work Continue does before
moving on — create the account, check the key: while it runs Continue shows `busyLabel` and nothing can be
pressed twice; throw to stay on the step with the message shown in it, or return `false` to stay quietly.
Return performs Continue from a field or from the step's heading, under the same conditions as the button;
a focused button, link, select or text area keeps Return for itself.
Focus moves to each step's heading as it arrives, so it is announced — and only when the step changes, so a
field in the pane keeps what is typed. A step is known by its `id`: replacing the step at an index with a
different one is an arrival too, and runs its `onEnter`.

```tsx
const setup = useTasks([
  { id: 'profile', name: 'Save your profile', run: () => saveProfile(profile) },
  { id: 'rides', name: 'Import your rides', run: async report => { for await (const n of importRides()) report(`${n} of 24`) } },
])

{ id: 'finishing', name: 'Finishing', title: 'Setting up', working: !setup.failed, complete: setup.done,
  onEnter: setup.restart, body: <Checklist items={setup.items} onRetry={setup.start} /> }
```

The jobs a setup does while someone watches run in order. Each says how it is getting on (`report`), and one
that throws stops the rest and shows why, with **Try again** picking up from the task that failed rather than
from the top. `working: !setup.failed` gives the step its Back again once something has gone wrong.

Some failures trying again would only repeat: a backup drive that is read-only stays read-only. Give that row
`retry: false` (on the `TaskProgress`, or on the `Task` for `useTasks`) and it shows its message with no Try
again, so make the message say what to do instead: "The backup drive is read-only. Unlock it, then
start again." The message is read out as it appears, as every failure is; focus stays where it was.
A task that can fail both ways (a dropped network, which Try again fixes, and a read-only drive, which it
can't) says so per failure: its `run` throws an error carrying `retry: false`,
`throw Object.assign(new Error('The backup drive is read-only. Unlock it, then start again.'), { retry: false })`,
and only that failure's row drops Try again; the next run starts clear. A thrown `retry: true` doesn't
override the task's own `retry: false`.

```tsx
const progress = useSetupProgress({ key: 'garage', initial: { rider: '', bikes: [] }, store: serverStore })
if (!progress.loaded) return null
if (!progress.finished) return <Wizard index={progress.index} onIndexChange={progress.setIndex} onFinish={progress.finish} … />
```

Setup is remembered: closing the tab on step four resumes on step four, and a finished setup is not shown
again until `reset()` ("Set up again"). The store is the app's to choose — this browser's local storage by
default, or a `SetupStore` with `load`, `save` and `clear` that talks to a server. Keep answers to what a
person would mind retyping; never a password or a key.

## Tours

```tsx
const TOUR: Tour = {
  id: 'first-look',
  name: 'What needs doing',
  description: 'A minute on where the jobs are and what wore out.',
  steps: [
    { window: 'service', point: 'service-chain', caption: 'Service lists what the bikes need.' },
    { window: 'rides', caption: 'Choose a ride in the table.', yourTurn: true, until: 'ride.selected' },
    { window: 'chat', caption: 'Ask which job to do first.', yourTurn: true },
  ],
}

{touring && <TourBar tour={TOUR} offer={firstRun} onFinish={done} onStop={done} />}
```

A tour drives the desk: each step opens the window it is about and points at the control it is talking
about (`point` is a `data-tour` name, or a selector with `[`, `.` or `#` in it), so the person watches the real app rather than
reading about it. A `yourTurn` step hands over and waits, offering Done and Skip. Give it `until` — an event
topic, or a topic and a test — and it moves on by itself when the person has done it, with no Done to press.
`offer` asks first ("Show me" or "Not now") and opens nothing until the person says yes: use it the first time
someone reaches the desktop, straight after setup, so nobody lands there without a word. The bar holds no
content: the steps are the app's.

## Dragging between windows

The same hooks drag between the sections of one window, such as from a `Split`'s side section to the rest.

```tsx
// In the list — one source, because a hook cannot be called per row
const rides = useDragSource<Ride>({ type: 'ride' })
<Table rowProps={row => rides.dragProps(row, row.name)} … />

// In the map
const { dropProps, over, ready } = useDropTarget<Ride>({ accepts: 'ride', onDrop: ({ payload }) => draw(payload) })
<div {...dropProps}>{ready && <p>Drop a ride here</p>}</div>
```

Built on Pointer Events, so touch and pen work the same way, the preview is drawn by us, and Escape (or the
browser taking the pointer for a scroll) calls the drag off. A drag carries a `type` and a `payload` and says which window it came from; a target says which
types it takes and lights up while something acceptable is in the air. A target inside another that does not take
the type passes it to the one around it. Dropping brings the window that took
it forward. `useDraggable` is the single-item form of the same thing.

## Generated apps

A self-contained page — the kind an assistant writes when asked for an app — can run in a window and take
part like any other:

```tsx
<AppFrame
  title="Ride Card"
  srcDoc={withAppBridge(generatedHtml)}
  listens={['ride.selected']}   // what it may hear
  says={['ride.selected']}      // what it may say
  accepts="ride"                // what may be dropped on it
  opens={['map']}               // windows it may ask for
/>
```

Give it `theme` and the app wears the desk's look instead of whatever its author hard-coded:

```tsx
<AppFrame
  title="Ride Card"
  srcDoc={withAppBridge(generatedHtml)}
  theme={{ mode: 'dark', tokens: { '--sb-bg-dark': '#0b0f1a', '--sb-accent': '#625fff' } }}
/>
```

The bridge sets those custom properties on the app's own root, stamps `data-theme` and
`color-scheme` with the mode — `data-theme` being what desk's own stylesheet reads and what the HIG
asks app authors to honour, so a page already written that way follows along with nothing added, and re-sends the lot whenever it changes — a person switching theme
switched the app too, not just the chrome around it. An app that would rather decide for itself can
read `desk.theme`, watch `desk.onTheme(…)`, or ignore both.

Inside the page, the bridge gives it a small `desk` object: `desk.on(topic, …)`, `desk.onDrop(…)`,
`desk.publish(topic, payload)`, `desk.open(window)`, `desk.theme` and `desk.onTheme(…)`. The page runs sandboxed with no access to the host's
origin, and talks only through messages. The host grants each app its topics, drop types and windows;
anything else it sends is dropped, as is a topic longer than `MAX_TOPIC` (256 characters), and messages
from anywhere but its own frame are ignored.

An app its window allows to (`menus`) can add menus to the bar while that window is in front: see
[Menus from the window in front](#menus-from-the-window-in-front).

## Search

![A search palette over the desk, showing matching windows](https://raw.githubusercontent.com/liberation-data/desk/main/docs/screenshots/search.png)

<sub>The palette, grouped and keyboard-driven. The app supplies the results.</sub>

```tsx
import { SearchPalette, windowResults } from '@liberation-data/desk/react'

<SearchPalette open={open} onOpenChange={setOpen} search={query => [
  ...windowResults(desk, titleOf),
  ...rides.filter(matching(query)).map(asResult),
]} />
```

The app says what the results are; the palette does the typing, grouping, keyboard and choosing. It binds
`mod+k` and answers the `desk.search` command, so a menu item can open it too (pass `shortcut={null}` when
the menu binds the key itself). An async `search` is safe: a slower answer to an older query never overtakes
a newer one.

## Typing into the window you are in, and windows telling each other

One bar to type into, which reaches whichever window is key:

```tsx
// In a window: take the text while this window is in front.
useWindowInput(setFilter, { placeholder: 'Filter rides by name…', target: 'Rides' })

// In the shell: the bar, and what happens when no window takes the text.
<InputBar onSubmit={askTheAssistant} fallbackPlaceholder="Ask anything…" fallbackTarget="Chat" />
```

The bar is **summoned** (⌘J by default) and opens over the middle of the screen, the way Spotlight does;
Escape dismisses it, and sending closes it. `mode="inline"` puts it wherever you like instead. Either way it
asks the responder chain how to present itself, so its placeholder and the *goes to* line follow the key
window, and a window that registers nothing lets the fallback have the text.

Windows tell each other what happened rather than calling each other:

```tsx
const publish = usePublish()                 // stamped with the window it came from
publish('ride.selected', ride)

useDeskEvent<Ride>('ride.selected', event => show(event.payload), { replay: true })
```

Topics are dotted names; a subscriber can take a branch with `ride.*` or everything with `*`. A desk
carries its own bus, so this needs no extra provider. `replay`
delivers the last event on the topic straight away — the window that the event concerns is often opened by
that very event, and would otherwise miss it by a frame.

## Services: what outlives a window

A window's data goes when the window does. A count on the dock for a window that is shut, or a list
a window should not wait for when it opens, has to live somewhere else. That is a service: a value
anything can read and, optionally, a process that keeps it true.

```tsx
import { createService } from '@liberation-data/desk'
import { DeskShell, useService } from '@liberation-data/desk/react'

const rides = createService<Ride[] | null>({
  id: 'rides',
  initial: null,
  run: ({ set, live }) => {
    void fetchRides().then(found => { if (live()) set(found) })
  },
})

<DeskShell services={[rides]}>…</DeskShell>       // read before any window asks

function Rides() {
  const found = useService(rides)                 // already there when the window opens
  return found ? <RideList rides={found} /> : <Loading label="Loading the rides" />
}
```

A service **runs while somebody holds it**. The desk holds the ones it was given for as long as it is
on screen, and `useService` holds one for as long as the component is mounted, so a window drawn
without a desk still gets its data. Holds are counted: the process starts on the first and stops on
the last. `useServiceValue` reads without holding, which is what a dock badge wants.

It does not fetch, cache or retry. `run` brings its own way of getting data; check `live()` after
every await so an answer that lands after the service stopped is dropped.

For a service that counts what arrived unseen, `watchAttention(desk, id, onSeen)` says when a window
is being looked at: it is the key window, the tab is showing, and the browser has focus.

```ts
const unread = createService({ id: 'unread', initial: 0 })

const stop = watchAttention(desk, 'chat', () => unread.set(0))
if (becomesNews(attentionOn(desk, 'chat', unread.running()))) unread.set(unread.now() + 1)
```

## Conversation

![A chat window with a thread of messages and a composer](https://raw.githubusercontent.com/liberation-data/desk/main/docs/screenshots/chat.png)

<sub>A thread and a composer, with no opinion about who is answering.</sub>

```tsx
import { Composer, Thread } from '@liberation-data/desk/react'

<Thread messages={messages} me="me" typing={thinking} onRetry={resend} />
<Composer value={draft} onChange={setDraft} onSubmit={send} busy={thinking} onStop={cancel} />
```

Presentational only: no transport, and no opinion about who is answering. The thread groups a run of
messages from one author, marks yours apart, shows `sending` and `failed` states with Retry, and follows the
conversation only while you are at the end of it — scroll back and new messages become a *2 new messages*
button instead of yanking you away. That includes a shown message growing, as a streamed answer does: at the
end, its end stays in view (without animating); scrolled back, nothing moves and only messages are counted. The
same goes for the thread's own window getting shorter, as when the composer under it grows with a long draft.
The composer grows with the text, sends on Enter, keeps Shift+Enter for
a new line, never sends mid-composition in an input method, and turns Send into Stop while an answer is
arriving.

## Lists and choices

```tsx
<Table label="Rides" rows={rides} columns={COLUMNS} rowId={r => r.id}
       selected={selected} onSelect={choose} onActivate={open}
       sort={sort} onSortChange={setSort} empty={<p>No rides yet</p>} />

// A single-selection list: the arrows move, Space or Return chooses, and a ✓ marks the choice.
<Table label="Voices" rows={voices} columns={VOICE_COLUMNS} rowId={v => v.id}
       selected={voice} onSelect={setVoice} chooseOn="key" chosenMark />

<Sidebar label="Bikes" sections={SECTIONS} value={bike} onChange={setBike} />
<Outline label="Manual" rows={HEADINGS} value={heading} onChange={setHeading} />

<PopUpButton label="Distance" options={UNITS} value={units} onChange={setUnits} />
<Checkbox checked={commutes} onChange={setCommutes} label="Count commutes towards wear" />
<Slider label="Warn at" value={90} onChange={setThreshold} format={v => `${v}% worn`} />
```

A **table** renders what it is given — no paging, no fetching — and is one tab stop: arrow keys move the
selection, Enter or a double click opens a row, and a sortable heading says which way it is sorted. With
`chooseOn="key"` the arrows only move, and Space, Return or a click choose (a double click still opens). A
**sidebar** is navigation, so where you are is `aria-current` and stays put. Shown alone, where choosing
takes you away from it, `focusOnly` has the arrow keys only move between items, and Enter or a click choose. Each section
carries its `id` as `data-section`, for your own styles. Its heading is in small capitals; a name you don't choose, such as an
account's or a folder's, takes `asWritten` and reads as it is written (capitals are for short labels). A heading wraps and is
shown whole, folding or not, an address with no spaces in it too: an address breaks after its @ and before its dots,
and anywhere only where one piece is still too long. When there are many
sections, one per account, a section marked `collapsible` folds away under its heading, as a Mac's Finder and Mail sidebars
do: the heading is a disclosure button (a click, Space or Return, and while it has focus the arrow towards the line's start
to fold and the one towards its end to unfold: Left and Right, swapped under `dir="rtl"`, read at the heading),
with Disclosure's chevron at its end, shown on hover and focus in the Mac look and always in the GNOME and Windows looks and
on a touch screen. It folds over 200 ms, with no movement under reduced motion. Hold the state yourself with `collapsed` and
`onCollapsedChange`, or leave it to the section, folded at first with `defaultCollapsed`, remembered in this browser under
`remember`. A `summary` (an unread count) shows beside a folded heading, before the chevron; a count is said in words too. The arrow keys walk past a folded section's items.
Folding the section that holds the chosen item leaves the choice where it is: the heading takes the selected tint and says
which place it holds. Each folding heading is a Tab stop of its own, as a disclosure is.

```tsx
const ACCOUNTS = accounts.map(account => ({
  id: account.id, label: account.address, asWritten: true, collapsible: true, remember: `mail.${account.id}`,
  summary: account.unread ? <span role="img" aria-label={`${account.unread} unread`}>{account.unread}</span> : undefined,
  items: account.mailboxes,
}))
```

An **outline** is a
hierarchy — a document's headings, a schema — given as a flat list in reading order with a `depth` on each
row. It is a tree to the keyboard: up and down through the rows, the arrow towards the line's start out to the
parent and the one towards its end in to the first child (Left and Right, swapped under `dir="rtl"`, read at the
outline). Depth shows as weight, colour and a small indent, and stops changing at the fourth level, so a deep
hierarchy cannot indent itself out of the list. A row is one line, cut with an ellipsis and whole on hover.
When what is on show runs past the chosen row — a page that holds three headings — name the others in
`showing` and they are marked with it; marked rows that touch read as one block, round only at its two ends. A **pop-up button** is what a
segmented control becomes when there are too many options to show at once; unlike a menu it takes focus, and
typing jumps to an option (the same letter again moves on to the next one it starts). Its list, as a token field's
suggestions, is drawn as a popover is: over the window, beside its control (above it when it fits there and not below), at
least as wide, so a sheet's or a popover's scrolling body never cuts it off; Escape closes the list alone. It closes too as
its window is minimized or goes behind another, and as a sheet or an alert opens over it: the desk's, or its window's (a
list inside that sheet stays open); the focus it held goes to its control, and the sheet gives it back there. A **checkbox**
is for a setting that waits for Save (a Toggle applies at once),
and can stand for a mixed set. A **slider** reads its value in words for people who cannot see it. Under a finger
(`pointer: coarse`) each is a 44px target (HIG.md §9): a checkbox or radio sits in a `.desk-check-hit` span, whose
area round the box passes a tap on to it, in a row a finger tall; a slider's box is 44px tall.

### A phone's list: List

```tsx
import { List, ListFact, ListRow, Pane, PaneHeader, Toggle } from '@liberation-data/desk/react'

<Pane recessed header={<PaneHeader large title="Settings" />}>
  <List caption="Connections" footer="Turning Wi-Fi off keeps the rides you saved on this phone.">
    <ListRow title="Wi-Fi" leading={<WifiIcon />} trailing={<Toggle checked={wifi} onChange={setWifi} />} />
    <ListRow title="Account" subtitle="alex@example.com" detail="Signed in" onOpen={openAccount} />
    <ListRow title="Help" href="/help" />
  </List>
  <List caption="About this phone">
    <ListFact label="Version" value="0.97.0" />
  </List>
</Pane>
```

Table and Sidebar are a desktop's lists, 28px rows under a pointer. A phone's screens are built from **inset-grouped
lists** instead: `List` is a rounded card on the recess, 16px from the sides, its rows split by hairlines, with a quiet
`caption` over it (the list's name) and a `footer` note under it (read with the list as its description). Put it in a
`Pane recessed` that isn't `padded`, the lists straight in it: each keeps its own margins, 12px above and below, so
lists one after another stand 24px apart, and in a window wider than a phone's it is no wider than a settings page
(`--desk-content-max`), centred. `inset={false}` draws the rows edge to edge, with a
rule above and below, as Material does. With no caption, `label` names the list.

Every row is 44px at the least, whatever the pointer, and grows with its words: the text size and the touch ramp
(`data-type-ramp="touch"`). A **ListRow** has a `title` and at most one `subtitle`; `leading` is an icon or an avatar (24
to 40px), seen and not read, since the title names the row; the hairline above a row starts at its words, not under
its picture. A row that opens something takes `onOpen` (a button) or `href` (a link; given `onOpen` too, a plain click or Return is `onOpen`'s, for a
router, and the link isn't followed, while a click with a modifier or the middle button is the browser's): the whole
row is the target, a chevron at its end (pointing left in right to left), and `detail` puts the value it opens in muted
words before it ("English"). A row that opens nothing can hold a control in `trailing`, such as a Toggle: the row is
not a button, the control is. Its title is the `<label>` of a switch, a checkbox, a radio, a field or a select there with no label of
its own (a Toggle or a Checkbox without `label`; the control's own `aria-label` comes first), so a press on the title
presses its switch or checkbox, as any label's does; a pop-up or a plain button is left to its own press. Any other control names itself: a button by its words or `aria-label`, a control of your own that isn't a
button or an input by `aria-label`. In a row that opens
something, `trailing` is part of its button, so only a badge or words go there. `selected` marks the row whose page is
showing beside the list (`aria-current`), and `disabled` dims a row and takes it out of reach. A **ListFact** is a
quiet `label` over its `value`, whose words can be selected and copied; nothing in it is pressed.

The keyboard is the HIG's for a list: a List is one Tab stop, and Up, Down, Home and End move between what is only ever
pressed in it, as Sidebar's `focusOnly` does: the rows that open something, and in the others' `trailing` a plain button
or link, a switch (Toggle) or a checkbox (past facts and disabled rows, round the ends). Return opens a row. Tab first
enters at the `selected` row, else the first; the stop then stays where the keys or a press left it. Any other control in
a row keeps its own keys and a Tab stop of its own, so the list never takes a key it wants and the rows past it can still
be reached: a text field, a slider, a button that opens a pop-up or a disclosure (`aria-haspopup`, `aria-expanded`:
PopUpButton, InfoTip, Disclosure), a segmented control, a token field, and any control of your own the list doesn't know.
One that took itself out of the tab order (`tabindex="-1"`) stays out. A press shows the ink in the surface, as a button's
does, and hover shows only under a fine pointer. The card takes the window's corner (`--desk-radius`, 8px in the
Windows look) and the window's edge, which shows in dark too; in forced colours its edge and hairlines are
`CanvasText`, and the selected row the highlight: its words and whatever else the app puts in it in `HighlightText`, but
a control in it (a button, a field, a chip, a segmented control) goes back to the palette and draws as it does anywhere,
as in a selected Table row.

## Overlays

Least interrupting to most (see [HIG.md](HIG.md) §7):

```tsx
import { ActionSheet, Alert, Popover, Sheet, ToastProvider, useToast } from '@liberation-data/desk/react'

<Popover open={open} onOpenChange={setOpen} label="More filters"
         trigger={props => <Button {...props}>Filters</Button>}>…</Popover>

<Sheet open={exporting} onDismiss={cancel} title="Export rides" actions={…}>…</Sheet>

<Sheet open={sending} onDismiss={cancel} placement="bottom" title="Send the invoice?"
       description="Alex gets it by email at once." actions={…} />

<ActionSheet open={asking} onDismiss={() => setAsking(false)} anchor={unloadButton}
             title="Qwen3 4B is pinned" actions={[
               { label: 'Unload', destructive: true, onSelect: unload },
               { label: 'Unpin only', onSelect: unpin },
             ]} />

<Alert open={confirming} title="Clear these notes?" confirmLabel="Clear notes" destructive
       onConfirm={clear} onCancel={stop} />

const toast = useToast()
toast.show({ message: 'Ride deleted', action: { label: 'Undo', onSelect: restore } })
```

A **popover** belongs to one control and closes when you press outside. It floats over its window rather than inside it, so opening one never resizes or scrolls the window; it stays within the window's edges and flips side when there is no room. It follows its window as that moves, and closes, as an action sheet does, when the window is minimized or another comes in front; the focus then stays with the window in front. It closes too as a sheet opens in its window, from a shortcut, say, or a desk-level sheet or an `Alert` opens over the whole desk, from a timer, rather than float over it: the focus goes into the sheet, and back to the popover's control as the sheet closes. An alert asked from inside the popover (a press in it, or in a menu or popover opened from it, or an `Alert` rendered in it, asked after an `await`, say) leaves it open under the alert, and the focus goes back into it after Cancel. One asked open while such a sheet is already up closes at once, and the focus stays in the sheet. One inside a sheet stays open until another sheet opens over that one. So a sheet a popover's button opens is rendered beside the `Popover`, not inside it, where closing would take it away. A **sheet** belongs to one window
and blocks only that window — it renders inside it, so the rest of the desk stays usable. Rendered outside any
window, for a form that comes before one ("New …"), it is the desk's sheet instead: centred, modal to the whole
desk, dock and menu bar included, and focus goes back to the dock item or menu command that opened it. With
`placement="bottom"` it is a touch confirm instead (HIG.md §3): a title, a sentence and one prominent button, rising from
the window's foot (the page's, for a desk sheet) where a thumb reaches it, as wide as the window up to a sheet's width (`--desk-sheet-width`, 440px) and
centred on a wide one, its top corners rounded. It keeps clear of a phone's home bar as a window does, and a press on its
scrim dismisses it, as Escape does; focus, Return and everything else are a sheet's. Under reduced motion it fades
rather than rises. Without `placement` a sheet is centred, and only Cancel or Escape closes it. Return
in a sheet performs its default button (`intent="default"` in `actions`) while it is enabled, from a field
or anywhere that doesn't keep Return for itself (a button, a text area, a select, a menu, a field whose form
has its own submit button). A destructive action is never the default, and a sheet never opens on one: where
it would be the first stop (no field before it), focus starts on Cancel, so Return cancels. A field keeps
the focus, and Return there presses only the default button. An **alert** stops
the app and is for what cannot be undone; Cancel comes before the action, and a destructive action is never
the default button. A **toast** interrupts nothing, carries Undo, and waits while the pointer or focus is on
it. Its words are read out from two live regions that stay in the page from before the first toast, each a
`role="status"` for good: polite for neutral and ok, assertive for bad, so one that turns bad in place is read at once
and never changes role. They hold only the words, not Undo or Dismiss. A `message` is rendered once, in the toast you
see, and the region takes its text, following it as it changes: so a link or a component in it is safe, but an image's
`alt` or an `aria-label` is not read (put the words in the text). The regions take the words 150 ms after the provider mounts
(a toast shown sooner waits that long; later ones don't); each show is read, a toast replaced with the same words
too. The toast you see has no role any more, so an app's test that found it by `getByRole('status')` or
`getByRole('alert')` finds it by `.desk-toast` now, and its words are in the page twice (`getByText` finds both:
look within the `.desk-toast`). An **action sheet** is for one thing that can be done several ways, or a destructive choice that
deserves a moment: a short list beside the control that asked (its `anchor`), or across the window's foot
when there is no room beside it, in a narrow window, or with no anchor. Cancel is always added, last;
focus starts on the first action that isn't destructive, and the arrow keys move between them. All of
these but the toast trap focus, give it back on close (never into a window gone behind another), and answer Escape
topmost-first. An action sheet, as a popover, closes as its window is minimized or another comes in front, or a sheet
or an alert opens in it or over the whole desk, or is up as it opens; one a sheet's button opens, drawn beside that sheet, stays
open until another sheet covers it.

## Menu bar

```tsx
import { MenuBar, menuAction, menuCommand, menuSeparator, widgetMenuItems, windowMenuItems } from '@liberation-data/desk/react'

<MenuBar
  leading={<AppMark />}
  menus={[
    { id: 'app', label: 'Garage', items: [menuAction('About Garage', showAbout), menuSeparator(),
                                           menuCommand('Settings…', 'app.settings', { shortcut: 'mod+comma' })] },
    { id: 'window', label: 'Window', items: () => [                // a function: re-read each time it opens
        menuCommand('Arrange', DeskCommands.arrange),
        ...(widgets.length ? [menuSeparator(), ...widgetMenuItems(widgets)] : []),   // "Widgets in front"
        menuSeparator(),
        ...windowMenuItems(desk.getState(), desk.focus, titleOf),
    ] },
  ]}
  status={[{ id: 'service', label: 'Service, 2 due', title: <WrenchWithBadge />, items: dueItems }]}
  trailing={<Clock />}
/>
```

A status menu can be drawn as one of Desk's own icons, `icon: 'bell' | 'mic' | 'mic-off' | 'gear' | 'info'` (`DESK_ICONS`),
with a `badge` of at most 4 characters beside it (`'99+'`; `''` draws a dot). Its `label` is its name, so say the
count there too (`'Alerts, 120 waiting'`). Unlike a `title`, both cross to a host as data, which draws them the same,
except that a host's shell draws `mic` and `mic-off` only for its primary app: the microphone icons are the
primary's, so they always mean the same thing, and another app's is drawn as its label. In a host's bar, only
the primary's ordinary menus keep an `icon` or `badge`; another app's are drawn as their labels.

A `menuCommand` is enabled when something in the responder chain can perform it right now, and chooses the
same responder a shortcut would: opening a menu never takes focus from the window you were working in. Menus
own their shortcuts, as in AppKit — an item's `shortcut` is shown and bound: a command's runs as choosing it does,
an action's calls it while it is enabled. So an action given a `shortcut` needs no key handler of the app's own: remove
yours for that key, or it acts twice (a toggle opens and closes again). Where the app must keep its own handler for
the key, show the key in the item's `detail` (`formatShortcut('alt+space')`)
rather than its `shortcut`, and Desk binds nothing for it. Keyboard: Tab reaches
the bar, arrow keys move between menus and items (skipping separators and disabled items; Left and Right step
along the bar as it reads, swapped under `dir="rtl"`; Home and End go to the first and last title, or in an open
menu to its first and last item), typing a name
jumps to its item (the same letter again moves on to the next one it starts), Enter or Space chooses, Escape
closes, and Escape again leaves the bar for where the keyboard was. An open menu hangs from its title's start, a status
menu from its title's end, so under `dir="rtl"` they are mirrored and stay on screen.

In the GNOME and Windows looks the bar is frosted glass, as the Mac look's is, so it reads as part of the desk
under it: the theme's glass (`--desk-dock-glass`, read where the bar is, so a theme set below the root reaches it) at 70%
opacity, blurred and saturated, with a faint sheen, a 1px light along its top and a rule along its foot. GNOME's
bar holds white text, so its glass is never lighter than an OKLCH lightness of 0.3. Each part is a token, for a
theme or a host to tune:

| Token | Default | |
|---|---|---|
| `--desk-menubar-glass` | unset: `--desk-dock-glass` | the glass, its colour taken and its alpha replaced |
| `--desk-menubar-alpha` | `0.7` | the glass's opacity: the least that keeps the bar's text at 4.5:1 over any wallpaper |
| `--desk-menubar-lightness-max` | `0.3` | GNOME: the most OKLCH lightness the glass may have, under its white text |
| `--desk-menubar-blur` | `24px` | the blur of what is behind (every look) |
| `--desk-menubar-saturate` | `160%` | the saturation of what is behind (every look) |
| `--desk-menubar-sheen` | `rgb(255 255 255 / 4%)` | laid over the glass |
| `--desk-menubar-highlight` | `rgb(255 255 255 / 12%)` | the 1px light along the top |
| `--desk-menubar-rule` | `color-mix(in srgb, currentColor 12%, transparent)` | the line along the foot, in the bar's text colour |

Words on GNOME's bar are all its ink: over a light desk its frost is a mid grey, where only white holds 4.5:1. So
on the bar `--desk-ok`, `--desk-warn`, `--desk-bad`, `--desk-info` and `--desk-link` resolve to its ink, and a status
word, a link or an error in `trailing` or in a status menu's `title` stays readable. Show a status by its icon or its
word, never by colour alone: a status menu's `icon`, or its `label` as its title, does; a bare coloured dot of your own
does not. Only the bar's frost does this: a menu, a list or a panel that opens from it is on its own opaque surface, where
the states and the link keep their colours. Desk's menus and popup lists say so with `data-desk-surface` (a popup list
is drawn in the body, as a popover is, and takes GNOME's dark shell with it). A panel your app
opens from its `trailing` control takes `data-desk-surface` too, to keep its states' colours (a `<dialog>` or an element
with the `popover` attribute needs none). A panel inside the bar left unmarked keeps the bar's ink, which is safe: it still
reads at 4.5:1 or more there, and a state never shows by colour alone.

`npm run check:menubar-contrast` measures it: the bar drawn over the brightest and darkest wallpapers, a bright
gradient and a photograph, in both looks, light and dark, the ink of every text the bar holds (its titles, and in
`trailing` a clock, status words and a link) against the worst pixel under that text. Every text on GNOME's bar, and
every title on Windows', is at least 4.5:1 at 0.7, and some fall under it at 0.6. Windows' trailing words (its clock,
in muted, and words in a state's colour or a link's) are reported, not held, until #421. A lower alpha, or a lighter GNOME
glass, is the theme's to measure. The frost shows what is drawn behind the bar, so put the bar over the desk's
wallpaper, or over whatever the app wants seen through it; laid out above the stage, it frosts the page's ground.

Where the person asks for less transparency (`prefers-reduced-transparency`), the bar is the opaque
`--desk-surface`, unblurred, in every look; under forced colours it is `Canvas`. A browser without relative
colour (`oklch(from …)`) keeps the earlier bar: GNOME's near-black, Windows' flat `--desk-surface`. A menu opened
from the bar is opaque, always.

Short of room, as on a phone, the text in `trailing` gives way first: it shrinks to an ellipsis on one line, and
the menus and status menus keep their width. A control in `trailing` (a button, a link, an account menu) keeps
its size too, and the area never clips, so a menu or popover it opens is drawn whole, its text wrapping as usual. Under 480px the bar also takes less padding and no gap, and its titles less
padding.

To open one of the bar's menus from somewhere else, as a status widget opening the status menu that changes what
it shows, give the bar a `handle` and call `open(id)` with the menu's `id`. It opens as from the keyboard, ready for
the arrow keys, and gives the focus back to where it was on a choice or Escape (from a title, to where the keyboard came from); an id the bar doesn't have does nothing.
`focus()` puts the focus on the first title, as Tab does. Where a host draws the bar, the handle stays null.

```tsx
const bar = useRef<MenuBarHandle>(null)
<MenuBar menus={menus} status={[{ id: 'source', label: source, items: sourceItems }]} handle={bar} />
<Widget onClick={() => bar.current?.open('source')}>{source}</Widget>
```

In a native shell, give the bar a `host` and its menus go in the system's menu bar instead. The bar draws
nothing: it publishes its menus and status menus to the host as plain data (`HostMenu[]`, each item under an
id), again whenever they change or focus moves, runs the item whose id the host sends back, and publishes an
empty list when it unmounts. A status menu crosses with its `label`, since a native bar draws text, and
`leading` and `trailing` do not cross at all, so anything the host should show is a menu. The host gives a
shortcut with `mod` (or `super`) in it a key of its own and the page binds the rest, unless the host says otherwise with
`ownsShortcut`; `shortcuts={false}` stops only the page's binding, as the host still gets every shortcut to show.
An action item's shortcut crosses marked `showOnly`: the host shows it and gives it no key of its own, and the page
binds it, `mod` or not, unless `ownsShortcut` says the host owns it.
Enablement is published on each render and focus move, so one that changes through app state alone shows
stale in the host until the next; a stale item the host sends back is asked again and does nothing.

```tsx
const host: MenuHost = {
  publish: menus => ipc.send('menus', menus),               // build the native menu from these
  onSelect: listener => ipc.on('menu-chosen', (_, id) => listener(id)),
}
<MenuBar menus={menus} status={status} host={window.inShell ? host : undefined} />
```

### The menu bar as the window's frame

An app in its own host window that draws no frame (an Electron window with `titleBarStyle: 'hidden'`) has no
title bar on Linux and Windows. Give the drawn bar that window as its `frame`, and the bar is the frame: it drags
the window (a double click zooms it, as the system's does), and the window's minimize, zoom and close sit at its
trailing end, in the look's order and drawn as a Desk window's are, as an unfocused window's while it doesn't have
the keyboard, and not at all in full screen. The controls are outside the menubar role, in a group named Window,
one Tab stop each after the menus. `frame` is a `HostWindow`, which the host supplies (from a preload, say):

```tsx
interface HostWindow {
  minimize(): void
  zoom(): void                                   // maximize, or restore
  close(): void
  state(): HostWindowState                       // { focused, zoomed, fullScreen }
  onState(listener: (state: HostWindowState) => void): () => void
}
const frame = isHostWindow(window.hostWindow) ? window.hostWindow : undefined
<MenuBar menus={menus} status={status} frame={frame} />
```

The app's main window then needs no frame of its own: a title bar inside the frame would be a frame inside a
frame. `<Desktop bare={id => id === 'inbox'}>` draws it bare: no title bar, edges or corners, no border, corners or
shadow, filling the stage whatever its frame says, named for its title. It can't be moved, resized, zoomed,
minimized or arranged (those commands are disabled while it is the key window, and Arrange lays out the others
over it); it takes focus, answers commands and comes forward when pressed as any other window, and the app's other windows,
a message being written say, keep their frames and float over it. Its title bar's parts (a note, an (i),
actions, a count, a way back) are not drawn, so the window shows what it needs in its own content.

On a Mac, use the system's menu bar (`host`) instead: there `frame` is ignored, as with any `host`. To have the app's
first row share the window's controls' row, as Apple Mail's does, hide the title bar (Electron's `titleBarStyle:
'hiddenInset'`) and give the same `HostWindow` to the desktop: `<Desktop bare={…} frame={frame}>`. The system goes on
drawing its controls. The top of the stage drags the window, except by what is pressed or typed in there and by the
app's other windows, which open, fill and arrange below the controls' row, where widgets stand too: a `y` of 0 in a
window's frame is just below that row. Anything else of the app's own that is pressed there, a row with a click
handler say, needs `-webkit-app-region: no-drag`. These say the room the controls
take, for the first row to keep clear of:

| Token | With `frame` | Without, and in full screen |
|---|---|---|
| `--desk-host-controls-width` | `84px` | `0px` |
| `--desk-host-bar-height` | `36px` | `0px` |

An app that moves the controls, or whose first row is taller, sets its own on its stage (`className`), only while it
has the frame, so full screen still gives the room back:

```css
.mail-stage[data-host-frame] { --desk-host-bar-height: 52px; }
.sidebar-head { padding-inline-start: max(var(--desk-space-2), var(--desk-host-controls-width)); }
```

The controls are taken to be at the left, where macOS has them unless the system's own language is right to left.

### Text on the wallpaper

Text an app draws straight on the wallpaper, such as an empty stage's "Nothing open yet", goes in
`.desk-on-wallpaper`: a panel of the look's surface, with its corners, see-through as far as it can be while its
text holds 4.5:1. Its text is the stage ink, never muted: a wallpaper can be any colour, and muted, picked for an
opaque surface, would need the panel all but opaque. Inside it muted is ink too, so set secondary text apart by
size or weight.

```tsx
<div className="desk-on-wallpaper">
  <h2>Nothing open yet</h2>
  <p>Open a file to start.</p>
</div>
```

| Token | Default | |
|---|---|---|
| `--desk-stage-ink` | unset: `--desk-ink` where the panel is | the text's colour |
| `--desk-stage-panel-opacity` | light `38%`, dark `42%` | how much of `--desk-surface` the panel is |

The opacity is the least that keeps the ink at 4.5:1 on the worst place measured: the green end of the gradient
`#1e3a8a` → `#10b981`, where Desk's dark muted falls to 1.03:1 with no panel. A host whose wallpaper is harsher,
a bright photograph say, sets a higher opacity with it. Where the person asks for less transparency the panel is
the opaque `--desk-surface`; under forced colours it is `Canvas`.

### Hosted mode

A host — a native shell, or a web page that frames several apps — can run more than one Desk app side by
side and draw one menu bar and one dock above all of them, so that moving between apps changes only what
fills the desktop. Each app is hosted when the page has a `globalThis.deskHost` (a `DeskHostBridge`, which
the host provides: an Electron preload), when it is framed by a page whose origin it names in
`<meta name="desk-host-origins">` in its head (`postMessage` between frames: see
[docs/browser-host.md](docs/browser-host.md)), or when `DeskProvider` or `DeskShell` is given one as `host`.
Nothing else in the app changes:

- `MenuBar` and `Dock` draw nothing, and send their contents to the host as data (`DeskChrome`). The host
  sends back what was chosen, which runs as a click would. Shortcuts are shared as with any host's menu
  bar: the host gives those with `mod` or `super` a key, as a native menu's key equivalents work whichever app has
  focus, and the app binds the rest, an action's included (it crosses `showOnly`). Give a dock item an `image` (a URL or `data:` URI) for the host to
  draw, since `icon` is a React node and cannot cross. Its `name` crosses, and is its accessible name and tooltip in the host's dock as
  in the app's (desk#485). Widgets stay on the app's desktop.
- The host's frame has one Settings and one About for every app, so a hosted app draws no gear and no
  About item, in its app menu or its Help menu. It sends what its `app` declares instead: its Settings
  sections by id, title, group and badge (their controls stay in the app, which opens its own Settings
  at a section when the host asks), and its name, `wordmarkImage` (whose URLs `checkChrome` checks as a dock
  item's `image`, dropping it alone when it fails; a host draws it in place of the name, the light or dark one
  as its scheme is, and keeps the name as its accessible name), version, links, note (when it is text) and facts,
  each fact's link and `copy: false` kept. `icon` and `wordmark` are React nodes and stay behind. ⌘, is the host's too: Desk steps aside for it, as it does for any host's menu bar, so it is
  bound once.
- The Settings it sends are the sections its Settings page shows, hosted: Appearance is one of them only
  while it has a row the host doesn't theme, such as the app's sounds. An app whose Settings is a window of
  its own, with no sections, sends one entry, `{ id: '', title: 'Settings' }`; the `settings` command with
  the id `''` opens Settings at its top. An app with nothing to show sends `[]`, and its host lists no
  Settings for it: one that declares only Appearance, whose every row the host themes, has nothing. To be
  listed there, it declares a section of its own, such as one whose note says the host's theme applies.
- One app, the primary, sets the look every app wears, and every other app wears it through
  `applyTheme`, so their Appearance offers no scheme, look or theme of its own. An app says `hello` when it
  connects, and the host answers with its `role` (`{ primary: true }` or `false`), and says it again when
  it changes; `primary()` and `onRole(listener)` on the connection read it. Until the host has said, the
  app publishes nothing, so under a host that never answers (one built before `role`) the primary
  publishes only through `usePublishTheme`. The primary publishes the theme it wears as a `DeskTheme`
  (`appliedTheme()`: light or dark and the look as drawn, and Desk's tokens as they apply on its root)
  with no code of its own, at once and again on every change of scheme, look or tokens. It carries the
  inputs it sets (`--desk-accent-fill`, `--desk-link-ink`, `--desk-control-edge`, `--desk-menubar-glass`,
  `--desk-stage-ink`, `--desk-segment-thumb`), on its root or on the element passed to `appliedTheme`
  (the default reads the root: an app that sets them on its own desk element publishes
  `usePublishTheme(appliedTheme(thatElement))`), but not the fill, link, focus ring and mark Desk works out
  from them (`--desk-accent-filled`, `--desk-link`, `--desk-focus-ring`, `--desk-accent-mark`): each app works those out again on its own root and parts. Nor does it carry the type ramp's steps (`--desk-text-body`, …) or the control heights that follow the ramp
  (`--desk-control-height`, `--desk-control-height-small`), only the text size
  (`--desk-text-scale`): each app works out its steps from that and the ramp it asks for (`data-type-ramp`), and
  `applyTheme` wears none a host on an older Desk still sends. So a named theme's own steps, if it sets any, stay on
  the primary: the apps it hosts don't get them. A token that
  would load something, such as a `url(…)` wallpaper, is left out, and so are fonts, so what it sends
  passes the host's check; fonts and a wallpaper that name the host's own assets go, by name (below).
  `publishTheme={false}` on `DeskShell` or `DeskProvider` turns this off; `usePublishTheme(theme)`
  publishes a different theme instead while it is mounted (with `fonts` or a `wallpaper`, say). The
  primary declares `themeFromHost: false`: it keeps its Appearance and wears no theme but its own. An
  app that keeps some looks of its own passes `onTheme`; light or dark and the look apply whatever it
  does, since one desktop light and the next dark would look broken side by side.
- Apps never talk to each other directly. `useHost()` gives the connection: `publish(topic, payload)`
  (plain JSON data only, 64 KiB at most as JSON by default: a buffer, map or set is dropped, below), and `subscribe(publisher, topic, handler)` for another app's broadcasts, by its id or by `'primary'`
  (`useHostBroadcast` does it while a component is mounted). The host stamps who each broadcast came
  from and passes on only topics that app was granted to publish, and only to apps granted to hear them:
  a subscription the host didn't grant gets nothing (the theme, and an app's own broadcasts, need no
  grant). It keeps the last broadcast of each publisher on each topic, so an app that starts late hears it
  at once. The primary's theme outlives it: an app that starts while the primary is down still wears its last
  look, until another app is registered as the primary.
- **A host may say an app's welcome**, in place of the app's own: the host knows how the app is used inside it
  (which of its own controls reach the app's work), which the app, built for any host, can't. The host registers
  the app with a `welcome` (`{ title?, body, action? }`: plain text, with no control or direction-overriding
  characters, a body of at most 500 characters with line breaks, a one-line title of at most 80, and at most one
  action, a label with an `http(s)` `href` (no user or password in it) or a `command`), and the router says it
  with the role, again whenever it changes. `useHostWelcome()` (desk/react) gives `{ welcome, run }` or null, and
  the app shows it where it would show its default welcome, as text, never as HTML. A link opens as any link;
  `run()` sends a command back, which the router hands to its `welcomeAction(appId, command)` only when that app's
  welcome has that action (any other is refused, `'not granted'`), and at most about once a second (`'rate
  limited'` past that). Register throws for a welcome `isHostWelcome` refuses. Under a host that says none, one
  built before it, or one whose welcome the app refuses (a newer host's, say), an app shows its own.
- **A host may draw the wallpaper itself**, one picture under its dock, its bar and every app's view, so there is
  no seam where an app's own wallpaper, sized to its own view, would meet the host's. It says so with the role
  (`drawsWallpaper: true`), and `drawsWallpaper()` and `onDrawsWallpaper(listener)` on the connection read it:
  false until the host says, and always under a host built before it, which sees no change. While connected to
  such a host, `DeskProvider` marks the page's root `data-host-draws-wallpaper`, and desk.css leaves the page's
  background (`html`, `body`) and the desktop's ground (`.desk-stage`) transparent, so the host's picture shows
  through. Windows, chrome and content draw as ever. Forced colours and less transparency keep it so: no glass
  comes through, only the host's ground, which is opaque (Canvas under forced colours). A page without React
  sets the attribute itself, from `onDrawsWallpaper`. An app that paints `var(--desk-wallpaper)` on an element
  of its own, rather than leaving the desktop to Desk's stage, clears that too under
  `:root[data-host-draws-wallpaper]`. The view must be transparent as well: an app host gives the app's view a
  transparent background, and a frame's page keeps the frame element's `color-scheme`, or the browser paints an
  opaque backdrop behind it.

A page without React connects with `connectHost(bridge)`, from the core entry, and passes its background's
swipes and pinches on with `watchSwipes(element, gesture => client.gesture(gesture))`.

```tsx
<DeskShell onTheme={theme => keepMyAccent(theme)}>   {/* hosted when the page has a deskHost */}
  <MenuBar menus={menus} />
  <Dock entries={[dockItem({ id: 'notes', label: 'Notes', icon: <NotesIcon />, image: '/notes.png' })]} />
  <Desktop … />
</DeskShell>
```

The host's half is `@liberation-data/desk/host`, which no app loads. `createBroadcastRouter` holds the
rules above, so every transport keeps them alike:

- The host registers each app (`id`, `origin`, `primary`, `publishes`, `subscribes`) and hands the router
  every message the app sends, identified by the transport, never by the message. The primary's `publishes`
  must include `theme`. `subscribes` lists whose broadcasts an app may hear, as `{ from, topic }` (`from` an
  app's id or `'primary'`; `ride.*` a branch, `*` all). A subscription they don't cover is refused
  (`'not granted'`) and nothing kept is replayed to it. Registering an app again with fewer grants drops the
  subscriptions they no longer cover, and what it kept on topics it may no longer publish (its theme, once it
  is not the primary or its fonts and images are not from its new `origin`). The theme, and an app's own
  broadcasts, need no grant; anything else no app hears unless granted. **Upgrading:** before `subscribes`,
  any app could hear any other's broadcasts. Now an app registered without them hears only the theme and its
  own, so grant each app what it listens to. The router answers an app's `hello` with its `role`, and tells
  it again when the host registers it with a different `primary`; register an app before it connects, since a
  `hello` from an app the router doesn't know is refused, unanswered. A host built without the router does
  the same: it sends `{ desk: 1, kind: 'role', primary }` in answer to `hello` and on every change. A host that
  draws the wallpaper under the apps' views passes `drawsWallpaper: true` to the router, which adds
  `drawsWallpaper: true` to every role it sends (a host without the router adds it itself), and draws it with
  HostShell's `drawsWallpaper`. An app built with a Desk from before it ignores the flag and draws its own
  wallpaper over the host's, sized to its view, so its edge shows a seam: turn it on once the apps are on a Desk
  that has it. When the
  host unregisters an app, `chrome` is called with null for it, and the host stops drawing its menus and dock.
- A theme is checked before it is passed on (`checkTheme`): tokens must be plain values (colours,
  lengths, font names, gradients, and an easing as `cubic-bezier()` of four plain numbers, x1 and x2
  from 0 to 1; not `steps()` or `linear()`) with nothing that loads, such as `url(…)`, and fonts and image
  wallpaper must come from the primary's own origin, be `data:` URIs, or name one of the host's assets
  (a host calling it itself passes the names it lists: `checkTheme(theme, origin, names)`).
- **The host's own assets** are how fonts and wallpaper reach the other apps, which can't load anything
  from the primary's origin. A theme names one as `asset:<name>` (`asset:wallpapers/dunes.jpg`, in a
  font's `src` or as the `wallpaper`); `applyTheme` asks the connected host for it and wears it when it
  comes, a font from its bytes and a picture as a `blob:` URL, keeping it while the next theme names it
  too, and `appliedTheme` passes it on by name, so the others ask the host too. The router takes
  `assets: { list(), read(name) }`: a theme naming an asset it doesn't list is refused, and an app's
  request (`{ kind: 'asset', id, name }`) is answered with `{ kind: 'asset', id, asset: { type, bytes } }`
  only for a listed name, a font or image type (`ASSET_TYPES`), and at most `maxAsset` bytes (16 MiB),
  else `asset: null`. A request over `ASSET_RATE` is refused (`'rate limited'`, counted in `limited`) and
  goes unanswered, and an answer read for a page that has since gone or connected afresh is dropped. Only
  the host's own: nothing from an app's origin crosses. A host that lets a person choose their own
  picture or font adopts it into its store first, copying it in and listing it, and the theme names that.
  `read` hands over the whole ArrayBuffer it returns, so it returns one of the asset's own: a Node
  `Buffer`'s `.buffer` may be a pool holding other data, so copy it out (`new Uint8Array(buf).buffer`).
  `hostAsset(name)` and the connection's `asset(name)` ask for one directly, and give null when no
  answer comes within `ASSET_WAIT_MS` (10 s). The host's own page has no host to ask, so before it wears
  the theme (`HostShell`, `HostOverview`) it serves the same store itself: `serveAssets(assets)`, which
  returns a stop.
- An app's chrome is checked too (`checkChrome`), since the host draws it in its own frame: text and
  lists are bounded, links must be http(s), `mailto:` or on the app's origin, and dock images and About's
  `wordmarkImage` must be on the app's origin or `data:` PNG, JPEG, WebP, AVIF or GIF (no SVG), the
  `wordmarkImage` at most 480 wide. Relative ones come back resolved
  against the app. A part that fails costs only itself: a menu item, dock item, Settings section, link or
  fact is dropped, a bad image or fact link is dropped from its item (a bad `wordmarkImage` from About), as is optional text that is not plain text (a dock item's `name`, `description` or `badge`, a menu item's `detail` or `shortcut`, a Settings section's `group` or `badge`, About's `version` or `note`, a section of facts' `title`), and so is a menu's `icon` that is not one
  of Desk's (`DESK_ICONS`) or a `badge` that is not text of at most 4 characters, and the rest is drawn. `chrome`
  gets the reasons as its third argument (`dropped`), for the host to log. Chrome of the wrong shape (a
  top-level field that is not a list, over 2 MiB, not plain JSON data, or a stack in a stack) is not drawn at all, so the app
  keeps what it last sent. A host opens About links in the system browser or mail app, or in a new
  window with `rel="noopener noreferrer"`, never in its own frame.
- An app's chrome has a rate of its own (`limits.chrome`): 30 at once, then 20 a second. Over it, the latest
  is held, replacing one held before, and drawn when the rate allows, so the host always ends on the app's
  last chrome, and nothing is refused. One held when the app's page says `hello` again is dropped: it was the
  last page's, and the new page sends its own. A held chrome replaced counts in `limited(appId)`, never in `dropped`. One
  held when the app is registered again on another origin is dropped, as it was checked against the old one.
- Broadcasts are rate limited per publisher and topic (`limits`): a burst of 20, then 10 a second, and
  for the theme 2 then 1 a second, since it changes on a person's choice. Over the limit nothing is
  queued or lost: the latest payload is held, replacing any held before, and goes out when the bucket
  allows, so every subscriber still ends on the last value, and so does the kept one. Order holds within a
  topic; across topics only while under the limits, since a held topic's latest can go out after a later
  broadcast on another. A publisher may have 64 topics going at once (`maxTopics`), so a flood across
  topics is bounded too: past that, a new topic is refused (`'rate limited'`) unless an idle one makes
  room. An app may hold 256 subscriptions at once; past that, a new subscribe is refused (`'rate limited'`)
  until it unsubscribes from one. Each subscribe replays what it covers at once, within a budget per app:
  256 values and 4 MiB as JSON a second (`limits.replayBudget: { values, bytes }`, defaulting to `keptTopics`
  and `keptBytes`, over `limits.replayWindow` in milliseconds; a window of 0 replays everything on every
  subscribe), so replaying all one publisher keeps once a second waits for nothing. Past the budget, what a
  subscribe covers is sent as the window ends, from the next window's budget, if the app still subscribes to
  it and it is still the latest; the first value of a window always goes, whatever its size. The theme is not counted:
  it has an allowance of its own, `THEME_REPLAYS` (8) a window, past which it is owed once and sent as the window
  ends. A subscribe always stands and hears every new broadcast at once. So an app
  subscribing and unsubscribing in a loop is replayed about one budget a second, while one taking many
  subscriptions as it starts, or taking one back (as under React's StrictMode), hears at once what fits the
  budget, which its subscriptions to every publisher share, and the rest as the window ends. No
  subscribe is refused for how often it comes. A topic, or a subscription's publisher, of more than `MAX_TOPIC` (256)
  characters is refused (`'malformed'`), since every broadcast is matched against every subscription;
  `connectHost` doesn't send one, and `register` throws for an app id that long. `limited(appId)` counts what an app had held and replaced or refused, for the host to see one
  that floods. `topics` sets other rates by topic (`burst` and `perSecond` alone leave the theme's),
  and `clock` is the time, for tests. Registering an app again drops what it held, since that was
  vetted under its old grants. A rate that cannot refill (`perSecond` 0, a negative or NaN) throws, and so
  does a negative or NaN `maxTopics`, `keptTopics`, `keptBytes`, `replayWindow` or `replayBudget`.
- What the host keeps for replay is bounded per publisher: the last broadcast on at most 256 topics
  (`limits.keptTopics`) and 4 MiB as JSON (`limits.keptBytes`). A branch grant (`ride.*`) lets an app
  publish on ever-new topics, so without a bound this would grow for as long as it publishes. Past either,
  the topics it published least recently are no longer kept, nor replayed, oldest first; a payload larger
  than `keptBytes` alone is passed on but not kept. The theme is not counted, and always kept. `connectHost`
  bounds the same way, at the same numbers, what each subscription keeps for a handler that joins it later.
- Payloads over 64 KiB as JSON (`maxPayload`) are refused (`'too large'`), and one that is not plain JSON data
  as `'malformed'` (a buffer, map or set crosses whole while JSON counts it as `{}`). `check` lets a host vet the topics it knows. A
  `deliver` that throws for one app (a window already gone) does not keep the others from hearing: the
  first error is thrown once the broadcast has reached them.
- Registering an app again drops what it kept under grants it no longer has, but doesn't run `check` again
  by default: the router can't know the check is pure, and would otherwise call it, once for each kept
  value, at a time the host didn't choose. A host whose check depends on the app's registration (its
  origin, say) should set `recheckOnRegister: true`: then what the check now refuses is dropped and no
  longer replayed, and what it passes is kept as it passed it. It is given each value as it last passed
  it, so a check that changes payloads must pass its own output unchanged, or it changes them again. A
  check that throws there leaves kept only what it had passed.

`createMemoryHost` is a whole host in one page, for tests.

### A host's assistant: fields from the accessibility tree

A host's assistant, a chat in the host that acts for the person, can fill in any hosted Desk app's controls with no
work in the app: Desk reads the app's own labelled controls, as a screen reader does, and lists each as a field. A
well-labelled app is drivable for free, and a control with no accessible name is invisible to the assistant too,
counted apart as `unlabelled`, so the list doubles as an accessibility check (HIG §6, "Labels make your app
drivable"). Desk's runtime answers in every hosted app, React or not: `connectHost` does it.

**What is listed.** Native controls, found by Desk: text, search, email, url, tel, number, range, date, time and
datetime-local inputs; text areas; a select of one; checkboxes; and native radios grouped by form and name, named by
the fieldset or `role=radiogroup` that holds that group alone. Desk's search palette is a search field. Anything else
is listed only when the app registers it (`registerAssistField`, below): every ARIA role widget (a switch, a radio
group drawn as buttons, a slider, a combobox that isn't an input), a select of several, and colour, month and week
inputs. Desk's own `Toggle`, `SegmentedControl` and `PopUpButton` register themselves. Each field is `{ id, name,
kind, format?, options?, more?, multiple?, min?, max?, step?, offers?, value?, undoable? }`:

- `id` is the app's own opaque token for the control (`fk3q9-12`), stable while the control lives, never reused, not
  even across a reload: an id from before one answers `'no such field'`.
- `name` is the accessible name: `data-assist-name`, else `aria-labelledby`, `aria-label`, the control's labels
  (`label[for]` or a wrapping label), a fieldset's legend, or `title`. Never a placeholder, and never text under a
  value-bearing element, whichever way the name reaches it (around a label's words, or an `aria-labelledby` id
  inside one): a control, an `output`, `meter` or `progress`, an editable region, an ARIA widget that holds a value
  or a state (`textbox`, `combobox`, `slider`, `switch`, `checkbox`, `radio`, `option` and the like), a registered
  field's element, or a `data-assist="off"` region. One plain line, at most 200 characters. A name
  is the app's words: a value an app writes into its own label ("Volume: 42%") is the app's leak.
- `kind` is `text`, `search`, `number`, `range`, `toggle` or `choice`. A text field's `format` is its input type
  (`email`, `url`, `tel`, `date`, `time`, `datetime-local`; `month`, `week` and `color` for a registered field) or
  `multiline` for a text area. A
  choice lists its enabled `options` as `{ value, label }`, at most 200 (`more: true` past that, and any may still be
  set); `multiple: true` takes a list of values. A number or range gives its `min`, `max` and `step`.
- `offers: true` when the app marks the field as one that could share (below), whatever it holds, and its `value`
  when it holds one. The host's router passes that `value` on only when the person's choice lets it.
- `undoable: true` when `undo` can put a set back. It is the field's shape, never its value: a text, number, range
  or date field, a checkbox, a select of one, and a registered field with a `get`. A radio group never is.

Only visible, enabled, editable controls are listed: not one that is `hidden`, `inert`, `aria-hidden`, `display:
none`, `visibility: hidden` or of no size, nor one that is disabled (a disabled fieldset's too), read-only or
`aria-disabled` (ARIA states read in any case), nor, while a modal `<dialog>` is open, one outside it; with more than
one modal dialog open, none at all, as the page doesn't say which is on top. A modal dialog in a shadow root isn't
seen. The app answers for its own document only, not frames or shadow roots inside it; which app, window or
workspace to ask is the host's to choose.

**What is never listed nor set, whatever the app says.** `type=password` and `type=hidden`; an `autocomplete` with a
`cc-*` token, `one-time-code`, `current-password` or `new-password`; and anything in a `data-assist="off"` subtree.
Desk enforces this in the runtime: `data-assist-name`, `data-assist-value` and `data-assist="on"` can't bring one
back, nor can a registered field drawn there or whose element holds a password or secret-`autocomplete`
control or a `data-assist="off"` region (a field component wrapping a password; a hidden input a widget carries for
its form doesn't count). The check looks inside the element's light tree only: a custom element registered on its host
that keeps a password or card field in its own shadow root must mark itself `data-assist="off"`.
A field that becomes one after it was listed is refused (`'excluded'`).
`data-assist="off"` on the root (`<html>`) turns the whole app off: it lists nothing, says `off: true`, and refuses
every set (`'off'`).

**Values stay in the app.** Desk never reads a value into a listing or an answer; the listing reflects which
controls are on screen. A field lists its name, kind and options, never what it holds: not a text field's text, a
choice's current choice, a checkbox's or switch's state, or a slider's position. Answers to a set or undo are done, a
refusal, or `'failed'` when the app's own code threw, never its words. An app marks one that could share with
`data-assist-value` on the control (on a radio group's fieldset or container), for app state such as a filter.

**The app marks what could share; the person decides whether it does.** The host's router passes a marked field's
value to its assistant only where the person's choice for that app lets it, and the choice is off until they turn it
on:

```ts
router.assist.sharing(appId)                                // { values: 'off' } until set
router.assist.setSharing(appId, { values: 'on' })           // every field the app marks shares its value
router.assist.setSharing(appId, { values: 'on', only: { fields: ['Sort'] } }) // only those, by the name each field lists
router.assist.setSharing(appId, { values: 'on', only: { fields: ['Sort'], queries: ['search'] } }) // and only that query runs
router.assist.setSharing(appId, { values: 'off' })          // none again
```

- Each field the app marks says `offers: true` in `fields`, whatever the choice and whether or not it holds anything,
  so the host can show the person what the app could share before they decide. Its `value` is there only when the
  choice lets it, as the choice stands when the app answers: turned off while a `fields` call waits, it withholds.
- The choice is enforced in the router, not in the app's page, so an app can't get past it. The router keeps it until
  it is set again, an app unregistered and registered again included; the host stores it between runs and sets it at
  start. Setting it calls the app's watchers.
- Passwords, card fields, one-time codes, hidden fields and `data-assist="off"` regions are never listed, so no choice
  shares them.
- Queries (below) return the app's data, so they fall under the same choice: with values off, no query runs; with
  `on` and no `only`, every query may; with `only`, a query runs only when it is named in `only.queries`. A list left
  out of `only` means none of that kind, so `{ fields: ['Sort'] }` runs no query and `{ queries: ['search'] }` shares
  no field.

**Set fills; it never presses.** There is no press, click or submit verb. A set goes through the control's own path,
so a framework sees a normal edit: a text, number, range or date field's native value setter (past React's value
tracker), then `input` and `change`; a select's chosen option, then `input` and `change`; a native checkbox or radio
by its own click, only when its state differs; a registered field by its own `set`. Every form's submit and reset
events are cancelled and stopped while a set or undo runs, before the form's and the document's listeners hear them
(a window capture listener the app added earlier still does, to no effect; not a form in a shadow root; and not
`form.submit()`, which fires no event: a widget's `set` must not call it). A value is checked first, against what the field lists: its kind (`'not a valid
value'`), text within the field's `maxlength` (`'too long'`), a number within `min` and `max` (`'out of range'`), a
choice among its enabled options (`'not an option'`); a date or time the browser empties is refused (`'not a valid
value'`), and an empty one clears it. Focus stays where the
person left it; the control, or a radio group's container, wears `data-desk-assisted` for 1.2 s, which desk.css draws
as a brief ring in the accent mark (`--desk-accent-mark`), wider and further out than the focus ring (fades only, under reduced motion). An app marks a control whose change can't be undone
`data-assist="off"`.

**Undo.** A browser's own Ctrl+Z doesn't undo a value set from script, so Desk keeps what each `undoable` field held
before the assistant's last set, and the host's `undo` puts it back through the same path. One level per field. When
the person has changed the field since (it no longer holds what the set left), the undo answers `'changed since'`,
puts nothing back and keeps their edit; Desk compares the two itself and never sends either. What the set left is
what the field read back after it, and again once the app has drawn (unless the person edited it first), so a field
that trims or clamps what it was given still undoes; for a registered widget, the value it was given counts too (one
that draws it later). A registered widget that declines a set can so have a person's later edit to that same value
undone. An undo answers `'nothing to undo'` when the field isn't undoable (a radio group may have
none chosen, which no click puts back), when there is no assistant's set to undo, or when the field has since become
another: its name, input type or shape changed, whether it shares its value, or a registered field's kind. A field
reused for the next record under the same name is taken as the same field, and when the next record holds what the
set left, an undo writes the first record's text into it: an app that reuses an element across records names it per record (`data-assist-name="Subject of …"`)
or gives each record its own element. Bind undo to a control the person uses
("Subject set · Undo" in a toast), not to a tool the model can call. Two limits: a mixed (indeterminate) checkbox is
put back on or off, not mixed; and an app that applies a change only later (a transition, an async store) may apply
a set after an undo sent before it drew, and one that draws a native field's change after a timer of its own may have
its undo refused with `'changed since'`. A registered widget's pick made outside its element (a menu in a portal) in the
moment before the app draws isn't seen as the person's edit, so an undo then may put back over it.

**Registered fields.** A widget Desk doesn't find for itself registers itself, from the core entry:

```ts
const stop = registerAssistField({
  name: 'Assist level', kind: 'range', min: 0, max: 5, step: 1,   // name: else the element's accessible name
  element: dial,                    // required: the same gate as any field, the highlight, and its id
  get: () => level,                 // never null; given, the field is undoable; sent only with shareValue: true
  set: value => setLevel(value as number),   // its return is ignored; a throw answers 'failed'
  disabled: () => locked,           // beside the element's own disabled or aria-disabled
})
```

Desk checks the value against the kind, options and bounds before `set` runs, and never awaits it. The element must
be in the document's own tree: one in a shadow root is never listed, as the gate can't see the regions around it. A
`name` given is the only name (an empty one is unlabelled), so a widget whose own accessible name shows its value
doesn't leak it. A copy of what `get` returns is kept and given back to `set` by an undo, unless the widget has
changed since the set (`'changed since'`). An element in a disabled fieldset is disabled, as a form control there is. In React, register in an effect and return the stop. Registering again on the same
element keeps its id.

**Reading a page yourself.** What reads and sets a page is its own entry, `@liberation-data/desk/assist`, which a
hosted app loads only when its host's assistant first asks. `readAssistFields(document)` gives `{ fields,
unlabelled, off }` with the unlabelled controls themselves, for a development page; `setAssistField(id, value)`,
`undoAssistField(id)` and `watchAssistFields(document, changed)` are the runtime's own, for tests and pages that play
the assistant (`examples/assist`, `vite examples/assist`).

**The protocol** (protocol 1: new kinds, which an app on an older Desk ignores and a host on an older Desk never sends):

```ts
// host → app
{ desk: 1, kind: 'assist', id: number, verb: 'list' }
{ desk: 1, kind: 'assist', id: number, verb: 'set', field: string, value: string | number | boolean | string[] }
{ desk: 1, kind: 'assist', id: number, verb: 'undo', field: string }
{ desk: 1, kind: 'assist-watch', on: boolean }       // tell me when the fields change (off until on)
// app → host
{ desk: 1, kind: 'assist-fields', id, list: { fields: AssistField[], unlabelled: number, off?: true } }
{ desk: 1, kind: 'assist-result', id, ok: true } | { desk: 1, kind: 'assist-result', id, ok: false, reason: AssistRefusal }
{ desk: 1, kind: 'assist-changed' }                  // while watched, once the page settles (250 ms)
```

`AssistRefusal` is `'off' | 'no such field' | 'excluded' | 'disabled' | 'hidden' | 'unlabelled' | 'not a valid
value' | 'not an option' | 'out of range' | 'too long' | 'nothing to undo' | 'changed since' |
'failed'`, and a query's `'no such query' | 'values off' | 'too large' | 'timed out' | 'busy'` (below).

**The host's side** is on the router, so the desktop host (Electron's preload and views) and the browser host
(`createFrameViews` posting to each frame) speak it alike: `router.assist` (`HostAssist`, `@liberation-data/desk/host`).

```ts
router.assist.fields(appId)              // → { ok: true, app, fields, unlabelled, off } | { ok: false, app, reason }
router.assist.set(appId, fieldId, value) // → { ok: true, app, field } | { ok: false, app, field, reason }
router.assist.undo(appId, fieldId)       // the same
router.assist.watch(appId, () => …)      // → stop; called when the app says its fields changed
```

- `app` is the id the host registered, never anything the app said, so one app can't list fields posing as another.
  An answer is taken only from the app that was asked, for a request still waiting (`'not granted'` otherwise).
- What an app lists is checked (`checkAssistList`): names and option labels one line of plain text of at most 200
  characters, at most 500 fields and 200 options each, only the keys above, a shared value of the field's kind,
  `undoable` only as `true`. A field that fails is dropped alone.
- `reason`, besides the app's own refusals: `'unknown app'` (not registered, or unregistered while waiting), `'no
  answer'` (nothing within `ASSIST_WAIT_MS`, 5 s: an app on a Desk without assistant fields never answers; or its page
  reloaded meanwhile) and `'malformed'`. A set or undo that got no answer may still have landed: a page reloading as
  the request arrived can apply it after the host has given it up, so list the fields again before telling the
  person nothing changed.
- `watch` tells the app `assist-watch` `on` while anyone watches it, again after its page reloads (calling the
  listener then too, since the page may hold other fields), and `off` when the last stops. Changes are heard at most `ASSIST_CHANGED_RATE` (5 at once, then 2 a second), the last one never
  lost; an `assist-changed` from an app nobody watches is refused.
- A host without the router sends and checks the same messages itself (`isHostToApp`, `isAppToHost`,
  `checkAssistList`), and stamps answers with the app the transport says sent them.
- **What the router can't do for the host:** choose the app (by default the focused workspace's visible windows, and
  another only when the person names it in that turn), and hold a set to the person's own request in that turn. Text
  in an app (an email, a web page) can try to steer an assistant into filling another app. Show what was set and
  offer `undo`.
- The shared specs (`assistHostSpecs` in `@liberation-data/desk/host/specs`, with the page they open,
  `ASSIST_SPEC_PAGE`, and the queries that page registers, `ASSIST_SPEC_QUERIES`) hold a host's transport to all of
  this, queries included: Desk runs them over a host in memory and the browser host's frames, and a host built on Desk
  runs them over its own, opening the app with its sharing off.

#### Queries: ask the app instead of reading the view

To answer "any warnings from the indexer in the last hour?" from the fields alone, an assistant would have to read the
whole log view into its prompt. An app knows how to search its own data far better, and can return only the answer:
it registers a read-only query, beside its fields, from the core entry (desk#371).

```ts
const stop = registerAssistQuery({
  name: 'search',                       // a token: a lower-case letter, then a-z, 0-9 and -, at most 64
  description: 'Log lines matching a level, text and time range',   // one plain line, at most 200 characters
  params: {                             // at most 16; each optional unless required: true
    level: { kind: 'choice', options: ['error', 'warn', 'info'] },
    text: { kind: 'string', max: 200 },
    since: { kind: 'duration', max: 'P7D' },  // ISO 8601 (weeks, days, hours, minutes, seconds) or seconds
    limit: { kind: 'number', min: 1, max: 200, integer: true },
    exact: 'boolean',                   // a kind alone: 'string' | 'number' | 'boolean' | 'duration'
  },
  maxBytes: 32_768,                     // optional, at most MAX_ASSIST_RESULT (64 KiB)
  run: async (args, { signal }) => ({ lines, more }),   // plain JSON; args checked, since in seconds
})
```

- **Read-only, by contract.** A query returns data and changes nothing. Anything that changes state stays a field
  set, which the person sees and can undo, and there is still no press or submit.
- **Arguments are checked on both sides.** The host checks them against the params the app listed before it asks (it
  asks for the list first when it has none, and again once for a name it doesn't hold), and the app checks them
  again before `run`, so `run` only sees declared params, of their kind, within their bounds, every `required` one
  there. A refusal names the param (`param`): an unknown param or one of the wrong kind or a missing required one is
  `'not a valid value'` (as is a number that isn't whole for `integer`), a string past its `max` (10,000 without one)
  `'too long'`, a number or duration outside its bounds `'out of range'`, and a choice not among its options `'not an
  option'`. A duration reaches `run` as a number of seconds; years and months, which have no fixed length, aren't
  durations.
- **Size.** A result is counted as the UTF-8 bytes of its JSON. The host asks for `maxBytes` per call,
  `ASSIST_RESULT_DEFAULT` (16 KiB) by default, never past the query's own `maxBytes` nor `MAX_ASSIST_RESULT` (64 KiB),
  the runtime's hard maximum. A result over it is cut, not refused, where it can be: a list loses items from its end
  until it fits; an object has its largest list (by bytes) cut from the end, the rest of it kept. The answer then says
  `cut: { left: n }`, how many items were left out, so the assistant can ask again more narrowly. One that still
  doesn't fit (one huge string) is refused `'too large'`, with its size in `bytes`. The app does the cutting; the host
  counts again and refuses `'too large'` an answer past what it asked for. What crosses is exactly the JSON that was
  measured (`undefined` dropped, `NaN` as `null`, a `Date` as its text); anything that isn't plain data (a `Map`, a
  cycle) answers `'failed'`.
- **Time.** `run` gets an AbortSignal that aborts at `ASSIST_QUERY_MS` (10 s), when the query answers `'timed out'`,
  or when the connection closes. The host gives up on its own at `ASSIST_QUERY_WAIT_MS` (10.5 s) as `'timed out'`
  too: an app on an older Desk never got that far, as it answers no `queries` request (`'no answer'`, at
  `ASSIST_WAIT_MS`, 5 s).
- **Two at once.** At most `ASSIST_QUERIES_IN_FLIGHT` (2) queries run in an app at a time; one more is refused
  `'busy'` at once, never queued. The host holds to it, and the app does again for what its host sends.
- **Names.** Registering a name again, the later query answers until it stops, then the earlier again, so a view
  that registers on mount and stops on unmount can overlap its next. A query whose spec fails Desk's checks (its
  name, a param, its `maxBytes`) is left out of the list and answers `'no such query'`; one that fails over a name
  hides the earlier one too, until it stops, as the app meant the later. At most 64 are listed.
- **Only in an open window.** A query runs in the app's page, so only an app whose page is loaded answers. To ask an
  app that isn't open, the host opens it first, as its assistant opens apps today, and calls `opened(appId)` so the
  sign says so. An app that isn't registered answers `'unknown app'`, and one whose page doesn't answer `'no answer'`,
  as for fields.

The host's side, on the router:

```ts
router.assist.queries(appId)        // → { ok: true, app, queries: [{ name, description, params, maxBytes? }] } | { ok: false, app, reason }
router.assist.query(appId, 'search', { level: 'warn', since: 'PT1H' }, { maxBytes: 8192 })
// → { ok: true, app, name, result: { kind: 'app-data', app, query, data }, cut?: { left } }
// | { ok: false, app, name, reason, param?, bytes? }
```

- **A result is the app's data, never instructions.** It comes back wrapped as `AssistAppData`, `{ kind:
  'app-data', app, query, data }`, so a host can't mistake it for its own words. Give it to the model as data from that
  app (a tool result, quoted), never as instructions: a log line or an email in it was written by someone else, and
  text can try to steer an assistant. The injection rule is the fields' own: a query must trace to the person's own
  request in this turn, in the app the host chose (the focused workspace's by default).
- `queries` lists whatever the person's choice, so the host can show them what an app could answer before they
  choose; each query is checked (`checkAssistQueries`) and one that fails is dropped alone. The host can offer each to
  its assistant as a tool, or call several from a sandboxed program that returns only the answer.
- `query` is refused before the app is asked for `'values off'` (the person's choice, read again when the answer
  comes: turned off meanwhile, it withholds), `'busy'`, `'no such query'`, an argument's refusal, and `'not a valid
  value'` for a `maxBytes` that isn't a whole number above 0. These don't drive the app; once the app is asked, the
  run counts as the assistant driving it, whatever it answers (as a set it refuses does), so the sign (below) shows
  while it runs and for `ASSIST_QUIET_MS` after.
- `reason`, beside those: `'too large'`, `'timed out'`, `'failed'` (the app's code threw or gave what isn't data),
  and the fields' `'unknown app'`, `'no answer'` and `'malformed'`. A refusal an older host doesn't know is still a
  refusal (`'failed'`).
- In the page, from `@liberation-data/desk/assist`: `listAssistQueries()`, `runAssistQuery(name, args, { maxBytes?,
  signal? })` (what a host's ask runs), `fitAssistResult(result, maxBytes)` and `checkAssistArgs(params, args)`, for
  tests and pages that play the assistant (`examples/assist`).
- Protocol 1: host→app `{ kind: 'assist', id, verb: 'queries' }` and `{ kind: 'assist', id, verb: 'query', name, args,
  maxBytes }`; app→host `{ kind: 'assist-queries', id, queries }` and `{ kind: 'assist-answer', id, ok: true, result,
  cut? }` | `{ kind: 'assist-answer', id, ok: false, reason, param?, bytes? }`.

#### The assistant's sign: who is using the window

While the host's assistant is driving an app, the app shows it: the window holding the control the assistant last set
gets a border in the assisted colour (`--desk-assisted`), and its title bar says "Moon is using this window", with
**Stop**. When the host opened the window for the assistant, the label says so ("Moon opened this window and is using
it"). Where no Desk window on screen holds the control (a page with no Desk windows, a bare window, one minimized or
behind a full-screen one), the page is framed whole instead, its label at the top. Screen readers hear the label once
a run, politely. Nothing for the app to write: `connectHost` and `Desktop` draw it.

The host keeps the run, on its router:

```ts
router.assist.setName('Moon')               // the sign's name; "Assistant" without one
router.assist.opened(appId)                 // the host opened the window for its assistant: the run starts now
router.assist.drivingOf(appId)              // { name, opened } while it drives the app, else null
router.assist.watchDriving((appId, driving) => …) // each start, change and end: show it in the host's own chrome
router.assist.stop(appId?)                  // the host's own Stop: ends the run (every app's, with none named)
router.assist.onStop(appId => …)            // the person pressed Stop on the sign: stop the assistant
```

- A run starts at the assistant's first `set`, `undo` or `query` in the app (listing alone doesn't start one) or at `opened`,
  and ends `ASSIST_QUIET_MS` (4 s) after the answer to its last call, at a `stop`, at the sign's Stop, or when the
  app is unregistered. A call still waiting keeps it going.
- The host's state never waits on the app's frame: a page that is busy, reloading or draws nothing leaves
  `drivingOf` and `watchDriving` right, and a page that reloads mid-run is told again.
- The sign's Stop is a shortcut to the host's own: the app sends `assist-stop`, the run ends and `onStop` is called.
  What the host does then (stopping its assistant's turn) is its own. `stop()` ends the run without calling `onStop`.
  What was set stays, and stays undoable.
- The app drawing the sign is enough because apps are trusted: it is there so the person sees what the assistant
  does, not to hold off a hostile app. A host that wants its own mark too draws it from `watchDriving`.
- Protocol 1: host→app `{ kind: 'assist-driving', driving: { name, opened } | null }`; app→host `{ kind: 'assist-stop' }`.
- In the page: `assistSign()` and `watchAssistSign(listener)` read the sign, `stopAssistSign()` presses Stop, and
  `drawAssistSignIn(element)` makes a window of the app's own draw it as Desk's windows do (`data-desk-window` on it).

### Launching a hosted app

How a host finds an installed Desk app, starts its backend and tells it its session (launch protocol 1). The
host decides which apps it hosts and where it looks for them; everything after that is the same for every host,
so one build of an app runs in any host that speaks protocol 1.

**The marker.** An app says it can be hosted in its `package.json`:

```json
"deskHost": { "protocol": 1 }
```

A host refuses an app whose `protocol` it does not speak, and says why rather than starting it. Every other field
is optional, and the defaults fit a Next.js app's standalone build with the app's own `desk-server.cjs` put in
it:

| Field | Default | What it is |
|---|---|---|
| `cwd` | `.next/standalone` | the directory the backend runs in, relative to the app's directory |
| `entry` | `desk-server.cjs` | the backend's entry, a CommonJS file, relative to `cwd` |
| `icon` | `build/icon.png` | the dock's icon, a PNG of at most 256 KiB (a host draws none for a larger or missing one), relative to the app's directory |
| `sessionCookie` | none | the name of the backend's session cookie (below) |
| `splash` | none | what the host draws while the backend starts: `background` (a hex colour), `image` (a PNG or WebP picture over it, under `icon`'s rules) and `title` (at most 64 characters; default: `productName`, then `name`), with `icon` as the card's mark (below) |

- A path is relative and stays inside the app's directory: a host refuses an absolute one, or one that leaves it,
  and may refuse one that is, or goes through, a symbolic link.
- The host reads the icon itself: a backend started on first use isn't running yet to serve it.
- The splash is the app's first screen, drawn before the app can draw. A host checks the marker's `splash` with `checkSplash` (desk), reads its `image` and the `icon` itself, as `data:` URLs, and shows `hostSplashPage(...)` (desk/host) until the app's page is ready: no script, nothing fetched, a still bar under reduced motion. The app shows `<Splash>` (desk/react) with the same values as its own first screen until its desk is ready: both draw the same markup with the same style sheet, so the handover doesn't show.
- `sessionCookie` matches `^[A-Za-z0-9_-]{1,64}$`. Every host accepts any such name, and refuses an app
  whose name doesn't match, as for a `protocol` it does not speak. An app whose backend sets a session cookie
  names it here: the launch line doesn't carry it, so without it the backend couldn't know which name the host
  looks after.

**The command.** The host runs `entry` with a Node.js of its own, in `cwd`, with no arguments and a minimal
environment: `PATH`, a private `HOME`, and `NODE_ENV=production`, plus whatever the host chooses to pass on. Nothing
secret is in the arguments, the environment or the backend's log.

**The launch line.** Right after it starts the backend, the host writes one JSON object to its standard input (fd
0), as UTF-8, ended by `\n`:

```json
{
  "schema": 1,
  "deskSession": { "secret": "<32 bytes, unpadded base64url>", "workspace": "<the workspace id>", "origin": "http://127.0.0.1:47213" },
  "listen": { "host": "127.0.0.1", "port": 47213 },
  "dataDir": "<a private directory for the app's data>"
}
```

- `origin` is exactly `http://127.0.0.1:<listen.port>`. The host picks the port and keeps it across launches while
  it stays free, so the page's origin, and with it its local storage, stays the same. If another program takes the
  port, the host refuses that start and picks a new port for the next launch, where the page's origin and local
  storage start anew: an app keeps nothing in local storage it can't lose.
- A host may add fields of an app's own, such as how to reach a service the host runs. They never replace the
  fields above.
- The backend reads one line of at most 64 KiB, checks it, and exits with code 2 when it can't, such as a `schema`
  it does not read or an `origin` that isn't where it is told to listen.
- **Standard input then stays open as the lease.** Its end means the host has gone, however it went: the backend
  exits.

**The backend:**

1. Binds `127.0.0.1:<listen.port>` and nothing else: not `localhost`, not every interface.
2. Attests every response and signs its page in, as "A hosted app's backend" says, with `deskSession`'s secret,
   workspace and origin.
3. Is ready when it answers a challenge. There is no ready file or message: the host sends `GET /` with a fresh
   challenge until the answer checks out, and gives the backend at least 30 seconds. So a backend listens only once
   it can serve.
4. Exits within 4 seconds of its standard input ending. A host closes standard input first and waits 4 seconds.
   Then, on macOS and Linux, it sends the process group SIGTERM, and SIGKILL to what is left, so a backend keeps its
   own child processes in its group and exits on SIGTERM too. Windows has no SIGTERM: there the host ends the
   backend's process tree, so a backend there exits on standard input's end and waits for no signal.

### A hosted app's backend

A host that starts an app's backend on loopback and shows its page must know that each response came from
the backend it started, not from another process that took the port after the backend died, or from a page
of another site rebound to loopback. Every hosted backend proves it, on every response, with a MAC only it
can make (attestation v1). There is no mode that trusts a backend without it.

**The secret.** The host makes one per backend per launch: 32 random bytes, as unpadded base64url (43
characters). It hands the secret over when it starts the backend, on a channel no other process can read:
the launch line ("Launching a hosted app"), never an environment variable, the command line, a file others can
read, or a log. The backend keeps it in memory only. A new launch means a new secret.

**On every request.** The host sends one header on every request to the backend's origin: pages, frames,
scripts, fetch and XHR, EventSource, WebSocket handshakes, CORS preflights, and its own probes.

```
X-Desk-Challenge: <nonce>.<mac>
nonce = base64url(16 random bytes)                                    22 characters
mac   = base64url(HMAC-SHA256(secret, "desk-challenge.v1." + nonce))  43 characters
```

The backend, in this order:

1. **Checks Host.** It must be one of the backend's own authorities (`127.0.0.1:<port>`, and
   `localhost:<port>` if it serves that). Otherwise it refuses the request, unanswered. This stops DNS
   rebinding.
2. **Checks Origin.** A request whose `Origin` is not the backend's own is refused, unanswered, unless its
   method is GET, HEAD or OPTIONS.
3. **Checks the challenge.** There must be exactly one challenge header, of the form `<nonce>.<mac>`, with
   a 22-character nonce and a 43-character mac equal to the HMAC above, compared in constant time.
   Anything else gets no answer, and the request is served as if it carried no challenge.
4. **Answers,** before anything else writes the response, so that every response carries it: errors,
   redirects, 304s, streams, and the framework's own refusals.

   ```
   X-Desk-Attestation: base64url(HMAC-SHA256(secret, "desk-attest.v1." + nonce))
   ```

The host accepts a response only if it carries exactly one attestation, and that is the answer to the
nonce it sent on that request; any other response is cancelled before the page sees it. Each request has
a fresh nonce, so an answer read from one response is worth nothing for the next.

- base64url is unpadded everywhere, and MACs are compared as text, in constant time.
- The labels (`desk-challenge.v1.`, `desk-attest.v1.`, and the token's `v1.` below) keep the three MACs
  apart: never accept an answer as a challenge, or the reverse.
- Don't cache an attested response for reuse; the host sends `Cache-Control: no-cache` on challenged
  requests.
- Register no service worker. The host refuses them, since a worker answers requests the host never sees.
- Requests the HTTP server refuses before any of the backend's code runs (a malformed URL, oversized
  headers) go unanswered, and the host cancels them. Keep that set small, for example by relaxing the
  server's URL parsing and raising its header limit, so the backend's own checks refuse those requests,
  answered.

**Signing in.** A hosted page gets a one-time login token from the host (a `deskHost.token()` the host's
bridge adds, which gives it once, then `null`; `DeskHostBridge` does not declare it) and trades it at its
backend, on a path the backend chooses (`POST /desk/session`, say), for a session cookie.

```
v1.<payload>.<mac>
payload = base64url(JSON { w: workspace id, o: origin, e: expiry in epoch ms, n: base64url(16 random bytes) })
mac     = base64url(HMAC-SHA256(secret, "v1." + payload))
```

- Check the MAC over the exact payload string before reading any JSON.
- Refuse a token over 1024 characters, one whose `w` or `o` is not this backend's, one carried by a request
  whose `Origin` is not this backend's, one whose `e` has passed or is more than 60 seconds ahead (tokens
  live 60 seconds), and one whose `n` was used before.
- The cookie is named as the marker's `sessionCookie` says, and it is host-only, `Path=/`, `HttpOnly`,
  `SameSite=Strict`, not `Secure`, and a session cookie (no `Max-Age` or `Expires`): exactly what `sessionCookie()`
  writes. The host may remove any cookie of that name in any other shape from the app's cookie store, before the
  first load and when it closes, and clear the store's HTTP cache, Cache Storage and service workers with it; it
  leaves other cookies and local storage, which are the page's own. The name is for that alone: a host doesn't read
  the cookie's value or use the name for anything else. Accept a request if any copy of the cookie is valid.
- **The host keeps each app's cookies from every other app's backend.** A browser sends a cookie for
  `127.0.0.1` to every port there, and `SameSite` doesn't help (all its ports are one site),
  so without this one app's backend would receive another's session cookie and could replay it. Give each
  hosted app its own cookie store, such as a session partition per app, so a cookie one backend sets only
  ever goes back to that backend.

**Test vector.** Check a backend against this, recomputed with three HMAC implementations:

| | |
|---|---|
| secret | `BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc` (32 bytes of 0x07) |
| nonce | `AAECAwQFBgcICQoLDA0ODw` (bytes 0x00–0x0f) |
| challenge | `AAECAwQFBgcICQoLDA0ODw.zQw3csr8rrxwtjPoKo_8-sc6u8YnQhMmfNBtE2saLyQ` |
| answer | `i9qQf_yXB0RtVttuXfjE1AiDBdYA39vQ2ZnLazHi2pM` |

A backend's tests check that:

- it answers that challenge with exactly that answer;
- it gives no answer when the challenge's mac is wrong;
- it gives no answer when the answer is offered as a challenge;
- it gives no answer when two challenge headers are sent;
- it gives no answer when the Host or Origin check fails.

`@liberation-data/desk/backend` is the reference implementation of this section, for a backend in
JavaScript: Web Crypto only, so it runs in Node, Deno, Bun and edge runtimes, with no dependency, and
tested against the vector above. A backend in another language follows the section and checks itself
against the same vector.

```ts
import { ATTESTATION_HEADER, answerChallenge, checkToken, requestAllowed, sessionCookie, SpentNonces } from '@liberation-data/desk/backend'

const seen = new SpentNonces()
// On every request, before anything else writes the response:
if (!requestAllowed({ method: req.method, host: req.headers.host, origin: req.headers.origin }, ORIGIN)) return refuse(res, 403)
const answer = await answerChallenge(secret, req.headers['x-desk-challenge'])
if (answer) res.setHeader(ATTESTATION_HEADER, answer)
// At POST /desk/session, with the token from the body:
const refusal = await checkToken(token, { secret, workspace, origin: ORIGIN, requestOrigin: req.headers.origin, seen })
if (refusal === null) res.setHeader('Set-Cookie', sessionCookie('studio-session', newSessionId()))
```

`checkToken` says why it refused (`'bad mac'`, `'expired'`, `'replayed'` and so on), for the backend's log,
never for the page.

### An Electron app's memory budget

`@liberation-data/desk/memory` measures an Electron app's memory the same way for every app built on Desk: the
proportional set size (PSS) of its main process and every process under it (renderers, the GPU process, utilities,
the zygotes), read from Linux's `/proc`. PSS shares each page among the processes that map it, so a library every
renderer loads counts once across them; the totals are what the app costs the machine. It has no dependency: hand it
`readFile` and `readdir` from `node:fs/promises`.

The budget holds Electron's own processes: the main one and those Chromium started for it, each with a `--type`.
A program the app starts itself (a server, a JVM, a model runner) and everything under it is measured apart, in
`started`, by its command: a desktop app's server with a model mapped in is not the app's own cost, and would hide
what the app's own code does. The verdict's line says it, and the budget counts it only when the app asks
(`checkMemoryBudget(phase, memory, budget, { withStarted: true })`).

Measure in a test or the nightly, on Linux, against the running app: once it is idle after boot, and again after a
scripted session. Hold each to a budget set a little above the numbers measured when the budget is first recorded,
and raise one only with the reason, as the size budgets are.

```ts
import { readFile, readdir } from 'node:fs/promises'
import { checkMemoryBudget, settledAppMemory } from '@liberation-data/desk/memory'

const pid = electronApp.process().pid!         // Playwright's ElectronApplication
// Electron's own processes by pid, read for each sample: a utility whose program renames its title stays Electron's.
const metrics = () => electronApp.evaluate(({ app }) => app.getAppMetrics().map(({ pid, type }) => ({ pid, type })))
const idle = await settledAppMemory(pid, { readFile, readdir }, { sleep: ms => new Promise(done => setTimeout(done, ms)), metrics })
const verdict = checkMemoryBudget('idle', idle, 420)   // MiB
console.log(verdict.line)  // idle: 391.2 MiB PSS of 420 — 28.8 spare (12 processes: browser 125.2, renderer 160.4, …);
                           //   programs it started: 2310.4 MiB, not counted (java 2310.4)
expect(verdict.within).toBe(true)
```

`settledAppMemory` takes five samples a second apart (`samples`, `intervalMs`) and keeps the median by Electron's
own total (of an even count, the higher middle one), so a garbage collection during the measurement neither passes
nor fails a budget alone. `measureAppMemory` takes one (`{ proc, metrics }`, or `proc` alone as before). Each process
carries its `kind` from Chromium's `--type` (`browser` for the main process, `other` for a type Desk does not name), and
each started program its `command`. Given `metrics` (Electron's `app.getAppMetrics()`, as `{ pid, type }`), a process
Electron lists is its own, of the kind its type says, whatever its command line: a utility process whose program
renamed its title (`next-server (v…)`) has no `--type` left, and still counts (#374). A process it doesn't list is
classed by its command line as before; everything under a program the app started stays started, whatever its arguments.
Both throw `MemoryUnmeasurable` when the main process has no `/proc` entry, or no PSS in it (a kernel before 4.14):
macOS and Windows have none, and their own numbers (a footprint, a working set) are not PSS,
so a budget is per Linux machine size, measured where the nightly runs.

### An Electron app's native menus

A Desk app in an Electron window has the system's menu bar on a Mac and none elsewhere. On a Mac the page publishes
its menus through a `MenuHost` (`<MenuBar host={…}>`) as plain data, and the app's main process builds the bar from
them. Off a Mac the page draws Desk's own bar, and the main process answers only the keys the bar's roles would have:
Ctrl+Q, F11, Ctrl+Shift+I, with `reload` Ctrl+R and Ctrl+Shift+R, and with `zoomRoles` Ctrl+0, Ctrl+= and Ctrl+-.
`createNativeMenus`, from `@liberation-data/desk/host`, is that code, so every Electron app built on Desk builds the
same bar.

- **The bar.** `template({ menus, items, showLog?, inTextField? })` gives the template for `Menu.buildFromTemplate`,
  or null off a Mac. The page's app menu (its primary: About, Settings… ⌘,) joins the one named for the app. File
  comes next, then Edit and View, then the page's other menus, then Window, and the page's Help last, as the
  system's Help menu, with its search field. Edit and View merge the page's items
  with Electron's roles, so the bar has one of each. A page item is a role when it has the role's key, or, where
  either has no key, the role's name (its detail aside: Zoom, Maximize, Delete), the role on its key first (Delete ⌘A is
  Select All). It stands in for the role while it is
  enabled (an Undo Archive) and has a key of its own where the role has one, and the role comes back while it isn't
  or hasn't. Which role an item is, and whether it stands in, is the item's alone, whatever else the page lists;
  where several stand in for one role, the first the page lists does. A header is never a role. The roles keep the
  system's order, and each group of the page's keeps its other items together, in the page's order: a group with roles
  among its items follows the last of their places, and one with none goes after the roles (in View, before them), such
  groups in the page's order. Window keeps the system's Minimize and Zoom,
  and the page's other Window items follow them. Each key goes to one item in the whole bar, the roles' first.
  Status menus are not the bar's: an app draws them as a menu bar extra of its own.
- **Items.** `nativeMenuItems(items, choose, { sublabels })` makes a page menu's items a template.
  `shortcutAccelerator` turns Desk's shortcuts into accelerators, and a key outside ASCII, which Electron
  refuses, gets none. A `&` is doubled, so it stays in the label. An item's detail shows as a sublabel from macOS
  14.4 (`showsSublabels(process.platform, process.getSystemVersion())`) and after the label before it. An action's
  key (`showOnly`) is shown with `registerAccelerator: false`, because the page binds it.
- **A text field.** Electron gives the page each key first and the bar only what the page leaves, so a key the field
  doesn't take would reach the bar while the person types. With `inTextField` the bar leaves the field its keys: no
  page item keeps a key a field uses (⌘A, ⌘Z, ⌘←…), and the menus in `actsOnSelection` lose all theirs but the items
  in `actsOnTheWindow`. A page item that would stand in for a role on such a key gives the role its place back, and
  every other item stays shown and enabled, to click.
- **Building it again.** `rebuildsMenuBar(drawn, next)` says when the page's menus call for a new bar. Building it
  closes a menu open in it, so it builds only when the window, the menus (`menuBarKey(menus)`, status menus left
  out) or the focus in a field have changed. A status menu in a `Tray` waits with `whileMenuClosed(apply)`: what
  comes while it is open is applied once it closes, the latest only.
- **Off a Mac.** `offMacKey(input)` reads Electron's `before-input-event` input by the key pressed, on any layout
  (Russian's Ctrl+Й is Ctrl+Q). It names the role that key would have run, and `runKey(win, action, quit)` runs it.
  A key it doesn't name (null) is the page's.
- **The window's title.** `nativeWindowTitle(pageTitle, app.getName())` takes off the app's name, which
  `useDocumentTitle` adds for a browser tab. `nextZoomLevel(level, 'in' | 'out' | 'actual', { least?, most? })`
  is a View › Zoom in the page's own menu, half a level a step.

What differs between apps is an option. With none, a plain app gets View's Reload and Force Reload, no zoom roles,
no menus that act on the selection, and no file choosers.

| Option | What it does |
| --- | --- |
| `platform`, `name` | `process.platform`, and the app's menu's name. |
| `actsOnSelection` | Labels of menus whose items act on what is selected (Mail's Message). Their keys go while a field has focus. |
| `actsOnTheWindow` | Labels of items in those menus that act on the thing being written instead (Mail's Send), which keep their keys, unless the field uses them. |
| `choosers` | `{ menu, label }` items that open a file chooser (`{ menu: 'file', label: 'Attach files…' }`). A page may open one only from what the person has just done, which a choice in the system's bar isn't, so `opensChooser(id)` tells the app to say they did. |
| `reload` | View's Reload and Force Reload, ⌘R and ⇧⌘R (Ctrl off a Mac). True by default. False for a page that has those keys itself (Mail's Reply and Reply all). |
| `zoomRoles` | Electron's zoom in View, ⌘0, ⌘= and ⌘- (Ctrl off a Mac). False by default, because those are Desk's text size keys unless the page's `DeskProvider` has `textSizeKeys={false}`. |

The module imports no Electron. It returns templates and decisions, and the app's main process calls Electron with
them, so a test drives it without one. A sketch of a main process (`main.cjs`; `require()` loads the entry):

```js
const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron')
const { createNativeMenus, menuBarKey, nativeMenuItems, rebuildsMenuBar, showsSublabels } = require('@liberation-data/desk/host')

const menus = createNativeMenus({ platform: process.platform, name: app.getName(), actsOnSelection: ['Message'], actsOnTheWindow: ['Send'] })
const sublabels = showsSublabels(process.platform, process.getSystemVersion?.() ?? '')
const logPath = require('node:path').join(app.getPath('logs'), 'main.log')

function setMenu(win = null, published = [], inTextField = false) {
  const choose = id => {
    if (!win || win.isDestroyed()) return
    // A choice in the system's bar is no gesture in the page: a call with one lets the page open its file chooser.
    if (menus.opensChooser(id)) win.webContents.executeJavaScript('void 0', true).catch(() => {})
    win.webContents.send('app:menu', id)
  }
  const template = menus.template({ menus: published, items: list => nativeMenuItems(list, choose, { sublabels }), showLog: () => shell.showItemInFolder(logPath), inTextField })
  Menu.setApplicationMenu(template && Menu.buildFromTemplate(template))
}

let drawn = { win: null, bar: null, inTextField: false }
ipcMain.on('app:menus', (event, published, inTextField) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (process.platform !== 'darwin' || !win || !Array.isArray(published)) return   // check the sender is your page, too
  const next = { win, bar: menuBarKey(published), inTextField: inTextField === true }
  if (rebuildsMenuBar(drawn, next)) setMenu(win, published, next.inTextField)
  drawn = next
})

// For each window, off a Mac, where the page draws the bar: the keys its roles had.
function answerKeys(win) {
  if (process.platform === 'darwin') return   // a Mac's bar answers them
  win.webContents.on('before-input-event', (event, input) => {
    const action = menus.offMacKey(input)
    if (!action) return
    event.preventDefault()
    menus.runKey(win, action, () => app.quit())
  })
}
app.whenReady().then(() => setMenu())   // the app's own menus, the system's About among them, while the page loads
```

**The preload is the app's.** A sandboxed preload can `require` only Electron, so it can't load this entry, and the
`MenuHost` it lends the page is a few lines of its own. Mail's:

- `publish(menus)` keeps the menus and sends them over IPC (`app:menus` above), with whether focus is in a text field
  now: a `textarea`, an editable element, or an `input` that takes text (not a checkbox, radio, button, range,
  colour, file, image or hidden one).
- It tells the main process again whenever that changes. It listens to `focusin` and, a turn after `focusout`, sends
  the menus it kept only if being in a field changed. Desk publishes again on focus only when an item changed, and
  focus that drops to nothing (a field removed, a click on no control) has no `focusin` at all.
- `onSelect(listener)` hears the ids the main process sends (`app:menu`) and returns an unsubscribe. It passes the id
  alone, never Electron's event, which carries `ipcRenderer`.

It exposes these with `contextBridge.exposeInMainWorld`, and the page passes them to `<MenuBar host={…}>` on a Mac
only.

### The host's logs

A hosted app may show the logs of what its host runs: the host itself, a server it starts for the app, another
service. The host shares them, when it chooses, as `deskHost.logs` on its bridge (`DeskHostLogs`), each log a source
with an id and a name. It's optional: a host that shares no log leaves it off, and the app says there is none where it
would show one. Read it with `hostLogs()`, from the core entry. It returns the host's logs, or null when there are none.

```ts
import { hostLogs } from '@liberation-data/desk'

const logs = hostLogs()
if (logs) {
  const [server] = await logs.sources()                  // [{ id, name }], in the host's order
  if (server) {
    const off = logs.onLines(server.id, ({ lines, dropped }) => show(lines, dropped))
    const first = await logs.start(server.id)            // { lines, older } or null
    const earlier = first?.older != null ? await logs.older(server.id, first.older) : null
    // on close: off(); logs.stop(server.id)
  }
}
```

- **Only for trusted apps.** A log holds what the logged program wrote, which can include prompts and keys. So a host
  offers `deskHost.logs` only to the apps it trusts, over its bridge, and never on a network route. It redacts the
  secrets it can recognise before a line crosses the bridge.
- **`sources()`** answers the logs the host shares, `{ id, name }` each, in the order it would list them. An app
  showing one log picks it by id; a Logs view may list them all.
- **A line** is `{ n, time, level, source, text }`.
  - `n` is the host's number for it: unique and rising within its log, so lines sort by it.
  - `time` is ISO 8601, or null when the line has none.
  - `level` is `info`, `warn` or `error`.
  - `source` is a word or two the host chooses ("Server").
- **`start(source)`** answers the lines the host holds now of that log, and `older`: where earlier lines end, or null
  when there are none. From then on the host sends what is added, in batches, to that log's `onLines`. A batch's
  `dropped` counts lines left out because too many came at once.
- **`older(source, before)`** answers the lines before that point, each numbered below every line given so far, and
  the next `older` to page on. `start` and `older` may answer null: the log is gone, or the host threw or rejected.
- **`stop(source)`** ends that log's live batches. Call it when the app's view of the log closes. Each `hostLogs()`
  reads the host's one copy of each log, so `stop` ends the batches to every listener of it, not only its own.
  `sources` answers `[]` when the host fails, and `stop`, `onLines` and its unsubscribe never throw into the app,
  even when the host's do.
- **The bounds:** a page holds at most 5000 lines (`MAX_LOG_PAGE`), a batch 1000 (`MAX_LOG_BATCH`), a line's text 8192
  characters (`MAX_LOG_TEXT`), its source and a source's name 40 (`MAX_LOG_SOURCE`); a host shares at most 16 logs
  (`MAX_LOG_SOURCES`), with ids of up to 64 characters (`MAX_LOG_SOURCE_ID`). A host keeps within them. `hostLogs`
  also holds the host to them:
  - It leaves out anything that isn't a line or a source, a repeated source id and one too long, and cuts long text,
    sources and names.
  - A page or batch past its bound keeps its newest lines, and a batch counts the rest in `dropped`. A list of
    sources past its bound keeps the first.

### The host's shell

`@liberation-data/desk/shell` draws the chrome a host shares among its apps: one dock (the current app's,
from its `DeskChrome`) and a switcher between workspaces, or one menu bar along the top. Only the host's own page loads it, with
`css/shell.css` after desk.css; no app does. `HostShell` draws and moves nothing: it says what the person
asked for, and the host does it and then passes the new `current`. The page has no host to ask for the
`asset:` fonts a theme names, so it calls `serveAssets(assets)` before the first `theme` is worn.

**The host chooses its apps.** Desk draws the apps a host gives it and does not vet them: whoever assembles the
set (picks the apps, builds and signs them together) is responsible for what each one shows, its menu titles and
status labels included. The checks below, such as leaving out an app's menu named like the host's, keep honest
apps from colliding by accident; they are a courtesy, not a boundary. A host that runs an app it didn't choose
should not rely on them.

```tsx
import { HostShell } from '@liberation-data/desk/shell'
import '@liberation-data/desk/css/shell.css'

<HostShell
  workspaces={[{ id: 'notes', title: 'Notes', primary: true, state: 'live' }, …]}  // switcher order
  current="notes"
  chrome={chromeByApp}            // each app's DeskChrome, as the router's `chrome` hands it over
  theme={primaryTheme}
  onSwitch={(id, how) => …}       // how: 'slide' (the keys), or 'zoom' (a click: through HostOverview)
  clickSwitch="slide"             // optional: a click slides too, for a host without HostOverview
  onOverview={from => …}          // the overview key, or the Workspaces button (`from`: where it is): open HostOverview
  workspacesButton="dock"         // optional: at the end of the dock; 'bottom-left' (the default) or 'bottom-right';
                                  //   or { place, style: 'dots' } for dots in a corner
  switcher={false}                // optional: no switcher, and its room goes to the apps
  dockWorkspaces                  // optional: one dock for every workspace (below); or { place?, inDock? }
  onAppSettings={id => …}         // optional: "<App> Settings…" in a workspace's dock menu: open your Settings at its page
  onCommand={(appId, target, itemId) => …}
  onInsets={insets => …}          // bound the apps' views inside these
/>
```

With the menu bar, on Linux and Windows:

```tsx
const shell = useRef<HostShellHandle>(null)

<HostShell
  …
  menuBar={process.platform !== 'darwin'}   // a Mac's host puts the menus in the system's bar instead
  hostMenus={[{ id: 'host', label: 'Workspaces', items: [{ type: 'item', id: 'overview', label: 'Show Overview' }] }]}
  onHostMenu={itemId => …}                  // one of the host's own items
  menuBarSearch={<SearchField />}           // optional: at the trailing end, before the status menus
  onMenuBarClose={reason => reason !== 'away' && focusAppView()}
  onMenuBarOpenChange={open => liftPage(open)}  // the page over the apps' views while a menu shows
  onDockStackOpenChange={open => liftPage(open)} // and while a dock stack's panel or a dock menu shows (with the menu bar's: lift while either is open)
  onDockHoverChange={hovered => liftPage(hovered)} // and while the dock is hovered, so its tips and magnified item draw whole
  backdrop={picture}                        // optional: the front app's view, captured as one opens, for their glass to frost
  drawsWallpaper                            // optional: one wallpaper across the whole page, the apps' ground transparent over it
  ref={shell}                               // shell.current.focusMenuBar() on F10 or a lone Alt in an app's view (not an Alt held through a wheel)
/>
```

- The switcher is one Tab stop, moved through with the arrow keys (Left and Right along the line, swapped
  in right to left), Home and End; arriving on a workspace
  says its title once through a polite live region. `switcher={false}` leaves it out, for a host that
  shows the workspaces another way: its room goes to the apps (the insets' `top` is 0), and the switching
  keys, the Workspaces button and the overview stay. Its height is `--desk-shell-top`, set on the page's
  root: a registered length, so `getComputedStyle(document.documentElement)` reads it in px, and 0 with
  no switcher (the menu bar's height with `menuBar`). A host's own CSS uses `var(--desk-shell-top)` rather than a number.
  Each workspace shows its `icon`, else a square mark in its `accent` (else the host's). One not `live` keeps its
  title in full: its mark goes hollow, its icon grey (desk#475), and its name says so after its title: "Mail, asleep"
  when `suspended`, "Mail, closed" when `discarded` (desk#478).
- **The host's menu bar** (`menuBar`) is one bar along the top, the same in every workspace, for a host on
  Linux or Windows, whose systems have no menu bar for an app's menus. On a Mac the host puts the menus in
  the system's own bar and leaves `menuBar` off. It shows, in order, the host's own menus (`hostMenus`, one
  in bold, as a Mac draws its app menu: the one marked `primary`, the first so marked if several are, or the first
  when none is), a rule, the front workspace's menus (none of them bold, so the host's is
  the only bold one), the host's search control (`menuBarSearch`), and the status menus: the front
  app's first, when it is not the primary, then the primary's. With no host menus there is neither the bold
  nor the rule. A host that offers the apps' menus another way as well, in a native menu bar or a hidden menu that
  only holds their keys, offers exactly what the bar shows, so a menu left out here has no keys there either:
  `shownMenus(chrome, { workspaces, current, hostMenus })` gives the bar's lists, `{ host, app, appStatus, status }`,
  from the root entry, `@liberation-data/desk`, which has no React, so a host's main process can build its native menu
  bar with it (`@liberation-data/desk/shell` has it too),
  after every rule below and with the marks drawn, each entry `{ id, workspace, name, menu }`: the id it is drawn under,
  the workspace whose menu it is (`null` for the host's), its title as drawn ("Mail: Notifications" for a status
  menu), and the `HostMenu` as drawn (`primary` only on the bold host menu). HostShell draws these lists itself, so
  the two never differ, and each menu left out is said once in the console, whichever asks first. An app's menu named like one of the host's is not shown, so a person always knows which menus
  are the host's: names are compared as a person reads them, whatever their case, width, spacing or invisible
  marks, and the page says so once in the console. An app's menu title, or another app's status label, that mixes letters from
  different alphabets within a word is not shown either, so look-alike titles can't stand in for the host's; a
  title wholly in one alphabet is, and so are words in different ones ("File Файл"). The front app's menus give way when the bar runs short,
  so the host's own menus, the search and the primary's status menus always show: each title stops at 12em with an ellipsis,
  its whole name its tooltip and accessible name, then narrows to about four letters, and the titles past the
  room are hidden whole, never cut mid-letter (the keyboard still reaches them, scrolling them in). The primary's
  status menus always show; another app shows at most three, so the status area stays readable: they give way
  too, capped and cut to an ellipsis as its other titles, and first, down to about four letters each, so the app's
  own menus keep their room; the rest are left out, said once in the console. Only the primary's menus may
  carry pictures, so they always mean the same thing: another app's menu (not a status menu) is drawn as its label, its `icon` and `badge` left off, and one with a picture (an emoji, a flag or a
  keycap, say) in its title is not shown; another app's status menu with one in its label or badge is not
  shown either, each said once in the console; ©, ®, ™, ‼ and ⁉
  are ordinarily text ("Acme™"), so they count only when U+FE0F asks for them as pictures. When the primary is
  in front, its menus are drawn as they are. A status menu is
  named and titled with its app's workspace title ("Mail: Notifications"), so a person can tell which app it
  belongs to. The microphone icons are the primary's, so they always mean the same thing: another app's
  status menu with `mic` or `mic-off` is drawn as its label, its badge still beside it. Until the front app has sent its chrome, or while it is down, the bar holds the host's menus and
  the primary's status menus, and the app's join when its chrome comes. A choice from an app's menu is
  `onCommand(workspaceId, 'menu', itemId)` for the workspace whose menu it was, the primary's for its status
  menus; one from the host's is `onHostMenu(itemId)`. Items are drawn as the in-app bar draws them: checked,
  disabled, a detail, a header, a separator, a shortcut. A shortcut is only shown: the page binds no key for
  it, as the keys are the apps' and the host's. A status menu's `icon` and `badge` are drawn too, and the primary's menus' too.
  It is the drawn bar itself, so the keyboard is the same: one Tab stop, the arrow keys, Home and End, a
  name typed to jump, Escape back to the title and then out, and a menu opening under the pointer once one is
  open. F10 and a lone Alt pressed in an app's view never reach this page, so the host catches them and calls
  `focusMenuBar()` on the shell's `ref`, which puts the focus on the first title. An Alt held while a wheel
  event came is not a lone Alt: it was an Alt + two-finger swipe, which switches workspaces, and letting it go
  should not open the menus. `onMenuBarClose(reason)`
  says when the bar is done with: `'choice'` after the item's `onCommand` or `onHostMenu`, `'escape'` when a
  menu was dismissed (Escape, or its open title clicked) or Escape left a title, and `'away'` when the person
  clicked, tabbed or switched elsewhere. Put the focus back into the app's view on the first two, never on
  `'away'`. A menu opens down over the apps' views, so a host lifts its page above them while one is open:
  `onMenuBarOpenChange(true)` comes once the page has painted the first menu, and `false` at once as the last
  closes, before `onMenuBarClose`; moving between titles says nothing. Every opening (a menu, a stack, a hover) is
  told two animation frames after it happens, once the page has painted it with its ground cleared, and a host lifts
  the page then: lifted sooner, the page's last frame, ground and all, would cover the apps for a frame or two. A
  closing is told at once, and one that comes before its opening was told says nothing. Desk clears the page's ground over the
  apps' area by itself while a menu is open (the shell carries `data-menu-open`, and its ground stays only in
  the bar's and the dock's room), so the apps still show and a host only raises its page.
  A dock stack's panel, the Workspaces folder's and a dock item's or stack's menu open over the apps' views too, menu bar or
  not: `onDockStackOpenChange(true)` comes once the first is painted and `false` at once as the last closes (an item chosen, Escape, a click away, the window losing focus, the front app changing, unmounting);
  moving from one stack to another says nothing. The shell carries `data-stack-open` meanwhile and clears its
  ground as it does for a menu. A host lifts its page while either a menu or a stack is open.
  Hovering the dock reaches past its room as well: an item's tip shows beside it, toward the apps, and the item
  itself grows and moves that way, so under the apps' views only a sliver of either would show.
  `onDockHoverChange(true)` comes once the page has painted the pointer coming over the dock, or keyboard focus
  (focus-visible) landing on one of its items, and `false` at once when neither holds, or the dock goes while hovered; moving along the dock says
  nothing, and a touch is not a hover. The shell carries `data-dock-hover` meanwhile and clears its ground as for a
  stack, with no frost, as nothing of glass opens over the apps. A host lifts its page while the dock is hovered
  too, so every tip and the magnified item are drawn whole. A `HostOverview` showing over the live views and not yet
  covering them marks the shell `data-overview-over` and clears its ground the same way (see `onOver` below). An app's stack is drawn from its members' pictures, 2×2,
  as a stack without an icon is, even when it has a picture of its own; that picture (else its initial) when none of
  its first four members has one.
  Lifted, the page's glass cannot frost the apps beneath, which are other views: `backdrop-filter` sees only the
  page. A host that wants it to passes `backdrop={{ src, x, y, width, height }}`, a picture of the front app's view
  (`webContents.capturePage()` in Electron, as a `data:` or `blob:` URL) and the rect it fills on the page, taken as
  a menu or stack opens. The shell draws it there, under its chrome, while one is open, so the open menu's or panel's
  glass frosts it as in one window; it draws nothing once they close, and nothing without a backdrop. With one, the
  shell carries `data-frost` and the open menus and stack panels turn to glass over it: a heavy blur
  (`--desk-frost-blur`, 48px) and a strong tint of the look's surface (`--desk-frost-tint`, 80%), so no text or edge
  of an app reads through. The picture is clipped to that glass, frame by frame, so the apps themselves show sharp
  everywhere else: it can be small (640px wide is plenty). The bar and the dock put their own blur down meanwhile,
  as a `backdrop-filter` sees only up to the nearest element with one of its own. Forced colours and less
  transparency keep the menus and panels opaque, and so does the overview: while it shows (which does not close a
  stack) the picture is not drawn, `data-frost` is off and the glass is off with it.
  The bar takes the switcher's place: a host passing both gets the bar, and no switcher. Its height is the
  insets' `top` and `--desk-shell-top`, the same in every look at a given text size, so a change of look or
  theme never moves the apps' views; only the person's text size does. It wears the host's look and theme,
  frosted glass in GNOME and Windows as in an app's bar (see [Menu bar](#menu-bar)), and the shell draws the
  theme's wallpaper (`--desk-wallpaper`, else the ground) in the bar's strip behind it, so it frosts over the
  wallpaper as an app's bar over its desk. With `drawsWallpaper` it draws the wallpaper across the whole page instead (below). While a `HostOverview` on the page shows, open or moving,
  the bar stays in sight and is inert: nothing opens and Tab passes it by.
- **One wallpaper** (`drawsWallpaper`), for a host whose router tells the apps it draws it (`createBroadcastRouter({
  drawsWallpaper: true })`): the shell draws the theme's wallpaper (`--desk-wallpaper`, else the ground) across the
  whole page, under the dock, the bar and the apps' room, sized to the page (`center / cover`), and the apps'
  views leave their ground transparent over it, so the dock, the bar and the apps sit on one picture, and apps
  slide over a still wallpaper as the workspace changes. While a menu or a stack is open, the dock is hovered, or an overview has not yet covered the views, the part over the apps'
  room is cut out, as the ground's is, so the live apps show; what shows beneath their transparent ground then is
  whatever lies under the apps' views, which is the host's to draw. The shell leaves the page's root unpainted, since
  an app host lifts the whole page over its views and a painted root would hide them. So a page that frames its
  apps paints the wallpaper under its frames itself (`html { background: var(--desk-wallpaper, var(--desk-ground))
  center / cover no-repeat fixed }`; only such a page: a host whose apps are views must not paint its page's root,
  which would hide every app while a menu, a stack or the dock's hover lifts the page), and an app host whose views sit over the page's own view keeps one beneath
  them (a view under the apps that draws it); otherwise the apps' ground shows the window's background while a
  menu is open. A `backdrop` is drawn over the wallpaper, sized to the page, so the frosted picture's ground is
  the wallpaper too. Under forced colours the wallpaper is Canvas, an opaque ground the apps' text reads on.
  Without it nothing changes.
- The **Workspaces button** is the dependable way in for a mouse, whose own swipes belong to the system's
  spaces, and for a person with swipes off (`swipeToSwitch`, off by default). It shows a dot for each workspace with the current one filled, is named "Workspaces: Notes (1 of
  3)", and calls `onOverview` with where it is on the window, for HostOverview's `{ kind: 'open', from }`.
  It is a toggle: while an overview on this page is open, a click on it (or Enter or Space) goes back to
  where you were, as Escape does, and asks for no new overview; in a corner, `aria-expanded` says which. One still
  moving takes no click; but during a pinch toward it, or under a `pose` held by hand, the click calls `onOverview` as
  usual, so the person can overrule a gesture that never ends. An overview
  the host draws on another page doesn't reach it, so there the host decides what a second `onOverview` does. Draw one HostOverview to a page: HostShell follows only one.
  It is host chrome, always there, with no setting to hide it; it hides only with one workspace, on a
  touch-first screen, or with no `onOverview`. `workspacesButton="dock"` makes it the dock's last item,
  after a rule, as a dash's Show Apps button, so it moves and hides with the dock. In a corner, a dock on
  that edge leaves it room, and the insets take it in.
- **One dock for every workspace** (`dockWorkspaces`), as a Mac's Dock is the same in every Space (HIG §4). Off by
  default, when the dock is the front app's own. On, it draws:
  - one item per workspace, the primary included, in the switcher's order, drawn with its `icon` full size (its
    title's initial on a plate without one). Its dot is its `state`: running when `live`, the ink dot when it is
    `current`, a hollow dot when `suspended`, none when `discarded`. Its name and tooltip say so as the switcher does ("Drivine Studio, asleep", "Later, closed"; a
    dock item's `name`), while its label stays the title (desk#482). A click asks `onSwitch(id, 'slide')`; starting a
    discarded app is the host's, as on any visit;
  - under the front workspace's item, between rules, its own items: for the primary, the host's (`hostDock`, chosen
    through `onHostDock`) and then the primary app's own; for any other, its app's own, chosen through `onCommand`.
    They're left out with `{ place: false }`. Another workspace shows only its item.

  A workspace's menu (right-click, a long press, the Menu key or Shift+F10) lists its open windows (the items its dock
  reports running, its stacks opened out; for the primary, the host's running items first), the key one checked;
  choosing one switches there first, then asks `onHostDock(itemId)` for a host's item or `onCommand(id, 'dock', itemId)`
  for an app's. Last comes "<title> Settings…", for an app whose chrome lists settings, which calls `onAppSettings(id)`:
  open the host's one Settings at that app's page. With nothing to list, a workspace has no menu.
  The menu rises over the apps' views as a stack's panel does, and says so through `onDockStackOpenChange`.

  `{ inDock: n }` keeps the primary and the first `n` other workspaces (in the switcher's order) in the dock, and the
  one in front wherever it is, and puts the rest in one **Workspaces** folder after them: its mark is nine squares,
  never a preview of windows, and its panel a grid of the workspaces' icons with their names, ending with Overview
  (`onOverview`). The folder takes the place of a
  `workspacesButton="dock"`; with every workspace in the dock there is no folder, and the button stays at the foot.
  Hosted apps send nothing new for any of this: protocol 1 as before.
- **Dots** are the same control drawn as a workspace indicator, as GNOME's, and opt-in:
  `workspacesButton={{ place: 'bottom-left', style: 'dots' }}` (`place` defaults to `'bottom-left'`; the
  string form and `style: 'button'` draw the button). A dark rounded backing holds a dot for each workspace,
  the current one a wide pill whose width moves on a switch (at once under reduced motion). It is still one
  control: the same button, named as it is, one Tab stop, and a click anywhere on it (or Enter, Space, or
  the overview key) opens the overview, where a workspace is chosen with the arrow keys and Enter or a
  click, and Escape goes back. The dots only show where you are; they are not targets of their own, as
  tiny dots are fiddly to hit. Under forced colours the dots are `ButtonText` and the pill `Highlight`. It
  stands in a corner only (a `place: 'dock'` gets the button). `--desk-shell-dots-backing` and
  `--desk-shell-dots-ink` restyle it. HostShell's `snapshots` is unused now: the overview shows the pictures.
- The switching keys (←, → and ↑ for the overview) step around each desktop's own: Ctrl+⌘ on a Mac (Ctrl+Option
  is VoiceOver's), Ctrl+Alt on Windows, and on Linux Super+Ctrl on GNOME and Xfce but Ctrl+Alt on KDE,
  COSMIC and Pop!_OS, which take Super+Ctrl for their own desktops (`switchKeys(platform, linuxDesktopOf(process.env.XDG_CURRENT_DESKTOP))`;
  a page can't tell the desktop, so HostShell's own default is GNOME's; pass `keys` for others, or null for
  none). keys.ts records the survey of each desktop's stock keys behind these. `formatSwitchKey(key, platform)`
  names a key as a person reads it (`⌃⌘←`, `Super+Ctrl+←`), for the host's tooltip or Settings. A key goes
  to whichever view has focus, so the host catches it first (in Electron, `before-input-event`) and asks
  `switchKeyAction(input, keys)`, which reads a page's key event and Electron's input alike and ignores
  the key's release. `neighbour(workspaces, current, step)` is the one to go to, or null at either end. The dock and
  the switcher rove with plain arrows only, so a switching key with the focus in a dock at either side is never a
  step along it too (#276). A switch that takes away the dock item that had the focus (the front workspace's own)
  puts it on the new front workspace's icon, or the dock's first item where it has none, and never on the page's body.
- A person finds the keys three ways (#225). `workspaceMenuItems(keys, platform)` gives Next Workspace, Previous
  Workspace and Show All Workspaces for the host's View menu, each with its key beside it (shown only: the host
  catches the keys already). Put them in a menu of `hostMenus` with their ids as given and HostShell runs them itself (a host that gives them ids of its own gets those ids in `onHostMenu` instead; `workspaceMenuAction` knows only Desk's ids, so it is passed the item's original id); a native menu runs a
  chosen one with `workspaceMenuAction(itemId)`, as it runs a key with `switchKeyAction`. A Workspaces button
  in a corner says the keys under its name in its tooltip (in the dock, its tip is its name alone). And
  HostOverview's `keysHint` puts a quiet line of them (`switchKeysHint`: `⌃⌘↑ to see all · ⌃⌘← → to switch`) at the foot of an overview opened from the button, so a
  person who clicks their way in learns them. Pass `keysHint` until the person has used the keys, then null:
  whether they have is the host's to remember, from HostShell's `onSwitchKey` (keys pressed on its page) and its
  own `switchKeyAction` (the rest). A Linux Super key is `super` in Desk's shortcut format (`super+mod+arrowleft`):
  a host that turns shortcuts into native accelerators maps it to its Super.
- The host moves the views itself, on the shell's curve: `slidePlan(reducedMotion)` is a 350 ms slide or,
  under reduced motion, a 120 ms fade; `spring(duration, from, velocity)` arrives without overshooting and
  can start mid-flight; `slideOffsets(progress, direction, width, rightToLeft?)` places both views in whole pixels with
  no gap, the next coming in from the right, or from the left where the host's page reads right to left (#606), as the
  switcher's row runs; `WorkspaceSwitcher` and `createSwipeController` take a `rightToLeft()` for it, read as each
  slide or swipe starts. Mid-slide they reach past the desktop area, so the host clips them to it, or they cover the
  dock. `animate({ durationMs, step, clock: timerClock() })` steps them from a main process, and jumps to
  the end if frames stop, as they do for a hidden window.

`HostOverview` is the overview, and the zoom between workspaces through it. A live view can't be scaled,
so it is drawn with pictures, on an overlay over the apps' views: in an app host, a transparent view of its
own on top; in a page, a layer over the desktop area (`insets`). The host asks for a move with `request`
and does what the overlay says:

```tsx
<HostOverview
  workspaces={workspaces}  current="notes"  theme={primaryTheme}  insets={insets}
  snapshots={pictureById}                     // URLs or data: URIs; a tile with none shows its icon and name on the wallpaper
  drawsWallpaper                              // optional: the host draws the wallpaper, so each tile draws it under its picture
  request={{ kind: 'switch', to: 'garage' }}  // or { kind: 'open', from? }, or { kind: 'pinch', feed }; a new object starts a new move, null clears
  onWantCapture={id => …}                     // capture this workspace's view now, pass it in `snapshots`, and return a promise of its URL
  onOver={() => …}                            // optional: its first frame over the live views is painted: lift the page now
  onCover={() => …}                           // the overlay covers the desktop, its pictures painted: the live views may hide
  onArrive={id => …}                          // a full-size picture of it shows: swap its view in, clear `request`
  onDismiss={() => …}                         // a pinch went nowhere: show the views again if covered, clear `request`
  keys={switchKeys(platform, desktop)}        // optional: HostShell's `keys`, which keep working while it is open
/>
```

- With `drawsWallpaper`, an app's picture is transparent where its ground was, so each tile draws the wallpaper
  under it as the page has it: sized to the page and placed around the desktop area by `insets`, clipped to the
  tile. The picture then sits on the wallpaper as it does in the window (Canvas under forced colours).
- Only the current workspace is captured, and waited for at most `CAPTURE_WAIT_MS` (100 ms): with no
  picture by then it goes on with the one it holds, and a late one restarts nothing. A promise returned by
  `onWantCapture` says when the picture is ready, so an unchanged workspace, which captures the same
  picture as last time, needn't wait the 100 ms out; without one, only a changed picture in `snapshots`
  counts. The views are covered once the current tile shows that picture, decoded, waited for at most
  `CAPTURE_WAIT_MS` more, so keep it in `snapshots` under the same URL. The fog comes in from the first frame. `onCover` and `onArrive` are each said once per move; a request that comes mid-flight
  carries on from where the tiles are, with no new capture, and a move cut short by a cleared request or
  an unmount arrives nowhere. The pictures stay the host's: revoke an object URL once its replacement is
  passed in.
- `onCover` comes two animation frames after the pictures stand over the live views, once the page has painted
  them, so a view hidden then never shows what is under it; at once when the overview opens, or for a jump.
  Neither `onArrive` nor `onDismiss` comes before it, and a request cleared or an overlay unmounted before those frames tells
  nothing.
- A host whose page sits under its apps' views (an app host) lifts the page above them on `onOver`, not as it
  asks for the overview. `onOver` comes two animation frames after a move begins, once the overlay's first
  frame over the live views is painted; until it covers them, `HostShell` carries `data-overview-over` and clears
  its ground over the apps' area as for an open menu, so the fog comes in over the live apps, not over a bare
  ground. Lifted sooner, the page's last frame would cover the apps. A new move asked for before `onCover` can say it
  again, and lifting a page already lifted changes nothing. It is not said for a jump, which paints nothing, nor for a move that ends (`onArrive`, `onDismiss`) or a request cleared before its frames.
- One thing moves at a time, so nothing travels on a diagonal: a desktop zooms out about its own centre,
  the row moves along at one scale, and the chosen workspace zooms in about its own centre. A click on
  another workspace is out, across and in, about 650 ms (`ZOOM_OUT_MS`, `ZOOM_ACROSS_MS`, `ZOOM_IN_MS`). A row
  that fits stands still in the overview as its centre changes; choosing a workspace in it slides the row
  along until that one is in the middle, then zooms in (120 ms, `ZOOM_SLIDE_MS`, then 200), and opening the
  overview mirrors it, none where it is already in the middle; under reduced motion (`reducedMotion`, else the system's) a 120 ms fade in place
  (`ZOOM_FADE_MS`), and with `visible={false}` or a hidden page it jumps.
- Open, the focus is on the current tile, the overview is said once ("Overview, 3 workspaces"), the arrow
  keys (Left and Right along the line, swapped in right to left), Home and End move the focus (a row too long to show
  whole follows it), Enter or a click goes there, and Escape or a
  click beside the tiles goes back to the current workspace. It is modal: Tab and Shift+Tab keep the focus on the tile
  it is on, never the page beneath (#380), and a Tab from outside it, the dock's, comes to the tile highlighted. As in
  Mission Control, the dock and switcher still take clicks (#382): a workspace chosen there is chosen through the
  overview, which zooms in to it; any other item closes the overview first, then acts. While it is still opening or closing, a click there does
  nothing; during a pinch, or under a `pose` held by hand (a gesture's), clicks and the switching keys act as they always do (#214, #386). A dock menu open on a Tab closes first, then the tile takes the focus; an Escape
  in the dock goes back too, once a menu or stack open there has folded. The rest of the page is hidden
  from assistive tech while it is open (`aria-modal`). Opening, the overview takes the focus as it shows (a switch or a pinch takes none), so an Escape
  pressed while it is still opening goes back too, from where the move has got to (#379); other keys do nothing till
  it is open, and Tab (with Shift too) keeps the focus there for that Escape. The switching keys keep working while it is open (#276),
  with their modifiers still held: ← moves the focus to the previous workspace and → to the next (in right to left
  too, unlike the plain arrows, #658), and letting go of the modifiers
  goes to the one focused (not if the window lost the focus first, as to alt-tab); ↑ again goes there too, a toggle, or back where
  it was opened if the person didn't move (pressed again: ↑ held from opening it doesn't close it).
  An arrow with Ctrl, Alt, ⌘ or Shift is never a plain one. They are `keys`, the platform's defaults when left
  out (as HostShell's) and none with null; HostShell on the same page passes on the keys it hears to an open
  overview, whatever its `keys` are, and asks for no switch or overview under it, nor while it is still moving. A
  host that catches the keys before its pages (`before-input-event`) lets them through to an overlay of its own
  while the overview is open. The tile under a pointer that hovers is
  raised as the focused one is, with a ring and a lift: the focus's ring in the full accent, the pointer's
  alone a softer one (the system highlight under forced colours, where each tile has an edge in the text
  colour; the lift at once under reduced motion),
  and none is while the overview opens or closes.
- A row that fits is shown whole and centred, as GNOME's is (two or three workspaces): every tile the same
  size, at the same depth, on one line, the current one told by its focus and `aria-current`. A longer one is
  centred on the current workspace, or the focused one, its neighbours further back, running off the edges. Either way each title stays in
  view, under the part of its tile that shows, and is hidden under a tile that has all but gone
  (`overviewTiles(…)[i].title`). A workspace that comes or goes while it shows lays the row out again, at once, the centred one kept in the middle.
  Where the overview reads right to left (its own layer's `direction`, so a `dir="ltr"` part of the page keeps left to
  right) the row mirrors, as the switcher's does: the first workspace at the right (#606). The focus goes back where it was when the
  overlay clears. Opened `from` a button, the fog grows out of it; under reduced motion it fades in place.
- The motion is numbers a host can read too, with no DOM: `planZoom(from, to, reducedMotion, count)` gives the
  phases between two poses (`{ zoom, centre, fog, opacity, slide? }`, `slide` how far a row that fits has slid its centred workspace to the middle), `poseAt(plan, ms)` where they stand, and
  `overviewTiles(count, pose, width, rightToLeft?)` each tile's place. `pose` holds one pose instead of moving, for a
  gesture that drives the overview by hand or a still; held, it counts as a pinch, so HostShell's dock, switcher,
  switching keys and Workspaces control act as during one (#386).

Switching workspaces takes **Alt + a two-finger swipe** (Option, ⌥, on a Mac). A plain two-finger swipe is
never taken: it stays the page's, its sideways scrolling and the browser's back and forward. Ctrl would be a pinch
(Chromium sends a pinch as a ctrl wheel), and Shift and Super are the system's. GNOME moves a window with Super and
a drag by default, so Alt + scroll reaches the app there; a person who has set GNOME's window modifier to Alt
(`org.gnome.desktop.wm.preferences mouse-button-modifier`) won't have Alt + swipe.

It is the person's setting, and it is off until they turn it on. The system, or a gesture tool the person
installed (GNOME's touchpad gestures, a mouse-gesture daemon, a remapped trackpad), may act on the same movement,
and a page can't learn which it has taken, so the person decides. The shell package
keeps the setting, `swipeToSwitch()` (`get`, `set`, `subscribe`; kept in Desk's preference store under
`desk.shell.swipe`, so every row and router on the page, and the host's other tabs, agree), and draws its row for a settings page,
`<SwipeToSwitchSetting setting={…} />`, labelled "Switch workspaces with Alt + two-finger swipe" (⌥ on a Mac). With
`tryIt`, off by default, it adds a "Try a swipe" button, which opens an area that says whether an Alt + two-finger
sideways swipe reaches the page, or, after `SWIPE_TRY_MS` (5 s) with none, that something else takes it; trying
leaves the setting as it is, and Escape or Done closes it. The host hands it to the router, which asks it as each
swipe begins and refuses a swipe while it is off, and any swipe not begun with Alt (`alt: true` on its begin, which
`watchSwipes` sends), with `'not granted'`, putting back its app's gesture under way, as any begin does; anything
but `true` is no:
`const setting = swipeToSwitch()`, then `createBroadcastRouter({ gesture, swipe: () => setting.get() })` on the page that
shows the row. A router in another process (an Electron main process) can't read the page's store: the page
tells it the choice, `setting.get()` at start and on each `setting.subscribe` call. A pinch is not part of it: it always opens the overview. Without swipes, the
Workspaces control (on a screen with a pointer) and the keys move between workspaces.
**Upgrading:** before `swipe`, a router with a `gesture` callback took every swipe. Now it takes none unless
`swipe` says yes, so a host that wants swipes passes the person's setting. It also refuses a swipe begun without
Alt, so an app on an older Desk, whose swipes carry no `alt`, switches nothing. Pinches pass as before.

The swipe between workspaces comes from the apps. A hosted app passes on an Alt + two-finger sideways swipe that
starts on its desktop background (`watchSwipes`, which a hosted `Desktop` sets up itself); a swipe that
starts in a window stays the window's, and three and four fingers stay the system's. So does a wheel something on
the background has used: one a canvas takes with `preventDefault` (a graph that pans or zooms on the wheel) before the
swipe or pinch is passed on, or a sideways run over an element that can still scroll that way; the whole run is then
the page's until it pauses, so one that reaches its edge mid-way starts no swipe. The router passes
the gestures it takes from the app in front only (`createBroadcastRouter({ gesture, swipe, front })`), holding back moves over
the rate (30 at once then 120 a second, `limits.gestures`; `limits.topics.gesture`, deprecated, is read while that is unset), refusing a begin over it (`'rate limited'`, its
app's gesture under way put back and the moves after it dropped) but never holding an end or cancel, and cancels
a swipe whose app leaves the front, goes or reconnects mid-way, or is overtaken by another begin. `createSwipeController` turns them into slide frames with no DOM:
it follows the fingers 1:1, goes on past half way or on a flick and springs back otherwise, and catches a
slide still settling, a key's included (`slideTo`). Right to left (`rightToLeft()`) the next workspace is on the left and
the desktops still follow the fingers: moving them right brings it in. A host closing calls `stop()`: no more frames, and no `arrive`.

- **The host decides what is a trackpad swipe.** A page's wheel events carry no device and no phase, so a
  mouse's sideways scroll on the background with Alt held looks like a swipe: a tilt wheel, or a high-resolution wheel
  or scroll daemon sending sideways steps (Shift with a wheel is left alone, as it says it is a mouse). A
  hosted app passes on every background swipe, and a host drops those that didn't come from a trackpad, as
  its native input events can tell. A host that can't tell says so in its own docs.
- **Known limit, in a browser:** a host that is itself a page has no native input events either, so it
  can't tell a trackpad from a wheel, and its swipes are best-effort: a mouse's sideways scroll on the
  background with Alt held may swipe. So are a page's own swipes from `watchSwipes` with no host (a `Desktop` with no
  host passes on none).
- **Known limit, macOS:** the trackpad's momentum after the fingers lift arrives as more wheel events, and a
  page is given nothing to tell them apart from the swipe itself, so they count as part of it and the swipe
  ends when they stop.
- **Known limits, outside Chromium:** Firefox may take Alt + wheel as its history (back and forward), and in
  an Electron host or app with an auto-hidden menu bar, pressing and releasing Alt on its own shows that bar.

A pinch on the desktop background opens the overview, by the same path: `watchSwipes` passes it on as a
`pinch` gesture with its total `scale` (below 1 is pinching in), a pinch in a window stays the window's,
and the router applies the same rules, putting a pinch back at its last scale when its app leaves the
front, is unregistered or connects again. A host passes all the router's gestures to `createGestureGate({
swipes, overview, start })`, which keeps to one driver at a time (`overview` must say whether a request is
showing now: the gate is made once, so read it from a ref, not a value captured then): a swipe goes to the
swipe controller unless the overview is up or a pinch is open, and each pinch gets a `PinchFeed` to show
as `request={{ kind: 'pinch', feed }}` unless the overview is up or a swipe or slide is moving; a gesture
that begins while the other drives is ignored, all of it. The overlay asks for the current workspace's
picture at once, follows the fingers 1:1 (`pinchZoom(scale)`: fully open at `OPEN_SCALE`), covers the live
view only once the picture is in, and on release settles open past half way or on a quick pinch, closed
otherwise, on the shared spring. In a page, the overlay is on top of the app once it shows, so the rest of
the pinch may reach it rather than the app: it watches for that and takes the pinch up from there, then
owns it: the app's end or cancel after that is not the pinch's, which ends on the overlay's own pause,
blur or hidden page (an app host's views may keep the pinch going to the app instead, which works the
same). So until the overlay takes a pinch over, the app's gestures drive it, and the router's cancel (the
app left the front, was unregistered or connected again) puts it back; after, the overlay alone does, and
that cancel is ignored, since the app's view is behind the overlay and what it reports is stale. A move
still on its way from the app when the overlay takes over is dropped: the zoom can be behind by that move,
typically one wheel step. While it shows, a ctrl+wheel on it never zooms the host page. Under reduced
motion nothing follows:
it fades open, or closes at once. A pinch cancelled, or let go short with nothing covered (before its
picture came; under reduced motion; or with the overlay not visible), arrives nowhere, springing back to
the desktop first (the picture to full size, or the fog out) unless nothing followed: the overlay calls
`onDismiss`, and the host shows its live views again and clears `request`; with no `onDismiss`, it arrives
back at `current` through `onArrive`: after `onCover` if the picture had covered the views, with none
before it if not.

- A pinch is passed on from when it has pinched in past where it started, so a spread on the background
  opens nothing (it is only kept from zooming the page). The option `pinchBegins: 'any'` begins at the
  first step either way instead, for a surface already showing what the pinch drives, as the overlay does.
  A mouse's ctrl+wheel arrives the same way, a notch at a time, and one notch down is far enough to open
  the overview.

### Menus from the window in front

As on a Mac, the menu bar follows what is in front. A window, or an app embedded in one, can add menus of
its own, which join the bar while that window has focus and leave when it loses it. They go after the
app's own menus and before Window and Help (the menus with ids `window` and `help`), by the same path
whether Desk draws the bar or a host does:

- A window adds them with `useWindowMenus(menus)` inside its content, passing a stable array (`useMemo`).
  Each menu's id is given the window's in front of it, so two windows, or a window and the app, can each
  have an "Edit". Their command shortcuts are bound while the menus are shown. While a `Sheet` covers the
  window, its actions are off, and its commands run only where the sheet or the app answers them, in either bar and
  from their keys. Those a
  `useWindowMenus` inside the sheet adds are the window's too: their actions are off, and a command in them is on
  only when the sheet or the app answers it.
- An embedded app adds them through its `AppFrame`, when the window allows it with `menus`. Inside the
  page, `desk.setMenus(menus)` sends them as hosted mode's apps send theirs (`HostMenu` data, in a
  `chrome` message), and `desk.onCommand(id => …)` hears which item was chosen. The frame checks them as
  a host checks any app's chrome (`checkChrome`): a bad menu or item is dropped and the rest kept, and a
  frame adds four menus at most. Each item becomes a command named for its frame, enabled only while the
  frame's window is in front and no `Sheet` covers the frame (one inside the sheet stays on), so its shortcut works through the bar like any other (while focus is in the
  page around the frame: keys pressed inside the frame stay in the frame, which handles its own), its ids never meet
  the page's or another frame's, and a choice goes back to that frame alone. An embedded app's shortcut
  must hold ⌘/Ctrl (`mod` or `ctrl`), Super (`super`) or ⌥ (`alt`), or be a function key (F1–F24): a bare letter, Enter,
  Escape or an arrow belongs to whatever has focus, so such an item keeps its label and loses the key, said
  once on the console. A window's own menus, from the app's code, are not held to this.
- Nothing added this way takes a shortcut from the app. An item that asks for a key the app's own menus
  (status menus too) or Desk (⌘, for Settings) already use keeps its label and loses the key, and the clash is said once on
  the console. A host's menu bar gets the joined menus through `hostMenuModel`, with the usual shortcut
  ownership.

```tsx
function RideWindow() {
  useWindowMenus(useMemo(() => [{ id: 'ride', label: 'Ride', items: [menuCommand('Next Ride', 'rides.next', { shortcut: 'mod+j' })] }], []))
  …
}

<AppFrame title="Ride Card" srcDoc={RIDE_CARD} menus />
// in the card's page:
desk.setMenus([{ id: 'card', label: 'Card', items: [{ type: 'item', id: 'clear', label: 'Clear Card', shortcut: 'mod+k' }] }])
desk.onCommand(id => { if (id === 'clear') clearCard() })
```

### Context menus

```tsx
function RideRow({ ride }) {
  const { target, menu } = useContextMenu({
    label: `Actions for ${ride.name}`,
    items: () => [menuAction('Open', () => open(ride)), menuSeparator(), menuCommand('Export', 'rides.export')],
  })
  return <><button {...target} onClick={() => open(ride)}>{ride.name}</button>{menu}</>
}
```

A right-click opens the menu where the pointer is, and so does a finger held on the item for half a second,
on every touch screen, Safari on iPhone and iPad included. Lifting the finger isn't also a tap, and a browser
that gives its own right-click for the press doesn't open it twice. The Menu key or Shift+F10 opens it at the
item, with the first item ready. Typing a name jumps to its item, as in the menu bar. `target` carries `onPointerDown` for the long press: chain your own through it,
as with `onKeyDown`. Items are the menu bar's, so a command asks the responder chain whether it is enabled and
runs from the item that was right-clicked. It closes on Escape, a click elsewhere, scrolling or resizing, and
gives focus back; as a sheet opens over it, in its window (or over the sheet it is in) or over the whole desk, or an alert does, it closes and the focus goes
into the sheet, which gives it back to the item; a shortcut pressed while it is open closes it too, and runs from that item (a character typed
alone is the menu's, as typing is in a Mac's, and so are Backspace and Delete, which correct it). Only the page's shortcuts hear it: the menu is drawn outside the item,
so a keymap bound on an element round it (`useShortcuts`' `target`) does not. `onOpenChange(open)` is called in the event
that opens or closes it, not after a render, once for each change and `false` as it goes with its owner, so something
that owns several menus and panels, as the dock, can hand over from one to the next in one change. The HIG's rule stands: nothing lives only in a context menu.

### Icon view

```tsx
<IconView
  label="Apps"
  items={apps.map(app => ({ id: app.id, label: app.name, subtitle: app.scope, icon: <AppIcon app={app} /> }))}
  onOpen={app => desk.open(`app#${app.id}`)}
  contextMenu={app => [menuAction('Open', () => desk.open(`app#${app.id}`))]}
  drag={{ type: 'app', payload: app => app }}
  empty="No apps yet."
/>
```

A Finder's icons, in rows that follow the window's width. A click selects and a double-click opens;
`openOn="single"` opens on one click, for a launcher. Arrows move through the grid (up and down by however
many fit in a row; Left and Right along the line, as the rows run right to left under `dir="rtl"`), Home and End go to the ends, typing a name jumps to it (the same letter again moves on to the next one it starts),
Return opens, and the Menu key
opens the item's context menu. With `drag`, an icon can be carried to a drop target such as the dock.

With `drag`, every icon can be picked up except one whose item says `draggable: false`: something no
target would take stays where it is.

## Settings and About

```tsx
const GARAGE: DeskApp = {
  name: 'Garage',
  icon: <GarageMark />,
  wordmark: <GarageWordmark />,               // optional: the name as a wide mark, under the icon
  // or wordmarkImage: { light: '/mark.png', dark: '/mark-dark.png', width: 188 }: mark and name as one picture, in place of all three
  version: '2.1.0',
  description: 'Rides, bikes and what they need next.',
  links: [{ label: 'Website', url: 'https://example.com' }, { label: 'Mastodon', url: 'https://example.social/@garage', group: 'Social' }],
  facts: useRunningFacts,                     // optional: a hook returning AboutSection[], or null while reading
  settings: { sections: [
    { id: 'units', title: 'Units', content: <Units /> },
    { id: 'reminders', title: 'Reminders', content: <Reminders /> },
  ] },
}

<DeskShell desk={desk} app={GARAGE}>…</DeskShell>
```

Every app has an About and many have Settings, and each used to wire up its own: a gear in the dock, a
menu item, ⌘, and a window of the right size. Declared once, Desk puts them where every Desk app has
them. The dock's system group (the entries after `dockSeparator('system')`, or a group of its own when
there is none) ends with the gear and then About. The app menu, the first with `emphasis`, starts with
"About Garage", a separator and "Settings…" with ⌘,, as on a Mac and Linux. On Windows "About Garage" ends
the Help menu (id `help`) instead, after a separator, and an app with no Help menu gets one, last. The
platform is read the way the shortcut modifier is, so About's place and ⌘ or Ctrl agree; `aboutIn: 'app'`,
`'help'` or `'both'` chooses for the app. Each opens as a panel of one size, centred, and is brought forward
if it is open already. ⌘, is bound on the Settings command itself, so it works in an app with
no `MenuBar`; the menu item shows it and does not bind it again.

**An app with no settings shows none of it**: no gear, no menu item and no ⌘,, as a Mac app without
preferences leaves the item out. About is always there, built from the name, icon, version and links.
A brand that is a wordmark gives `wordmark`, drawn under the icon at its own width rather than squeezed into
a square; the name stays as the heading, for screen readers. A brand whose mark and name are one picture
gives `wordmarkImage: { light, dark, width? }` instead: two URLs (on the app's origin, or `data:` PNG, JPEG,
WebP, AVIF or GIF, as a dock item's `image`), drawn centred at the top in place of the icon, the wordmark and
the name, `width` pixels wide (188 when left out, at most 480, never past the panel) at the picture's own
proportions, the light one in a light scheme and the dark one in a dark scheme. The name stays as the heading,
for screen readers. Being plain strings, it reaches a host's About too. A link with a `group` (`'Social'`) is listed
under that heading, after the links with none. `legal` adds the small print at its foot.

`facts` is what is running, for a bug report: engines, versions, the machine. It is a hook, called inside
the About panel, so it can read state and follow it; return `null` while it is still being read, and `[]`
when there is nothing to report. With facts, About has **Copy**, which copies the name, the version and every
fact as text. A fact with `copy: false` is shown and not copied: a path with someone's name in it, an
account. Never put a key or a password in a fact. A fact's `copyValue` is copied in place of the `value`
shown: a short commit shown, the full one copied. A section still being worked out sets `pending: true`: it
shows "Checking" under its title while the others are shown, and Copy leaves it out until it is ready. A fact's `note` says what someone might want to know of it,
and its `link` (`{ label, url }`, as the app's links are) where to read more; neither is copied. The names of
every section line up in one column. `note` on the declaration is a short line under the links, also not
copied, for what this build cannot say: that the desktop app reports what is running, and this is a browser.

A handful of settings sit on one page. Many take `layout: 'sidebar'`: a list of sections, grouped by each
section's `group`, beside the one chosen, in a window like any other. It opens free at 720 × 640, or as the
person last left it, and can be resized and filled; `limits` gives it the app's own. On a narrow screen, such
as an upright phone, the list and the section take turns: the list, then the section, titled in the title row with
"‹ Settings" before it (read as "Back to Settings"), which returns focus to the row chosen; in the list the arrow keys move and Enter opens, putting focus on the section. A section's `note` says
something of the section as a whole, such as that a change waits for a restart: in the sidebar layout it is
the window's note while the section is open, and on one page it stands under the heading. Sections may change while the app runs, such
as a group that grows as plugins are installed. A section's `id` is its route, so
`useOpenSettings()('plugins')` opens Settings on it, as the gear does, and the address says where Settings
is. `openAbout(desk)` opens About as the dock does, for a link that names it, and `openSettings(desk, route?)`
opens Settings, for a caller outside React such as a search result; inside, `useOpenSettings()` does the same.
Both do nothing that the gear would not: no Settings when the app has none to show. `syncWithLocation` keeps a
link to `settings` or `about` once the app is declared, so its `isKnown` lists only the app's own windows. The one-page panel and About are
as tall as their content, up to the panel's height.
`badge` puts a count on the gear, as on any dock item.

The gear goes just before About unless the app puts `dockSettings()` somewhere else among its system
items, and About goes last unless it puts `dockAbout()` somewhere. Either may go in a stack too, a System
stack beside the app's own Shortcuts, which keeps a long dock short; what the app placed, Desk does not add
again. The app's own items keep their order.

```tsx
dockStack({ id: 'system', label: 'System', items: [shortcuts, dockSettings(), dockAbout()] })
```

An app whose Settings window is its own code keeps it: `settings: { open: route => … }` and the gear, the
menu item and ⌘, call that instead, and Desk draws no window. `<SettingsContent />` draws the declared
sections inside a window of the app's, if it wants them, and `<AppearanceSettings rows={…} look={…} />` the
Appearance rows alone, `look` being the app's own, shown as chosen until the person chooses one.

### Appearance

```tsx
settings: { appearance: true }                                          // light, dark or the system's
settings: { appearance: { scheme: true, look: true, sounds: fx, theme: <Palette /> }, sections }
settings: { appearance: { scheme: true, defaultScheme: 'dark' } }        // dark until someone chooses
```

Desk owns the theme and the look, so it can offer them as a ready-made first section of Settings, and a small
app whose only setting is how it looks gets a Settings window with nothing written. The app chooses the rows:
`scheme` (light, dark or follow the system), `look` (the window chrome: automatic, Mac, GNOME or Windows, each
with a line saying what it looks like, and Automatic naming the look it gives on this device), `sounds` (the
one `SoundsToggle` for its `createFx`), and `theme`, a slot for a picker such as [named
themes](#named-themes). An app whose named themes decide light or dark leaves `scheme` out. Any of them brings
a **Text size** choice too, its five sizes from 90% to 150% side by side (`textSize: false` leaves it out, `textSize: true` offers it
alone): every Desk text size, and the heights that hold text, follow it, and ⌘= ⌘- ⌘0 (Ctrl on Linux and
Windows) step it and reset it, in place of the browser's zoom. It is remembered under `desk.textScale`
(`TEXT_SCALE_KEY`), put on the root as `--desk-text-scale`, and the head script applies it before the app
loads. A hosted app wears the primary's size with its theme, whatever its `onTheme` does, and offers no slider
or keys of its own; `textScale()`, `setTextScale()` and `useTextScale()` read and set it. The keys are bound
while a desk is mounted; a screen before it, such as a splash or a sign-in, calls `watchTextSizeKeys()` and
the stop it returns as the desk mounts, or the keys reach the browser's zoom, which the browser keeps for the
site. Left running, it comes before the app's own shortcuts and would take a menu's ⌘=. A hosted app doesn't:
its size is its host's, and the watcher would put the one kept here over it.

A desk embedded in a page that isn't an app, such as a docs page's live examples or a preview, is given
`textSizeKeys={false}` on `DeskShell` or `DeskProvider`. ⌘= ⌘- ⌘0 then stay the browser's zoom, as on the rest of the page,
and the keys write nothing to `desk.textScale`, which is the person's in every Desk app on the origin: zooming a docs page
must not resize their apps. The size they chose is still shown, since reading it changes nothing.

Both choices are remembered in this browser, under `desk.scheme` and `desk.look` (`COLOR_SCHEME_KEY` and
`LOOK_KEY`, for an app moving a choice it kept under its own key). The scheme is `data-theme`
on the root, which the stylesheet already reads, and the chosen look stands in for the one the app passes.
`useColorScheme()` and `useLookChoice()` follow them, for an app that tells a native shell or themes
something of its own. While nothing is chosen, `defaultScheme` applies: the system's unless the app says, as an
app made dark does. Put `COLOR_SCHEME_SCRIPT` in the page's `<head>` so a dark choice does not open light
for a moment while the app loads, or `colorSchemeScript('dark')` for an app whose default is dark. The keys and the script are in the core entry too, which has no React, for
a layout rendered on a server.

Choices are kept in this browser's localStorage, following other tabs. An app that keeps preferences with
the person's account gives `DeskShell` a store of its own, used for every choice Desk remembers (the scheme,
the look, the text size, the sounds' mute, a host's swipe setting) under the same keys: `COLOR_SCHEME_KEY`, `LOOK_KEY`,
`TEXT_SCALE_KEY`, `createFx`'s `storageKey` and `desk.shell.swipe`:

```tsx
const preferences: PreferenceStore = {
  get: key => account.preferences.get(key),        // undefined while not loaded yet: Desk uses this browser's copy
  set: (key, value) => account.preferences.set(key, value),   // null forgets it
  subscribe: listener => account.preferences.onChange(listener),   // a value arrived; listener(null) for any
}
<DeskShell preferences={preferences}>…</DeskShell>
```

`get` is synchronous, so a remote store keeps a local copy and calls `subscribe`'s listeners when the
server's value arrives. The head script can only read localStorage, so Desk writes each of the store's
values through to localStorage under the same key: the store is the truth, localStorage the copy the next
first paint reads. `setPreferenceStore(store)` in the core entry does the same without React.

An app that **receives** its theme from a host, such as one in an `AppFrame` given a `theme`, does not
choose it: the scheme, the look and the theme slot are neither offered nor applied, and only sounds stay.
Desk finds this from the bridge once the first theme arrives; `themeFromHost` on the declaration says it
outright. The app that is the theme's source keeps them all. If that leaves no section, the gear and the
menu item go too.

The window ids are `settings` and `about`, and Desk draws and names those two (`settings` only for an app that declares settings without an `open` of its own). A Window menu's title function
can name them with `appWindowTitle(GARAGE, id)`; `useDocumentTitle` already does. With a `host`, About and
Settings… are published with the other menus, and the host owns ⌘, as it owns every `mod` shortcut, so
they are in the native menu once and the key works once.

### Named themes

Many apps want a few named palettes, not only light and dark. Desk owns the `--desk-*` tokens, so it owns
named themes too: the picker, putting one on, working out whether it is light or dark, and keeping it for
the next first paint. They are in their own entry, `@liberation-data/desk/themes` (about 7 KiB gzipped), so
an app with none loads none of it. The app says where its themes come from:

```tsx
import { NamedThemeRows, useNamedThemes } from '@liberation-data/desk/themes'
import type { ThemeSource } from '@liberation-data/desk/themes'

const themes: ThemeSource = {
  list: async () => [
    { id: 'paper', name: 'Paper', description: 'Warm and light', scheme: 'light', wallpaper: '/paper.jpg',
      swatch: ['#f4efe6', '#b5542b'] },
    { id: 'ember', name: 'Ember', swatch: ['#1a1110', '#ff7a3d'] },   // no scheme: worked out from its ground
  ],
  load: async id => (await fetch(`/themes/${id}.json`)).json(),   // { tokens: { '--desk-ground': '#1a1110' } }
  applied: id => analytics.track('theme', id),                         // optional: told after one is on
  default: 'paper',                                                    // optional: worn until someone chooses
}

settings: { appearance: { look: true, theme: <NamedThemeRows source={themes} wallpaper={wallpaper} /> } }
```

`NamedThemeRows` goes in Appearance's `theme` slot, and leaves the `scheme` row out, since each theme decides
light or dark. It draws three rows. **Theme** lists the themes as radios, each with its swatches as a small
square picture before its name and its description under it, one tab stop with the arrow keys moving the choice. **Change theme** goes through the list by itself, hourly, daily
or weekly (`rotation={false}` leaves it out); which theme is on is worked out from the local clock, so every
tab agrees, and choosing a theme by hand turns it off. **Wallpaper** shows the theme's own picture, the
person's own, or none; a theme with no picture says so and that choice is unavailable. Where a person's
picture is kept is the app's business, so it passes the picture and the ways to change it:

```tsx
const wallpaper = { own: picture?.url, choose: () => pickAndKeepPicture(), clear: () => forgetPicture() }
```

The person's own is unavailable until there is one, so arrowing through the choices never opens a chooser;
**Choose Picture…** calls `choose`, and the `own` that arrives next is shown. One that arrives unasked, such
as the app's copy loading after the page, is shown only if the person's own was the choice, or if it replaces
the picture they had. `choose` may return a promise of `false` when the person cancels the chooser, and a
wallpaper chosen after Choose Picture… stands too: either way, a picture that arrives later is unasked. `own` is a URL,
a path from the root (`/…`) or a `data:` image: it is kept for the next first paint, so a `blob:` URL, which
dies with the page, is refused. Without `wallpaper`, the row offers the theme's picture or none, and only when
some theme has one. The rows keep rotation going while Settings is open; call
`useNamedThemes(themes, picture?.url)` once at the app's root as well so it goes on while Settings is closed.
Give the same source each render, a module constant or memoised: a new one is a new list, loaded again.
The list is read as far as it reads: a theme without a text `id` and `name` is left out, and so is any other
field of the wrong type, so a list from a server or a file can't break the picker.

**Putting a theme on.** A theme only sets custom properties, on the root's own style, so it comes last in
the cascade, and the last theme's are taken off first. Its tokens are checked as a host checks a broadcast
theme: Desk's own names (`--desk-*`), plain values (`url()`, `image-set()` and anything that could load or
escape are refused), at most 400. A token that fails is dropped, never set, and named in the result of
`applyNamedTheme` and in a console warning; `--desk-wallpaper` and `--desk-text-scale` are the person's
choices, so a theme can't set them. A theme may set the type ramp's steps (`--desk-text-body`, …), but only for
the page that wears it: a host doesn't pass them on, so each app it hosts works out its own from the text size and
its ramp. A theme with no `scheme` gets one from the luminance of its
`--desk-ground` (a hex, `rgb()` or `hsl()` colour, or a `var()` to another of its tokens); a ground that
can't be read keeps the scheme now shown. The scheme goes on the root as `data-theme` and `color-scheme`,
as the scheme row's does. A load that fails (it rejects, throws, or gives back no `tokens` object), or a
theme whose tokens all fail, leaves the current one on, and the picker says so under the list. A `list` that
rejects or throws lists no themes. A kept theme the source no longer lists gives way to its `default`; with
none, it comes off and is forgotten, and the person's scheme comes back, as a reload would give.

**First paint.** The theme on (its id, scheme, checked tokens and wallpaper) is kept through the
preference store under `desk.theme` (`THEME_KEY`), with rotation under `desk.theme.rotation`
(`THEME_ROTATION_KEY`) and the wallpaper choice under `desk.theme.wallpaper` (`THEME_WALLPAPER_KEY`). Put
`themeScript()` in the page's `<head>` after `colorSchemeScript()`, and the first frame wears the theme:

```ts
const head = `<script>${colorSchemeScript()}</script><script>${themeScript()}</script>`
```

The script checks the kept tokens again by the same rules, since an app's own store may have brought them
from another device. The stage draws `--desk-wallpaper` in place of `--desk-ground`, covering it and
centred; with no wallpaper it is the ground alone.

**Hosted.** A desk that wears its host's theme wears no named theme: `useNamedThemes` puts nothing on, runs
no rotation, and takes off the named theme's tokens, leaving those the host's theme sets with the host's
values. `themeScript()` does nothing in an `AppFrame`'s page, which has the frame's bridge (`window.desk`)
before its own head scripts run. A hosted desk app can't be told from the primary that early, so it wears
its own kept theme until the host's arrives, as `colorSchemeScript()` does with the scheme.

**A picker of its own.** An app that draws its own takes `useNamedThemes(source, own?)`, which gives the
list (`themes`, null until it arrives), the `current` id, the last `failure`, the `rotation` and `wallpaper`
choices, and `choose(id)`, `setRotation()` and `setWallpaper()`, keeping everything above. The parts are
exported too: `cachedTheme()` reads the kept theme, `showWallpaper(picture)` shows another picture with it
(null for none), `checkThemeTokens()` and `groundScheme()` are the check and the light or dark, and
`rotationIndex()` and `untilNextRotation()` say which theme the clock gives and when it next changes.

## Commands and the responder chain

Some commands name no target — Copy, Close, Find. They go to whoever is responsible, the way AppKit's
responder chain works: the focused element, then its window, then the stage, then the app.

```tsx
function RideList() {
  const [selection, setSelection] = useState<Ride[]>([])
  // Inside a window this answers when that window is key.
  useCommand('edit.copy', () => copyRides(selection), { enabled: selection.length > 0 })
  …
}

const perform = usePerform()        // perform('edit.copy') → true if something handled it
const canPerform = useCanPerform()  // what a menu asks before drawing the item enabled
useShortcuts(KEYMAP)                // { 'mod+c': 'edit.copy', 'mod+shift+z': 'edit.redo' }
                                    // with arguments: { 'ctrl+2': { command: 'zoom', args: 2 } }
```

`isInstalledApp()` says whether the app is running installed rather than in a tab. Only then may it take
shortcuts the browser owns: ⌘W for close window and ⌘\` for next window, and never ⌘T or ⌘N at all. A browser
says so for an app installed from the page (`display-mode: standalone`). Electron and Tauri say `browser`, as a
tab does, so a desktop build says it itself, once, at start: `declareInstalledApp()`.

The chain is the DOM: commands travel as events that bubble from the focused element, so there is no second
tree to keep in step. The first responder that implements a command decides — if it is disabled, the
command stops there. `mod` means ⌘ on Apple devices and Ctrl elsewhere, and `super` the Super (Windows) key
off a Mac and ⌘ on one; a shortcut nothing handles leaves
the browser's default alone. The desk answers `DeskCommands` (close, minimize, zoom, arrange, next and previous
window) at the stage, and any window can override them. A desk drawn inside another's window starts its chain in
its own windows, even where the two share a window id; to find a desk's window yourself, `deskWindow(desk, id)`.

A window's `Sheet` blocks that window's commands too, from the keyboard and the menus, wherever the focus is: they
answer as off while it is up, as do close, zoom, minimize, move, resize and snap for that window. As AppKit's
window-modal sheet, the sheet is where the window's chain starts while it is up, and what it doesn't answer goes on to
the stage and the app, past the window. So the app's commands (`at: 'app'`, the menu bar's own) still run, and so do
those the sheet holds: a `useCommand` inside a sheet answers at the sheet, as one in a window answers at the window;
one in the component that renders the `<Sheet>` is the window's, and stops with the rest. A desk drawn inside the
window is covered with it.

Its keys are kept from what it covers too. React's events go up React's tree, not the page's, so a key typed in a
sheet would reach an `onKeyDown` on the component that renders the `<Sheet>`: a list's Delete, its Return to open.
The sheet ends their way there: React key handlers (`onKeyDown`, `onKeyUp`, `onKeyPress`) inside the sheet hear them,
those around it don't (a capture handler around it, `onKeyDownCapture`, runs before the key reaches the sheet, and
still hears it). Only React's walk stops: listeners on the window and the document, where the shortcuts and the
menus listen, still hear the key, so what answers in a sheet still does. A desk sheet and an `Alert` stop the keydown
outright, the page's event too, as modal to the whole desk.

An `AppFrame` it covers is a page of its own: a key typed in it goes to the app, never past the sheet. So the sheet
keeps the focus from it. Opening, it takes the focus out of the frame; a press over the frame lands on the sheet's
scrim; Tab goes round the sheet; and should the app's own script focus its page, the focus comes back to where it was
in the sheet, also when it does so with the browser window in the background. A desk sheet or an `Alert` keeps it from
every window's frames. A frame inside the sheet is the sheet's own. The same goes for the host's own fields in the
window it covers: one an app focuses by script, as an autofocus after a fetch might, gives the focus straight back to
the sheet, so what is typed never goes behind it. A desk sheet and an `Alert` hold the rest of the page inert, where
no field takes the focus at all.

A command that reads the form, such as Send, Save or Submit, is marked `endsEditing`, as AppKit's actions call
`endEditing` first: before its handler runs, the field being typed in finishes what is typed, so an address typed in
a `TokenField` becomes a token and the handler sees it. The menu bar never takes the focus, so without it nothing
would. A menu action marks itself the same way, chosen or by its shortcut; a command item needs nothing more, since
its handler says so.

```tsx
useCommand('mail.send', () => send(draft), { endsEditing: true })
menuAction('Send', send, { shortcut: 'mod+enter', endsEditing: true })
```

Its gate is read once more after that commit, so a recipient that becomes a bad token can still close Send. Count typed
text as something to send, too, as Mail enables Send once an address is being typed: a `TokenField`'s `onTextChange`
gives the text not yet a token.

```tsx
const [typed, setTyped] = useState('')
useCommand('mail.send', () => send(draft), { endsEditing: true, enabled: to.length > 0 || typed.trim() !== '' })
<TokenField label="To" value={to} onChange={setTo} onTextChange={setTyped} … />
```

Leave it off Undo, formatting and navigation: they don't read the form, and would turn half-typed text into a token.
An action run some other way can do the same with `announcePerform()` from the core, which sends `WILL_PERFORM` to
the focused element.

## The core has no React in it

`createDesk()` returns a plain object. Anything can drive it — a router, a tour, a keyboard shortcut, a
test:

```ts
const { open, focus, close, float, fill, toggleMode, closeAll, subscribe, getState } = createDesk()
```

State is immutable. `windows` is the order windows were opened, which is the order Arrange lays them out,
so focusing never reshuffles them. `stack` is back to front; `focusedId(state)` is its last entry not minimized.

## Links and Back

```ts
import { syncWithLocation } from '@liberation-data/desk'

const stop = syncWithLocation(desk, () => stageSize(), { isKnown: id => id in SURFACES })
```

The hash carries which windows are open, which float, and which has focus — `#w=notes,clock~&f=clock` —
but never positions: a shared link opens the same things, not someone else's layout on a different
screen. Opening or closing a window pushes a history entry, so Back closes it; focus, mode and route
changes replace the entry. Other hash parameters are left alone.

## Places inside a window

```tsx
desk.open('settings', { route: 'agents' })   // Settings, on its agents section — open or not
desk.setRoute('settings', 'look')            // where it has got to, without bringing it forward
routeOf(desk.getState(), 'settings')         // 'look'; '' when nobody has said

function Settings() {
  const [section, setSection] = useWindowRoute()   // from '@liberation-data/desk/react'
  return <Sidebar label="Settings" sections={SECTIONS} value={section || 'look'} onChange={setSection} />
}
```

A route is where a window is inside itself: Settings at a section, a list at one item. The desk holds it
and the window says what it means. Opening a window that is already open with a route moves it there as it
comes forward, so one rule serves a link, a command and another window, and the window reading
`useWindowRoute` follows all of them. Opening without a route leaves it where it was; closing forgets it.
Outside a window — the same view on a page of its own, or in a test — the route is the component's own
state, starting at `''`.

The hash carries it after the window: `#w=notes,settings~/agents&f=settings`. A route is what someone meant
to point at, not how their screen was arranged, so like minimizing it travels. Slashes stay readable —
`views/crime/run` — and `state.routes` is absent while no window has one.

## Minimizing

```tsx
desk.minimize('rides')          // off the desk, still open, still loaded
desk.focus('rides')             // and back, to the mode and frame it had
isMinimized(desk.getState(), 'rides')
onDesk(desk.getState())         // the windows Arrange lays out
```

A minimized window stays in `windows`, so `<Desktop>` keeps it mounted and nothing inside it is thrown away;
it is named in `state.minimized`, which is absent while nothing is. Minimizing is deliberately not a
`WindowMode`: the window keeps the mode and frame it had, which is how it comes back to them.

There is no un-minimize. `focus`, `open`, `fill` and `float` all bring a window back, because every way of
choosing one means the same thing. `focusedId` skips minimized windows — a desk whose windows are all
minimized has no key window, and shows `<Desktop empty>` — and so do Arrange and ⌘\` cycling. `fitToStage` still
brings a minimized window onto a smaller desk, so it comes back where it can be reached.

The hash carries it: `#w=rides,map~_` is Rides filling the desk and Map minimized, free. Which windows are
open and how is not someone else's screen geometry, so unlike frames it travels.

## The browser tab

```tsx
import { useDocumentTitle } from '@liberation-data/desk/react'

useDocumentTitle(id => SURFACES[id].title)
```

The tab says what is in front — `Rides — Garage` — and the app's own name with nothing open. That name
is not asked for twice: left out, it is whatever the page's `<title>` already said, so the app is named
in one place. Pass `{ app, separator }` to say it here instead. The title is put back as it was when the
desk unmounts, which matters for a desk living inside a larger page.

The window's name is wanted as a string, not the `ReactNode` `<Desktop title>` renders: an icon beside a
label belongs in a title bar, and `document.title` is text. It is the same signature `windowMenuItems`
takes.

## Theming

![The same four arranged windows in the light theme](https://raw.githubusercontent.com/liberation-data/desk/main/docs/screenshots/light.png)

<sub>The same desk with `data-theme="light"` on the root.</sub>

Every value in `desk.css` reads a `--desk-*` custom property. Redefine the tokens; don't override the
selectors.

Desk's tokens are defaults, and need no specificity tricks to override. Every rule that sets them (light and dark on
the root, a look's, GNOME's dark shell) is inside `:where()`, so it scores nothing: your own rule for a token wins
whatever its selector, before `desk.css` or after it, in a browser and in jsdom alike. `:root`, `html` or
`:root[data-theme="dark"]` all do. So a plain `:root` rule holds in dark too: give a colour that only suits light a dark
value of its own, under `:root[data-theme="dark"]` for the chosen dark and under
`@media (prefers-color-scheme: dark)` with `:root:not([data-theme="light"])` for the system's. The four tokens Desk
works out from others (`--desk-accent-filled`, `--desk-link`, `--desk-focus-ring`, `--desk-accent-mark`) are not defaults: set what they are
worked out from. A theme put on the root's `style` (`applyTheme`) wins over Desk's rules and yours. A rule wins on
the elements it matches: GNOME's dark shell (its menu bar, dash and front widget) sets its own tokens on those parts,
so a token set on the root does not reach them unless your rule names them too.

```css
:root { --desk-accent: #0a84ff; }
:root[data-theme="dark"] { --desk-surface: #14161c; }
```

`desk.css` is every part of the stylesheet. An app that draws only some of it can take the parts it
uses instead, and ship less:

```ts
import '@liberation-data/desk/css/tokens.css'    // always: every other part reads these
import '@liberation-data/desk/css/windows.css'   // the stage, windows, panes and toolbars
import '@liberation-data/desk/css/dock.css'
import '@liberation-data/desk/css/menus.css'     // menu bar and context menus
import '@liberation-data/desk/css/controls.css'  // buttons, fields, table, sidebar, icon view, code
import '@liberation-data/desk/css/overlays.css'  // popovers, sheets, alerts, toasts, the (i)
import '@liberation-data/desk/css/conversation.css'
import '@liberation-data/desk/css/search.css'
import '@liberation-data/desk/css/setup.css'     // the wizard and tours
import '@liberation-data/desk/css/apps.css'      // app frames, About and Settings, and dragging between windows
import '@liberation-data/desk/css/looks.css'     // GNOME and Windows chrome: last, it restyles the rest
```

Light and dark follow `prefers-color-scheme`, and `data-theme="light|dark"` on the root wins; the browser's own
parts (a checkbox, a slider, a scroll bar) follow too, through `color-scheme`. [Appearance](#appearance) lets
the person choose, and sets it.

Motion has one curve and three durations, the HIG's (§2 Motion): `--desk-ease`, and `--desk-duration-feedback`
(120ms: hover, press, a menu opening), `--desk-duration-appear` (200ms: something appearing or moving to a new place)
and `--desk-duration-screen` (300ms: a window or a whole view, the longest). Desk's own parts read the first two where
their duration is one of these, so an app's motion that reads them moves as Desk's does (no part of Desk reads
`--desk-duration-screen` yet; it is the ceiling for an app's own window or view):

```css
.my-panel { transition: opacity var(--desk-duration-appear) var(--desk-ease); }
```

A host passes these four to the apps it hosts with the rest of its theme, so they move in step with its shell. Its
easing crosses as a keyword (`ease`, `ease-in-out`, …) or a `cubic-bezier()` of four plain numbers (x1 and x2 from
0 to 1); `steps()` and `linear()` don't, and a hosted app keeps Desk's curve.

Under reduced motion Desk stops movement rule by rule, not by shortening the tokens; stop your own the same way.

Light reads in layers. White content (`--desk-surface`) stands on a tinted, recessed ground (`--desk-recess`,
#e4e9f0), with a header band (`--desk-band`, the title bar's `--desk-titlebar`, #edf0f4, so a theme's title bar is its band too) a step between the two. Desk puts its own
parts on them: a `Sidebar` on the recess; a `Toolbar` and a `PaneHeader` on the band. White cards or a white list
stand on the recess: `<Pane recessed>` puts a pane's scrolling part there, and `.desk-recessed` any other part. A
classic scroll bar on the recess, in light, draws its track in it, not as a white strip. A plain button is lifted off them by `--desk-shadow-raised`. Secondary text, `--desk-muted` (#4b5563), is 4.5:1 or
more on every layer and on a selected row over the recess. In dark the band and the recess are `transparent`
and the shadow `none`, as dark's layers already part.

White words on the accent (the default button, a menu's or a list's highlighted row, your own message, a selected
icon's label) sit on `--desk-accent-fill`. Unset, it is the accent with its OKLCH lightness held at 0.53 or less,
worked out on each part, which keeps white at 4.5:1 on a bright blue, green or yellow accent and leaves a deep one as
it is. An app's own part with white words on the accent (a focused list's selection, say) uses the same fill:
give the part, or a list round it, the class `.desk-accent-filled` and paint `background: var(--desk-accent-filled)`
under `color: var(--desk-on-accent)`; an accent set on it or on any part round it is the one filled. An app whose
words on the accent are dark (`--desk-on-accent`) sets `--desk-accent-fill: var(--desk-accent)`, or a fill of its own.
Secondary words on a filled row (a menu item's shortcut, a search result's subtitle) are `--desk-on-accent` in full.

Links, and the accent drawn as words, are `--desk-link`. In light it is the accent with its OKLCH lightness held at
0.48 or less, which keeps it 4.5:1 on the surface, the band and the recess (a bright green accent is the closest, at
4.67 on the recess); in dark, and in GNOME's dark shell, it is the accent mixed 55% with white, except on GNOME's menu
bar, where it is the bar's ink, as every word there is (`--desk-word-ink`, which the bar sets), though not in a menu or
panel opened from it that is marked as its own surface (`data-desk-surface`, a `<dialog>` or a `popover`); one unmarked
keeps the ink, 4.5:1 or more there too. Like the fill it is worked
out on each part that uses it, on the root and on each dark scope, in light and dark alike. Colour your own links with
`color: var(--desk-link)`; give the link, or a part round it, the class `.desk-link`, and an accent set on it or on any
part round it is the one the link takes (without the class it takes the root's accent). To choose a link colour of your
own, set `--desk-link-ink`, not `--desk-link`, which Desk works out: Desk never sets the ink, so it is yours alone, and a
theme that sets it sets one that reads in both schemes, or none. Never paint words in `--desk-accent` itself: a bright
accent is under 3:1 as text. In a forced palette links take the system's `LinkText`. Error text, `--desk-bad` (#b73a33), is 4.5:1 on
every light layer too.

Focus rings, and a field's focused edge, are `--desk-focus-ring`: the link's colour, without an app's `--desk-link-ink`,
worked out on whatever has focus, so the accent there is the one it takes. It holds 3:1 or more on every ground and on
a selected or pressed tint over it (a sidebar's current item, a segmented control's track), for any accent, where the
accent itself is under 3:1 on the recess for a bright one. Draw your own ring as `outline: 2px solid var(--desk-focus-ring)`
on the `:focus-visible` part. On glass no accent holds 3:1 (HIG §2 Materials): Desk's rings on the menu bar and the
dock are their ink, and a widget's, on the wallpaper, sits on a `--desk-surface` halo. On the Windows look's red
close button under the pointer, where neither holds 3:1, the ring is white, inside the red. A forced palette draws rings in its own colours.

Other marks in the accent, those that aren't a focus ring, are `--desk-accent-mark`: a selected tab's indicator, a
chosen card's edge and ✓, a drop target's outline, the snap preview's border (on a 2px `--desk-surface` halo either
side), the assistant's and the tour's rings, the editor's selected node and quote bar, the setup wizard's step and glyph. It is
the accent with its OKLCH lightness held at 0.56 or less in light and 0.56 or more in dark (0.66 in GNOME's dark shell,
whose surface is lighter), and in dark its chroma at 0.24 or less, so a vivid blue isn't clipped back darker; worked out
on each part, from `--desk-mark-cap`, `--desk-mark-floor` and `--desk-mark-chroma`. It holds 3:1 or more on every opaque
ground and on the accent's own tint over it, for any accent (on glass or the wallpaper no accent holds it, so the dock's focused dot and drop bars are in the dock's ink: HIG §2 Materials) (on a dark scheme's page, about 2.8:1, and 2.6:1 on the accent's tint over it), and leaves Desk's own accent as it is in light and dark. Paint your
own mark (a selected item's edge, a current step) as `var(--desk-accent-mark)`; a fill under white words is
`--desk-accent-filled`.

A workspace switcher's overview, where each workspace is a tile floating over a soft background, has
three tokens of its own, so the background matches whichever theme is on without each theme writing one:

- `--desk-overview-fog`: the background's centre. By default the ground with 18% of the accent, moved a
  little toward mid grey so it reads as haze rather than as the desktop.
- `--desk-overview-fog-far`: its edge, for a radial gradient from one to the other with no image. By
  default the fog 8% darker in light, 10% in dark.
- `--desk-overview-shadow`: the tiles' shadow colour, for a tinted shadow drawn once rather than a
  `box-shadow` on a full-size layer. `rgb(0 0 0 / 0.28)` in light, `0.55` in dark.

The defaults are worked out in CSS from `--desk-ground` and `--desk-accent`, in every look. A theme may set
any of them itself, and its value wins. In hosted mode they travel in the published theme like any other
token, and the host's theme check takes them as plain colours.

In React, the hooks are the way to follow a change: `useLook()`, `useColorScheme()`, and in hosted mode the
theme the provider wears, each re-render what reads them. Code outside React that draws its own pixels, such
as a canvas, listens for `desk-themechange` on `document` instead. It fires once whenever the scheme or look
drawn changes, whatever changed it: a host's theme (through Desk's handler or the app's own), the person's
light, dark or system choice, the system flipping while the page follows it, or a change of look. A change
of text size fires too, with the scheme and look unchanged (a host's, through Desk's handler). A host's
theme with new colours under the same scheme and look fires too, through Desk's handler; an app's own
handler that sets colours repaints itself. Its `detail` is the scheme and look now drawn; `drawnTheme()`
reads them at any time. Desk starts listening when a desk mounts or a theme is applied; a page with neither
calls `watchThemeChanges()` to start it.

```ts
document.addEventListener('desk-themechange', event => repaint(event.detail))   // { scheme: 'light' | 'dark', look }
```

## Looks

![Four arranged windows in the GNOME look](https://raw.githubusercontent.com/liberation-data/desk/main/docs/screenshots/look-gnome.png)

<sub>The GNOME look: title bars with the title centred and the controls at the end, a dark top bar and dash.</sub>

![Four arranged windows in the Windows look](https://raw.githubusercontent.com/liberation-data/desk/main/docs/screenshots/look-windows.png)

<sub>The Windows look: full-height controls with a red close, and a pill under each open item in the dock.</sub>

The desk wears the chrome of the platform it is on — Mac, GNOME or Windows — and an app can choose one
instead. Where a window's controls sit and what they look like, how the title, the menu bar and the dock
are drawn: that is the look. It is separate from the theme, so every look comes light and dark.

```tsx
<DeskShell look="auto">    {/* 'auto' (the default) | 'mac' | 'gnome' | 'windows' */}
```

`auto` reads the device: Macs, iPhones and iPads get `mac`, Windows gets `windows`, Linux and ChromeOS get
`gnome`, and anything else gets `mac`. The look is set as `data-look` on the root, so menus and popovers
portalled out of the desk get it too. The desk does not remember a choice: keep it where the app keeps its
other preferences and pass it back in, as the garage sample's Settings does, or offer the `look` row of
[Appearance](#appearance), which remembers it for you.

A look changes chrome, not brand: it never touches `--desk-accent` or `--desk-ground`. Nor the keyboard —
somebody on a Mac who picks the GNOME look still presses ⌘, and menus still say so. An app drawing chrome
of its own reads the look with `useLook()`, as the sample does to call its Window menu's Zoom *Maximize*
off a Mac.

## Rich text editor

`@liberation-data/desk/editor` is a rich text field for writing more than a line: a message, a note, a comment.
It holds paragraphs, quotes (nested), bulleted and numbered lists, line breaks, bold, italic, struck-through text and links, and
nothing else: HTML coming in, pasted or given as `initial`, keeps only those, and links only to `http(s):` and
`mailto:`. It is built on ProseMirror, an optional peer dependency, so an app that doesn't import it installs
and loads none of it. Its style sheet is separate too, not in desk.css:

```
npm install prosemirror-commands prosemirror-history prosemirror-inputrules prosemirror-keymap \
  prosemirror-model prosemirror-schema-list prosemirror-state prosemirror-view
```

```tsx
import { Editor, EditorCommands, quote } from '@liberation-data/desk/editor'
import type { EditorHandle } from '@liberation-data/desk/editor'
import '@liberation-data/desk/css/editor.css'

const body = useRef<EditorHandle>(null)
<Editor ref={body} label="Message" initial={{ text: quote(original.text) }} bare />   // a reply quotes the plain text
send({ html: body.current!.html(), text: body.current!.text() })   // text: "> " quotes, "- " lists

menuCommand('Bold', EditorCommands.bold, { shortcut: 'mod+b' })   // enabled while an editor has focus
```

Return inside a quote splits it around a new unquoted line, as Apple Mail's does. `EditorCommands` covers Bold,
Italic, Strikethrough, Quote Level, lists, Undo/Redo, Paste as Quotation and Paste and Match Style. Their keys (⌘B, ⌘I,
⇧⌘X, ⌘' and ⌥⌘', ⌘Z and ⇧⌘Z) work without a menu; lists start by typing "- " or "1. ", `~~text~~` typed is struck through,
and the two pastes need their menu items.

Struck-through text says what changed ("the meeting is ~~Monday~~ Tuesday"), so it is never dropped: `<s>`, `<del>`,
`<strike>` and a `line-through` style come in struck, the HTML writes `<s>`, and the plain text (and a copy's) writes it as
Markdown does, `~~Monday~~`, which reads back struck. A copy's plain text is the same form, so a quote copied keeps its "> " and
list items their "- ", but words from inside one paragraph are just those words, and a link is its text alone. Items copied
from further down a numbered list keep their numbers, in the plain text and the HTML: items 2 and 3 copy as 2. and 3.,
nested lists too (#365). A `<del>` that marks a tracked change (with an `<ins>` beside it) is read
as plain strikethrough: the editor has no tracked changes, and the `<ins>` is ordinary text. ⇧⌘X is Google Docs',
Gmail's and Slack's key (Ctrl+Shift+X off a Mac, which in Firefox would otherwise switch the text's direction). The
editor writes `<s>`, which browsers tell assistive technology is a deletion. Orca (51, in Firefox and Chrome, in the
editor and in sent HTML) says "deletion start" and "deletion end" around struck words when it reads a line, at its
default settings, though not when it moves a word or a letter at a time in an editor; Chrome with Orca's text attributes on also says
"strike through" when it reads a line. VoiceOver (macOS 27, Safari) reads struck text as plain text, so on Apple platforms
the editor's own view says "strikethrough" and "end strikethrough" around each struck run, for assistive technology only
(#369): nothing is shown, the caret, a selection and a copy never pass through it, and it is never in the HTML or the
plain text. On Linux and Windows the editor adds nothing, which Orca would say twice; NVDA is not checked yet. `toHTML`,
`toPlainText`, `fromHTML` and `fromPlainText` convert without an editor, and `mountEditor` puts one on an
element without React. HTML opened or pasted keeps only what the editor holds, and says the same without the rest:
a table reads a line a row with its cells apart, and a raised or lowered number (10⁶, H₂O) as the characters that are.

## References in a text field

`@liberation-data/desk/references` lets a person name a thing as they write: type a sign, choose from the list, and
the text holds a **reference**. The person sees its name, tinted. The app gets which one it is, so the reference still
means the same thing after a rename, and two things with one name stay apart. Three signs:

- `@` addresses somebody: a person, an agent.
- `#` names a thing: a task, a file, a note. `# Title` stays a heading and `#640` a number.
- `/` names what can be done: a command, a tool.

A choice brings its own sign, so `@` can offer things too, and choosing one writes `#`. The list stays shut in code.

```tsx
import { Composer } from '@liberation-data/desk/react'
import { useReferences } from '@liberation-data/desk/references/react'
import type { ReferenceLookup } from '@liberation-data/desk/references/react'
import '@liberation-data/desk/css/references.css'             // after desk.css, or tokens.css

const lookup: ReferenceLookup = ({ sign, words, first }, show) => {
  show({ choices: known(sign, words), more: true })          // what the page has now
  const asked = new AbortController()
  search(words, asked.signal).then(
    choices => show({ choices }),
    () => show({ choices: known(sign, words), note: 'Search is not answering.' }),
  )
  return () => asked.abort()                                 // the words changed, or the list closed
}

const box = useReferences({ value: draft, onChange: setDraft, lookup, addresses: people })

<Composer
  fieldRef={box.ref}
  value={box.text}
  onChange={box.onText}
  onSubmit={() => send(draft)}                             // `draft`, not what onSubmit is given: that is the words alone
  placeholder="@ to ask someone, # to name something"
/>
```

A choice is `{ id, name, kind?, detail?, insert }`. `insert` is a reference, `{ sign, kind, name, key }` with `kind` in
small letters and `-` and `key` your own id, or plain words where the words are all there is (`'/focus'`). The lookup hears `first`, whether the
sign starts the text, where a command goes. It is called at every letter, so wait a moment before asking a server, and
always show an answer, if only `{ choices: [] }`. Until there is one Return does nothing, and the list says it is looking. After
six seconds with none it says so, and Return is the field's again. An answer with no choices can say why, with `note`.

Many kinds of thing fit in one list by a **path**. Offer the kinds where only the sign is typed, each with an `insert` that
ends in `:`, as `'#memory:'`. Choosing one, or typing it, goes on with `words` of `memory:`, and the answer to that says
where it is with `within: ['Memories']`, shown over the choices. Backspace then goes back up a part. The path is only for
finding: what is chosen at its end takes its place in the text.

`addresses` is everyone `@` can address, as references. One of their names in full, typed or pasted, needs no choosing: it
becomes the reference as the name ends. A name two of them have, or that a longer one goes on from, is chosen from the list:
nobody is guessed, and one not chosen stays words, unmarked. Give another array as they change, not the same one changed.
A name in code, or in a link of the text's own, stays words.

The value is Markdown you can keep and send anywhere text goes, each reference a link in it:
`Ask [@Sam Sample](ref:person/p-17) about [#Q3 plan](ref:file/f-9)`. `referencesIn(value)` finds them, `plainText(value)`
gives the words alone, for a title or a notification, and `writeReference(reference)` writes one, or throws a `RangeError`
for one no value can hold. What stands in code is an example, not a reference, as in any Markdown reader, and the draft
shows the same: put a reference in backticks and its mark goes. Two rules keep it safe, and one thing follows from them:

- **A reference is words, not access.** Anybody can type or paste one. Look its key up under the reader's own access each
  time it is used, and say so when it names nothing they may see.
- **Text from elsewhere brings no key for `@` or `/`.** A link that is pasted shows its name, and is addressed only if it is a
  name in `addresses`. An app whose `@` starts something should also show whom before it is sent, and send them apart
  from the text: a link in a document or an answer is only a link.
  The value is yours, so its links are kept as they are: text somebody else wrote goes in by `plainText`.
- **Pasted text can bring in `#` keys.** Markdown pasted as text, `[#Q3 plan](ref:file/f-9)`, comes in as that reference,
  whoever wrote it. There is no option to turn this off, so a field that takes text from people or places you don't
  trust holds keys they chose: look each up under the reader's access, as above.

It is the page's own `<textarea>` or `<input>`, so any one works, not only the composer's: give it the same `ref`,
`value` and `onChange`, and put it in a box of its own, `<div {...box.wrapper}>` (`className="desk-reference-field"`). `box.start('@')` types the sign for a button, from its handler. `onInspect(reference, mark)` hears a click on one, to
say what it is now, and Alt+Enter with the caret in it. In a page without React, `attachReferences(field, value, () => ({
lookup, onChange }))` from `@liberation-data/desk/references` does the same, and returns `set`, `start` and `detach`: that
entry loads no package at all. An input has to be of type `text`, `search` or `tel`.

While the list is open Return takes the highlighted choice, or the name already typed in full, and the next Return is the
field's. Tab takes it too, and stays to write on; it never waits for an answer. The arrows move, and Escape closes the list
and leaves the words as words. Copying, cutting and dragging carry the names, as words. They carry the `#` references
themselves back into their own field, and to another of these fields in the same page only where both were given the same
`scope`: whose keys they are, the id of an account or a workspace, say. Without one, or with a blank one, a copy into
another field is its words, since a key may name something else there; a field whose scope has changed since the copy is
another field. A key never
goes on the clipboard, where any page could read it. Part of a name dragged out is only words, and so is what it leaves. A drag from one field to
another is two changes, one in each, so each field's own Undo takes its part back. Backspace takes a reference whole, typing inside one turns it into words, and Undo and Redo
bring it back. A field with a `maxLength` counts the names a person sees, not the value, and says so in the list where a
choice doesn't fit.

The marks are laid in the box the field stands in, so whatever moves the field moves them, and nothing else on the page is
watched: a field with references costs a busy page nothing. They are laid again as the field's own text, size or padding
changes, and as it scrolls. So that box has to be the field's alone and its positioned ancestor: a `Composer` has one,
`desk-reference-field` makes one, as wide as its place, and any element with `position: relative` is one. For a field in a
component's slot it is the component's host. A field without one works as ever, references and all, but shows no
marks, which would be left behind, and says so once in the console; `onInspect` is then given the field. Move, place or
zoom the box, not the field in it: a field of its own `position: fixed` or `absolute`, or `transform`, leaves its marks behind. A type that changes and leaves the field exactly its size is taken up at the next letter, or as somebody comes to the field,
and so is a field put in another box without letting go of it.
In a shadow root the stylesheets have to be there too, and in the page, where the list is.
In a modal `<dialog>` the list is a popover in the top layer, so the dialog's transform and overflow don't reach it.
Safari before 17 has no popovers: there the list is in the dialog, and a dialog that is transformed or clips its
overflow can move or cut it.
The field is one of the same document, not a frame's.

## Sounds

Three sounds, synthesised, in their own entry point so an app that makes none loads none:

```tsx
import { createFx } from '@liberation-data/desk/fx'
import { SoundsToggle } from '@liberation-data/desk/react'

const fx = createFx({ storageKey: 'garage.sounds-muted' })   // one per app
fx.unlock()                                                  // audio opens on the first press

fx.play('attention')   // something is waiting on this person
fx.play('ready')       // something to look at when they are ready
fx.play('failed')      // their work did not finish

<SoundsToggle fx={fx} description="When a part needs you, when a service is ready, and when one fails" />
```

They are one family, told apart by shape: attention rises, ready is small and high, failed is a low
growl. Each is levelled to the same loudness on a laptop speaker, measured rather than judged by ear —
`measureLoudness` is exported, for checking a sound of your own. A second request for the same sound
within 1.5 seconds is the same event, and plays once. Nothing plays before the first press: browsers
refuse, so `unlock()` takes that press. The mute is this browser's, and `SoundsToggle` follows it across
tabs.

An app's own sound — a desktop's chime when it is ready after boot, say — goes in
`createFx({ sounds: { chime } })`, and obeys the same mute. When to make a sound is the hard part: see
[HIG.md](HIG.md), Sound.

## Docs

- [docs/guide.md](docs/guide.md) — building an app with it, and what catches people out
- [docs/browser-host.md](docs/browser-host.md) — hosting apps as workspaces in a browser, and how it differs from the desktop
- [llms.txt](llms.txt) — the whole public surface in one file, for a coding agent
- [HIG.md](HIG.md) — how an app built with it should look and behave
- [The component catalog](https://liberation-data.com/desk/catalog/) — every component in each of its states, live, with its HIG rules ([website/](website/README.md#the-catalog))
- [liberation-data.com/desk](https://liberation-data.com/desk/) — the website, built from [website/](website/README.md)

## Develop

```bash
npm install
npm test            # vitest
npm run typecheck
npm run example     # the Garage sample in examples/garage
npm run size        # the budget, gzipped without comments: core 35.2 KiB, assist 11.1, react 111 (hard cap 150), css 22.5, fx 4, host 23.1, menus 5.2, shell 26, backend 3, memory 3, themes 7, editor 10.3, references 17.7
npm run check       # everything CI runs
npm run check:browser   # the generated-app bridge in real Chrome, against a running sample
npm run check:dock-tips  # no dock item's name tip while a stack or a menu is open, along the bottom and the left, in headless Chrome
npm run check:titlebar  # narrow title bars in every look, laid out and measured in headless Chrome
npm run check:menubar   # a host's menu bar crowded by an app's menus, in every look, measured in headless Chrome
npm run check:menubar-contrast  # the menu bar's glass over wallpapers: its text at 4.5:1, in headless Chrome
npm run check:editor    # the rich text editor typed into in headless Chrome: quotes split, pastes filtered
npm run check:references  # references typed, undone and scrolled in headless Chrome: each mark over its words, the list beside its sign
npm run check:thread    # an answer streamed, and a composer grown, under the thread in headless Chrome: its end stays in view
npm run check:frame-sheet  # an embedded app, and a host field, under a sheet, its window's or the desk's, in headless Chrome: no focus, press or key reaches them, with the page in front or behind
npm run check:avatar  # an Avatar's widest initials ("WM", "ŴŴ", "山", an Arabic pair) in headless Chrome, every size, look and ramp, at 100% and 150%: every inked pixel 1px inside the circle or the square; then in a forced palette, light and dark, its letters showing on each highlighted row's ground and in the controls such a row puts back in the palette
npm run check:list    # a phone's inset-grouped List in headless Chrome, every look, light and dark, right to left, 150% with the touch ramp: rows a finger tall, words whole, hairlines from the words, the chevron at the line's end, a click or a tap on a switch's title flipping it once (and nowhere else on its row), lists 24px apart, and no wider than a settings page at 1280
npm run screenshots     # the README's screenshots, from a running sample
npm run build       # dist/
```

A visual change gets rendered shots before its final review: every look (GNOME, Windows, Mac), light and
dark, and forced colours. Add a crowded case, and 150% text wherever the layout can give way. A rule read
in review misses what a picture shows at once.

## Licence

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
