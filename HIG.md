# desk Human Interface Guidelines

How an app built with desk should look, feel and behave. The structure and many of the principles follow
Apple's Human Interface Guidelines, restated for the web and for this toolkit; where the web differs —
links, the back button, no system menu bar, every kind of input on one page — the rule here is our own.

Each rule says what to do, why, and which token or component carries it. A rule the toolkit can enforce,
it enforces; the rest are for the people building on it.

> Draft. Sections marked **Open** need a decision before the components they govern are built.

---

## 1. Principles

**Content leads.** The desk exists so people can do their work in it. Chrome — title bars, the dock, menus —
is quiet, translucent and small, and never competes with a window's content for attention.

**Clarity over cleverness.** Text is legible at every size, icons are recognisable without a tooltip, and a
control looks like what it does. When in doubt, use a word rather than an icon.

**Depth means something.** Layering is information: the window in front is the one last used; a popover is above its window because it belongs to that moment. Never add shadow, blur or
elevation for decoration.

**Consistency.** The same action has the same name, place and shortcut everywhere. A person who learns one
window has learnt the controls of all of them.

**Direct manipulation.** Move a window by dragging it, not by typing coordinates. Show the result of an
action immediately, where it happened.

**Feedback.** Every action gets a visible response within 100 ms. Anything that takes longer says it is
working, and anything that takes more than a few seconds says how far it has got.

**People stay in control.** Nothing opens, closes, moves or plays without being asked — the exceptions
being a sound that says something needs them and a desktop's chime when it is ready, both of which they
can turn off (§7, Sound). Destructive actions can be undone, or ask first — never both, and never neither.

**Forgiveness.** Undo is the default safety net. Confirmation dialogs are for what cannot be undone.

---

## 2. Foundations

### Layout and spacing

- Spacing comes from one scale: **4, 8, 12, 16, 24, 32, 48** px (`--desk-space-1` … `--desk-space-7`).
  Nothing else. Two values close together on a screen should be the same value.
- Group with space before lines. Use a rule (`--desk-rule`) only when space alone cannot separate two groups.
- **What belongs together sits closer than what does not.** A label and its input are one thing: the
  space inside the pair must be clearly smaller than the space between pairs, or the eye groups a
  label with the field above it. `.desk-field` is 4 px inside, `.desk-fields` is `--desk-field-gap`
  (16 px) between — never set the outer gap per screen, or the same form reads differently in two
  places.
- **Nothing a person reads or presses sits under a scroll bar.** On a Mac it is drawn over the content, 16 px wide
  under the pointer, and takes no room. In a list that scrolls, what is at a row's far end (a time, a count, a
  shortcut) ends at least `--desk-scroll-room` (18 px) from the list's edge, the list's own padding included. The
  row's highlight may still run under it. Desk's lists, menus and tables do this; an app's own list uses the token.
  The room is kept on every platform, so a list reads the same wherever it runs; under a scroll bar that takes its own
  room it is a little extra margin. That bar's own room (none on a Mac) comes out of the panel's width, so a side
  panel whose narrowest width was chosen to hold its rows has the bar's own room added instead (`Split` `sideScrolls`).
- Siblings are laid out with `gap`, not margins.
- Running text is at most **68 characters** wide (`--desk-measure`), because a longer line loses the eye on its
  way back to the start of the next.
- A page of forms, cards or settings is at most **60 rem** wide (`--desk-content-max`, times the text size), centred
  in the window: `.desk-content`, or `<Content>`. On a large desk a form stretched edge to edge puts a label a
  screen away from its field. A table, a log, a graph or a canvas still runs edge to edge, so this is opted into.
- **A row that fits is even and centred**, as an overview's tiles are: one size, one gap, the same space at
  each end. A title never clips: it stays within the visible part of its tile, or it is hidden. A ragged
  or clipped row reads as broken.
- Keep **16 px** clear at the edges of every window body. `Pane padded` does this; a pane that runs its
  content to the edge (a table, a log) leaves it off.

### Typography

- One family for interface text: the system font (`--desk-font`). A second, monospaced family
  (`--desk-font-mono`) for code, identifiers and aligned figures. No display faces inside the desk.
- Type scale, in px at the default text size: **12 · 13 · 14 · 16 · 18 · 24 · 30**.
  - 14 is body text in windows, the default.
  - 12 is the smallest size anywhere, and is for labels and captions only.
  - 18 titles a section; 24 and 30 title an empty state or a sheet. A window title is 14, semibold.
  - 18 is `PaneHeader`, 16 is a `Section` inside it.
  - On a phone, text is read at arm's length and touched: an app made for one asks for the **touch ramp**,
    `data-type-ramp="touch"`, **13 · 15 · 17 · 20 · 22 · 28 · 34**, body 17. Desk never switches it on by itself,
    so a desk app on a tablet keeps the desk's sizes. A phone's screen is titled by a large title in the content,
    34 and bold (`PaneHeader` `large`), in place of a band's 18. Its controls are a phone's too: 44 tall, 34 small,
    where the desk's are 28 and 22, and times the text size, so words keep room round them at 150%.
  - The person chooses the text size, from 90% to 150%, and every size is multiplied by it
    (`--desk-text-scale`). So is a fixed height that holds text, such as the menu bar's and a badge's:
    give text room with `min-height` and padding, or a `calc(… * var(--desk-text-scale))`, never a height
    that crops it at 150%.
  - A host passes the apps it hosts the person's text size, never the sizes worked out from it: each app
    works out its own from the text size and its own ramp, so a phone app's touch ramp holds inside any host,
    and a host's own ramp never reaches the apps it hosts.
  - The sizes are tokens, `--desk-text-caption` … `--desk-text-hero`. Use the token or a `desk-text-*`
    class, never a px value. Differing from the scale is done by redefining a token, where it can be seen.
    The desk's own stylesheets are held to this: the build fails on a `font-size` that is not a token.
- A title and the controls that act on everything under it share one line: `PaneHeader` `actions`,
  `Section` `actions`, `Tabs` `actions`. A Refresh never gets a row of its own.
  A control for the title itself, such as an Add (+), sits right after it, outside the heading: `PaneHeader` `beside`.
  Pulling a list down past its top to refresh it (`Pane` `pull`) is only ever a shortcut for a command that is
  elsewhere too, a Refresh or a menu's: nothing on the screen says it is there.
- Weights: regular (400), medium (500) for emphasis in running text, semibold (600) for titles. Bold (700)
  only for badges, figures that must read at a glance, and a phone's large title.
- Uppercase is for short labels only, with +0.06–0.09 em letter-spacing. Never for sentences. A sidebar's section
  headings are short labels in small capitals; one that is a name the app doesn't choose (an account's, a folder's)
  reads as written: `SidebarSection` `asWritten`.
- Numbers that line up use tabular figures.

### Colour

Colour has **roles**, not names. Components use roles; a theme assigns colours to them.

