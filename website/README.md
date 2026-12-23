# The Desk website

The landing page at [liberation-data.com/desk](https://liberation-data.com/desk/): one Astro page,
`src/pages/index.astro`, styles and scripts included. Beside it, the component catalog under `/desk/catalog/`
(below). What it says is in `src/content.ts`, which its Markdown copy is
written from too.

```bash
npm ci            # at the repository's root first: the catalog draws Desk's own source with its React
cd website
npm ci
npm run dev       # http://localhost:4321/desk/
npm run build     # dist/
```

`.github/workflows/website.yml` builds it on every pull request that touches it and publishes it to GitHub
Pages from `main` (the repository's Pages source must be set to GitHub Actions).

A project's Pages site takes the custom domain of its organization's `liberation-data.github.io` repository, so
the site is served under liberation-data.com with no domain of its own to set here.

- **Screenshots** are the README's own, imported from `../docs/screenshots` by `src/lib/screenshots.ts`. Retake them
  there (`npm run screenshots` at the repository root) and the site follows on its next build.
- **The sky** (`src/assets/sky.png`) was generated for the site.
- **The crumb** in the top bar, home to liberation-data.com, is the same on fornax4j.org and drivine.org. Keep the
  three in step, apart from the width its name needs.
- **The elements strip** at the foot of the page — Liberation Data's projects as the four elements of
  Embabel Worlds, Air lit here — is a copy of its one source, the Liberation Data site's `shared/elements-footer/`,
  in `src/components/elements-footer/`. Change it there, not here; its README says how to copy it again. The page
  sets only its colours. `scripts/check-elements-footer.mjs`, run by `.github/workflows/website.yml`, fails a pull
  request while the copy differs from the source on its `master` in the line, the links, the names or the marks; on a
  push it only warns, so the deploy goes ahead.
- **Docs for machines.** The site follows [liberation-data.com/docs-for-machines](https://liberation-data.com/docs-for-machines/):
  - `/desk/index.md` is the page's Markdown copy, served as `text/markdown` (`src/pages/index.md.ts`, written by
    `src/lib/page-markdown.ts` from `src/content.ts`), and the page's head links it as its alternate. Its screenshots
    are the page's own, at their URLs on the site. A change to the page's text goes in both: the tests check their
    sections line up.
  - `/desk/sitemap.xml` lists the page and the catalog's pages (`src/pages/sitemap.xml.ts`).
  - `/desk/llms.txt`, `/desk/llms-full.txt` and `/desk/docs.zip` are the latest release's docs, served from `public/`.
- **The docs download** in Getting started links the latest release's docs as Markdown (`RELEASING.md`, "The docs
  download"): the zip and the one file attached to the GitHub release, its page for the SHA-256s, and `llms.txt`,
  `llms-full.txt` and `docs.zip`. Those three are made by `scripts/docs-bundle.sh` at the release's tag, and
  committed rather than built with the site: the site builds from `main`, which can be ahead of the release, and only
  rebuilds when the site changes. So "latest", on the site, is the latest release, the one `DOCS` names, until the
  next release's refresh: its pages as they are at its tag, and its screenshots at that tag too, not at `main`, which
  may have moved on. **At each release**, copy the three from the release run's `docs-at-tag` artifact (or run
  `scripts/docs-bundle.sh <version> <out dir>` at the tag) into `public/`, and set `DOCS` at the top of
  `src/content.ts` to the version. The Website workflow runs `scripts/docs-site-check.sh website/dist` after the
  build: it fails if the page, `index.md`, `llms.txt`, `llms-full.txt` and `docs.zip` name different releases, if the
  page or `index.md` names any other, if a screenshot in the docs is linked at `main`, or if the Markdown copy, its
  link or the sitemap is missing.

## The catalog

`/desk/catalog/` shows each of Desk's components in every state it has, live, with the HIG rules it follows
(desk#442). One page per component, `/desk/catalog/<name>/` (`TextField` at `text-field`), and an index.

- **Live, with no React integration.** The pages are static: each example is an empty placeholder
  (`data-catalog-mount="Button:rest:0"`). `src/catalog/mount.tsx` finds them, loads the entries they name, and draws
  every one with Desk's own React and react-dom from the repository's root `node_modules`, through portals from one
  root under one `DeskProvider`. So keyboard focus and hover are real, and the switches re-skin every example at
  once. Desk's components and stylesheet come from the repository's `src/`, not a build, so the site shows `main`.
- **The switches are Desk's own mechanisms, under the catalog's own keys.** Light or dark (or the system's) is put on
  as Appearance puts it; the look is worn through `DeskProvider`'s `look`; a theme is one from
  `src/catalog/themes.ts`, put on and taken off by `src/themes` as an app's is, and light or dark itself. They are
  kept as `desk.catalog.scheme`, `desk.catalog.look` and `desk.catalog.theme` (`src/catalog/choices.ts`), never as
  Appearance's `desk.scheme`, `desk.look` and `desk.theme`: those are the person's in every Desk app on
  liberation-data.com, which trying a look here must not change. The head script (`catalogHeadScript`, in
  `src/components/catalog/CatalogPage.astro`) wears the kept ones before the first paint. The person's text size
  (`desk.textScale`) is read, as any Desk page reads it, but ⌘= ⌘- ⌘0 (Ctrl elsewhere) zoom the page as on the rest
  of the site, rather than stepping that size as a desk does: the catalog's desk is embedded, so it is given
  `textSizeKeys={false}`. An example that throws
  says so in its place, and the rest of the page draws. Without JavaScript the page says the examples need it.
- **To add a page,** add `src/catalog/components/<Name>.tsx`, named for the export, whose default export is a
  `CatalogEntry` (`src/catalog/types.ts`): a one-sentence summary; every state in `STATES`, each with live examples
  or `none` saying why the component has no such state; its rules from HIG.md, each with its section's anchor as
  GitHub makes it (`text-input` for "Text input"); and the HIG's do and don't, where it gives them. Copy an existing
  entry: `Button.tsx` is the smallest. An entry whose examples need room sets `wide`: two to a row on its page, and on
  the index a card two columns wide, listed before the others (`indexOrder`) so it starts a row and Tab follows what is
  seen. Then take the name off `NOT_YET` in `src/catalog/coverage.mjs`. The examples
  use Arabic for right to left, and the catalog's own styles (`src/catalog/catalog.css`) use only Desk's tokens.
- **Every component has a page, or a reason.** `scripts/catalog-check.mjs`, in `npm run check` and CI after the build,
  fails while a component exported from the react entry (`dist/react/index.js`, as an app imports it) has no page and isn't in `NOT_DRAWN` (exports that draw nothing,
  each with why) or `NOT_YET` (not catalogued yet), and while a listed one has a page, so `NOT_YET` only shrinks.
  `test/website/catalog.test.tsx` checks each entry: every state shown or explained, every HIG anchor in HIG.md,
  every example drawn.
- **For screenshots** (desk#442's next phase): each state is one element with `data-catalog-state="<state>"`, each
  example in it a figure with `data-catalog-example="<state>-<n>"` (`do-<n>` and `dont-<n>` for the pairs), and the
  root gets `data-catalog-ready` once every example is drawn. Set `desk.catalog.scheme` (`light`, `dark`),
  `desk.catalog.look` (`mac`, `gnome`, `windows`) and `desk.catalog.theme` (`harbour`, `ember`) in localStorage
  before loading a page to shoot it in that scheme, look and theme. An example that failed to draw has
  `data-catalog-failed`. The catalog's pages are in `sitemap.xml` beside the landing page.
