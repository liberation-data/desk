#!/usr/bin/env node
/*
 * A budget, so the package cannot quietly grow. Numbers are the shipped bytes
 * (gzipped) of what a consumer loads; raise them deliberately, in a commit that
 * says why.
 */
import { gzipSync } from 'node:zlib'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/*
 * KiB gzipped. `css` is the whole stylesheet, which is what an app that imports `desk.css` loads;
 * the parts are printed under it, because an app can import only the ones it draws, and because a
 * part growing is easier to notice than a total growing.
 */
/*
 * Raised for minimizing (0.9 core, 0.3 react) and the browser title (0.4 react): a window kept
 * loaded off the desk is a third state that the desk, the URL, the dock and the Window menu all
 * have to know about. Still tight — a budget with room in it is not one.
 */
/*
 * Raised 0.5 react for the caller in a missing-provider error: an error boundary shows the
 * message and not the stack, so the frame that has to change is read off the stack and put in
 * the message. Half a KiB is the whole cost of a blank page being traceable to a line.
 */
/*
 * Raised react 48 → 52. Not for one feature: 48 was reached with 0.0 spare, which is a budget that
 * fails on the next commit whatever that commit is, and the three notes above are the same 0.x raise
 * three times. 9 KiB of the react bundle is comments — tsc emits them and `removeComments` would
 * take the `.d.ts` docs with them — so in this package prose costs budget, and a budget that makes
 * explaining a decision expensive buys bytes with the thing the bytes are for. 52 is room for the
 * features in front of us; it still catches what this is actually for, which is a stray dependency
 * or a duplicated module arriving unnoticed. Core 12 → 13 for the same reason and not for a change
 * of its own: it stood at 0.1 spare, so the next commit to touch it was red whatever it did.
 */
/*
 * Raised css 12 → 14. Not for the two rules that crossed the line — `.desk-fields` and a segmented
 * control that can fill its row are 0.2 KiB between them — but because 12 had 0.1 spare, so the next
 * commit to touch any stylesheet was red whatever it did, which is the same failure the react and
 * core notes above describe. The parts line under the total is what actually catches growth here: a
 * single part doubling is visible, a total creeping by 0.1 is not.
 */
/*
 * Raised css 14 → 16 for looks: GNOME and Windows chrome (1.9 KiB) and a dock that stands on any side
 * (0.7). Both are in desk.css rather than an opt-in part because the look is detected: an app on a
 * Linux machine that had not imported the GNOME part would render GNOME's title bar with the Mac's
 * styles. The looks part is printed on its own line below, so it growing is visible.
 */
/*
 * fx 5 for sounds, an entry of its own so an app that makes no sound loads none of it. It is 4.4 at
 * birth, much of that the comments saying why each sound is built as it is; 5 rather than 4.5 for
 * the reason the notes above give, that a budget with no room fails the next commit whatever it is.
 */
/*
 * Raised react 52 → 56 for Tabs (0.8 KiB) — and again not for Tabs alone: react stood at 51.9 of 52,
 * so the next component was red whatever it was, which is the failure the 48 → 52 note describes.
 * 56 is room for the next few components; a stray dependency or a duplicated module still costs
 * more than that and still fails.
 */
/*
 * Raised css 16 → 18. The menu detail that can no longer run past the menu's edge took css to 15.9
 * of 16, and that only after trimming its rule and its comment to fit — the same 0.1 spare the notes
 * above describe, where the next commit to touch any stylesheet is red whatever it does. The parts
 * line still shows where growth lands.
 */
/*
 * Raised react 56 → 60. A wizard that takes Return and a window that resizes from every corner left
 * react at 55.9 of 56, so the segmented control's sliding thumb (0.7 KiB, most of it the comment
 * saying why it is one thumb and not a fill per option) was red before it was written — the same 0.1
 * spare the notes above describe. 60 is room for the next few components, and no more than that.
 */
/*
 * Raised css 18 → 20. The outline is 0.4 KiB and css stood at 17.9 of 18 before it — the same 0.1
 * spare the notes above describe, so the outline was red before it was written. Its rules repeat
 * the sidebar's hover, focus and disabled states, which gzip already folds; merging the selectors
 * would not have fitted it in 0.1. The parts line still shows where growth lands.
 */
/*
 * Raised core 13 → 16 for services and attention (2.2 KiB): what the desk keeps going that is not a
 * window, and the rule for whether somebody is looking at one. Both are core because neither needs
 * React: a service is held by a test or a router as readily as by a component. Raised react 60 → 62
 * for the two hooks that read a service and the desk holding its own (0.3 KiB), because 60 stood at
 * 0.1 spare, which is the failure the notes above describe.
 */
/*
 * Raised react 62 → 68 for CodeBlock (4.6 KiB with its variants): a highlighter for seven languages
 * is a scanner and a list of keywords for each, and it is in desk so that code shown in a window is
 * highlighted without a dependency. React stood at 0.9 spare, short of it whatever it was trimmed
 * to, and 66 would have left the 0.2 the notes above describe as red on the next commit.
 */
/*
 * Raised css 20 → 22 for Split (0.2 KiB): two panels in one window and the edge between them. It took
 * css to 19.9 of 20, the 0.1 spare the notes above describe as red on the next commit whatever it is.
 */