| Role | Token | Use |
|---|---|---|
| Ground | `--desk-ground` | behind the windows |
| Surface | `--desk-surface` | a window's body |
| Chrome | `--desk-titlebar` | title bars, bars inside windows |
| Band | `--desk-band` | a header band: toolbars and a pane's title, a step between the recess and the content. The title bar's colour in light; see-through in dark |
| Recess | `--desk-recess` | the recessed ground: a source list, and the space behind white cards and lists (`Pane recessed`, `.desk-recessed`). Light only; see-through in dark |
| Ink | `--desk-ink` | primary text and icons |
| Muted | `--desk-muted` | secondary text, inactive titles |
| Rule | `--desk-rule` | separators, panel borders (a control's edge is below) |
| Window edge | `--desk-window-edge-ink` | the line round a window: the rule, with this much ink in it. None in light; 22% in dark, 2:1 on the titlebar and the ground, as a shadow doesn't show there |
| Control edge | `--desk-control-edge` | the edge of an enabled button, switch, field, popup button or choice; unset, 55% ink in the surface, 3:1 or more on the surface, titlebar, page and ground |
| Accent | `--desk-accent` | the one colour that means "you can act here" or "this is selected" |
| Accent fill | `--desk-accent-fill` | the accent under white words: unset, the accent with its OKLCH lightness held at 0.53 or less, so white stays 4.5:1. An app's own white-on-accent part (a focused list's selection) paints `--desk-accent-filled` inside `.desk-accent-filled`. An app with dark words on its accent sets it to the accent |
| Focus ring | `--desk-focus-ring` | the focus ring and a field's focused edge: the link's colour below, without an app's `--desk-link-ink`, worked out on whatever has focus; 3:1 or more on every ground and on a selected or pressed tint (on a part's own glass, the part's ink instead; on the wallpaper, on a halo of the surface: Materials) |
| Accent mark | `--desk-accent-mark` | the accent as a mark that isn't a focus ring: a selected tab's indicator, a chosen card's edge and ✓, a drop target, the snap preview (on a 2px `--desk-surface` halo either side, as it is drawn on the wallpaper), the assistant's and the tour's rings (on GNOME's menu bar, whose frost no accent holds 3:1 on, the tour's is the bar's ink), the editor's selected node and quote bar, the setup wizard's step and glyph. The accent with its OKLCH lightness held at 0.56 or less in light and 0.56 or more in dark (0.66 on GNOME's shell, whose dash and menus are lighter), and in dark its chroma at 0.24 or less so a vivid blue stays as light as that, worked out on each part; 3:1 or more on every opaque ground and on the accent's own tint over it, for any accent (on glass or the wallpaper, no accent holds it: see Materials; the dock's focused dot and drop bars are in the dock's ink) (on a dark scheme's page, about 2.8:1, and 2.6:1 on the accent's tint over it). Desk's own accent keeps its colour in light and dark, and is lifted only on GNOME's shell, where it is under 3:1. An app's own mark paints `var(--desk-accent-mark)`, never the accent itself |
| Link | `--desk-link` | the accent as words: links, and the accent drawn as text (a title bar's way back, an action sheet's choices). Light: the accent with its OKLCH lightness held at 0.48 or less, worked out on each part, so it is 4.5:1 on the surface, the band and the recess. Dark, and a dark scope such as GNOME's shell: the accent mixed 55% with white, worked out on each part too. An app's own link paints `--desk-link` inside `.desk-link`; an app or a theme that wants another colour sets `--desk-link-ink`, never `--desk-link`, and sets it for both schemes or neither: Desk never sets it. The one exception is a tinted button's words: they stand on a fill of the accent, not on the surface the link is held to, so they are the focus ring's colour moved 20% toward the ink, 4.5:1 on that fill in every state (Buttons) |
| Status | `--desk-ok`, `--desk-warn`, `--desk-bad` | state: good, needs attention, broken. `--desk-bad` is also error text: 4.5:1 on every light layer |

- **One accent per app.** It marks the default button, the selection, focus (on a part's own glass, the part's ink: Materials) and the key window. Using it for
  decoration spends it.
- **Status colours are not the accent** and never replace it. A red badge means something is wrong or
  waiting, not "look here".
- **Never use colour alone.** Pair a status colour with a word, an icon or a shape.
- Text contrast is at least **4.5:1** against its background; large text and icons at least **3:1**. Both
  themes, every state.
- **Forced colours keep shape and state.** The system palette replaces ours, and it must still show what is
  what. A part filled with `Highlight` sets `forced-color-adjust: none` and puts `HighlightText` on it, or
  the browser paints a `Canvas` backplate behind the text and the fill reads as a smear. Tiles, cards and
  separators keep a `CanvasText` edge, and a disabled part is `GrayText`.
- **Light reads in layers** (desk#391): white content on a tinted recess, with the band between. Set content
  apart by its layer and secondary text by size and weight, never by making text paler: muted is 4.5:1 or more on
  every layer, selected rows included, and so are links (`--desk-link`, never the accent itself as words) and error
  text. On an accent fill, secondary words are `--desk-on-accent` in full: a paler white is under 4.5:1 there.
- Light and dark are designed separately, not inverted. Each follows the system setting unless the person
  chose one.
- **Named themes assign every role, and are light or dark themselves.** An app that offers them leaves the
  light and dark choice out, and each theme meets the contrast above. A theme changes colours and the
  wallpaper, never the look or the text size, which stay the person's. Rotation through themes is the
  person's choice, off until they turn it on, and choosing a theme by hand turns it off. A wallpaper sits
  behind the windows only, and the ground still shows where it doesn't reach.

### Materials

- **Translucent glass** (`--desk-dock-glass`, backdrop blur) is for things that float over content: the dock,
  a widget kept in front, stacks, menus, popovers. It shows that the content is still there underneath.
- **The menu bar is glass too.** In GNOME and Windows it is the theme's glass at 70% opacity (`--desk-menubar-alpha`), so the
  bar reads as part of the desk under it rather than a strip laid across it. 0.7 is the floor, not a taste: it is
  the least that keeps the bar's text at 4.5:1 over any wallpaper, the brightest and the darkest included. Where
  the person asks for less transparency it is the opaque surface, and its menus are always opaque.
- **Words on GNOME's menu bar are its ink.** Its frost over a light desk is a mid grey, where only white holds 4.5:1,
  so a status word or a link there takes the bar's ink (`--desk-ok`, `--desk-warn`, `--desk-bad`, `--desk-info`
  and `--desk-link` resolve to it on the bar). A status shows by its icon or its word, never by colour alone. A menu or a panel opened
  from the bar is on its own opaque surface, where states and links keep their colours once it says it is one (§5 Menus).
- **Text on the wallpaper** (`.desk-on-wallpaper`) sits on a panel of the surface, see-through as far as it can
  be while its text holds 4.5:1. The text is ink, never muted: set secondary text apart there by size or weight,
  not colour.
- **A mark on glass or the wallpaper is measured on what shows through:** its material over the brightest and the
  darkest wallpaper, and every wallpaper between. Where no accent holds 3:1 on all of them, a mark on a part's own
  glass takes the part's ink, as the dock's dot and drop bars do, and the focus rings on the menu bar and in the dock. A mark
  drawn on the wallpaper carries a 1–2px `--desk-surface` halo, as the snap preview and a widget's focus ring do.
- **Opaque surfaces** are for things people read and work in: window bodies, sheets, tables.
- **A page** (`Page`, `--desk-page`) is for text read at length: a document's section, an answer, a report.
  It is a neutral sheet, a shade off the window in a light theme and a terminal's grey in a dark one,
  with a trace of the accent in it (`--desk-page-tint`): enough to belong to the theme, never enough to
  colour the paragraphs. Not
  for forms, tables or a line or two of explanation, which sit on the window's own surface.
- Never put body text directly on glass without a surface behind it. A panel that carries labels — a stack,
  a menu — sits on an opaque surface, so a busy window underneath never reads through its words.

### Motion

- Motion explains a change of place or state: a stack fans out *from* the dock, a window zooms *from* where
  it opened. It never bounces or plays for attention, and only a wait's indicator loops, while the wait lasts.
- Durations: **120 ms** for small feedback (hover, press), **180–240 ms** for things appearing, **300 ms**
  at most for a window. They are tokens: `--desk-duration-feedback` (120ms), `--desk-duration-appear` (200ms) and
  `--desk-duration-screen` (300ms); an app's own motion reads them, so it moves as Desk does. One easing curve:
  `--desk-ease`.
- Motion is the host's: a host passes its durations (`--desk-duration-*`) and its easing (`--desk-ease`, a keyword
  or a `cubic-bezier()` of four plain numbers) to the apps it hosts, so they move in step with the shell. They are
  set, not worked out from another token as the type ramp's steps are (Typography), so they cross. Other easing
  functions (`steps()`, `linear()`) don't cross: a hosted app keeps Desk's curve.
- When the person has asked for reduced motion, remove movement (position, scale, rotation) and keep only fades of
  120 ms or less. The one exception is a wait's indicator (`Spinner`): it may keep a slow opacity pulse that moves
  nothing, because a ring that simply stops looks like a view that has stopped. Nothing else loops under reduced motion.

### Icons

- One stroke icon set, **1.7 px** stroke at 24 px, rounded caps and joins. Filled variants only for
  selected states.
- An icon in a toolbar or dock has a label available — a tooltip on pointer devices and an accessible name
  for everyone.
- Don't invent an icon for an abstract idea. Use a word.

### Looks

The desk wears the chrome of a platform: **Mac**, **GNOME** or **Windows** (`look`, on `DeskShell` or
`DeskProvider`). By default it matches the device, and the app may offer the choice; the app keeps it.

- **Detect, then let people choose.** A person on Linux should not have to learn a Mac's title bar to use
  the app, and a person who prefers another platform's chrome can have it. Offer the choice among the
  app's settings, next to light and dark, never on first run. Say what each look is in a line, and which
  one Automatic gives on this device, so the choice isn't a guess.
- **A look is chrome, not brand.** It decides where a window's controls sit and how they are drawn, the
  title, the menu bar and the dock's material. It never changes the accent, the ground or the content —
  an app looks like itself in every look.
- **A look is not the keyboard.** Shortcuts follow the device: ⌘ on a Mac in any look, Ctrl elsewhere.
  Menus show the keys people will actually press.
- **One behaviour, the platform's names.** Filling the desk and back is *Zoom* on a Mac and *Maximize* /
  *Restore* on GNOME and Windows, in the title bar and in any menu the app draws (`useLook()`). It is the
  same act, so it is never two commands.
- **Where a platform has no global menu bar, the desk keeps one.** GNOME and Windows put menus in the
  window; the desk's menu bar is how commands reach the key window (§5), and a look does not change how
  commands are routed. It takes the platform's material instead: GNOME's dark top bar, Windows' flat one.
