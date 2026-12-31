---
name: hig-review
description: Review a UI change against Desk's Human Interface Guidelines (HIG.md) and fix what breaks them — spacing, type, colour and contrast, controls, writing, windows, accessibility. Run it before opening any PR that changes UI in Desk or in anything built on it (Worlds console, Fornax4j Studio, Drivine Studio, Desk apps, the websites' app-like pages). Use when asked for a HIG review, a "UI review", to "check against the HIG", or before opening a UI PR.
---

# HIG review

Check a UI change against Desk's HIG and fix what breaks it. The HIG is the house style for everything
built on Desk, so this applies in Desk itself and in every app that runs on it.

## Source of truth

Always read the current HIG, never a remembered copy. In a checkout of this repo
(liberation-data/desk):

```
git fetch -q origin main && git show origin/main:HIG.md
```

From any other repo:

```
gh api repos/liberation-data/desk/contents/HIG.md -H 'Accept: application/vnd.github.raw'
```

Read it whole the first time in a session (about 700 lines). Then re-read the sections the change touches.
Quote the HIG's own words when citing a rule, with its section, e.g. "§2 Layout and spacing".

## Target

`args` names the change: a PR number, a branch, a path, or a screenshot. With no args, use the current
branch's diff against its base (`git merge-base HEAD origin/main`) plus uncommitted changes. Review only
what the change touches, plus anything on the same screen that a person would see in the same glance.
Note other problems on that screen as "pre-existing", and don't fix them unless they're trivial and on the
same lines.

## Look, don't only read

A HIG review needs the rendered screen. Get shots of every screen the change touches, or take them:
- light and dark;
- for Desk itself, every look (Mac, GNOME, Windows) and forced colours, per §10;
- hosted inside Worlds as well as standalone, for apps that run both ways.
Use the repo's own screenshot path (its README or CLAUDE.md). Electron and browser runs stay off screen:
xvfb-run on Linux, *_TEST_WINDOWS=background elsewhere. Look at the shots yourself before judging.

## What to check (by HIG section)

Walk the change against each, citing the rule when something fails:

1. **§2 Layout and spacing:** only the spacing scale (4, 8, 12, 16, 24, 32, 48 / `--desk-space-*`). What
   belongs together sits closer than what doesn't: a label is closer to its control than to the group
   above. Group with space before lines; a rule (`--desk-rule`) only when space alone can't separate.
   Sibling spacing uses `gap`, not margins. Text is no wider than `--desk-measure`. Forms and
   settings stay within `--desk-content-max`. Window bodies keep 16 px clear at the edges.
   A row that fits is even and centred, and a title never clips.
   Cramped or uneven vertical rhythm is the most common failure, so measure it.
2. **§2 Typography:** the system font for interface text; mono only for code, identifiers and aligned
   figures (never a button label). Sizes from the type scale. Section titles at the right size.
   Uppercase only for short labels.
3. **§2 Colour and Looks:** tokens only, with no raw colours. Contrast is 4.5:1 for text and 3:1 for large
   text, controls' edges, focus rings and meaningful icons, in light and dark and on hover. Measure it,
   don't eyeball it. One accent per app. A look is chrome, never brand: it never
   changes accent, ground or content. Window-control names (Zoom or Maximize) follow the look.
4. **§2 Materials, Motion and Icons:**
   - No body text directly on glass without a surface under it.
   - Durations: 120 ms for feedback, 180–240 ms for appearing, 300 ms at most for a window. Under reduced
     motion, only fades of 120 ms or less remain; a wait's indicator (`Spinner`) alone may keep a slow pulse.
   - One stroke icon set at 1.7 px. Don't invent an icon for an abstract idea; use a word. Toolbar and
     dock icons need a label.
5. **§6 Controls**, quoting the HIG's current text, since its button rules are the most often broken:
   - One **default** button per view, in the accent; Return performs it.
   - **Cancel** sits before the default; Escape performs it.
   - **Destructive** buttons use the bad colour and are never the default.
   - **Return never does what can't be taken back.** Override, delete or grant is never
     `intent="default"`. A destructive `Alert` starts with the focus on Cancel. A `Sheet` never starts on
     a destructive button.
   - A button's label is a verb or verb phrase.
   - Draw buttons as the HIG and Desk's current components draw them, and don't restyle intent per app.
     If an app deliberately departs from the HIG at its maintainer's word, the PR says so, and the HIG gets an
     issue to settle it either way.
   - Choices that need explaining are cards (`ChoiceGroup`).
   - Lists, tables, disclosure and paging as the HIG says.
6. **§2 Writing:** plain words, sentence case (app and window names are title case), labels that say what happens. No jargon.
   A tab or heading never repeats its parent's name: a Voice tab inside a Voice section says nothing.
7. **§3 Windows, §4 Dock and Widgets, §5 Menus:** if the change touches them, read those sections in full.
   A host has one Settings, and each app's settings are a page in it. A setting has one home: its page in
   Settings, lists and all. Only an area that is more than a settings page (tabs of its own, or scrolling
   well past one screen) is its own app, which Settings lists with a summary and an Open button. Don't
   move a page that works as a settings page into an app. Menus and other windows are only shortcuts to
   the home, never a second copy.
8. **§7 Feedback:** progress, errors and confirmations. A refusal says what to do.
9. **§8 First run:** if the change touches setup or onboarding, read §8 in full. Ask only what can't wait,
   one question at a time, show the work (`Checklist`), then hand over.
10. **§2 Accessibility and §9 Inputs:** full keyboard use with a visible focus ring, accessible names and
    roles, 44 × 44 touch targets, nothing hover-only, reduced motion respected.
11. **§10 Checklist:** run the whole checklist for any new component.

## Fix, then report

- Fix what breaks the HIG within the change's footprint, with the smallest edit. Use existing tokens and
  components (`Pane`, `Section`, `ChoiceGroup`, `.desk-content`, `.desk-fields`) rather than new CSS.
  If the right fix belongs in Desk, because a token or component is wrong for everyone, don't patch around
  it in the app: say so, and name the Desk issue to file.
- Re-render and look again after fixing. Run the repo's checks and tests (per its CLAUDE.md); a contrast or
  layout test that already exists must still pass. Add one when the repo has the pattern for it.
- Don't commit or push unless asked.
- Report, short:
  - fixed: the HIG rule (§), what was wrong, and what changed, with file:line;
  - left: anything deliberately not fixed, and why, including what should go to Desk;
  - pre-existing: problems seen on the same screen but outside the change;
  - shots: before and after paths for every screen touched.
- If nothing breaks the HIG, say `HIG CLEAN`, and list the screens and states looked at.