/*
 * Raised react 68 → 72 for a menu bar a native shell draws (2.2 KiB): the menus handed to a host as
 * data, kept fresh as commands register and focus moves, and the chosen item asked again and run when
 * the host names it. It took react to 69.9, so 70 would have left the 0.1 the notes above call red on
 * the next commit.
 */
/*
 * Raised react 72 → 76 for widgets and their Window menu section (2.5 KiB with the glances themselves):
 * on the desk, which widgets a window covers, so those are inert, and the corner Arrange leaves the ones in
 * front; in the menu, "Widgets in front", a tick per widget, remembered and shared between the menu, a
 * hosted menu bar and the desk. It took react to 74.3, past 72 whatever was trimmed, and 75 would have
 * left the few tenths the notes above call red on the next commit.
 */
/*
 * Raised css 22 → 24 for the GNOME dock dot (0.2 KiB): on a look with no tiles the dot sits a fixed
 * distance from the glyph, not from the tile, single and stacked. Widgets had left css at 21.9 of 22,
 * so any rule at all crossed it; 23 would have left the few tenths the notes above call red on the next
 * commit.
 */
/*
 * Raised react 76 → 84 for a standard Settings and About: the declaration, the dock's and the menu's
 * placement of their items, both panels and their copy-for-a-bug-report text, and Settings in one page
 * or a sidebar. Each app wrote its own before, so the bytes come out of every app that moves onto it.
 * Copying is one hook now, shared with CodeBlock, so the two cost it once.
 */
/*
 * Raised react 84 → 88 for Appearance: the colour scheme and the look, remembered and applied, and
 * found to be the host's when the app is themed through the bridge. 84 stood at 2.2 spare and this
 * takes 2.5, and the next commit should not be red whatever it does.
 */
/*
 * Raised core 16 → 17 for Appearance's storage keys and its <head> script, which belong in the entry with no
 * React because a server-rendered layout puts the script in its page. 16 stood at 0.4 spare, so this is the
 * commit that was going to be red whatever it carried.
 */
/*
 * Raised core 17 → 21 and react 88 → 92 for hosted mode (3.2 KiB core, 3.4 react): an app whose menu
 * bar and dock a host draws for several apps at once. Core has the protocol, the app's client and
 * the theme it wears; react has the dock as data and the provider connecting. Both stood within a
 * KiB of their budgets, so neither fitted whatever was trimmed. The host's own half — routing
 * broadcasts and checking themes — is an entry of its own, `host`, so no app loads it: 5 for its
 * 4.1, for the reason the fx note gives.
 */
/*
 * Raised host 5 → 8 for checking chrome (2.8 KiB): the menus, dock, Settings and About an app sends are
 * drawn in the host's own frame, so every field is checked as a theme is, links and images included.
 * It is host-only, so no app loads a byte of it; 7 would have left the few tenths the notes above call
 * red on the next commit.
 */
/*
 * Raised react 92 → 96 for menus from the window in front (3.1 KiB): a window's menus and an embedded app's
 * join the bar while it has focus. Measured here as one total, but split so an app pays for what it uses:
 * the registry and the join (1.4) come with MenuBar, and turning an embedded app's menus into commands
 * (1.4) lives in its own module, loaded only with AppFrame, which checks them with the host's own
 * `checkChrome` rather than a second validator. Nothing in core. React stood at 0.9 spare, so it did not
 * fit whatever was trimmed.
 */
/*
 * Raised host 8 → 10 for a per-topic rate limit on broadcasts (1.1 KiB): a bucket per publisher and topic,
 * the latest held rather than a backlog queued, and a cap on how many topics one publisher floods at
 * once. 8 had 0.1 spare, so it did not fit whatever was trimmed, and trimming the comments that say
 * why the host checks what it checks would have bought the bytes with the thing they are for. It is
 * host-only, so no app loads a byte of it. 10 rather than 9: its review added a rate per topic, limits
 * checked when the router is made and held values dropped on re-registering, which left 9 at 0.0 spare.
 */
const BUDGETS = { core: 21, react: 96, css: 24, fx: 5, host: 10 }

const walk = dir =>
  readdirSync(dir).flatMap(entry => {
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })

const sizeOf = paths => paths.reduce((total, path) => total + gzipSync(readFileSync(path)).length, 0) / 1024

const js = walk('dist').filter(path => path.endsWith('.js'))
const parts = walk('dist/css').filter(path => path.endsWith('.css')).sort()
const measured = {
  core: sizeOf(js.filter(path => path.includes('/core/'))),
  react: sizeOf(js.filter(path => path.includes('/react/'))),
  fx: sizeOf(js.filter(path => path.includes('/fx/'))),
  host: sizeOf(js.filter(path => path.includes('/host/'))),
  css: sizeOf(['dist/desk.css']),
}

let over = false
for (const [name, budget] of Object.entries(BUDGETS)) {
  const actual = measured[name]
  const room = budget - actual
  console.log(`${name.padEnd(6)} ${actual.toFixed(1).padStart(6)} KiB of ${budget} — ${room < 0 ? 'OVER' : `${room.toFixed(1)} spare`}`)
  if (room < 0) over = true
}

console.log(
  '\ncss parts:  ' +
    parts.map(path => `${path.split('/').pop().replace('.css', '')} ${sizeOf([path]).toFixed(1)}`).join('  '),
)

if (over) {
  console.error('\nOver budget. Trim it, or raise the budget in scripts/size.mjs and say why.')
  process.exit(1)
}