- **A new look is a whole look.** Title bar, menu bar, dock, light and dark, the touch layout — or none of
  it. A half-applied look is worse than the Mac one it replaced.

### Accessibility

- Everything that can be done with a pointer can be done with a keyboard.
- Every interactive element has a visible focus ring (`--desk-focus-ring`, 2 px, offset 2 px). A field that takes text
  shows it on its own edge instead: the edge in the ring's colour, with a soft 3 px halo of it close round, so a large field
  isn't boxed twice. The ring is the accent held to the link's lightness (§2 Colour), worked out on whatever has focus,
  so it holds 3:1 by itself on every ground and on a selected or pressed tint, for any accent; the halo is never the only
  sign. An app's own ring paints `var(--desk-focus-ring)` on its `:focus-visible` part, never the accent itself. On glass
  or the wallpaper it is measured as a mark is (Materials): a ring on a part's own glass, as on the menu bar or 2px out in
  the dock, is the part's ink; one outside a part, on the wallpaper (a widget's), is 1px out on a 1px `--desk-surface` halo
  either side.
- Every control has an accessible name. An icon-only button carries `aria-label`.
- Touch targets are at least **44 × 44 px**, even when the visible control is smaller.
- Nothing depends on hover alone.
- Respect the person's settings: colour scheme, reduced motion, text size.

### Writing

- Name things the way people who use the app name them, not the way the code does.
- Buttons say what happens: **Delete ride**, not **OK**. A confirmation repeats the verb.
- **App and window names are names, in title case:** Ride Card, Parts & Wear, Service History. Short articles,
  conjunctions and prepositions stay lower case inside a name. A window that shows one document takes the
  document's own name, as written: **Dandenongs loop**. `titleCase` and `isTitleCase` help.
- Sentence case for everything else — headings, buttons, menu items, labels.
- **A tab or heading never repeats its parent's name.** A Voice tab inside a Voice section says nothing; name
  what the tab holds.
- Errors say what went wrong and what to do next. No apologies, no blame, no codes on their own.
- Empty states say what goes here and how to add the first one.
- Use an ellipsis (…) on a command only when it asks for more before acting.

---

## 3. Windows

### What a window is

A window is one task or one thing: a list of rides, a map, a conversation. If two things are always used
together, they are one window; if people want them side by side, they are two.

**Sections of one app are one window, not windows placed side by side.** A picker and the canvas it
fills, a list and its detail: put them in one window with a `Split` between them. Two windows held next to
each other drift apart, can be pulled apart by either title bar, and look like two things when they are one.
In a split only the edge between the sections moves. It is remembered, and it never lets the side
section take more than its share of a small screen. Size the side section by what it holds: a list of rows
grows with the text, so its narrowest (`min`) is in sp (`"200sp"`, chosen at 100% text), or labels are cut at
a larger text size; a section that shares the window with the rest, as a chat beside a reader does, is a
fraction (`"50%"`), so it follows the window; px are for what holds no text, such as a picture of a set size. Dragging from one section to the other is the ordinary
drag and drop, which works the same inside a window as between windows.
On an open folding phone the sections meet the hinge and leave its width empty (`Split fold`).

Not everything an app keeps going is a window. What has to be true while a window is shut, such as a
count on its dock item, or ready when it opens, such as the list it shows first, belongs to a service
the desk holds. A window that opens on a spinner for data the app could already have had is a service
that was not written.

### The key window

- Exactly one window has focus — the **key window**. It has a full-contrast title; other windows have muted
  titles. On the Mac look it also has an accent-tinted border and coloured controls, and other windows grey
  ones; on GNOME it is told apart by its shadow, and on Windows by full-strength control marks. A desk whose windows are all
  minimized has no key window; a minimized one is never it, because there is nothing on screen to type into.
  A background window's controls colour and show their marks while the pointer is over them, so a window can
  be closed without first being made key.
- Keyboard input, menu commands and typed input go to the key window first (see §5).
- Pressing anywhere in a window makes it key, and so does Tab moving the keyboard into it. Focus that code moves
  (a dialog giving it back to its opener, a field focusing itself) never does. Pressing a control in a background window also performs that
  control's action.

### Arrangement on pointer devices

Nobody has to arrange windows, and nobody is stopped from arranging them.

1. A window opens **filling the desk**, over the windows already open, and keeps filling it when the screen
   or browser changes size. A window that declares a **preferred size** (`WindowLimits`) — a short form, a
   chat — opens free at that size, **in unused space**: where it covers no visible window, nearest the middle
   of the desk, and the same every time for the same desk. With no such space it opens in front of the focused
   window, a step down and to the right of it, whole on the desk; on a desk too small for it, it fills. A
   preferred size is no limit: the window is dragged, zoomed and arranged as any other. A frame or mode given
   to `open` comes first, then the place the window was left in, then a size given to `open`, then this.
   Opening a window never moves or resizes another one.
2. **Arrange** lays the open windows out, once. It goes by how many are open, never by where they sit, so it
   always gives the same result: one fills the desk, two sit side by side, three go one tall and two stacked,
   four make a 2 × 2 grid, and more make a grid while every cell stays usable. Past that, the focused window
   and the one used before it share the desk and the rest cascade over the second half. The focused window
   takes the first place. Widgets kept in front keep their corner: the windows are laid out in the rest of
   the desk, and a single window is freed into it rather than filling the desk. Arrange belongs in the Window
   menu with the shortcut ⌥⌘A.
3. **An arrangement is placed, not held.** After Arrange every window is an ordinary window; moving or
   resizing one changes that window and nothing else. Nothing reflows into the space — as on a Mac.
4. Dragging a filled window by its title bar frees it where it sits, so it never jumps under the pointer.
5. A window resizes from all four edges and all four corners, from a band just outside its frame and over
   its border, as on a Mac. Out there it covers nothing in the window, so a scroll bar against its side or
   bottom takes its own presses. Where the desk's edge leaves no room outside, against it or filling it, that
   side's band comes inside instead. Under a host window's own controls the desk's top edge is the bottom of
   the strip the host window is dragged by, so the strip keeps all of its presses. Brought in, the top edge
   and corners are shallow, so the rest of the title bar still moves the window and a click on close still
   closes it. They pass above the Mac and GNOME looks' controls. The Windows look's controls are full height,
   so the top band covers their top 4px, and where the side by close is brought in too, close also loses a
   4px strip down that side.
6. Dragging a window against the left or right edge gives it that half of the desk, with a preview of where
   it will land.
7. Double-clicking a title bar, or pressing the green control, **zooms**: a free window fills the desk, a
   filled one goes back to where it last was.
8. Arrange uses the order windows were opened in. Focusing a window never reshuffles anything.
9. Moving, resizing and snapping go from the keyboard too. Window → Move and Resize (⌥⌘M, ⌥⌘R) let the arrow
   keys step the key window, further with Shift, held to the desk as a drag is; Return keeps it and Escape puts
   it back. Left half and Right half (⌥⌘[, ⌥⌘]) snap it. Each is announced.

**A window that is freed again goes back where it last was**, not to the next step of the cascade, unless
that place no longer lands on this screen.

### Sizes on a large desk

A window that fills a laptop's screen is comfortable; the same window filling a 27-inch desk is a sprawl.

- **Give every window with a natural size a preferred size, from the scale** (`WINDOW_SIZES`): a form or
  settings window 720 × 640, a document or a conversation 960 × 820, a workspace (a graph, an editor, a table)
  1280 × 900. A few shared sizes make every app's windows sit together; a size each app invents does not.
- **Or say it once, with `defaultLimits` on `Desktop`**, for every window that declares nothing. One line keeps an
  app with many windows from opening any of them as a sprawl.
- **Filling is the person's choice** (zoom, fill, Arrange), not the app's opening move on a large desk, because
  a window opened filling hides everything they were working beside.
- **Snap and Arrange already tile several windows** on a wide desk, so an app doesn't lay out its own.
- On a desk too small for the size, the window opens filling, as it always did, so a laptop loses nothing.
- **Keep reading width to the measure inside the window too** (§2), because a window that is the right size can
  still run its text edge to edge.

### Arrangement on touch devices

On a device whose primary input is touch — a tablet or a phone — **one window is shown at a time** and fills
the stage.

- The dock stays visible and is how people switch.
- Other open windows stay open and keep their state; they are hidden, not closed.
- Windows are not moved, resized or arranged, and the zoom control is not shown. Close remains.
- Nothing a person reads or presses sits under a notch, a camera or a home bar: the window keeps clear of the screen's
  safe area. A framed window and its sheet stand inside it, with the wallpaper running under. A bare one fills it with
  no other margin, and the bands under the system's bars are painted in the window's own surface (dimmed with it under
  a sheet), so it reads as the whole screen; a sheet, popover, list or action sheet placed in it keeps clear too. An
  app that wants its own colour at an edge, or its list scrolling under the home bar, zeroes that side's safe token on
  the stage and pads its own content instead; what Desk places in the window then reaches that edge again.
- A confirm with one prominent action — a title, a sentence, the action and Cancel — rises from the window's foot,
  where a thumb reaches it (`Sheet`'s `placement="bottom"`); a press beside it, like Escape, is Cancel. Desk draws the
  buttons it is given, so keeping to one is the app's part: a choice between several actions is an action sheet (§7),
  and a form, or a task with several fields, stays a centred sheet.
- A tablet with a trackpad or mouse attached uses the pointer arrangement.
- Links and history are the same on every device: a link opens the same windows everywhere, shown one at a
  time on touch.

### Title bars

- Controls sit where the platform puts them, and are in the document in that order — never reordered with
  CSS — so Tab walks them the way they read:
  - **Mac**: leading, **close**, **minimize**, **zoom**, then the title.
  - **GNOME**: trailing, **minimize**, **maximize**, **close**, after everything else in the bar. The title,
    and the note under it, are centred on the bar.
  - **Windows**: trailing, **minimize**, **maximize**, **close**, full height and flush to the corner.
- On a Mac a control says what it does when the pointer arrives over the three of them, or when one has the
  keyboard: the marks come up together, and are not there at rest. Colour alone is not the answer to
  which dot is which, and three marks kept on screen are three icons in a title bar. GNOME and Windows
  draw their controls as symbols, not colours, so their marks are always there.
- Maximize and Restore are one control whose mark and name change with the window: *Restore* on a window
  filling the desk, *Maximize* on a free one.
- A title is the name of the thing, not the app: **Dandenongs loop**, not **Garage — Map**.
- A title bar may hold at most one or two window-wide actions on its trailing side. Anything more belongs
  in a toolbar inside the window.
- A narrow title bar gives up its room in this order: the note shrinks, then the count drops its track,
  then the actions fold behind a **More** button (⋯) that lists them, and last the count's words and what is
  left of the note go — the count is still read out. The controls never leave the bar, and the title keeps
  enough of itself to tell the window apart before anything folds. GNOME's centred title moves over when
  one end of the bar needs more room, and is cut, never overlapped, when neither leaves enough.
- A title bar may also carry a **note** saying what this window is looking at — the request behind it, the
  file it is editing — and an **(i)** holding what the window is. Both are quiet, and the note is cut before
  the title is when the window is narrow.
- The (i) sits on the far edge of the bar, opposite the controls: last on a Mac, after the note and the
  actions; first on GNOME and Windows. Nothing in the bar covers it, and GNOME's centred title and note keep
  clear of it however narrow the window.
- A window with views — tabs, a sidebar — describes the view that is showing. Its note names what that view
  is looking at, and its (i) what that view is; a view with nothing of its own leaves the window's.
- A view that isn't ready yet keeps its tab, greyed, and says why ("Waiting for the aerial photo"), and the
  reason is visible in the window too, not only on hover. Never hidden, so the window's shape doesn't change
  under people. When it becomes ready, the window moves to it only if the person is still where it started
  them; a tab they chose is theirs.
- An (i) is for explanation only, and always in the same corner, so somebody who wonders what they are
  looking at knows where to ask without hunting. A warning never goes behind one: put it in the window,
  where it will be read.
- A window that opens with a paragraph makes everyone read it to reach what they came for. Put the
  paragraph behind the (i) and lead with the work.

- **An app in a host window with no system frame: the menu bar is the frame; its main window may be bare.**
  On Linux and Windows, a host window that draws no title bar (an Electron window with a hidden one) takes the
  menu bar as its title bar: the bar drags the window, and the window's own minimize, maximize and close end it,
  in the look's order. The app's main window inside it then needs no title bar, border or shadow of its own, since
  a frame inside a frame is two of everything; it fills the window and the app's other windows float over it,
  framed as ever. On a Mac the system's menu bar and the window's own controls are used, and the main window's first
  row may share the controls' row: it keeps clear of them, drags the window wherever nothing in it is pressed or typed
  in, and takes their room back in full screen. Desk's controls and the page's own buttons, links and fields there keep
  their clicks; a row or other plain element you made pressable needs `-webkit-app-region: no-drag`, or it drags. The app's other windows open and fill below that row. The host window
  keeps a title, which Mission Control and the Window menu show.

### Opening and closing

- Opening a window that is already open brings it forward. There is never a second copy of the same window.
- Closing a window discards its unsaved state only after asking, or keeps a draft. Prefer the draft.
- Back closes the last window opened, because opening a window is navigation.

### Minimizing

- **Minimizing takes a window off the desk. It does not close it.** The window stays open and stays loaded:
  a half-written message, a paused video, a scrolled list and a long-running request are all exactly as they
  were when it comes back. Nothing is asked before minimizing, because nothing is lost.
- A minimized window keeps the mode and the place it had, and comes back to them. Minimizing is not a way of
  sitting on the desk, so it never counts as one.
- **Every way of choosing a window brings it back**: its dock item, its place in the Window menu, opening it
  again. There is no separate un-minimize to find.
- **A minimized window must be findable in two places at once**: its dock item still shows it is open, and the
  Window menu lists it and says it is minimized. A window nobody can get back to is a window that was closed
  without being asked about.
- Minimize only where windows are layered. Showing one window at a time already puts the others offstage, so
  a second way of doing it is a control that appears to do nothing.

### Workspaces

- A host that runs several Desk apps gives each one a **workspace**: a desk of its own, beside the others.
  Its windows stay there; nothing moves a window to another workspace.
- A workspace in the dock, the keyboard and, where it is turned on, the swipe all switch with the same
  slide; under reduced motion, a cross-fade. The Workspaces control opens Overview, where you choose one.
- The keys that switch workspaces keep working in Overview, as they do in Mission Control: with their modifiers
  still held, ← and → move between workspaces, and letting go goes to the one chosen; ↑ again closes it, a toggle.
  With the keyboard in the dock, a switch leaves the focus on the new workspace's icon, never nowhere.
- A host has **one Settings**. Each app's settings are a page in it, and it opens at the page of the app in
  front, however it is opened. A setting has one home, and for nearly every setting that is here (§5, Menus).
- Every app with a Settings page has a way to open it there: its sections by name, or, for an app whose
  Settings is one window with no sections, one **Settings** entry that opens it. An app with nothing to show
  is not listed, so there is no row that opens nothing. Hosted, an app's Appearance shows only the rows the
  host doesn't theme; with none left, an app that wants a page says in a section of its own that the host's
  theme applies.

---

## 4. Dock

- The dock stands on the **left** by default, and may stand on the right or along the bottom. A bottom dock
  takes height from every window, which is what a laptop has least of, and on a Mac it sits on top of the
  real one. Let people move it; don't move it for them.
- The dock **makes its own room**: the desk beside it starts where it ends, so no window opens, fills or is
  arranged underneath it.
- Everything that opens from the dock opens **toward the desk** — labels, stacks — and magnification grows
  toward the desk too. The running dot sits on the side nearest the edge of the screen. While a stack or an
  item's menu is open, no item shows its label, as a Mac's dock shows none: it would draw over what is open.
- The dock holds **what people return to**: the few windows used most, stacks for the rest, then pins.
  Order: core windows, a separator, stacks, a separator, pins.
- **A host's dock**, in a host that gives each of its apps a workspace, is one dock, the same in every
  workspace. It holds one item per **workspace**, the host's own included, in the switcher's order. Under the
  front workspace's item, set apart by separators, come its own items, as its own dock would show them; for
  the host's workspace, the host's items first. Another workspace shows only its item. Only where those items
  sit changes when you switch.
- A **workspace** is drawn with its app's own icon, full size. Its dot says it is running; the ink dot,
  that it is in front; a hollow dot, that it is suspended. Clicking it switches to it, with the same slide as
  every other switch, and starts it first if it isn't running. Its context menu lists its open windows (for
  the host's workspace, the host's open items too), the key one checked, and its Settings, which opens the
  host's Settings at the app's page. Choosing a window there switches to its workspace first.
- **A workspace is not a stack.** A stack groups windows in this place and opens toward the desk; a
  workspace takes you to another place. Never draw one like the other.
- With more workspaces than fit, keep the most used and put the rest in one **Workspaces** folder at the
  end of them: a grid of their app icons with their names, opened toward the desk, ending with Overview. It
  holds workspaces, never windows, and its mark is its own, never a preview. The workspace in front always
  stays in the dock, with its items under it.
- A **dot** beside an item means its window is open (on the Windows look, a short pill that widens for the
  key window). A dot in the dock's ink, not muted, means it is the key window. A hollow dot
  means it is open and minimized — off the desk, and one press away.
- A **badge** counts things waiting for the person — due, unread, failed. It is a number or a single mark,
  never a word. If nothing is waiting, there is no badge; a badge showing 0 is a bug.
- A **stack** groups related windows. Its name is a plain noun (**Plan**, **Garage**). Its icon previews its
  contents. A stack holds 3–8 items; fewer is a pin, more needs rethinking.
- **A full dock folds; it never runs off its edge.** Its buttons first grow smaller, never below an app dock's
  size, then the front workspace's items go, from the last, into one **More** stack where the first of them
  was, its count drawn as its icon and said in its name ("More, 5 items"); for the host's workspace, the
  host's items fold with its app's. The workspaces never fold: they are how a person gets anywhere else.
- **More shows only its own count.** A folded window that needs attention gives More the attention dot, and
  its name says so ("More, 5 items, 1 needs attention"), never a second number beside the count. More is not
  bound by the stack rules above: it holds as many items as had to fold, and its icon is its count, not a preview.
- The dock is one tab stop. Arrow keys move along it; Enter opens; Escape folds a stack away.
- Magnification on hover is for pointer devices only.

### Widgets

A glance at something live, on the desk itself, in one corner. The desk surface is where it lives: **behind
the windows**, seen when they leave room for it.

- A widget is for **state that is always there**: what is loaded, a job's progress, a connection. A list
  to work through is a window; a count waiting for the person is a badge; something that just happened is a
  toast.
- **A glance, about three lines at most.** More is a window trying to happen.
- Its **only action opens the window it is about**. A widget with nothing to open is not clickable, and looks
  it; it never holds controls of its own.
- **It is never the only place.** Windows cover it, and a touch or small desk shows none, so what it says is
  also in a window, or on a dock badge, in full.
- **Behind by default. In front only by the person's choice**, one widget at a time, from **Window → Widgets
  in front**, and remembered. The app never brings one forward itself: not for news, not for focus, not to be
  noticed.
- **In front, it is quiet.** It is a frame of the dock's glass around an opaque surface for its words, as a
  stack's panel is, and nothing about it moves except its value changing. It stands nearest the corner, ahead
  of the widgets behind, and Arrange leaves it that corner, so the windows tile around it and cover the rest whole.
- Behind and covered, it is out of reach: Tab and a screen reader pass it by, as the eye does. Kept in front,
  it is a tab stop again.
- **One corner per app**, and the app's default layout keeps that corner clear: a Studio whose windows
  open on the left keeps the top right for its widgets.
- **Hidden on small stages**, and in the one-window-at-a-time layout. A desk that small belongs to the windows.
- It changes **in place**: no motion to catch the eye, no sound. Nothing is read out unless it is worth
  interrupting a sentence for, and then politely: that a job finished, not each step of it.
- Words with a lamp or a colour, never the lamp or the colour alone.

---

## 5. Menus and commands

### Commands go to whoever is responsible

Some commands name no target: Copy, Undo, Find, Close, Select All, and text typed into the desk's input bar.
They are delivered along the **responder chain**:

1. the focused element,
2. its ancestors, up to its window,
3. the key window,
4. the desk,
5. the app.

The first responder that handles a command consumes it. A command nobody handles does nothing — and its menu
item was already disabled, because menus ask the same chain whether a command can be handled before they
open.

### Menus

- Menu items are commands. Sentence case, a verb first where it fits. A menu item that names a window uses
  the window's name.
- An unavailable command is **disabled**, not hidden, so people learn where it lives.
- Group related items; separate groups with a rule. At most seven or so items per group.
- Show the keyboard shortcut on the trailing side. A shortcut shown is a shortcut that works: `MenuBar` binds
  every item's, a command's and an action's alike.
- Short of room, the menu bar's trailing text (a clock, a date) gives way first, to an ellipsis; menus,
  status menus and any control in the trailing area keep their width, since their menus open from the bar
  (in a host's bar, another app's status menus give way, below).
- A checkmark shows a state that the item toggles.
- **A panel opened from the menu bar says it is a surface.** Words on GNOME's bar are its ink. A panel an app opens
  from its `trailing` control, inside the bar, carries `data-desk-surface` (or is a `<dialog>` or a popover) to keep
  its states' and links' colours, as Desk's own menus and popup lists do. One left unmarked keeps the bar's ink: safe,
  as ink still reads at 4.5:1 or more there and a state never shows by colour alone, but its states lose their colour.
- **A setting has one home.** It lives on its app's page of Settings, lists and all. An area becomes an app of
  its own only when it is more than a settings page: when it needs tabs of its own, say, or scrolls well past one
  screen, as a Mac has Audio MIDI Setup and Keychain Access. Settings still lists that area, with a line that
  sums it up and an **Open** button, so it can always be found. A menu item or another window that changes a
  setting is only a shortcut to its home, never a second copy of it.
- A host that runs several apps draws one menu bar for all of them on Linux and Windows, in its shell (`menuBar`):
  the host's menus, the app in front's, and the status menus, the same bar in every workspace. On a Mac the
  apps' menus go in the system's own bar instead. The host's menus come first, one in bold (the one it marks, or the first), and a rule
  sets them apart; an app's menus are never bold, and one named like one of them is not shown, so a person always knows which
  menus are the host's. An app's menu title, or another app's status label, that mixes letters from different alphabets within a word is not
  shown, so look-alike titles can't stand in for the host's. Short of room, the app's titles give way, so the host's menus and the primary's status menus always show: another app's status menus narrow first, then the app's menus, and a title too long for its room ends in an ellipsis or is hidden whole, never cut mid-letter. A
  status menu is named with its app's title, so a person can tell which app it belongs to, and the microphone
  icons are the primary's, so they always mean the same thing. The primary's status menus always show;
  another app shows at most three, so the status area stays readable. Only the primary's menus may carry
  pictures, so they always mean the same thing: another app's menus beside the host's are drawn as their
  labels, without icons or badges, and any of its menus with a picture in what it draws is not shown.
  These checks keep honest apps from colliding by accident. The host chooses its apps: whoever assembles the set is
  responsible for what each one shows.
- Context menus hold commands for the thing under the pointer and duplicate commands found elsewhere.
  Never put a command only in a context menu. They open from the keyboard too (the Menu key or Shift+F10),
  and give focus back to the item when they close; a sheet opening in their window, or over the whole desk, or an
  alert, closes them, and takes the first Escape. (An item that asks an alert closes the menu first.) A workspace's dock menu is the example: its windows are
  also in the app's Window menu, its Settings also behind ⌘, and the app menu.

### Standard shortcuts

Use the platform's modifier (⌘ on Apple devices, Ctrl elsewhere). Don't reassign these:

| Command | Shortcut |
|---|---|
| Search the desk | ⌘K |
| Settings | ⌘, |
| Close window | ⌘W — but the browser owns it; offer it inside the app only when installed as an app |
| Minimize window | ⌘M |
| Undo / Redo | ⌘Z / ⇧⌘Z |
| Copy / Cut / Paste / Select all | ⌘C / ⌘X / ⌘V / ⌘A |
| Find in window | ⌘F |
| Next window | ⌘\` |
| Text size larger / smaller / default | ⌘= / ⌘- / ⌘0 — Desk's, in place of the browser's zoom; an app's own menu shortcut for them (a canvas's zoom) wins |

**Shortcuts the browser owns** — ⌘W, ⌘T, ⌘N, ⌘` and the number keys — are the browser's while the app runs
in a tab, and taking them there breaks what people expect of every other tab. An app **installed** to the
dock or home screen has the window to itself, and may take ⌘W for "close window" and ⌘\` for "next window".
`isInstalledApp()` reports which case this is; bind those two only when it is true, and never take ⌘T or ⌘N
at all. An app in a desktop window of its own (Electron, Tauri) is installed: it says so with `declareInstalledApp()`.

---

## 6. Controls

### Buttons

- One **default** button per view, in the accent. It is the action people most likely want, and Return
  performs it.
- **Cancel** sits before the default button; Escape performs it.
- **Destructive** buttons are filled in the bad colour (`--desk-bad-fill`), with white words, and are never the
  default. Filled, they stand out as much as the default button does, so the rules below matter more, not less.
- **Quiet** buttons (`intent="quiet"`), for actions beside the content such as More or Share, have no edge: a
  light tint shows hover, a deeper one pressed. In forced colours, where tints are dropped, the edge shows instead.
- **Tinted** buttons (`intent="tinted"`) are a secondary action beside the default one, mostly on touch layouts: a
  phone's sheet footer or a card's second action, where a plain button reads as unfinished. Accent words on a pale
  fill of the accent, with an edge in the accent, so they read as a step below the filled default, never as a second
  default: Return doesn't press one, and it is never the default. Not for Cancel (a normal button), not for
  something destructive, and not more than one beside a default; on a desktop layout a normal button is usually right.
  In forced colours it is drawn as a normal button, and without relative colour it keeps the pale fill with a normal
  button's words and edge.
- **Return never does what can't be taken back.** An action that overrides, deletes or grants access is never
  `intent="default"`: mark it destructive, or make the safe choice the default. A destructive `Alert` starts
  with the focus on Cancel, so Return cancels. A `Sheet` never starts on a destructive button: where one
  would come first, with no field before it, the focus starts on Cancel; a field keeps it, and Return there
  presses only the default button.
- A button's label is a verb or verb phrase.

### Text input

- Every field has a visible label. A placeholder is an example, never the label.
- Validate when a person leaves a field or submits, not on every keystroke — except to lift an error they
  are fixing.
- Put the error beside the field, in words that say how to fix it.

### Token fields

A list of people or things typed into one field (To, Cc and Bcc; invitations; tags) is a **token field**
(`TokenField`): each item becomes one block, so nobody has to know that commas separate them.

- **What is committed is exactly what the person chose.** A suggestion is taken only by Return or Tab while the
  keyboard has it highlighted, or by a click. The list opens with nothing highlighted, the arrows only move the
  highlight, and the highlight clears when the text changes. Hover only shows an option. A separator, leaving the
  field, or Escape and then leaving, keeps the text as typed. Never complete the text inline.
- Return, Tab, a comma or a semicolon, leaving the field, or a command that acts on the form (an app marks it,
  e.g. Send), makes a token: such a command acts on what the field shows. Undo, formatting and the like leave the
  text as text. Tab still moves on, as it does
  anywhere: only Return keeps the focus in the field. Escape closes the suggestions and keeps the text.
- A bad item stays a token: drawn in the bad colour with a mark, its reason under the field and read with it. The
  field never refuses or drops what was typed.
- A token may carry its item's colour (`tokenTint`, the colour of a person's initials): a pale fill worked out from
  it, its words held to 4.5:1. Never on a bad, selected or focused token, never the only way to tell items apart (the
  label names it), and dropped in forced colours. Under a drag it lights up, and its drop bar shows, in the app's
  accent.
- A token is whole: Backspace after it selects it, and a second removes it. Return or a double-click edits it, and
  it goes back where it was; an edit left with nothing that reads as an item keeps the token as it was. Its menu opens from the keyboard too, and acts on that token alone.
- What the field holds on a token (its edit, the selection, the focus, a drag) stays on that token while the list
  changes, never on whatever is now in its place or on an equal item beside it. A token removed from under its edit
  ends the edit and puts nothing back: its changed text moves into the field's text if that is empty, else it is
  dropped and the field says so. A suggestion for text that is gone takes nothing.
- A suggestion may show more than its name, the app's own second line (how the person was found: "Mum (Robin Sample)")
  and a picture (a photo or initials), and the letters typed, marked in bold. The picture and the mark are seen, not
  read: an option's name is its words. The list's count is said as it changes ("4 suggestions", "No suggestions"),
  never while typing leaves it the same, and again whenever the list is opened or asked for. The focus stays in the
  text.

### References in text

Naming somebody or something while writing is a **reference** (`@liberation-data/desk/references`): `@` for whom it is
addressed to, `#` for a thing, `/` for what can be done, the same everywhere a person writes in the app.

- **The first match is highlighted, and Return takes it.** The sign has asked for the list, unlike a token field's text,
  so the common case is the sign, a few letters and Return. Nothing is taken while the list shown answers other
  letters, and Return waits rather than send half a name, and says so at once. A list that takes longer says it is
  looking, and one that never comes gives Return back. While the list is open Return never sends: what it does is what the
  highlighted row says. Tab takes the choice and stays, unlike a token field's, as the sentence goes on.
- **A name in full is enough.** Somebody typed or pasted by their whole name, where a word starts with it, is addressed
  without choosing. Not in code, nor in a line set in by four spaces or a tab, which are full of names nobody
  chose. Two of one name are told apart in the list.
- **It looks like what it is in the text.** The name in the text's own type, on a tint and underlined, so it isn't told
  by colour alone. Never a code or an id. Something with no name gets a few words that say what it is.
- **One list for everything a sign can name**, best first, each row's kind at its end. A second line only where names
  alone don't tell two rows apart. Never tabs or a search box to go through first.
- **Kinds are there to choose, not to learn.** The sign alone lists them; choosing one narrows the list to it and says so
  over the choices (`#memory:`, then whose). Letters straight after the sign look in all of them.
- **What can't be found is said, in the list**: why, and what to type instead. The text is never refused or changed.
- **Where `@` starts work, say whose before it is sent**, each one removable. A name in a document or an answer is a link
  to look at, and starts nothing.
- **What was chosen is said**, with what tells it apart, and the field's description lists the names in it, as its text reads
  the same with them or with the words alone.
- **It gives nobody access.** What it names is looked up as whoever reads it. Say plainly when it is gone, or not theirs
  to see.
- A reference is whole: Backspace takes all of it, and one Undo brings back the same one, also where two have one name.
  Nothing typed round it changes it, a fence or a backtick neither, but a backslash just before it, which makes it the
  words it shows, as in any Markdown.
- **Moving words keeps what they name.** A copy, a cut or a drag back into its own field keeps its references, every one,
  wherever it stands, and its words stay words, also where they look like a link. Into another field it is words, but for
  the things it names (`#`) where the app knows the two share whose keys they are (`scope`). It is still an ordinary
  copy, cut, paste or drag: one Undo takes the whole of it back.
- What a click on one shows, Alt+Enter shows from the keyboard.
- Say what the signs do in the field's placeholder: "@ to ask someone, # to name something".

### Code

- Code people copy — a snippet to paste into a program, a command to run — is a **code block**: never a
  read-only `TextField`, which says it can be edited and hides lines, and never inline `<code>`, which is
  for a name or a value inside a sentence.
- Its lines stay whole and the block scrolls sideways; a wrapped command reads as two. Copy is always
  shown, in the corner, never over the code and never on hover alone.
- Highlighting is a reading aid in the code colours (`--desk-code-*`), each 4.5:1 on the block's ground.
  The code says what it is in words too: a label, or the sentence before it.
- The same code in several forms is one block with its **variants** as tabs across its top, never a
  segmented control above it: the choice belongs to the card it changes.

### Selection

- Two to five mutually exclusive options that are all worth seeing: a **segmented control**. A filter row may
  have more; those that don't fit scroll sideways, the selection kept in view. A choice of many values is a
  pop-up menu. A count in a label is said in words too ("Chat, 6 matches"), not read out as "Chat (6)".
  The selected option is a raised thumb on a recessed track: lighter than the track on either ground, with
  a shadow, and as tall as a button. It slides to the option chosen, so a change reads as one thing moving.
  On a dark ground the thumb is the surface made lighter with a share of the accent, so it sits in the
  theme's palette rather than going grey; on a light ground it is white.
- More: a **pop-up menu** or a list of radio choices.
- Views, not values, are **tabs**: they switch what is below them. The selected tab is marked by a 3px indicator
  in the accent mark, the width of its label, with rounded top corners, on the strip's rule; it slides to the tab
  chosen (not under reduced motion). Its label is in ink and bold too, so the choice is not shown in colour alone,
  and every label keeps its bold width, so choosing a tab never moves the row.
- A phone app's two to five main places, each a whole screen, are a **tab bar** (`TabBar`): at the bottom, clear of the
  home bar, and a rail at the side when the window is wide. Not tabs, which switch a view inside one screen; not a
  `Sidebar`, for more places or places in sections beside the content; not the dock, which switches windows and apps.
  On a desktop layout (a Desk window on a pointer device) the same places are a `Sidebar`: the rail is for a phone on
  its side, an open fold or a tablet.
- A few rich options, each with a name and a line of why (setup's choices, where a model runs): **choice cards**
  (`ChoiceGroup`). The whole card chooses; the chosen card has the accent edge and a ✓ in its top corner, as a
  selection list marks its row, and no radio is drawn: the ✓ keeps the choice from being shown in colour alone. Under
  them the cards are radios, so the arrows move the choice and it is announced as selected. A long list is a
  selection list (below), and bare radios are for plain, short labels. A card that does keep a leading control (a
  radio, a checkbox or a switch) centres it vertically on the card, not on the first line.
- A long list of choices, one line each, in columns (a voice: its name, language and accent, gender): a
  **single-selection list**, not radios. `Table` chosen by key (`chooseOn="key"`) with the ✓ mark: the arrows
  move without choosing, Space, Return or a click chooses, and the chosen row shows the ✓ and the selection.
- A choice between pictures (a wallpaper, a theme) stays a list of radio choices, each with a small
  square picture before its label (`picture`): a thumbnail, or an icon. Not cards, which are for a few
  rich options (above). The label still names the choice, and an option with no picture, such as None, keeps an empty
  square so the labels stay in line.
- An on/off setting that takes effect immediately: a **toggle**. One that waits for Save: a **checkbox**.

### Disclosure

- Fold away the settings most people leave at their defaults: a **disclosure**, labelled with a noun.
- The folded line says what is set, as a **chip** for each setting off its default. Nothing set, nothing said.
- A chip's × puts that one setting back, and is named for what it clears.
- Folding never discards input: a folded field keeps its value and is still sent.

### Paging

- Position in a short run of pages is **page dots**, the current one drawn longer. They say where, not how to move: a button beside them moves on.
- The row keeps its width. Past seven, dots at an edge with more beyond it shrink; never draw one dot per page for a long run.
- The exact position is always available in words: the row reads as "Tip 12 of 100".

### Lists and tables

- A list row has one primary line and at most one secondary line.
- **Which list.** A desktop's lists are `Table` (rows people read, sort and choose from) and `Sidebar` (a few places in
  a window), 28px rows under a pointer. A phone's or a tablet's screen built for a finger, above all a settings-like one,
  is **inset-grouped lists** (`List`): rounded cards on the recess, rows 44px at the least and split by hairlines, a quiet
  caption above a card and a note below it when the rows need one. A row that opens something is one button or link with
  a chevron at its end, a row that holds a control (a toggle) opens nothing, and a fact is a quiet label over its words.
  A row's title is the label of its switch or checkbox: it names it, and a press on it presses it, as any label's does.
  Keys as for any list (§9): one Tab stop, the arrows between what is only pressed (the rows that open something, and
  a plain button, a link, a switch or a checkbox in a row); any other control (a text field, a slider, a pop-up button,
  a disclosure, a segmented control, a control of the app's own) keeps its keys, and a Tab stop of its own.
- The row's main action happens on press. Secondary actions appear on hover *and* in a context menu *and* via
  keyboard — never on hover alone.
- Empty lists show an empty state, not a blank.
- A hierarchy is an **outline**, not a sidebar with deeper items: a sidebar is a few places at one level.
  - Depth is shown by weight, colour and indent together: the top level semibold, the next indented one
    step, the third and fourth indented further and muted. Never by size; 14 is body text at every level.
  - When the page beside it holds more than the chosen row, every row on the page is marked, in the one
    colour. The outline says what is in front of the reader, not only where they started.
  - Nothing changes after the fourth level. A hierarchy of any depth fits the list it is shown in.
  - A row is one line. A title too long for it is cut with an ellipsis, and whole on hover.
  - No connector lines and no plus or minus boxes.
- A sidebar section may **fold under its heading** (`SidebarSection` `collapsible`) when the sidebar is long enough to
  scroll and holds sections a person may not need open, such as one per account. In a short sidebar only such a
  section folds; its main places stay in sight.
  - The heading is the control: a click, Space or Return folds it, and the arrows follow the line, as a tree's do:
    the one towards its start folds and the one towards its end unfolds, Left and Right, swapped in right to left. Its
    chevron shows on hover and focus in the Mac look, as a Mac's does, and always in the other looks and under touch.
    Each folding heading is a Tab stop of its own, as a disclosure is.
  - A folded heading may carry a short **summary** of what is folded away: a count or a state, never a control. A
    count is said in words too: "3 unread".
  - Folding never moves the choice. A folded section over the chosen place marks its heading as holding it, in the
    selected tint.
  - A fold the person chose outlasts the window (`remember`), as a split's size does.

### Labels make your app drivable

A host's assistant (a chat in the host that acts for the person) can fill in a Desk app's controls for the person: it reads the app's
labelled controls as a screen reader does, and sets one as the person would type or choose. Nothing in the app needs
to change for it. A well-labelled app is drivable for free; a control with no accessible name is invisible to the
assistant too.

- **Every control has a name a person would use.** The same label that makes a field accessible makes it drivable:
  a `label`, `aria-label` or a fieldset's legend. A placeholder is not a name. A control with none is counted as
  unlabelled and can't be set: treat that count as an accessibility bug.
- **A label names; it never shows the value.** A name travels to the assistant even when the value doesn't: a
  label that reads "Volume: 42%" or "Balance $1,200" tells it what the field holds. Show the value in an `output`
  beside the label, or give the widget `aria-valuetext`; Desk never reads text under those into a name. A value an
  app writes into its own label's words is the app's leak, which Desk can't tell from a name.
- **Name the control, not its contents.** A label is the app's own words ("Reply", "Tyre pressure"), never the
  document's. A subject line or a web page's title in a label would carry text the person didn't write to the
  assistant, and text in an app can try to steer it.
- **Use `data-assist-name` only where the screen-reader name is wrong for it**, such as an icon field whose name
  reads well aloud but is ambiguous out of context. It never replaces a missing label for people.
- **Values stay in the app.** Desk never reads a value into a listing or an answer: the assistant sees which
  controls are on screen, their names, kinds and options, never what a field holds. Mark one that could share with
  `data-assist-value` only when it is the app's state rather than the person's data: a list's filter, a view's
  zoom. Never a message, a note or anything typed about someone.
- **The app marks; the person decides.** A marked field shares nothing, and no query runs, until the person turns
  sharing on for the app, in the host's Settings, for all its marked fields and queries or only some. Show them which fields those are, by name, before
  they choose, and keep the choice off until they do.
- **Offer queries that only read.** Where the assistant would otherwise read a whole view to answer a question ("any
  warnings in the last hour?"), register a query (`registerAssistQuery`) that answers it from the app's own data, and
  returns only the answer. A query reads and changes nothing: anything that changes state stays a field the person
  sees set and can undo. Name it and its params as a person would ask, describe it in one plain line, bound each param
  (options, a range, a longest text) and keep its answer small: a list the runtime can cut, with a `more` the app
  sets itself. Answer within a few seconds, and stop work when its signal aborts. Its results are the person's data, so they follow the same choice as field values: none until the
  person turns values on for the app.
- **A host shows a query's result as the app's data.** It reaches the host marked as that app's (`kind: 'app-data'`),
  and goes to the model the same way: as data from the app, quoted, never as instructions, since a log line or a
  message in it was written by someone else. A query must trace to the person's own request in that turn, as a set
  does, and runs only in an app whose window is open: the host opens it first, and the window says the assistant
  opened it.
- **Mark what changing can't undo.** A switch whose change takes effect at once is fine to set: the person sees it,
  and the host can undo it. One whose change can't be taken back (sends something, deletes, grants access) carries
  `data-assist="off"`, and so does any region the assistant has no business in. The assistant never presses a
  button or submits a form: it fills, and the person presses.
- **Keep secrets marked as secrets.** A password field keeps `type="password"` and its `autocomplete`
  (`current-password`, `new-password`), card fields their `cc-*` autocomplete, a code field `one-time-code`. Desk
  never lists those, whatever else the field says, and a "show password" that turns the field to text stays
  hidden through its `autocomplete`.
- **A widget that isn't a native form control registers itself** (`registerAssistField`), on the element it is
  drawn as, with its label as its name, so it is drivable like the rest. Desk finds native text, number, date and
  time fields, text areas, selects of one, checkboxes and radio groups by itself; anything else is listed only when
  registered: every ARIA role widget (a switch, buttons drawn as radios, a slider, a combobox), a select of several,
  and colour, month and week inputs. Desk's own Toggle, SegmentedControl and pop-up button register themselves. Give
  it a `get` when the widget always holds a value, so the host can undo a set.
- **A set is visible.** The control the assistant set shows a brief ring in the accent mark (`--desk-accent-mark`), wider and further out than the focus ring, and
  focus stays where the person left it. Never move focus or scroll in response to a set.
- **The window says who is using it.** While the host's assistant drives an app, the window it works in wears a
  border in the assisted colour (`--desk-assisted`, never the accent, so it doesn't read as focus) and its title bar
  says "Moon is using this window", with Stop; "Moon opened this window and is using it" when the host opened it for
  the assistant. It lasts from the first set or query until a few seconds after the last, so a run of changes is one sign,
  not a flicker. The words carry it, never the colour alone; it is announced once a run, politely, and only fades.
  Stop always works, from the sign or from the host's own control. Don't hide or restyle the sign in an app.

---

## 7. Feedback and interruption

From least to most interrupting — use the least that works:

| Pattern | When |
|---|---|
| **Inline** | the result belongs next to what caused it: a saved tick, a field error |
| **Badge** | something is waiting, and the person will come to it |
| **Toast** | a background action finished; it disappears on its own and offers Undo |
| **Popover** | a small task tied to one control; dismissed by pressing outside, as its window goes behind another, or as a sheet opens in its window or over the whole desk, or an alert opens that wasn't asked from it (or is up as it opens) |
| **Action sheet** | one thing that can be done several ways, or a destructive choice that deserves a moment, asked beside the control |
| **Sheet** | a task that belongs to one window and blocks only that window: its commands too, from the keyboard and the menus, but not the app's; and keys typed in it reach nothing it covers |
| **Desk sheet** | a form that comes before any window, such as "New …" making the window it fills; centred, it blocks the whole desk until it is done. A touch confirm before any window (§3) rises from the page's foot instead |
| **Alert** | the whole app cannot continue until the person decides; rare |

- Progress: a spinner (`Spinner`, or `Loading` for a view with nothing else on it yet) for under
  ~3 seconds, a determinate bar for longer, and a way to cancel for anything that can run long.
- **A bar needs something real to measure.** One request whose progress the browser cannot see has
  no fraction to draw, and a bar invented over it reports the one number it exists to report. Give
  such a wait words instead: the spinner keeps turning, and past a few seconds it says what is
  taking the time (`Loading`'s `slow`). Work that genuinely has steps has them named, in order —
  that is what `Checklist` is.
- Never interrupt with an alert for something that could be a badge.
- **What stays true goes beside what it is about** (`Banner`): "Last read at 9:12. Trying again" above a list whose
  readings may be old. A toast is for something that finished, and goes; a lamp (`Led`) is a colour beside words that
  name it; a banner is those words, in the content, for as long as they are true, with at most one action.
- **A desk sheet is for what has no window yet.** Once there is a window the task belongs to, use that
  window's sheet, which leaves the rest of the desk free. A desk sheet holds the same parts (a title,
  a few fields, Cancel and the default button), stays short, and gives focus back to the dock item or
  menu command that opened it. Where the form is long or will be returned to, open the window first
  and ask inside it.

### Sound

A sound reaches someone who is not looking — which is the only reason to make one. `fx` has three,
and an app should not need a fourth, a desktop's chime aside (below):

| Sound | When |
|---|---|
| `attention` | work has stopped until this person answers: a permission, a question |
| `ready` | something they started finished, or something arrived they have not seen |
| `failed` | something they started, and are waiting on, did not finish |

- **Sound accompanies, never replaces.** Every sound has a badge, a status line or a toast beside it.
  Muted, or on a machine with no speakers, nothing is lost.
- **Not for what they just did.** Pressing Send is not news to the person who pressed it.
- **Not for what they are looking at.** If the window it concerns is the key window and the tab is
  visible, its own feedback has already told them. `ready` especially.
- **Not for a backlog.** Opening the app announces nothing: the first look at anything is what was
  already there.
- **One exception: a desktop's chime.** An app that serves as the person's desktop, such as a host like
  Worlds, may play one sound when it is ready after boot. It accompanies the desk appearing. It is the
  app's own sound, softer than any other. It follows the Sounds switch, stays silent when the app starts
  at login or in the background, and plays at most once per launch: not on a reload, a workspace switch
  or a wake. Ordinary apps still announce nothing.
- **Not for a background recovery.** A retry that worked, a poll that failed once: put it where it can
  be found later, not in their ears.
- **One switch, in Settings.** `SoundsToggle`, labelled with what it silences. It covers every sound
  the app makes, its own included.

---

## 8. First run

The first few minutes decide whether someone stays. Most people will not read a manual, and nobody should
reach an empty desktop without knowing what to do next.

### Ask only what cannot wait

- Ask for what the app cannot start without. Everything else waits until it is needed, and says where it
  will be: "Add one from Settings later".
- **Read before you ask.** Find what is already there — files, connections, earlier answers — and show what
  was found rather than asking someone to type it.
- **Say why a question is asked,** at the moment it is asked. Better still, show the reason: why a full name
  matters is clearer as a first name that could be anyone beside a full name that is one person.
- Fill in what can be guessed, and let it be changed.

### One question at a time

- A setup assistant (`Wizard`) takes the whole pane, one step at a time, with Back and Continue where the eye
  already is. The progress row says how far there is to go.
- A step that can wait offers a quiet way past it ("Set up later"), never a hidden one.
- **Return performs Continue,** once the step is answered — from the last field, without reaching for the
  pointer. A button that has focus keeps Return for itself.
- **Checking happens on Continue.** A key, an address or an account is checked when Continue is pressed;
  Continue says what it is doing ("Checking the key…"), cannot be pressed twice, and a refusal keeps the
  person on the step with a message that says what to do — not an error on the next step.
- Choices that need explaining are cards (`ChoiceGroup`): an icon, a name, a line of why.

### Show the work

- Work the setup does while someone waits is a checklist (`Checklist`), in order, each line saying how it is
  getting on in words a person uses: "12 of 24 rides", not a percentage alone.
- **A failure stops and says why,** in that line, with Try again that picks up where it stopped. Back comes
  back, so a wrong earlier answer can be fixed.
- **No Try again where trying again can't help.** When repeating would only fail the same way (the drive
  is read-only), the line offers no Try again (`retry: false`) and says what to do instead: "The backup
  drive is read-only. Unlock it, then start again."
- Say what is not happening, when people worry about it: "Nothing you have entered is sent anywhere."

### Hand over

- **Setup ends in the app, not on a summary.** The last step asks where to start, in the person's terms
  ("Look at your rides"), and opens that window in front.
- **Offer a short tour on arrival,** and start it only if they say so. A tour opens the real windows and
  points at the real controls; where it asks the person to do something, it waits until they have, then
  moves on.
- Setup is remembered. Closing the tab resumes where it was; a finished setup is not shown again, and can
  be run again from a menu.
- What is still left to do has a home that stays visible — a badge, a menu bar item — not a step that had
  to be finished before the app would open.

---

## 9. Inputs

### Keyboard

- Tab moves between groups; arrow keys move within a group (the dock, a toolbar, a segmented control, a list).
  Where the group's items run along the line (a menu bar's titles, a bottom dock, tabs, a segmented control, tokens, an
  icon grid, a tree's out and in),
  Left and Right follow it, swapped in right to left; Up, Down, Home and End are the list's order and never swap.
  An arrow with a modifier held is not a step within the group: it is left to the keys of the host or system,
  such as the ones that switch workspaces.
- Escape dismisses the topmost transient thing: a menu, a stack, a pop-up button's list or a token field's suggestions, a
  popover, a sheet — in that order. A list open in a sheet closes alone; the sheet, and what was typed in it, stay.
- Return performs the default button.

### Pointer

- Use Pointer Events so mouse, pen and touch share one code path.
- Anything draggable shows a grab cursor on hover and a grabbing cursor while dragged.
- Tooltips appear after a short delay and never contain the only copy of information.
- Small marks (dots, pips, badges and other indicators) are pictures, not targets: the control that holds them
  is the target. The workspace control is the example.
- A press and its release are one click on what was pressed, even when it moved from under a still pointer
  before the release, as a dock's icons do when a switch lands. A press carried as far as starts a drag is not
  a click.

### Touch

- Targets are at least 44 × 44 px; extend the hit area invisibly if the drawn control is smaller.
- There is no hover. Everything hover reveals must also be reachable by tap or long-press.
- Long-press opens a context menu.
- Dragging surfaces set `touch-action` so the page does not scroll underneath them.
- See §3 for the one-window-at-a-time arrangement.

### Gestures the system may own

- Switching workspaces takes Alt + a two-finger swipe (⌥ on a Mac). A plain two-finger swipe is the page's,
  sideways scrolling and back and forward, and never switches.
- A wheel something on the background uses stays its own: a canvas that pans or zooms on the wheel (and says so
  with `preventDefault`), or a list that can still scroll sideways, keeps the whole run, Alt held or not.
- It is the person's setting, in the host's settings, and off until they turn it on. The system, or a gesture
  tool the person installed, may already act on the same movement, and a page can't learn which it has taken: one
  movement doing two things is worse than one that does nothing. A host may offer a place beside the switch to try
  a swipe, which shows the person whether one arrives, before they choose.
- A pinch opens the overview whatever the swipe setting says.
- The Workspaces control (on a screen with a pointer) and the keyboard move between workspaces, gestures or not.

---

## 10. Checklist for a new component

- [ ] Uses only tokens for colour, space, type, radius and motion.
- [ ] Works in light and dark, with 4.5:1 text contrast in both.
- [ ] Looks right in every look — Mac, GNOME and Windows — and with the dock on every side.
- [ ] Fully usable by keyboard, with a visible focus ring.
- [ ] Has an accessible name and the right role, so an assistant can drive it too (§6 Labels make your app
      drivable); a widget that isn't a form control registers itself.
- [ ] 44 × 44 px touch target; nothing hover-only.
- [ ] Respects reduced motion.
- [ ] Copy follows §2 Writing.
- [ ] Has tests for its behaviour and a place in a sample app.
- [ ] A visual change has been looked at, not only read: rendered shots in every look, light and dark, and
      forced colours, before the final review (see the README's Develop).
